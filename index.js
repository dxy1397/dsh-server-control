/**
 * Host half of dsh-server-control.
 *
 * Registers the settings bridge routes used by the "DSH 服务器" settings page:
 *  - POST /api/dsh-server-control/status
 *  - POST /api/dsh-server-control/token
 *  - POST /api/dsh-server-control/patch
 *  - POST /api/dsh-server-control/restart
 *
 * Restart strategies:
 *  - systemd: the process ends in the way the unit's Restart= policy treats as
 *    a reason to start it again (or queues `systemctl restart` when required).
 *  - container (PID 1) / pm2 / supervisord / explicit exit-0 / exit-1: end the
 *    process and let the supervisor bring it back.
 *  - helper: a detached helper waits for the port to be released and relaunches
 *    the same command line (after acknowledging it is ready).
 *
 * Fixed-token mechanism (opt-in): the shipped
 * @deepseek-ai/dsh-host-authentication-token generates a random launch token per
 * process in processLaunchToken(). Enabling the pinned token applies a small,
 * versioned, idempotent patch to that installed file so it reads the pinned
 * token from $DSH_HOME/server-control.fixed-token. The original file is backed
 * up beside it and can be restored from the settings page.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const name = 'dsh-server-control';
export const inject = ['webServer'];

const ROUTE_PREFIX = '/api/dsh-server-control';
const MARKER_FILE = 'server-control.fixed-token';
const RUNNING_FILE = 'server-control.running.json';
const ENV_FILE = 'web-token.env';
const LOG_FILE = 'server-control.log';
const RESULT_FILE = 'server-control.last-restart.json';
const ACK_FILE = 'server-control.restart-ack.json';
const AUTH_PACKAGE = '@deepseek-ai/dsh-host-authentication-token';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const PATCH_MARKER_PREFIX = 'DSH_SERVER_CONTROL_FIXED_TOKEN';
const PATCH_MARKER = `${PATCH_MARKER_PREFIX} v1`;
const PATCH_ANCHOR = '\tconst created = encodeBase64Url(randomBytes(SECRET_BYTES));';
const PATCH_REPLACEMENT = [
  '\tconst created = (() => {',
  `\t\t/* ${PATCH_MARKER} */`,
  '\t\ttry {',
  '\t\t\tconst fs = process.getBuiltinModule("node:fs");',
  '\t\t\tconst path = process.getBuiltinModule("node:path");',
  '\t\t\tconst os = process.getBuiltinModule("node:os");',
  '\t\t\tconst home = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");',
  `\t\t\tconst token = fs.readFileSync(path.join(home, "${MARKER_FILE}"), "utf8").trim();`,
  '\t\t\tif (token.length > 0) {',
  `\t\t\t\ttry { fs.writeFileSync(path.join(home, "${RUNNING_FILE}"), JSON.stringify({ pid: process.pid, token }), { mode: 0o600 }); } catch {}`,
  '\t\t\t\treturn token;',
  '\t\t\t}',
  '\t\t} catch {}',
  '\t\treturn encodeBase64Url(randomBytes(SECRET_BYTES));',
  '\t})();',
].join('\n');

const STRATEGIES = new Set(['auto', 'helper', 'exit-0', 'exit-1', 'systemd', 'systemctl']);
const DEFAULTS = {
  strategy: 'auto',
  ackTimeoutMs: 2500,
  waitMs: 20000,
  startupMs: 2500,
  pollTimeoutMs: 90000,
  logMaxBytes: 1048576,
  systemdCacheMs: 30000,
};

let config = { ...DEFAULTS };
let restarting = false;
let supervisorCache = null;
let supervisorCacheAt = 0;

function normalizeConfig(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const clamp = (value, fallback, min, max) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, Math.round(number)));
  };
  return {
    strategy: STRATEGIES.has(source.strategy) ? source.strategy : DEFAULTS.strategy,
    ackTimeoutMs: clamp(source.ackTimeoutMs, DEFAULTS.ackTimeoutMs, 200, 30000),
    waitMs: clamp(source.waitMs, DEFAULTS.waitMs, 1000, 120000),
    startupMs: clamp(source.startupMs, DEFAULTS.startupMs, 200, 30000),
    pollTimeoutMs: clamp(source.pollTimeoutMs, DEFAULTS.pollTimeoutMs, 5000, 600000),
    logMaxBytes: clamp(source.logMaxBytes, DEFAULTS.logMaxBytes, 0, 50 * 1024 * 1024),
    systemdCacheMs: clamp(source.systemdCacheMs, DEFAULTS.systemdCacheMs, 0, 600000),
  };
}

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

function markerPath() {
  return path.join(dshHome(), MARKER_FILE);
}

function envFilePath() {
  return path.join(dshHome(), ENV_FILE);
}

function runningPath() {
  return path.join(dshHome(), RUNNING_FILE);
}

function logPath() {
  return path.join(dshHome(), LOG_FILE);
}

function resultPath() {
  return path.join(dshHome(), RESULT_FILE);
}

function ackPath() {
  return path.join(dshHome(), ACK_FILE);
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function readMarkerToken() {
  try {
    return fs.readFileSync(markerPath(), 'utf8').trim();
  } catch {
    return '';
  }
}

function readStoredToken() {
  try {
    const text = fs.readFileSync(envFilePath(), 'utf8');
    for (const line of text.split(/\r?\n/u)) {
      const match = /^\s*(?:export\s+)?DSH_WEB_TOKEN\s*=\s*(.*?)\s*$/u.exec(line);
      if (match) return match[1].replace(/^["']|["']$/gu, '');
    }
  } catch {}
  return '';
}

function readRunningToken() {
  const data = readJsonFile(runningPath());
  if (data && data.pid === process.pid && typeof data.token === 'string' && data.token.length > 0) {
    return data.token;
  }
  return null;
}

function generateToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function writePrivateFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content, { mode: 0o600 });
  try { fs.chmodSync(temp, 0o600); } catch {}
  fs.renameSync(temp, file);
  try { fs.chmodSync(file, 0o600); } catch {}
}

/** Store the token value while keeping other lines and the `export` prefix. */
function writeStoredToken(token) {
  let content = '';
  try { content = fs.readFileSync(envFilePath(), 'utf8'); } catch {}
  const lines = content.length > 0 ? content.replace(/\r\n/gu, '\n').split('\n') : [];
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  let replaced = false;
  const next = lines.map((line) => {
    const match = /^(\s*(?:export\s+)?)DSH_WEB_TOKEN\s*=/u.exec(line);
    if (!match) return line;
    replaced = true;
    return `${match[1]}DSH_WEB_TOKEN=${token}`;
  });
  if (!replaced) next.push(`DSH_WEB_TOKEN=${token}`);
  writePrivateFile(envFilePath(), next.join('\n') + '\n');
}

function readLastRestart() {
  const data = readJsonFile(resultPath());
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return {
    ok: data.ok === true,
    via: typeof data.via === 'string' ? data.via : '',
    pid: Number.isInteger(data.pid) ? data.pid : null,
    attempts: Number.isInteger(data.attempts) ? data.attempts : null,
    reason: typeof data.reason === 'string' ? data.reason : '',
    at: typeof data.at === 'number' ? data.at : null,
  };
}

function writeLastRestart(value) {
  try {
    writePrivateFile(resultPath(), JSON.stringify({ ...value, at: Date.now() }) + '\n');
  } catch {}
}

function systemctlBinary() {
  for (const candidate of ['/usr/bin/systemctl', '/bin/systemctl', '/run/current-system/sw/bin/systemctl']) {
    try { if (fs.existsSync(candidate)) return candidate; } catch {}
  }
  const dirs = String(process.env.PATH || '').split(path.delimiter);
  for (const dir of dirs) {
    if (!dir) continue;
    const candidate = path.join(dir, 'systemctl');
    try { if (fs.existsSync(candidate)) return candidate; } catch {}
  }
  return 'systemctl';
}

function runCommand(binary, args, timeoutMs = 3000) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env, windowsHide: true });
    } catch (error) {
      resolve({ ok: false, code: -1, stdout: '', stderr: String(error && error.message || error) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      finish({ ok: false, code: -1, stdout, stderr: 'timeout' });
    }, timeoutMs);
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.once('error', (error) => finish({ ok: false, code: -1, stdout, stderr: String(error && error.message || error) }));
    child.once('exit', (code) => finish({ ok: code === 0, code, stdout, stderr }));
  });
}

/**
 * Parse the unit owning this process from /proc/self/cgroup.
 * Returns null when the process is not inside a systemd service.
 */
export function parseSystemdCgroup(cgroupText) {
  if (typeof cgroupText !== 'string' || cgroupText.length === 0) return null;
  const segments = [];
  for (const line of cgroupText.split(/\r?\n/u)) {
    const colon = line.lastIndexOf(':');
    if (colon === -1) continue;
    for (const part of line.slice(colon + 1).split('/')) {
      if (part) segments.push(part);
    }
  }
  let unit = '';
  for (let i = segments.length - 1; i >= 0; i--) {
    if (segments[i].endsWith('.service')) { unit = segments[i]; break; }
  }
  if (!unit) return null;
  const user = segments.includes('user.slice') || segments.some((part) => part.startsWith('user@'));
  return { unit, user };
}

/**
 * How to make systemd bring this unit back, given its Restart= policy.
 * - clean: terminate gracefully (SIGTERM) — restarted by on-success/always
 * - exit-failure: exit with a non-zero code — restarted by on-failure/always
 * - kill: terminate by an unclean signal — restarted by on-abnormal/on-abort/always
 * - systemctl: queue a restart job through systemctl (may need privileges)
 */
export function systemdRestartMode(policy) {
  switch (String(policy || '').trim()) {
    case 'always':
    case 'on-success':
      return 'clean';
    case 'on-failure':
      return 'exit-failure';
    case 'on-abnormal':
    case 'on-abort':
      return 'kill';
    default:
      return 'systemctl';
  }
}

/** Parse systemd duration text such as `5s`, `500ms`, `1min 30s` into milliseconds. */
export function parseRestartSec(value) {
  if (typeof value !== 'string' || value.trim() === '') return 0;
  let total = 0;
  const pattern = /(\d+(?:\.\d+)?)\s*(ms|us|s|sec|second|seconds|min|minute|minutes|h|hr|hour|hours)?/giu;
  let match;
  while ((match = pattern.exec(value)) !== null) {
    const amount = Number(match[1]);
    if (!Number.isFinite(amount)) continue;
    const unit = String(match[2] || 's').toLowerCase();
    if (unit === 'ms') total += amount;
    else if (unit === 'us') total += amount / 1000;
    else if (unit === 's' || unit.startsWith('sec')) total += amount * 1000;
    else if (unit === 'm' || unit.startsWith('min')) total += amount * 60000;
    else if (unit.startsWith('h')) total += amount * 3600000;
    else total += amount * 1000;
  }
  return Math.round(total);
}

async function detectSystemd() {
  if (process.platform !== 'linux') return null;
  try {
    if (!fs.existsSync('/run/systemd/system')) return null;
  } catch {
    return null;
  }
  let cgroup = '';
  try { cgroup = fs.readFileSync('/proc/self/cgroup', 'utf8'); } catch { return null; }
  const parsed = parseSystemdCgroup(cgroup);
  if (!parsed) return null;
  const binary = systemctlBinary();
  const prefix = parsed.user ? ['--user'] : [];
  const show = (property) => runCommand(binary, [...prefix, 'show', '-p', property, '--value', parsed.unit], 3000);
  const [restart, restartSec, success] = await Promise.all([
    show('Restart'),
    show('RestartUSec'),
    show('SuccessExitStatus'),
  ]);
  const policy = restart.ok ? restart.stdout.trim() : '';
  let mode = systemdRestartMode(policy);
  if (mode === 'exit-failure') {
    // A unit that lists exit code 1 as successful would not restart on exit(1).
    const codes = (success.ok ? success.stdout.trim() : '').split(/\s+/u).filter(Boolean);
    if (codes.includes('1')) mode = 'kill';
  }
  return {
    unit: parsed.unit,
    user: parsed.user,
    policy,
    mode,
    restartSecMs: restartSec.ok ? parseRestartSec(restartSec.stdout.trim()) : 0,
  };
}

function detectContainer() {
  if (process.env.KUBERNETES_SERVICE_HOST) return true;
  try {
    if (fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv')) return true;
  } catch {}
  try {
    const cgroup = fs.readFileSync('/proc/self/cgroup', 'utf8');
    if (/(?:docker|containerd|kubepods|libpod|lxc)/iu.test(cgroup)) return true;
  } catch {}
  return false;
}

function detectProcessManager() {
  if (process.env.PM2_HOME || process.env.pm_id) return 'pm2';
  if (process.env.SUPERVISOR_ENABLED || process.env.SUPERVISOR_PROCESS_NAME) return 'supervisord';
  return '';
}

/**
 * Choose the restart strategy. Exported for tests and for a deterministic
 * reading of the rules:
 *  - explicit config strategy wins, except that systemd strategies need a unit;
 *  - Electron/Desktop is reported as unsupported;
 *  - systemd wins over everything else when detected;
 *  - a container's PID 1 uses exit-1 so the container restart policy applies;
 *  - pm2/supervisord restart on any exit, so exit-0 is enough;
 *  - otherwise the detached helper is used.
 */
export function resolveStrategy(input) {
  const {
    strategy = 'auto',
    systemd = null,
    container = false,
    manager = '',
    electron = false,
    pid = process.pid,
  } = input && typeof input === 'object' ? input : {};
  if (electron) {
    return { kind: 'unsupported', strategy: 'none', supported: false, reason: 'desktop' };
  }
  if (strategy !== 'auto') {
    if (strategy === 'helper') return { kind: 'helper', strategy: 'helper', supported: true };
    if (strategy === 'exit-0' || strategy === 'exit-1') {
      return { kind: 'process-manager', strategy, supported: true };
    }
    if (strategy === 'systemd' || strategy === 'systemctl') {
      if (!systemd) {
        return { kind: 'unsupported', strategy: 'none', supported: false, reason: 'not-systemd' };
      }
      return {
        kind: 'systemd',
        strategy: strategy === 'systemctl' ? 'systemctl' : 'systemd',
        supported: true,
        unit: systemd.unit,
        scope: systemd.user ? 'user' : 'system',
        restartPolicy: systemd.policy || '',
        mode: strategy === 'systemctl' ? 'systemctl' : systemd.mode,
        restartSecMs: systemd.restartSecMs || 0,
      };
    }
    return { kind: 'unsupported', strategy: 'none', supported: false, reason: 'invalid-strategy' };
  }
  if (systemd) {
    return {
      kind: 'systemd',
      strategy: 'systemd',
      supported: true,
      unit: systemd.unit,
      scope: systemd.user ? 'user' : 'system',
      restartPolicy: systemd.policy || '',
      mode: systemd.mode,
      restartSecMs: systemd.restartSecMs || 0,
    };
  }
  if (container && pid === 1) {
    return { kind: 'container', strategy: 'exit-1', supported: true, detail: 'container-pid1' };
  }
  if (manager) return { kind: manager, strategy: 'exit-0', supported: true };
  return { kind: 'helper', strategy: 'helper', supported: true };
}

async function getSupervisor(options = {}) {
  const now = Date.now();
  if (!options.force && supervisorCache && now - supervisorCacheAt < config.systemdCacheMs) {
    return supervisorCache;
  }
  const electron = Boolean(process.versions.electron);
  let systemd = null;
  if (!electron && (config.strategy === 'auto' || config.strategy === 'systemd' || config.strategy === 'systemctl')) {
    systemd = await detectSystemd();
  }
  const supervisor = resolveStrategy({
    strategy: config.strategy,
    systemd,
    container: detectContainer(),
    manager: detectProcessManager(),
    electron,
    pid: process.pid,
  });
  supervisorCache = supervisor;
  supervisorCacheAt = Date.now();
  return supervisor;
}

async function runSystemctlRestart(info) {
  return new Promise((resolve) => {
    const args = [...(info.scope === 'user' ? ['--user'] : []), '--no-block', 'restart', info.unit];
    let child;
    try {
      child = spawn(systemctlBinary(), args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env, windowsHide: true });
    } catch (error) {
      resolve({ ok: false, message: String(error && error.message || error) });
      return;
    }
    let output = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      finish({ ok: false, message: 'systemctl restart timed out' });
    }, 5000);
    child.stdout?.on('data', (chunk) => { output += chunk; });
    child.stderr?.on('data', (chunk) => { output += chunk; });
    child.once('error', (error) => finish({ ok: false, message: String(error && error.message || error) }));
    child.once('exit', (code) => finish({ ok: code === 0, message: output.trim() }));
  });
}

function isDshDir(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return pkg && pkg.name === '@deepseek-ai/dsh';
  } catch {
    return false;
  }
}

function resolveInstallDir() {
  const candidates = [];
  if (process.env.DSH_INSTALL_DIR) candidates.push(process.env.DSH_INSTALL_DIR);
  const entry = process.argv[1];
  if (entry) {
    try {
      const real = fs.realpathSync(entry);
      let dir = path.dirname(real);
      for (let i = 0; i < 5; i++) {
        if (isDshDir(dir)) { candidates.push(dir); break; }
        dir = path.dirname(dir);
      }
      try {
        const req = createRequire(real);
        candidates.push(path.dirname(req.resolve('@deepseek-ai/dsh/package.json')));
      } catch {}
    } catch {}
  }
  for (const candidate of candidates) {
    if (candidate && isDshDir(candidate)) return candidate;
  }
  return null;
}

function resolveAuthLib() {
  const candidates = [];
  const installDir = resolveInstallDir();
  if (installDir) {
    try {
      const req = createRequire(path.join(installDir, 'lib', 'bin.js'));
      candidates.push(req.resolve(AUTH_PACKAGE));
    } catch {}
    candidates.push(path.join(installDir, 'node_modules', ...AUTH_PACKAGE.split('/'), 'lib', 'index.js'));
  }
  if (process.env.DSH_PROFILE_DIR) {
    try {
      const req = createRequire(path.join(process.env.DSH_PROFILE_DIR, 'package.json'));
      candidates.push(req.resolve(AUTH_PACKAGE));
    } catch {}
  }
  for (const candidate of candidates) {
    if (!candidate) continue;
    try { if (fs.existsSync(candidate)) return candidate; } catch {}
  }
  return null;
}

/** Pure, versioned source patch used by the fixed-token feature. */
export function patchAuthSource(source) {
  if (typeof source !== 'string') {
    return { changed: false, patched: false, source, code: 'invalid-source' };
  }
  if (source.includes(PATCH_MARKER_PREFIX)) {
    return { changed: false, patched: true, source };
  }
  if (!source.includes(PATCH_ANCHOR)) {
    return { changed: false, patched: false, source, code: 'anchor-missing' };
  }
  return { changed: true, patched: true, source: source.replace(PATCH_ANCHOR, PATCH_REPLACEMENT) };
}

function readPatchState() {
  const file = resolveAuthLib();
  if (!file) {
    return {
      ok: false,
      patched: false,
      canPatch: false,
      canRestore: false,
      code: 'auth-package-not-found',
      path: null,
      backupExists: false,
    };
  }
  let source;
  try {
    source = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return {
      ok: false,
      patched: false,
      canPatch: false,
      canRestore: false,
      code: 'read-failed',
      path: file,
      message: String(error && error.message || error),
      backupExists: false,
    };
  }
  const patched = source.includes(PATCH_MARKER_PREFIX);
  const backup = `${file}.dsh-server-control.bak`;
  let backupExists = false;
  try { backupExists = fs.existsSync(backup); } catch {}
  if (patched) {
    return { ok: true, patched: true, canPatch: true, canRestore: backupExists, code: '', path: file, backupExists };
  }
  const canPatch = source.includes(PATCH_ANCHOR);
  return {
    ok: canPatch,
    patched: false,
    canPatch,
    canRestore: false,
    code: canPatch ? '' : 'anchor-missing',
    path: file,
    backupExists,
  };
}

/** Apply the fixed-token patch. Called only on explicit user action. */
function ensureAuthPatch() {
  const file = resolveAuthLib();
  if (!file) {
    return {
      ok: false,
      patched: false,
      changed: false,
      code: 'auth-package-not-found',
      message: `Installed ${AUTH_PACKAGE} was not found.`,
    };
  }
  let source;
  try {
    source = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return {
      ok: false,
      patched: false,
      changed: false,
      code: 'read-failed',
      path: file,
      message: String(error && error.message || error),
    };
  }
  const patched = patchAuthSource(source);
  if (!patched.patched) {
    return {
      ok: false,
      patched: false,
      changed: false,
      path: file,
      code: patched.code || 'anchor-missing',
      message: 'The authentication plugin code does not match the expected structure (the DSH version may have changed).',
    };
  }
  if (!patched.changed) {
    return { ok: true, patched: true, changed: false, path: file };
  }
  const backup = `${file}.dsh-server-control.bak`;
  const temp = `${file}.dsh-server-control.tmp`;
  try {
    let backupCurrent = false;
    try {
      backupCurrent = fs.existsSync(backup) && fs.readFileSync(backup, 'utf8') === source;
    } catch {}
    if (!backupCurrent) fs.copyFileSync(file, backup);
    const mode = fs.statSync(file).mode & 0o777;
    fs.writeFileSync(temp, patched.source, { encoding: 'utf8', mode });
    try { fs.chmodSync(temp, mode); } catch {}
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch {}
    return {
      ok: false,
      patched: false,
      changed: false,
      path: file,
      code: 'write-failed',
      message: String(error && error.message || error),
    };
  }
  return { ok: true, patched: true, changed: true, path: file, backup };
}

/** Restore the pre-patch authentication plugin from its backup. */
function restoreAuthPatch() {
  const file = resolveAuthLib();
  if (!file) return { ok: false, code: 'auth-package-not-found', message: `Installed ${AUTH_PACKAGE} was not found.` };
  let source;
  try {
    source = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { ok: false, code: 'read-failed', message: String(error && error.message || error) };
  }
  if (!source.includes(PATCH_MARKER_PREFIX)) {
    return { ok: false, code: 'not-patched', message: 'The authentication plugin is not patched.' };
  }
  const backup = `${file}.dsh-server-control.bak`;
  let original;
  try {
    original = fs.readFileSync(backup, 'utf8');
  } catch {
    return { ok: false, code: 'no-backup', message: 'The backup of the original authentication plugin was not found.' };
  }
  if (original.includes(PATCH_MARKER_PREFIX)) {
    return { ok: false, code: 'invalid-backup', message: 'The backup already contains the patch and cannot be restored.' };
  }
  const temp = `${file}.dsh-server-control.tmp`;
  try {
    const mode = fs.statSync(file).mode & 0o777;
    fs.writeFileSync(temp, original, { encoding: 'utf8', mode });
    try { fs.chmodSync(temp, mode); } catch {}
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch {}
    return { ok: false, code: 'write-failed', message: String(error && error.message || error) };
  }
  return { ok: true, restored: true, path: file };
}

function readVersion() {
  const installDir = resolveInstallDir();
  if (!installDir) return '';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '';
  } catch {
    return '';
  }
}

function safeOrigin(webServer) {
  try { return webServer.getOrigin(); } catch { return ''; }
}

function safeOriginUrl(webServer) {
  try { return new URL(webServer.getOrigin()); } catch { return null; }
}

function advertisedUrl(ctx) {
  try {
    const webApp = ctx.get('webApp');
    return webApp && typeof webApp.getAdvertisedUrl === 'function' ? webApp.getAdvertisedUrl() : '';
  } catch {
    return '';
  }
}

async function currentStatus(ctx, webServer) {
  const supervisor = await getSupervisor();
  const patch = readPatchState();
  const markerToken = readMarkerToken();
  const enabled = markerToken.length > 0;
  const runningToken = readRunningToken();
  const active = enabled && runningToken !== null && runningToken === markerToken;
  const restartRequired = enabled ? !active : runningToken !== null;
  const storedToken = readStoredToken();
  let markerMtime = 0;
  try { markerMtime = fs.statSync(markerPath()).mtimeMs; } catch {}
  const processStartedAt = Date.now() - Math.round(process.uptime() * 1000);
  const runningRecordMissing = enabled && runningToken === null && markerMtime > 0 && markerMtime <= processStartedAt + 1000;
  return {
    version: readVersion(),
    origin: safeOrigin(webServer),
    advertisedUrl: advertisedUrl(ctx),
    pid: process.pid,
    port: Number(webServer.port) || null,
    token: enabled ? markerToken : storedToken,
    fixedToken: {
      enabled,
      active,
      restartRequired,
      token: enabled ? markerToken : storedToken,
      storedToken,
      tokenFile: envFilePath(),
      markerFile: markerPath(),
      runningFile: runningPath(),
      runningRecordMissing,
    },
    patch,
    supervisor,
    lastRestart: readLastRestart(),
    pollTimeoutMs: config.pollTimeoutMs,
    logPath: logPath(),
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw new Error('Body too large.');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Body must be a JSON object.');
  }
  return value;
}

function originAllowed(req, ctx, webServer) {
  const originHeader = req.headers.origin;
  if (!originHeader) return true;
  const allowed = new Set();
  const add = (value) => {
    try { if (value) allowed.add(new URL(value).origin); } catch {}
  };
  add(safeOrigin(webServer));
  add(advertisedUrl(ctx));
  const host = req.headers.host;
  if (typeof host === 'string' && host) {
    add(`http://${host}`);
    add(`https://${host}`);
  }
  return allowed.has(originHeader);
}

