const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve('miniprogram-build');
for (const page of ['home', 'family', 'privacy', 'import']) {
  test('compiled cold start registers page: ' + page, () => {
    const cache = new Map();
    let definition;
    function load(file) {
      file = path.resolve(file);
      if (!file.startsWith(root + path.sep)) throw Error('Unexpected dependency: ' + file);
      if (cache.has(file)) return cache.get(file).exports;
      const module = { exports: {} };
      cache.set(file, module);
      vm.runInNewContext(
        fs.readFileSync(file, 'utf8'),
        {
          module,
          exports: module.exports,
          require(name) {
            assert.ok(name.startsWith('.'), 'compiler helpers must be bundled inline');
            return load(path.resolve(path.dirname(file), name + '.js'));
          },
          Page(value) {
            definition = value;
          },
          wx: {
            getStorageSync() {
              return '';
            },
            getSystemInfoSync() {
              return { language: 'zh' };
            },
          },
          console,
          setTimeout,
          clearTimeout,
          setInterval,
          clearInterval,
        },
        { filename: file },
      );
      return module.exports;
    }
    load(path.join(root, 'pages', page, 'index.js'));
    assert.ok(definition && definition.data);
    assert.ok(definition.data.L);
    if (page === 'home') {
      definition.setData = (patch) => Object.assign(definition.data, patch);
      definition.render({
        plans: [],
        records: [],
        reminder: null,
        timezone: { offsetMinutes: 540 },
      });
      assert.equal(definition.data.today.length, 0);
    }
  });
}
