import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { apply } from '../index.js';

const TOKEN = 'ROEQ8HDtjuzwkC23vIxrW1ziuf0QHrAhZVFYQPDh5H8';
const FRESH = 'A'.repeat(43);
const AUTH_FIXTURE = `function processLaunchToken(owner) {\n\tconst existing = PROCESS_LAUNCH_TOKENS.get(owner);\n\tif (existing !== void 0) return existing;\n\tconst created = encodeBase64Url(randomBytes(SECRET_BYTES));\n\tPROCESS_LAUNCH_TOKENS.set(owner, created);\n\treturn created;\n}\n`;

test('host routes: status, token and patch flows', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsc-routes-'));
  process.env.DSH_HOME = path.join(tmp, 'home');
  process.env.DSH_INSTALL_DIR = path.join(tmp, 'install');
  delete process.env.DSH_PROFILE_DIR;

  const authDir = path.join(process.env.DSH_INSTALL_DIR, 'node_modules/@deepseek-ai/dsh-host-authentication-token');
  fs.mkdirSync(path.join(authDir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(process.env.DSH_INSTALL_DIR, 'lib'), { recursive: true });
  fs.mkdirSync(process.env.DSH_HOME, { recursive: true });
  fs.writeFileSync(path.join(process.env.DSH_INSTALL_DIR, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh', version: '0.3.0-rc.2', type: 'module', exports: { './package.json': './package.json' },
  }));
  fs.writeFileSync(path.join(process.env.DSH_INSTALL_DIR, 'lib/bin.js'), 'export {}\n');
  fs.writeFileSync(path.join(authDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-host-authentication-token', version: '0.3.0-rc.2', type: 'module', main: 'lib/index.js',
    exports: { '.': './lib/index.js', './package.json': './package.json' },
  }));
  const authFile = path.join(authDir, 'lib/index.js');
  const backupFile = `${authFile}.dsh-server-control.bak`;
  fs.writeFileSync(authFile, AUTH_FIXTURE);
  const envFile = path.join(process.env.DSH_HOME, 'web-token.env');
  fs.writeFileSync(envFile, `export DSH_WEB_TOKEN=${TOKEN}\n# keep me\nexport OTHER=1\n`, { mode: 0o600 });
  const markerFile = path.join(process.env.DSH_HOME, 'server-control.fixed-token');
  const runningFile = path.join(process.env.DSH_HOME, 'server-control.running.json');

  const routes = new Map();
  const ctx = {
    webServer: {
      port: 3080,
      getOrigin: () => 'http://127.0.0.1:3080',
      register(route) { routes.set(route.path, route); return () => {}; },
    },
    effect(fn) { return fn(); },
    get(name) {
      return name === 'webApp' ? { getAdvertisedUrl: () => 'https://vm-jp-01.example.ts.net/' } : undefined;
    },
    logger: { info() {}, warn() {} },
  };
  apply(ctx, { strategy: 'helper' });
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const PEER = { id: 'test-peer' };
  async function call(routePath, { method = 'POST', headers = {}, body, peer = PEER } = {}) {
    const route = routes.get(routePath);
    assert.ok(route, `missing route ${routePath}`);
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method;
    req.headers = { origin: 'http://127.0.0.1:3080', ...headers };
    const res = {
      code: 0,
      body: '',
      writeHead(code) { this.code = code; },
      end(data) { this.body = String(data || ''); },
    };
    await route.handler(req, res, peer);
    return { code: res.code, json: res.body ? JSON.parse(res.body) : null };
  }

  await t.test('authentication, method and origin guards', async () => {
    const route = routes.get('/api/dsh-server-control/status');
    const req = Readable.from([]);
    req.method = 'POST';
    req.headers = { origin: 'http://127.0.0.1:3080' };
    const res = { code: 0, body: '', writeHead(code) { this.code = code; }, end(data) { this.body = String(data || ''); } };
    await route.handler(req, res);
    assert.equal(res.code, 401);

    const get = await call('/api/dsh-server-control/status', { method: 'GET' });
    assert.equal(get.code, 405);
    const evil = await call('/api/dsh-server-control/status', { headers: { origin: 'https://evil.example' } });
    assert.equal(evil.code, 403);
  });

  await t.test('status reports the helper strategy and stored token', async () => {
    const { code, json } = await call('/api/dsh-server-control/status');
    assert.equal(code, 200);
    assert.equal(json.ok, true);
    const value = json.value;
    assert.equal(value.version, '0.3.0-rc.2');
    assert.equal(value.advertisedUrl, 'https://vm-jp-01.example.ts.net/');
    assert.equal(value.supervisor.kind, 'helper');
    assert.equal(value.supervisor.supported, true);
    assert.equal(value.fixedToken.enabled, false);
    assert.equal(value.fixedToken.token, TOKEN);
    assert.equal(value.patch.patched, false);
    assert.equal(value.patch.canPatch, true);
    assert.equal(value.patch.ok, true);
    assert.equal(value.pollTimeoutMs, 90000);
    assert.equal(fs.existsSync(authFile + '.dsh-server-control.tmp'), false);
    assert.equal(fs.readFileSync(authFile, 'utf8'), AUTH_FIXTURE, 'status must not patch the auth plugin');
  });

  await t.test('invalid token is rejected', async () => {
    const { code, json } = await call('/api/dsh-server-control/token', { body: { enabled: true, token: 'short' } });
    assert.equal(code, 400);
    assert.equal(json.code, 'invalid-token');
    assert.equal(fs.existsSync(markerFile), false);
  });

  await t.test('enabling the pinned token patches the plugin and stores the token', async () => {
    const { code, json } = await call('/api/dsh-server-control/token', { body: { enabled: true, token: '' } });
    assert.equal(code, 200);
    assert.equal(json.value.fixedToken.enabled, true);
    assert.equal(json.value.fixedToken.active, false);
    assert.equal(json.value.fixedToken.restartRequired, true);
    assert.equal(json.value.fixedToken.token, TOKEN);
    assert.equal(fs.readFileSync(markerFile, 'utf8').trim(), TOKEN);
    assert.equal(fs.readFileSync(authFile, 'utf8').includes('DSH_SERVER_CONTROL_FIXED_TOKEN v1'), true);
    assert.equal(fs.existsSync(backupFile), true);
    assert.equal(fs.readFileSync(backupFile, 'utf8'), AUTH_FIXTURE);
    const envText = fs.readFileSync(envFile, 'utf8');
    assert.ok(envText.includes('# keep me'));
    assert.ok(envText.includes('export OTHER=1'));
    assert.ok(envText.includes(`export DSH_WEB_TOKEN=${TOKEN}`));
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(markerFile).mode & 0o777, 0o600);
      assert.equal(fs.statSync(envFile).mode & 0o777, 0o600);
    }
    const status = await call('/api/dsh-server-control/status');
    assert.equal(status.json.value.patch.patched, true);
    assert.equal(status.json.value.patch.canRestore, true);
  });

  await t.test('running record marks the token active; rotation requires a restart', async () => {
    fs.writeFileSync(runningFile, JSON.stringify({ pid: process.pid, token: TOKEN }));
    let status = await call('/api/dsh-server-control/status');
    assert.equal(status.json.value.fixedToken.active, true);
    assert.equal(status.json.value.fixedToken.restartRequired, false);

    const rotated = await call('/api/dsh-server-control/token', { body: { enabled: true, token: FRESH } });
    assert.equal(rotated.code, 200);
    assert.equal(rotated.json.value.fixedToken.active, false);
    assert.equal(rotated.json.value.fixedToken.restartRequired, true);
    assert.equal(fs.readFileSync(markerFile, 'utf8').trim(), FRESH);

    status = await call('/api/dsh-server-control/status');
    assert.equal(status.json.value.fixedToken.token, FRESH);
  });

  await t.test('disabling removes the marker but keeps the token value', async () => {
    const { code, json } = await call('/api/dsh-server-control/token', { body: { enabled: false } });
    assert.equal(code, 200);
    assert.equal(json.value.fixedToken.enabled, false);
    assert.equal(json.value.fixedToken.restartRequired, true, 'the running process still uses the pinned token');
    assert.equal(fs.existsSync(markerFile), false);
    assert.ok(fs.readFileSync(envFile, 'utf8').includes(FRESH));

    fs.rmSync(runningFile, { force: true });
    const status = await call('/api/dsh-server-control/status');
    assert.equal(status.json.value.fixedToken.restartRequired, false);
  });

  await t.test('restoring the original authentication plugin works and is idempotent-safe', async () => {
    const restored = await call('/api/dsh-server-control/patch', { body: { action: 'restore' } });
    assert.equal(restored.code, 200);
    assert.equal(restored.json.value.patch.patched, false);
    assert.equal(fs.readFileSync(authFile, 'utf8'), AUTH_FIXTURE);

    const again = await call('/api/dsh-server-control/patch', { body: { action: 'restore' } });
    assert.equal(again.code, 409);
    assert.equal(again.json.code, 'not-patched');

    const unknown = await call('/api/dsh-server-control/patch', { body: { action: 'bogus' } });
    assert.equal(unknown.code, 400);

    const repaired = await call('/api/dsh-server-control/patch', { body: { action: 'repair' } });
    assert.equal(repaired.code, 200);
    assert.equal(repaired.json.value.patch.patched, true);
    assert.equal(fs.readFileSync(authFile, 'utf8').includes('DSH_SERVER_CONTROL_FIXED_TOKEN v1'), true);
  });

  await t.test('missing auth package reports a stable code', async () => {
    process.env.DSH_INSTALL_DIR = path.join(tmp, 'empty');
    delete process.env.DSH_PROFILE_DIR;
    const status = await call('/api/dsh-server-control/status');
    assert.equal(status.code, 200);
    assert.equal(status.json.value.patch.ok, false);
    assert.equal(status.json.value.patch.code, 'auth-package-not-found');
    const enable = await call('/api/dsh-server-control/token', { body: { enabled: true, token: FRESH } });
    assert.equal(enable.code, 500);
    assert.equal(enable.json.code, 'patch-failed');
    assert.equal(enable.json.detail, 'auth-package-not-found');
    process.env.DSH_INSTALL_DIR = path.join(tmp, 'install');
  });
});