function guard(req, res, ctx, webServer, peer) {
  if (peer === undefined) {
    sendJson(res, 401, { ok: false, code: 'unauthorized', message: 'Authentication required.' });
    return false;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'method-not-allowed', message: 'Method not allowed.' });
    return false;
  }
  if (!originAllowed(req, ctx, webServer)) {
    sendJson(res, 403, { ok: false, code: 'origin-not-allowed', message: 'Request origin is not allowed.' });
    return false;
  }
  return true;
}

export function stripBrackets(host) {
  if (typeof host !== 'string') return host;
  return host.replace(/^\[/u, '').replace(/\]$/u, '');
}

/** Classify an entry script: run it with Node, or execute the wrapper directly. */
export function classifyEntry(entry) {
  if (typeof entry !== 'string' || entry.length === 0) return 'exec';
  if (/\.(?:[cm]?js|ts)$/iu.test(entry)) return 'node';
  try {
    const fd = fs.openSync(entry, 'r');
    try {
      const buffer = Buffer.alloc(128);
      const read = fs.readSync(fd, buffer, 0, 128, 0);
      const first = buffer.subarray(0, read).toString('utf8').split(/\r?\n/u)[0] || '';
      if (first.startsWith('#!') && /node/u.test(first)) return 'node';
    } finally {
      fs.closeSync(fd);
    }
  } catch {}
  return 'exec';
}

