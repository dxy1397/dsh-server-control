import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseSystemdCgroup,
  systemdRestartMode,
  parseRestartSec,
  resolveStrategy,
  classifyEntry,
  stripBrackets,
  buildRestartPayload,
  patchAuthSource,
} from '../index.js';

test('parseSystemdCgroup recognizes system and user units', () => {
  assert.deepEqual(parseSystemdCgroup('0::/system.slice/dsh-web.service'), { unit: 'dsh-web.service', user: false });
  assert.deepEqual(
    parseSystemdCgroup('0::/user.slice/user-1000.slice/user@1000.service/app.slice/dsh-web.service'),
    { unit: 'dsh-web.service', user: true },
  );
  assert.deepEqual(parseSystemdCgroup('12:memory:/system.slice/foo.service'), { unit: 'foo.service', user: false });
  assert.equal(parseSystemdCgroup('0::/init.scope'), null);
  assert.equal(parseSystemdCgroup('0::/system.slice/foo.scope'), null);
  assert.equal(parseSystemdCgroup(''), null);
  assert.equal(parseSystemdCgroup(undefined), null);
});

test('systemdRestartMode maps Restart= policies to exit behavior', () => {
  assert.equal(systemdRestartMode('on-failure'), 'exit-failure');
  assert.equal(systemdRestartMode('always'), 'clean');
  assert.equal(systemdRestartMode('on-success'), 'clean');
  assert.equal(systemdRestartMode('on-abnormal'), 'kill');
  assert.equal(systemdRestartMode('on-abort'), 'kill');
  assert.equal(systemdRestartMode('no'), 'systemctl');
  assert.equal(systemdRestartMode('on-watchdog'), 'systemctl');
  assert.equal(systemdRestartMode(''), 'systemctl');
  assert.equal(systemdRestartMode(undefined), 'systemctl');
});

test('parseRestartSec parses systemd duration text', () => {
  assert.equal(parseRestartSec('5s'), 5000);
  assert.equal(parseRestartSec('500ms'), 500);
  assert.equal(parseRestartSec('1min 30s'), 90000);
  assert.equal(parseRestartSec('2'), 2000);
  assert.equal(parseRestartSec('1h'), 3600000);
  assert.equal(parseRestartSec(''), 0);
  assert.equal(parseRestartSec('garbage'), 0);
});

test('resolveStrategy selects the restart strategy', () => {
  const systemd = { unit: 'dsh-web.service', user: false, policy: 'on-failure', mode: 'exit-failure', restartSecMs: 5000 };
  assert.deepEqual(resolveStrategy({ systemd }), {
    kind: 'systemd', strategy: 'systemd', supported: true,
    unit: 'dsh-web.service', scope: 'system', restartPolicy: 'on-failure', mode: 'exit-failure', restartSecMs: 5000,
  });
  assert.deepEqual(resolveStrategy({ container: true, pid: 1 }), { kind: 'container', strategy: 'exit-1', supported: true, detail: 'container-pid1' });
  assert.equal(resolveStrategy({ container: true, pid: 2 }).kind, 'helper');
  assert.deepEqual(resolveStrategy({ manager: 'pm2' }), { kind: 'pm2', strategy: 'exit-0', supported: true });
  assert.deepEqual(resolveStrategy({ electron: true }), { kind: 'unsupported', strategy: 'none', supported: false, reason: 'desktop' });
  assert.equal(resolveStrategy({ strategy: 'helper', systemd }).kind, 'helper');
  assert.deepEqual(resolveStrategy({ strategy: 'exit-0' }), { kind: 'process-manager', strategy: 'exit-0', supported: true });
  assert.deepEqual(resolveStrategy({ strategy: 'exit-1' }), { kind: 'process-manager', strategy: 'exit-1', supported: true });
  assert.equal(resolveStrategy({ strategy: 'systemd' }).supported, false);
  assert.equal(resolveStrategy({ strategy: 'systemd' }).reason, 'not-systemd');
  assert.equal(resolveStrategy({ strategy: 'systemctl', systemd }).strategy, 'systemctl');
  assert.equal(resolveStrategy({ strategy: 'systemctl', systemd }).mode, 'systemctl');
  assert.equal(resolveStrategy({ strategy: 'bogus' }).reason, 'invalid-strategy');
});

