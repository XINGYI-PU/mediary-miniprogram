const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  vm = require('node:vm'),
  fs = require('node:fs');
function page(call) {
  let p;
  vm.runInNewContext(fs.readFileSync('miniprogram/pages/family/index.js', 'utf8'), {
    Page: (value) => {
      p = value;
    },
    require: (name) =>
      name.endsWith('i18n')
        ? require('../miniprogram/utils/i18n')
        : name.includes('store')
          ? { call }
          : require('../miniprogram/utils/domain'),
    wx: { getStorageSync: () => true, hideShareMenu() {}, showToast() {} },
    clearInterval() {},
    setInterval() {
      return 1;
    },
  });
  p.data = structuredClone(p.data);
  p.setData = (patch) => Object.assign(p.data, patch);
  return p;
}
test('family view discards cached medical data when server revokes access', async () => {
  const p = page(async (action) => {
    if (action === 'familyLoad')
      return { incoming: { token: 'x', status: 'active' }, outgoing: null };
    throw Error('共享已解除');
  });
  p.data.shared = { today: [{ name: 'private' }] };
  assert.equal(await p.perform('familyLoad'), false);
  assert.equal(p.data.shared, null);
  assert.equal(p.data.error, '共享已解除');
});
test('family background response cannot restore hidden medical data', async () => {
  let resolve;
  const p = page(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const pending = p.perform('familyLoad');
  p.onHide();
  resolve({ incoming: { status: 'active' }, outgoing: null });
  await pending;
  assert.equal(p.data.shared, null);
});
test('family share uses neutral cover and only shareable invitation path', () => {
  const p = page(() => {});
  p.data.outgoing = { status: 'invited', token: 'a'.repeat(32) };
  let share = p.onShareAppMessage();
  assert.equal(share.imageUrl, '/assets/family-share.png');
  assert.equal(share.path, '/pages/family/index?token=' + 'a'.repeat(32));
  p.data.outgoing.status = 'active';
  share = p.onShareAppMessage();
  assert.equal(share.path, '/pages/home/index');
});