/**
 * Build the helper payload for relaunching this DSH process.
 * `--port 0` is rewritten to the current listening port so the page can reconnect.
 */
export function buildRestartPayload(webServer, options = {}) {
  const argv = Array.isArray(options.argv) ? options.argv : process.argv;
  const execArgv = Array.isArray(options.execArgv) ? options.execArgv : process.execArgv;
  const execPath = typeof options.execPath === 'string' ? options.execPath : process.execPath;
  const cwd = typeof options.cwd === 'string' ? options.cwd : process.cwd();
  const entry = argv[1];
  if (!entry) throw new Error('Cannot determine the dsh entry script.');
  const origin = safeOriginUrl(webServer);
  let currentPort = origin ? (Number(origin.port) || Number(webServer.port) || 0) : (Number(webServer.port) || 0);
  let host = origin ? stripBrackets(origin.hostname) : '';
  const rawArgs = argv.slice(2);
  if (!host) {
    const index = rawArgs.indexOf('--host');
    if (index !== -1 && rawArgs[index + 1]) host = stripBrackets(rawArgs[index + 1]);
  }
  if (!currentPort) {
    const index = rawArgs.indexOf('--port');
    if (index !== -1) currentPort = Number(rawArgs[index + 1]) || 0;
  }
  const args = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === '--port' && rawArgs[i + 1] === '0' && currentPort > 0) {
      args.push('--port', String(currentPort));
      i += 1;
      continue;
    }
    if (arg === '--port=0' && currentPort > 0) {
      args.push(`--port=${currentPort}`);
      continue;
    }
    args.push(arg);
  }
  if (!args.includes('--no-open')) args.push('--no-open');
  const kind = classifyEntry(entry);
  return {
    command: kind === 'node' ? execPath : entry,
    argv: kind === 'node' ? [...execArgv, entry, ...args] : [...args],
    cwd,
    host: host || '127.0.0.1',
    port: currentPort || 3080,
    waitMs: config.waitMs,
    startupMs: config.startupMs,
    logPath: logPath(),
    ackPath: ackPath(),
    resultPath: resultPath(),
  };
}