test('classifyEntry detects node scripts and wrappers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsc-classify-'));
  try {
    const js = path.join(dir, 'entry.js');
    const mjs = path.join(dir, 'entry.mjs');
    const shell = path.join(dir, 'wrapper.sh');
    const nodeNoExt = path.join(dir, 'node-script');
    fs.writeFileSync(js, 'console.log(1)\n');
    fs.writeFileSync(mjs, 'console.log(1)\n');
    fs.writeFileSync(shell, '#!/bin/sh\nexec dsh "$@"\n');
    fs.writeFileSync(nodeNoExt, '#!/usr/bin/env node\nconsole.log(1)\n');
    assert.equal(classifyEntry(js), 'node');
    assert.equal(classifyEntry(mjs), 'node');
    assert.equal(classifyEntry(shell), 'exec');
    assert.equal(classifyEntry(nodeNoExt), 'node');
    assert.equal(classifyEntry(path.join(dir, 'missing')), 'exec');
    assert.equal(classifyEntry(''), 'exec');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stripBrackets removes IPv6 brackets', () => {
  assert.equal(stripBrackets('[::1]'), '::1');
  assert.equal(stripBrackets('127.0.0.1'), '127.0.0.1');
  assert.equal(stripBrackets(undefined), undefined);
});

test('buildRestartPayload preserves execArgv and rewrites --port 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsc-payload-'));
  try {
    const entry = path.join(dir, 'bin.js');
    fs.writeFileSync(entry, 'console.log(1)\n');
    const webServer = { port: 3080, getOrigin: () => 'http://127.0.0.1:3080' };
    const payload = buildRestartPayload(webServer, {
      argv: ['node', entry, 'web', '--host', '127.0.0.1', '--port', '0', '--public-url', 'https://example.test/'],
      execArgv: ['--import', 'tsx'],
      execPath: '/usr/bin/node',
      cwd: dir,
    });
    assert.equal(payload.command, '/usr/bin/node');
    assert.deepEqual(payload.argv, [
      '--import', 'tsx', entry, 'web', '--host', '127.0.0.1', '--port', '3080',
      '--public-url', 'https://example.test/', '--no-open',
    ]);
    assert.equal(payload.host, '127.0.0.1');
    assert.equal(payload.port, 3080);
    assert.equal(payload.cwd, dir);
    assert.ok(payload.ackPath && payload.resultPath && payload.logPath);

    const ipv6 = buildRestartPayload(
      { port: 3080, getOrigin: () => 'http://[::1]:3080' },
      { argv: ['node', entry, 'web'], execArgv: [], execPath: '/usr/bin/node', cwd: dir },
    );
    assert.equal(ipv6.host, '::1');
    assert.equal(ipv6.port, 3080);
    assert.deepEqual(ipv6.argv, [entry, 'web', '--no-open']);

    const wrapper = path.join(dir, 'dsh-wrapper');
    fs.writeFileSync(wrapper, '#!/bin/sh\nexec node "$@"\n');
    const viaWrapper = buildRestartPayload(
      { port: 3080, getOrigin: () => 'http://127.0.0.1:3080' },
      { argv: ['node', wrapper, 'web', '--port', '3081'], execArgv: [], execPath: '/usr/bin/node', cwd: dir },
    );
    assert.equal(viaWrapper.command, wrapper);
    assert.deepEqual(viaWrapper.argv, ['web', '--port', '3081', '--no-open']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchAuthSource is idempotent and versioned', () => {
  const anchor = '\tconst created = encodeBase64Url(randomBytes(SECRET_BYTES));\n';
  const source = `function processLaunchToken(owner) {\n\tconst existing = PROCESS_LAUNCH_TOKENS.get(owner);\n\tif (existing !== void 0) return existing;\n${anchor}\tPROCESS_LAUNCH_TOKENS.set(owner, created);\n\treturn created;\n}\n`;
  const once = patchAuthSource(source);
  assert.equal(once.changed, true);
  assert.equal(once.patched, true);
  assert.ok(once.source.includes('DSH_SERVER_CONTROL_FIXED_TOKEN v1'));
  assert.equal(patchAuthSource(once.source).changed, false);
  assert.equal(patchAuthSource('function unrelated() {}\n').code, 'anchor-missing');
  assert.equal(patchAuthSource(123).code, 'invalid-source');
});
