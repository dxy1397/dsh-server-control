import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('../lib/restart-helper.mjs', import.meta.url));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(predicate, timeoutMs = 8000, interval = 50) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await delay(interval);
  }
  return null;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function startStub(stub, port, marker) {
  const child = spawn(process.execPath, [stub, String(port), marker], { stdio: 'ignore' });
  return child;
}

test('restart helper handshake, relaunch, retry and port timeout', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsc-helper-'));
  const stub = path.join(dir, 'stub.mjs');
  fs.writeFileSync(stub, `
import net from 'node:net';
import fs from 'node:fs';
const [port, marker] = process.argv.slice(2);
const server = net.createServer((socket) => socket.destroy());
server.listen(Number(port), '127.0.0.1', () => {
  fs.appendFileSync(marker, String(process.pid) + '\\n');
});
setTimeout(() => process.exit(0), 30000).unref();
`);
  const pids = new Set();
  t.after(() => {
    for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch {} }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await t.test('waits for the port, acknowledges, relaunches and verifies', async () => {
    const port = await freePort();
    const marker = path.join(dir, 'marker-1.log');
    const ackPath = path.join(dir, 'ack-1.json');
    const resultPath = path.join(dir, 'result-1.json');
    const logPath = path.join(dir, 'helper-1.log');
    const first = startStub(stub, port, marker);
    pids.add(first.pid);
    assert.ok(await waitFor(() => fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim().split('\n').filter(Boolean).length === 1));

    const payload = {
      command: process.execPath,
      argv: [stub, String(port), marker],
      cwd: dir,
      host: '127.0.0.1',
      port,
      waitMs: 8000,
      startupMs: 800,
      ackPath,
      resultPath,
      logPath,
    };
    const helperProcess = spawn(process.execPath, [helper], {
      env: { ...process.env, DSH_SERVER_CONTROL_RESTART: JSON.stringify(payload) },
      stdio: 'ignore',
    });
    const helperExit = new Promise((resolve) => helperProcess.once('exit', (code) => resolve(code)));
    pids.add(helperProcess.pid);

    const ack = await waitFor(() => readJson(ackPath));
    assert.ok(ack, 'helper writes an ack file');
    assert.equal(ack.phase, 'ready');

    await delay(400);
    assert.equal(fs.readFileSync(marker, 'utf8').trim().split('\n').filter(Boolean).length, 1, 'no relaunch while the port is busy');

    first.kill('SIGKILL');
    const result = await waitFor(() => readJson(resultPath), 10000);
    assert.ok(result, 'helper writes a result file');
    assert.equal(result.ok, true);
    assert.equal(result.via, 'helper');
    assert.equal(result.attempts, 1);
    const lines = fs.readFileSync(marker, 'utf8').trim().split('\n').filter(Boolean);
    assert.equal(lines.length, 2, 'replacement started');
    const secondPid = Number(lines[1]);
    pids.add(secondPid);
    assert.equal(result.pid, secondPid);
    assert.equal(await helperExit, 0);
    try { process.kill(secondPid, 'SIGKILL'); } catch {}
  });

  await t.test('retries when the replacement exits during startup, then reports failure', async () => {
    const port = await freePort();
    const ackPath = path.join(dir, 'ack-2.json');
    const resultPath = path.join(dir, 'result-2.json');
    const payload = {
      command: process.execPath,
      argv: ['-e', 'process.exit(1)'],
      cwd: dir,
      host: '127.0.0.1',
      port,
      waitMs: 3000,
      startupMs: 150,
      ackPath,
      resultPath,
      logPath: path.join(dir, 'helper-2.log'),
    };
    const helperProcess = spawn(process.execPath, [helper], {
      env: { ...process.env, DSH_SERVER_CONTROL_RESTART: JSON.stringify(payload) },
      stdio: 'ignore',
    });
    const exitCode = new Promise((resolve) => helperProcess.once('exit', (code) => resolve(code)));
    const result = await waitFor(() => readJson(resultPath), 10000);
    assert.ok(result);
    assert.equal(result.ok, false);
    assert.match(result.reason, /^child-exited/u);
    assert.equal(await exitCode, 1);
  });

  await t.test('reports port-not-released when the old listener never frees the port', async () => {
    const port = await freePort();
    const marker = path.join(dir, 'marker-3.log');
    const ackPath = path.join(dir, 'ack-3.json');
    const resultPath = path.join(dir, 'result-3.json');
    const holder = startStub(stub, port, marker);
    pids.add(holder.pid);
    assert.ok(await waitFor(() => fs.existsSync(marker)));

    const payload = {
      command: process.execPath,
      argv: [stub, String(port), marker],
      cwd: dir,
      host: '127.0.0.1',
      port,
      waitMs: 400,
      startupMs: 150,
      ackPath,
      resultPath,
      logPath: path.join(dir, 'helper-3.log'),
    };
    const helperProcess = spawn(process.execPath, [helper], {
      env: { ...process.env, DSH_SERVER_CONTROL_RESTART: JSON.stringify(payload) },
      stdio: 'ignore',
    });
    const exitCode = new Promise((resolve) => helperProcess.once('exit', (code) => resolve(code)));
    const result = await waitFor(() => readJson(resultPath), 8000);
    assert.ok(result);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'port-not-released');
    assert.equal(await exitCode, 2);
    holder.kill('SIGKILL');
  });

  await t.test('writes an error ack for an invalid payload', async () => {
    const ackPath = path.join(dir, 'ack-4.json');
    const payload = { command: '', argv: [], ackPath, resultPath: path.join(dir, 'result-4.json') };
    const helperProcess = spawn(process.execPath, [helper], {
      env: { ...process.env, DSH_SERVER_CONTROL_RESTART: JSON.stringify(payload) },
      stdio: 'ignore',
    });
    const exitCode = new Promise((resolve) => helperProcess.once('exit', (code) => resolve(code)));
    assert.equal(await exitCode, 1);
    const ack = readJson(ackPath);
    assert.equal(ack.phase, 'error');
    assert.equal(ack.reason, 'invalid-payload');
  });
});