function spawnRestartHelper(payload) {
  const helper = fileURLToPath(new URL('./lib/restart-helper.mjs', import.meta.url));
  const env = { ...process.env, DSH_SERVER_CONTROL_RESTART: JSON.stringify(payload) };
  const child = spawn(process.execPath, [helper], {
    detached: true,
    stdio: 'ignore',
    cwd: payload.cwd,
    env,
    windowsHide: true,
    shell: false,
  });
  child.once('error', (error) => {
    console.error('[dsh-server-control] restart helper failed to start:', error);
  });
  child.unref();
}

async function waitForAck(file, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const data = readJsonFile(file);
    if (data && typeof data.phase === 'string') return data;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return null;
}

async function handleRestart(res, webServer) {
  if (restarting) {
    sendJson(res, 409, { ok: false, code: 'already-restarting', message: 'Restart is already in progress.' });
    return;
  }
  restarting = true;
  try {
    const supervisor = await getSupervisor({ force: true });
    if (!supervisor.supported || supervisor.strategy === 'none') {
      restarting = false;
      sendJson(res, 501, {
        ok: false,
        code: 'unsupported-environment',
        detail: supervisor.reason || '',
        message: 'Restarting from the page is not supported in this environment.',
      });
      return;
    }

    if (supervisor.kind === 'systemd') {
      if (supervisor.strategy === 'systemctl' || supervisor.mode === 'systemctl') {
        const result = await runSystemctlRestart(supervisor);
        if (!result.ok) {
          restarting = false;
          sendJson(res, 500, {
            ok: false,
            code: 'systemd-restart-failed',
            message: result.message || 'systemctl restart failed.',
          });
          return;
        }
        writeLastRestart({ ok: true, via: 'systemctl', reason: 'requested' });
        sendJson(res, 200, { ok: true, value: { restarting: true, via: 'systemd', strategy: 'systemctl', unit: supervisor.unit, scope: supervisor.scope, mode: 'systemctl' } });
        setTimeout(() => { try { process.exit(0); } catch {} }, 350);
        return;
      }
      writeLastRestart({ ok: true, via: 'systemd', reason: 'requested' });
      sendJson(res, 200, {
        ok: true,
        value: {
          restarting: true,
          via: 'systemd',
          strategy: 'systemd',
          unit: supervisor.unit,
          scope: supervisor.scope,
          policy: supervisor.restartPolicy,
          mode: supervisor.mode,
          restartSecMs: supervisor.restartSecMs,
        },
      });
      // Let the response flush, then end this process in the way the unit's
      // Restart= policy treats as a reason to bring the service back.
      setTimeout(() => {
        try {
          if (supervisor.mode === 'clean') process.kill(process.pid, 'SIGTERM');
          else if (supervisor.mode === 'exit-failure') process.exit(1);
          else process.kill(process.pid, 'SIGKILL');
        } catch {
          try { process.exit(1); } catch {}
        }
      }, 350);
      return;
    }

    if (supervisor.strategy === 'exit-0' || supervisor.strategy === 'exit-1') {
      writeLastRestart({ ok: true, via: supervisor.kind, reason: 'requested' });
      sendJson(res, 200, {
        ok: true,
        value: {
          restarting: true,
          via: supervisor.kind,
          strategy: supervisor.strategy,
        },
      });
      setTimeout(() => {
        try { process.exit(supervisor.strategy === 'exit-0' ? 0 : 1); } catch {}
      }, 350);
      return;
    }

    // Detached helper strategy.
    let payload;
    try {
      payload = buildRestartPayload(webServer);
    } catch (error) {
      restarting = false;
      sendJson(res, 500, { ok: false, code: 'restart-failed', message: String(error && error.message || error) });
      return;
    }
    try { fs.rmSync(payload.ackPath, { force: true }); } catch {}
    try { fs.rmSync(payload.resultPath, { force: true }); } catch {}
    try {
      spawnRestartHelper(payload);
    } catch (error) {
      restarting = false;
      sendJson(res, 500, { ok: false, code: 'restart-helper-failed', message: String(error && error.message || error) });
      return;
    }
    const ack = await waitForAck(payload.ackPath, config.ackTimeoutMs);
    if (!ack || ack.phase !== 'ready') {
      restarting = false;
      sendJson(res, 500, {
        ok: false,
        code: 'restart-helper-failed',
        message: ack && typeof ack.reason === 'string' ? ack.reason : 'The restart helper did not acknowledge.',
      });
      return;
    }
    sendJson(res, 200, { ok: true, value: { restarting: true, via: 'helper', strategy: 'helper', pid: process.pid } });
    // Let the response flush; the helper now waits for the port to be released.
    setTimeout(() => { try { process.exit(0); } catch {} }, 200);
  } catch (error) {
    restarting = false;
    sendJson(res, 500, { ok: false, code: 'restart-failed', message: String(error && error.message || error) });
  }
}

