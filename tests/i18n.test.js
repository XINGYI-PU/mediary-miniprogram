const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  vm = require('node:vm'),
  fs = require('node:fs');
function setup(initialLanguage = 'zh_CN', saved) {
  let language = initialLanguage,
    storage = saved,
    title,
    modal;
  const wx = {
    getStorageSync: () => storage,
    setStorageSync: (_, value) => {
      storage = value;
    },
    getAppBaseInfo: () => ({ language }),
    setNavigationBarTitle: (options) => {
      title = options.title;
    },
    showModal: (options) => {
      modal = options;
      return Promise.resolve({ confirm: false });
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync('miniprogram/utils/i18n.js', 'utf8'), {
    module,
    require: () => require('../miniprogram/utils/locales'),
    wx,
  });
  const i18n = module.exports;
  return {
    i18n,
    wx,
    setLanguage: (v) => {
      language = v;
    },
    get title() {
      return title;
    },
    get modal() {
      return modal;
    },
    get saved() {
      return storage;
    },
  };
}
test('language defaults to host language, normalizes regions, and falls back to English', () => {
  const s = setup();
  assert.equal(s.i18n.preference(), 'system');
  assert.equal(s.i18n.language(), 'zh');
  for (const [input, expected] of [
    ['zh-Hant', 'zh'],
    ['en_US', 'en'],
    ['ko-KR', 'ko'],
    ['ko', 'ko'],
    ['ja-JP', 'en'],
  ]) {
    s.setLanguage(input);
    assert.equal(s.i18n.language(), expected);
  }
});
test('manual language persists, system resumes following changes, invalid preference is rejected', () => {
  const s = setup('ko_KR');
  assert.equal(s.i18n.t('我的'), '내 정보');
  s.i18n.setPreference('en');
  s.setLanguage('zh_CN');
  assert.equal(s.i18n.t('我的'), 'Me');
  assert.equal(setup('ko', s.saved).i18n.language(), 'en');
  assert.equal(s.i18n.setPreference('bad'), false);
  assert.equal(s.saved, 'en');
  s.i18n.setPreference('system');
  assert.equal(s.i18n.t('我的'), '我的');
});
test('all template translation keys exist in all three languages', () => {
  const { catalog } = require('../miniprogram/utils/locales');
  for (const lang of ['en', 'ko'])
    assert.deepEqual(Object.keys(catalog[lang]), Object.keys(catalog.zh));
  for (const name of ['home', 'family', 'privacy', 'import']) {
    const template = fs.readFileSync('miniprogram/pages/' + name + '/index.wxml', 'utf8');
    for (const match of template.matchAll(/L\.([A-Za-z][A-Za-z0-9_]*)/g))
      for (const lang of ['zh', 'en', 'ko']) assert.ok(catalog[lang][match[1]]);
  }
});
test('language change updates home labels without changing medication data or times', () => {
  const s = setup('zh_CN');
  let p;
  vm.runInNewContext(fs.readFileSync('miniprogram/pages/home/index.js', 'utf8'), {
    Page: (value) => {
      p = value;
    },
    wx: s.wx,
    require: (name) =>
      name.endsWith('version')
        ? require('../miniprogram/version')
        : name.endsWith('i18n')
          ? s.i18n
          : name.endsWith('config')
            ? { demo: true }
            : name.endsWith('store')
              ? {}
              : require('../miniprogram/utils/domain'),
  });
  p.setData = (patch) => Object.assign(p.data, patch);
  const state = {
    plans: [{ id: 'p', name: '感冒약 A', dose: '1片', times: ['08:00'], active: true }],
    records: [],
    reminder: null,
    timezone: { offsetMinutes: 540 },
  };
  p.render(state);
  p.data.tab = 'me';
  p.chooseLanguage({ currentTarget: { dataset: { language: 'ko' } } });
  assert.equal(p.data.L.k9, '내 정보');
  assert.equal(p.data.today[0].statusText, '미기록');
  assert.equal(p.data.plans[0].name, '感冒약 A');
  assert.equal(p.data.plans[0].dose, '1片');
  assert.equal(p.data.today[0].time, '08:00');
  assert.equal(p.data.tab, 'me');
  assert.equal(s.title, 'Medic日记');
  assert.equal(p.data.todaySlots[0].statusText, '미기록');
  assert.equal(p.data.planSlots[0].statusText, '미기록');
  assert.equal(p.data.todaySlots[0].medicines[0].dose, '1片');
});
test('native modal buttons and known server errors use chosen language', async () => {
  const s = setup('en');
  await s.i18n.modal({ title: s.i18n.t('确认已经服药？') });
  assert.equal(s.modal.confirmText, 'OK');
  assert.equal(s.modal.cancelText, 'Cancel');
  assert.equal(s.i18n.error('没有访问权限'), 'Access denied');
  assert.equal(s.i18n.error('unknown backend detail'), 'Something went wrong. Please retry.');
});
