/**
 * Detached restart helper for dsh-server-control.
 *
 * Started by the Host plugin before it exits. Flow:
 *  1. Validate the payload and write an acknowledgement file so the old
 *     process only exits once the helper is actually running.
 *  2. Wait for the HTTP port to be released.
 *  3. Launch the replacement command (same executable, node flags, entry
 *     script, arguments, working directory and environment).
 *  4. Watch it for `startupMs`; retry up to three times when it exits
 *     immediately. Once it stays alive and the port accepts connections,
 *     write the result file and exit.
 *
 * The replacement's stdout/stderr are not captured here: DSH prints its
 * tokenized login URL at startup, and this helper must not persist that token
 * in a log. Use the process manager (systemd journal, pm2 logs, terminal) for
 * the replacement's own output.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

const raw = process.env.DSH_SERVER_CONTROL_RESTART;
if (!raw) process.exit(1);

let payload;
try {
  payload = JSON.parse(raw);
} catch {
  process.exit(1);
}
if (!payload || typeof payload.command !== 'string' || !Array.isArray(payload.argv) || payload.argv.length === 0) {
  if (payload && typeof payload.ackPath === 'string') {
    try {
      fs.writeFileSync(payload.ackPath, JSON.stringify({ phase: 'error', reason: 'invalid-payload', at: Date.now() }), { mode: 0o600 });
    } catch {}
  }
  process.exit(1);
}

const host = typeof payload.host === 'string' && payload.host ? payload.host : '127.0.0.1';
const port = Number(payload.port) || 3080;
const waitMs = Number(payload.waitMs) || 20000;
const startupMs = Number(payload.startupMs) || 2500;
const logMaxBytes = Number.isFinite(Number(payload.logMaxBytes)) ? Number(payload.logMaxBytes) : 1048576;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function writeJsonFile(file, value) {
  if (typeof file !== 'string' || !file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
  } catch {}
}

function log(message) {
  if (typeof payload.logPath !== 'string' || !payload.logPath) return;
  try {
    const line = `[${new Date().toISOString()}] ${message}\n`;
    let size = 0;
    try { size = fs.statSync(payload.logPath).size; } catch {}
    if (logMaxBytes > 0 && size + Buffer.byteLength(line) > logMaxBytes) {
      try { fs.truncateSync(payload.logPath, 0); } catch {}
    }
    fs.appendFileSync(payload.logPath, line, { mode: 0o600 });
  } catch {}
}

function writeResult(value) {
  writeJsonFile(payload.resultPath, { ...value, via: 'helper', at: Date.now() });
}

function writeAck(value) {
  writeJsonFile(payload.ackPath, { ...value, at: Date.now() });
}

function probe(hostname, portNumber, timeoutMs = 800) {
  return new Promise((resolve) => {
    let settled = false;
    const socket = net.createConnection({ host: hostname, port: portNumber });
    const finish = (up) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(up);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

function childEnvironment() {
  const env = { ...process.env };
  delete env.DSH_SERVER_CONTROL_RESTART;
  return env;
}

async function main() {
  writeAck({ phase: 'ready', pid: process.pid });
  log(`helper ready; waiting for ${host}:${port} to be released`);

  const deadline = Date.now() + waitMs;
  let released = false;
  while (Date.now() < deadline) {
    if (!(await probe(host, port))) {
      released = true;
      break;
    }
    await delay(100);
  }
  if (!released) {
    const reason = 'port-not-released';
    log(reason);
    writeResult({ ok: false, reason });
    process.exit(2);
  }

  const env = childEnvironment();
  const cwd = typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd();
  let lastReason = '';

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let child;
    try {
      child = spawn(payload.command, payload.argv, {
        detached: true,
        stdio: 'ignore',
        cwd,
        env,
        windowsHide: true,
        shell: false,
      });
    } catch (error) {
      lastReason = `spawn-error: ${String(error && error.message || error)}`;
      log(`attempt ${attempt}: ${lastReason}`);
      await delay(300);
      continue;
    }

    let spawnError = '';
    let exitInfo = null;
    const exitPromise = new Promise((resolve) => {
      child.once('exit', (code, signal) => {
        exitInfo = { code, signal };
        resolve(exitInfo);
      });
    });
    child.once('error', (error) => {
      spawnError = String(error && error.message || error);
    });
    child.unref();

    const startup = await Promise.race([
      exitPromise.then((info) => ({ exited: true, info })),
      delay(startupMs).then(() => ({ exited: false })),
    ]);

    if (startup.exited) {
      lastReason = spawnError
        ? `spawn-error: ${spawnError}`
        : `child-exited: code=${startup.info.code ?? 'null'} signal=${startup.info.signal ?? 'null'}`;
      log(`attempt ${attempt}: ${lastReason}`);
      await delay(300);
      continue;
    }

    // The child stayed alive for the startup window; wait for its listener.
    const listenDeadline = Date.now() + Math.min(waitMs, 15000);
    let listening = false;
    while (Date.now() < listenDeadline) {
      if (exitInfo) break;
      if (await probe(host, port)) {
        listening = true;
        break;
      }
      await delay(200);
    }

    if (exitInfo) {
      lastReason = spawnError
        ? `spawn-error: ${spawnError}`
        : `child-exited: code=${exitInfo.code ?? 'null'} signal=${exitInfo.signal ?? 'null'}`;
      log(`attempt ${attempt}: ${lastReason}`);
      await delay(300);
      continue;
    }

    writeResult({
      ok: listening,
      pid: child.pid ?? null,
      attempts: attempt,
      reason: listening ? '' : 'port-not-listening',
    });
    log(`relaunched pid=${child.pid} attempts=${attempt} listening=${listening}`);
    process.exit(0);
  }

  writeResult({ ok: false, reason: lastReason || 'relaunch-failed' });
  log(`giving up: ${lastReason || 'relaunch-failed'}`);
  process.exit(1);
}

main().catch((error) => {
  writeResult({ ok: false, reason: `helper-error: ${String(error && error.message || error)}` });
  process.exit(1);
});