export function apply(ctx, rawConfig) {
  config = normalizeConfig(rawConfig);
  supervisorCache = null;
  supervisorCacheAt = 0;
  const webServer = ctx.webServer;

  const statusRoute = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/status`,
    handler: async (req, res, peer) => {
      if (!guard(req, res, ctx, webServer, peer)) return;
      try {
        sendJson(res, 200, { ok: true, value: await currentStatus(ctx, webServer) });
      } catch (error) {
        sendJson(res, 500, { ok: false, code: 'status-failed', message: String(error && error.message || error) });
      }
    },
  };

  const tokenRoute = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/token`,
    handler: async (req, res, peer) => {
      if (!guard(req, res, ctx, webServer, peer)) return;
      let body;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        sendJson(res, 400, { ok: false, code: 'bad-request', message: String(error && error.message || error) });
        return;
      }
      const enabled = body.enabled === true;
      let token = typeof body.token === 'string' ? body.token.trim() : '';
      try {
        if (token && !TOKEN_PATTERN.test(token)) {
          sendJson(res, 400, { ok: false, code: 'invalid-token', message: 'The token must be 43 characters: letters, digits, - or _.' });
          return;
        }
        if (enabled) {
          if (!token) token = readStoredToken() || generateToken();
          if (!TOKEN_PATTERN.test(token)) {
            sendJson(res, 400, { ok: false, code: 'invalid-token', message: 'The token must be 43 characters: letters, digits, - or _.' });
            return;
          }
          const ensured = ensureAuthPatch();
          if (!ensured.ok) {
            sendJson(res, 500, {
              ok: false,
              code: 'patch-failed',
              detail: ensured.code || '',
              message: ensured.message || ensured.code,
            });
            return;
          }
        }
        if (token) writeStoredToken(token);
        if (enabled) writePrivateFile(markerPath(), `${token}\n`);
        else fs.rmSync(markerPath(), { force: true });
      } catch (error) {
        sendJson(res, 500, { ok: false, code: 'write-failed', message: String(error && error.message || error) });
        return;
      }
      try {
        sendJson(res, 200, { ok: true, value: await currentStatus(ctx, webServer) });
      } catch (error) {
        sendJson(res, 500, { ok: false, code: 'status-failed', message: String(error && error.message || error) });
      }
    },
  };

  const patchRoute = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/patch`,
    handler: async (req, res, peer) => {
      if (!guard(req, res, ctx, webServer, peer)) return;
      let body;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        sendJson(res, 400, { ok: false, code: 'bad-request', message: String(error && error.message || error) });
        return;
      }
      if (body.action === 'repair') {
        const result = ensureAuthPatch();
        if (!result.ok) {
          sendJson(res, 500, { ok: false, code: 'patch-failed', detail: result.code || '', message: result.message || result.code });
          return;
        }
        try {
          sendJson(res, 200, { ok: true, value: await currentStatus(ctx, webServer) });
        } catch (error) {
          sendJson(res, 500, { ok: false, code: 'status-failed', message: String(error && error.message || error) });
        }
        return;
      }
      if (body.action === 'restore') {
        const result = restoreAuthPatch();
        if (!result.ok) {
          sendJson(res, 409, { ok: false, code: result.code || 'patch-restore-failed', message: result.message || result.code || 'Restore failed.' });
          return;
        }
        try {
          sendJson(res, 200, { ok: true, value: await currentStatus(ctx, webServer) });
        } catch (error) {
          sendJson(res, 500, { ok: false, code: 'status-failed', message: String(error && error.message || error) });
        }
        return;
      }
      sendJson(res, 400, { ok: false, code: 'bad-request', message: 'Unknown patch action.' });
    },
  };

  const restartRoute = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/restart`,
    handler: async (req, res, peer) => {
      if (!guard(req, res, ctx, webServer, peer)) return;
      await handleRestart(res, webServer);
    },
  };

  ctx.effect(() => webServer.register(statusRoute), 'dsh-server-control: status route');
  ctx.effect(() => webServer.register(tokenRoute), 'dsh-server-control: token route');
  ctx.effect(() => webServer.register(patchRoute), 'dsh-server-control: patch route');
  ctx.effect(() => webServer.register(restartRoute), 'dsh-server-control: restart route');
}
