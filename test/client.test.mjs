import test from 'node:test';
import assert from 'node:assert/strict';

test('client module registers locale, settings section and icon', async () => {
  let captured = null;
  globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition; } } };
  await import('../client.js');
  assert.ok(captured, 'client module registers itself');
  assert.equal(captured.id, 'dsh-server-control');
  assert.equal(typeof captured.factory, 'function');

  const ReactStub = {
    Fragment: Symbol('Fragment'),
    createElement: () => null,
    useCallback: (fn) => fn,
    useEffect: () => {},
    useId: () => 'id',
    useRef: (value) => ({ current: value }),
    useState: (value) => [value, () => {}],
  };
  const moduleExports = captured.factory((name) => (name === 'react' ? ReactStub : {}));
  assert.deepEqual(moduleExports.inject, ['slots', 'locale']);
  assert.equal(typeof moduleExports.apply, 'function');

  let dictionaries = null;
  const registrations = [];
  const ctx = {
    effect(fn) { return fn(); },
    locale: {
      register(namespace, value) { dictionaries = value; return () => {}; },
      bind() { return (key) => key; },
    },
    slots: {
      inject(name, callback) { callback(); },
      register(options, component) { registrations.push({ options, component }); return () => {}; },
    },
  };
  moduleExports.apply(ctx);

  assert.ok(dictionaries, 'locale dictionaries registered');
  const zhKeys = Object.keys(dictionaries.zh).sort();
  const enKeys = Object.keys(dictionaries.en).sort();
  assert.deepEqual(zhKeys, enKeys, 'zh and en dictionaries have identical keys');
  assert.ok(zhKeys.length > 60, 'dictionary covers the UI copy');

  const section = registrations.find((entry) => entry.options.name === 'settings.section');
  assert.ok(section, 'settings.section registered');
  assert.equal(section.options.id, 'dsh-server-control');
  assert.equal(section.options.order, 45);
  assert.equal(typeof section.options.label, 'function');
  assert.equal(section.options.label(), 'nav');
  const injected = section.options.inject();
  assert.equal(typeof injected.t, 'function');
  assert.equal(typeof section.component, 'function');

  const icon = registrations.find((entry) => entry.options.name === 'settings.section.icon');
  assert.ok(icon, 'settings.section.icon registered');
  assert.equal(icon.options.id, section.options.id);
});
