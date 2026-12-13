const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm'),
  fs = require('node:fs');
function page(i18nOverrides = {}, storeOverride = {}) {
  let definition,
    requests = 0,
    timerId = 0;
  const listeners = new Set(),
    timers = new Map();
  const config = { demo: false, templateId: 'test', subscriptionMode: 'once' };
  vm.runInNewContext(fs.readFileSync('miniprogram/pages/home/index.js', 'utf8'), {
    Page: (p) => {
      definition = p;
    },
    setTimeout: (callback) => {
      timers.set(++timerId, callback);
      return timerId;
    },
    clearTimeout: (id) => timers.delete(id),
    clearInterval() {},
    require: (name) =>
      name.endsWith('version')
        ? require('../miniprogram/version')
        : name.endsWith('i18n')
          ? { ...require('../miniprogram/utils/i18n'), ...i18nOverrides }
          : name.endsWith('config')
            ? config
            : name.endsWith('store')
              ? storeOverride
              : require('../miniprogram/utils/domain'),
    wx: {
      showToast() {},
      hideKeyboard(options) {
        options?.success?.();
      },
      onKeyboardHeightChange: (fn) => listeners.add(fn),
      offKeyboardHeightChange: (fn) => listeners.delete(fn),
      removeStorageSync() {},
      getWindowInfo() {
        return { windowHeight: 700 };
      },
      requestSubscribeMessage() {
        requests++;
      },
    },
  });
  definition.data = structuredClone(definition.data);
  definition.setData = function (patch, callback) {
    Object.assign(this.data, patch);
    if (callback) callback();
  };
  definition.createSelectorQuery = () => {
    const query = {
      select() {
        return query;
      },
      boundingClientRect() {
        return query;
      },
      scrollOffset() {
        return query;
      },
      exec(callback) {
        callback(
          definition.rectangles || [
            { top: 100, bottom: 300 },
            { top: 280, bottom: 320, height: 40 },
            { scrollTop: 50 },
          ],
        );
      },
    };
    return query;
  };
  return {
    page: definition,
    requests: () => requests,
    keyboard: (height) => {
      for (const fn of listeners) fn({ height });
    },
    flush: () => {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach((fn) => fn());
    },
    listeners,
  };
}
test('system keyboard dismissal restores sheet even without input blur, with listener cleanup', () => {
  const s = page();
  s.page.openForm();
  s.page.watchFormKeyboard();
  assert.equal(s.listeners.size, 1);
  s.page.inputFocused({ currentTarget: { dataset: { field: 'name' } }, detail: { height: 320 } });
  s.keyboard(0);
  assert.equal(s.page.data.keyboardHeight, 0);
  assert.equal(s.page.data.formHeight, 595);
  s.page.closeForm();
  assert.equal(s.listeners.size, 0);
  s.page.openForm();
  s.keyboard(300);
  s.page.onHide();
  assert.equal(s.listeners.size, 0);
  assert.equal(s.page.data.keyboardHeight, 0);
  s.page.watchFormKeyboard();
  s.page.onUnload();
  assert.equal(s.listeners.size, 0);
});
test('blur fallback restores sheet without a height event but not during focus transfer', () => {
  const s = page(),
    event = (field) => ({ currentTarget: { dataset: { field } }, detail: { height: 320 } });
  s.page.openForm();
  s.page.inputFocused(event('name'));
  s.page.inputBlurred(event('name'));
  s.flush();
  assert.equal(s.page.data.keyboardHeight, 0);
  assert.equal(s.page.data.formHeight, 595);
  s.page.inputFocused(event('name'));
  s.page.inputBlurred(event('name'));
  s.page.inputFocused(event('dose'));
  s.flush();
  assert.equal(s.page.data.keyboardHeight, 320);
  s.page.dismissKeyboard();
  assert.equal(s.page.data.keyboardHeight, 0);
});
function fillGroup(p) {
  p.openForm();
  p.setData({
    times: ['09:00'],
    medicines: [{ key: 0, name: 'A', dose: '1片', startDate: '', endDate: '', note: '' }],
  });
}
test('saving reveals subscription step without automatically requesting permission', async () => {
  const s = page();
  fillGroup(s.page);
  s.page.run = async () => true;
  await s.page.save();
  assert.equal(s.page.data.showSubscribe, true);
  assert.equal(s.page.data.showForm, false);
  const template = fs.readFileSync('miniprogram/pages/home/index.wxml', 'utf8');
  const visibleOverlays = [
    ...template.matchAll(/<view\s+wx:if="([^"]*)"\s+class="overlay"[^>]*>/g),
  ].map((match) => {
    assert.match(match[1], /^\{\{.*\}\}$/);
    return vm.runInNewContext(match[1].slice(2, -2), s.page.data);
  });
  assert.deepEqual(visibleOverlays, [true, false]);
  assert.equal(s.requests(), 0);
  s.page.data.plans = [{ active: true }];
  s.page.subscribe();
  assert.equal(s.requests(), 1);
});
test('plans group medicines by time with individual statuses and separate inactive courses', () => {
  const s = page(),
    p = s.page;
  p.data.date = '2026-09-11';
  p.data.plans = [
    {
      id: 'a',
      name: 'A',
      active: true,
      times: ['09:00', '20:00'],
      timeLabels: { '09:00': 'after_breakfast' },
    },
    {
      id: 'b',
      name: 'B',
      active: true,
      times: ['09:00'],
      timeLabels: { '09:00': 'after_breakfast' },
    },
    { id: 'c', active: false, times: ['09:00'] },
    { id: 'd', active: true, times: ['09:00'], endDate: '2026-09-10' },
    {
      id: 'e',
      active: true,
      times: ['12:00'],
      startDate: '2026-09-12',
      courseStatus: '疗程未开始',
    },
  ];
  p.data.today = [
    { planId: 'a', time: '09:00', status: 'taken', statusText: '已服用' },
    { planId: 'b', time: '09:00', status: '', statusText: '待记录' },
    { planId: 'a', time: '20:00', status: '', statusText: '待记录' },
  ];
  p.renderPlanSlots();
  assert.deepEqual(
    Array.from(p.data.planSlots, (x) => x.time),
    ['09:00', '12:00', '20:00'],
  );
  assert.equal(p.data.planSlots[0].medicines.length, 2);
  assert.equal(p.data.planSlots[0].statusText, '部分已服');
  assert.equal(p.data.planSlots[0].mealLabel, undefined);
  assert.equal(p.data.planSlots[0].medicines[0].canMark, false);
  assert.equal(p.data.planSlots[0].medicines[1].canMark, true);
  assert.equal(p.data.planSlots[1].total, 0);
  assert.equal(p.data.planSlots[1].medicines[0].canMark, false);
  assert.equal(p.data.otherPlans.length, 2);
  assert.equal(p.data.otherSlots.length, 1);
  assert.equal(p.data.otherSlots[0].time, '09:00');
  assert.deepEqual(
    Array.from(p.data.otherSlots[0].medicines, (m) => m.id),
    ['c', 'd'],
  );
  assert.equal(p.data.otherSlots[0].medicines[0].statusText, '已暂停');
  p.addToSlot({ currentTarget: { dataset: { time: '09:00' } } });
  assert.equal(p.data.times[0], '09:00');
  assert.equal(p.data.timeLabels['09:00'], undefined);
});
test('group form shares course and note while keeping medicine names and doses independent', async () => {
  const p = page().page;
  p.openForm();
  assert.equal(p.data.times[0], '');
  p.addMedicine();
  const field = (key, property, value) =>
    p.medicineField({ currentTarget: { dataset: { key, property } }, detail: { value } });
  field(0, 'name', 'A');
  field(0, 'dose', '1片');
  field(1, 'name', 'B');
  field(1, 'dose', '半片');
  p.field({ currentTarget: { dataset: { field: 'startDate' } }, detail: { value: '2026-10-08' } });
  p.field({ currentTarget: { dataset: { field: 'endDate' } }, detail: { value: '2026-10-18' } });
  p.field({ currentTarget: { dataset: { field: 'note' } }, detail: { value: '随餐' } });
  let input,
    calls = 0;
  p.run = async (a, v) => {
    assert.equal(a, 'addGroup');
    input = v;
    calls++;
    return true;
  };
  await p.save();
  assert.equal(calls, 0);
  assert.ok(p.data.error);
  p.time({ currentTarget: { dataset: { index: 0 } }, detail: { value: '10:30' } });
  p.field({ currentTarget: { dataset: { field: 'endDate' } }, detail: { value: '2026-10-01' } });
  await p.save();
  assert.equal(calls, 0);
  assert.equal(p.data.showForm, true);
  p.field({ currentTarget: { dataset: { field: 'endDate' } }, detail: { value: '2026-10-18' } });
  await p.save();
  assert.equal(input.time, '10:30');
  assert.equal(input.medicines.length, 2);
  assert.equal(input.medicines[0].note, '随餐');
  assert.equal(input.medicines[1].note, '随餐');
  for (const medicine of input.medicines) {
    assert.equal(medicine.startDate, '2026-10-08');
    assert.equal(medicine.endDate, '2026-10-18');
  }
  assert.deepEqual(Array.from(input.medicines[1].times), ['10:30']);
  assert.equal(p.data.tab, 'plans');
  const w = fs.readFileSync('miniprogram/pages/home/index.wxml', 'utf8');
  assert.doesNotMatch(w, /breakfastTime|customTime|slots_breakfast|mealLabel/);
});
test('uncertain group save locks draft and retries the same submission without duplicates', async () => {
  const p = page().page;
  fillGroup(p);
  p.setData({ startDate: '2026-10-08', endDate: '2026-10-18', note: '共用备注' });
  const submissions = [];
  p.run = async (a, v) => {
    submissions.push(v);
    return false;
  };
  await p.save();
  assert.equal(p.data.groupLocked, true);
  const count = p.data.medicines.length;
  p.addMedicine();
  p.closeForm();
  p.importPrescription();
  p.field({ currentTarget: { dataset: { field: 'note' } }, detail: { value: 'changed' } });
  p.clearDate({ currentTarget: { dataset: { field: 'startDate' } } });
  p.time({ currentTarget: { dataset: { index: 0 } }, detail: { value: '12:00' } });
  assert.equal(p.data.medicines.length, count);
  assert.equal(p.data.showForm, true);
  assert.equal(p.data.times[0], '09:00');
  assert.equal(p.data.note, '共用备注');
  assert.equal(p.data.startDate, '2026-10-08');
  await p.save();
  assert.equal(submissions[0], submissions[1]);
  p.run = async () => {
    p.lastRunRejected = true;
    return false;
  };
  await p.save();
  assert.equal(p.data.groupLocked, false);
  p.addMedicine();
  assert.equal(p.data.medicines.length, 2);
  p.removeMedicine({ currentTarget: { dataset: { key: 0 } } });
  assert.equal(p.data.medicines[0].key, 1);
});

test('failed save keeps form open and does not show subscription step', async () => {
  const s = page();
  s.page.data.showForm = true;
  s.page.run = async () => false;
  await s.page.save();
  assert.equal(s.page.data.showForm, true);
  assert.equal(s.page.data.showSubscribe, false);
});
test('additional time slots require a choice and repeated add cannot silently create duplicate doses', () => {
  const p = page().page;
  p.openForm();
  p.setData({ editingId: 'a', times: ['08:00'] });
  p.addTime();
  p.addTime();
  assert.deepEqual(Array.from(p.data.times), ['08:00', '']);
  const { validatePlan } = require('../miniprogram/utils/domain');
  assert.throws(() => validatePlan({ name: 'A', dose: '1片', times: p.data.times }));
  p.time({ currentTarget: { dataset: { index: 1 } }, detail: { value: '09:00' } });
  assert.deepEqual(Array.from(p.data.times), ['08:00', '09:00']);
  p.addTime();
  p.time({ currentTarget: { dataset: { index: 2 } }, detail: { value: '09:00' } });
  assert.equal(p.data.times[2], '');
  assert.ok(p.data.error);
  p.time({ currentTarget: { dataset: { index: 2 } }, detail: { value: '20:00' } });
  assert.equal(
    validatePlan({ name: 'A', dose: '1片', times: p.data.times, timeLabels: p.data.timeLabels })
      .times.length,
    3,
  );
});
test('existing scheduled reminder does not ask for redundant subscription', async () => {
  const s = page();
  fillGroup(s.page);
  s.page.run = async () => true;
  s.page.data.reminder = { status: 'pending' };
  await s.page.save();
  assert.equal(s.page.data.showSubscribe, false);
});
test('keyboard reserves space, scrolls to focused field and restores on hide', () => {
  const s = page();
  s.page.openForm();
  s.page.inputFocused({ currentTarget: { dataset: { field: 'dose' } }, detail: { height: 320 } });
  assert.equal(s.page.data.keyboardHeight, 320);
  assert.ok(s.page.data.formHeight + s.page.data.keyboardHeight <= 700);
  assert.equal(s.page.data.formScrollTop, 82);
  s.page.keyboardChanged({ detail: { height: 0 } });
  assert.equal(s.page.data.formHeight, 595);
  s.page.closeForm();
  s.page.keyboardChanged({ detail: { height: 320 } });
  assert.equal(s.page.data.keyboardHeight, 0);
});
test('visible input does not scroll, tall keyboard fits available space', () => {
  const s = page();
  s.page.openForm();
  s.page.rectangles = [
    { top: 100, bottom: 300 },
    { top: 130, bottom: 170, height: 40 },
    { scrollTop: 0 },
  ];
  s.page.inputFocused({ currentTarget: { dataset: { field: 'name' } }, detail: { height: 320 } });
  assert.equal(s.page.data.formScrollTop, 0);
  s.page.keyboardChanged({ detail: { height: 650 } });
  assert.ok(s.page.data.formHeight + s.page.data.keyboardHeight <= 700);
});
test('stale geometry callback cannot scroll a newly focused field', () => {
  const s = page();
  s.page.openForm();
  let respond;
  s.page.createSelectorQuery = () => {
    const q = {
      select() {
        return q;
      },
      boundingClientRect() {
        return q;
      },
      scrollOffset() {
        return q;
      },
      exec(cb) {
        respond = cb;
      },
    };
    return q;
  };
  s.page.inputFocused({ currentTarget: { dataset: { field: 'name' } }, detail: { height: 320 } });
  const old = respond;
  s.page.inputFocused({ currentTarget: { dataset: { field: 'dose' } }, detail: { height: 320 } });
  old([{ top: 100, bottom: 300 }, { top: 400, bottom: 440, height: 40 }, { scrollTop: 0 }]);
  assert.equal(s.page.data.formScrollTop, 0);
});
test('edit prefills an independent draft; cancel does not alter plan', () => {
  const s = page();
  s.page.data.plans = [{ id: 'p1', name: '原药名', dose: '1片', times: ['08:00'], active: true }];
  s.page.editPlan({ currentTarget: { dataset: { id: 'p1' } } });
  assert.equal(s.page.data.editingId, 'p1');
  assert.equal(s.page.data.name, '原药名');
  s.page.data.times[0] = '10:00';
  s.page.closeForm();
  assert.equal(s.page.data.plans[0].times[0], '08:00');
  s.page.openForm();
  assert.equal(s.page.data.editingId, '');
});
test('edit save updates original plan and failed save keeps draft', async () => {
  const s = page();
  s.page.data.plans = [{ id: 'p1', name: 'A', dose: '1', times: ['08:00'], active: true }];
  s.page.editPlan({ currentTarget: { dataset: { id: 'p1' } } });
  s.page.data.name = 'new';
  let action, input;
  s.page.run = async (a, i) => {
    action = a;
    input = i;
    return false;
  };
  await s.page.save();
  assert.equal(action, 'updatePlan');
  assert.equal(input.id, 'p1');
  assert.equal(input.name, 'new');
  assert.equal(s.page.data.showForm, true);
  assert.equal(s.page.data.name, 'new');
});

test('dashboard separates taken, skipped and pending doses; empty day has zero progress', () => {
  const s = page().page;
  const { dateKey, recordId } = require('../miniprogram/utils/domain');
  const timezone = { offsetMinutes: 540 },
    date = dateKey(Date.now(), timezone);
  const plans = [
    { id: 'p', name: '示例', dose: '1片', active: true, times: ['08:00', '12:00', '18:00'] },
  ];
  const records = ['taken', 'skipped'].map((status, i) => ({
    id: recordId('p', date, plans[0].times[i]),
    planId: 'p',
    date,
    time: plans[0].times[i],
    name: '示例',
    dose: '1片',
    status,
    recordedLocal: date + ' 08:00',
  }));
  s.render({ plans, records, timezone, reminder: null });
  assert.equal(s.data.done, 1);
  assert.equal(s.data.pendingCount, 1);
  assert.equal(s.data.skippedCount, 1);
  assert.equal(s.data.completion, 33);
  assert.equal(s.data.progressRight, 120);
  assert.equal(s.data.progressLeft, 0);
  s.render({ plans: [], records: [], timezone, reminder: null });
  assert.equal(s.data.completion, 0);
  assert.equal(s.data.progressRight, 0);
  assert.equal(s.data.progressLeft, 0);
});

test('course filters today and edit preserves optional dates and note', () => {
  const p = page().page;
  p.render({
    plans: [
      {
        id: 'p',
        name: 'A',
        dose: '1',
        times: ['08:00'],
        active: true,
        startDate: '2020-01-01',
        endDate: '2020-01-02',
        note: '随餐',
      },
    ],
    records: [],
    reminder: null,
    timezone: { offsetMinutes: 540 },
  });
  assert.equal(p.data.today.length, 0);
  p.editPlan({ currentTarget: { dataset: { id: 'p' } } });
  assert.equal(p.data.endDate, '2020-01-02');
  assert.equal(p.data.note, '随餐');
  p.closeForm();
  p.openForm();
  assert.equal(p.data.note, '');
  assert.equal(p.data.endDate, '');
});
test('note field participates in keyboard avoidance', () => {
  const p = page().page;
  p.openForm();
  p.inputFocused({ currentTarget: { dataset: { field: 'note' } }, detail: { height: 300 } });
  assert.equal(p.data.formScrollTop, 82);
});

test('shared group note scrolls above the keyboard', () => {
  const p = page().page;
  p.openForm();
  p.addMedicine();
  p.inputFocused({ currentTarget: { dataset: { field: 'note' } }, detail: { height: 300 } });
  assert.equal(p.data.formScrollTop, 82);
});

test('today time cards list every due medicine and keep each dose status independent', () => {
  const p = page().page,
    { dateKey, recordId } = require('../miniprogram/utils/domain'),
    timezone = { offsetMinutes: 540 },
    date = dateKey(Date.now(), timezone);
  const plans = [
    { id: 'a', name: 'A', dose: '1片', active: true, times: ['20:00', '09:00'] },
    { id: 'b', name: 'B', dose: '半片', active: true, times: ['09:00'] },
    { id: 'c', name: 'C', dose: '2片', active: true, times: ['12:00', '20:00'] },
    { id: 'paused', name: '暂停药', dose: '1片', active: false, times: ['09:00'] },
    {
      id: 'future',
      name: '未来药',
      dose: '1片',
      active: true,
      times: ['09:00'],
      startDate: '2099-01-01',
    },
    {
      id: 'ended',
      name: '结束药',
      dose: '1片',
      active: true,
      times: ['09:00'],
      endDate: '2020-01-01',
    },
  ];
  const record = (id, time, status) => ({
    id: recordId(id, date, time),
    planId: id,
    date,
    time,
    status,
    name: id,
    dose: '历史剂量',
    recordedLocal: date + 'T' + time,
  });
  const records = [
    record('a', '09:00', 'taken'),
    record('c', '12:00', 'skipped'),
    record('c', '20:00', 'skipped'),
  ];
  p.render({ plans, records, timezone, reminder: null });
  assert.deepEqual(
    Array.from(p.data.todaySlots, (s) => s.time),
    ['09:00', '12:00', '20:00'],
  );
  assert.deepEqual(
    Array.from(p.data.todaySlots[0].medicines, (m) => [m.planId, m.name, m.dose, m.status]),
    [
      ['a', 'A', '1片', 'taken'],
      ['b', 'B', '半片', ''],
    ],
  );
  assert.equal(p.data.todaySlots[0].statusText, '部分已服');
  assert.equal(p.data.todaySlots[1].statusText, '全部已跳过');
  assert.equal(p.data.todaySlots[2].statusText, '部分已记录');
  assert.equal(p.data.today.length, 5);
  p.render({
    plans,
    records: records.concat(record('b', '09:00', 'taken')),
    timezone,
    reminder: null,
  });
  assert.equal(p.data.todaySlots[0].statusText, '全部已服');
  assert.equal(p.data.todaySlots[2].medicines.find((m) => m.planId === 'a').status, '');
  p.render({ plans: [], records: [], timezone, reminder: null });
  assert.equal(p.data.todaySlots.length, 0);
  assert.equal(p.data.planSlots.length, 0);
  assert.equal(p.data.otherSlots.length, 0);
  assert.equal(p.data.historyDays.length, 0);
});

test('history groups by scheduled date and time, preserving every original snapshot including deleted plans', () => {
  const p = page().page,
    timezone = { offsetMinutes: 540 };
  const records = [
    {
      id: 'old-a',
      planId: 'a',
      date: '2026-10-07',
      time: '09:00',
      name: '原药A',
      dose: '原剂量',
      note: '原备注',
      status: 'taken',
      recordedLocal: '2026-10-07T09:15',
    },
    {
      id: 'late',
      planId: 'b',
      date: '2026-10-08',
      time: '18:00',
      name: '药B',
      dose: '2片',
      status: 'skipped',
      recordedLocal: '2026-10-08T18:12',
    },
    {
      id: 'morning-b',
      planId: 'b',
      date: '2026-10-08',
      time: '09:00',
      name: '药B',
      dose: '半片',
      status: 'taken',
      recordedLocal: '2026-10-08T10:03',
    },
    {
      id: 'deleted',
      planId: 'deleted',
      date: '2026-10-08',
      time: '09:00',
      name: '已删除药C',
      dose: '3片',
      note: '历史备注',
      status: 'skipped',
      recordedLocal: '2026-10-08T09:22',
    },
  ];
  const state = {
      plans: [
        {
          id: 'a',
          name: '已编辑药A',
          dose: '新剂量',
          note: '新备注',
          active: true,
          times: ['09:00'],
        },
      ],
      records,
      timezone,
      reminder: null,
    },
    before = JSON.stringify(state);
  p.render(state);
  assert.deepEqual(
    Array.from(p.data.historyDays, (d) => d.date),
    ['2026-10-08', '2026-10-07'],
  );
  assert.deepEqual(
    Array.from(p.data.historyDays[0].slots, (s) => s.time),
    ['09:00', '18:00'],
  );
  const morning = p.data.historyDays[0].slots[0];
  assert.deepEqual(
    Array.from(morning.medicines, (m) => [m.name, m.dose, m.actualTime]),
    [
      ['药B', '半片', '10:03'],
      ['已删除药C', '3片', '09:22'],
    ],
  );
  assert.equal(morning.statusText, '部分已服');
  assert.equal(p.data.historyDays[0].slots[1].statusText, '全部已跳过');
  const old = p.data.historyDays[1].slots[0].medicines[0];
  assert.equal(old.name, '原药A');
  assert.equal(old.dose, '原剂量');
  assert.equal(old.note, '原备注');
  assert.equal(p.data.records.length, 4);
  assert.equal(JSON.stringify(state), before);
  p.render({ ...state, plans: [] });
  assert.equal(p.data.historyDays[0].slots[0].medicines.length, 2);
});

test('one slot action confirms only pending medicines and snapshots their date and time', async () => {
  let resolve,
    modal,
    input,
    calls = 0;
  const p = page({
    modal: (options) => {
      modal = options;
      return new Promise((r) => {
        resolve = r;
      });
    },
    t: (text) => text,
  }).page;
  const { dateKey, recordId } = require('../miniprogram/utils/domain'),
    timezone = { offsetMinutes: 540 },
    date = dateKey(Date.now(), timezone);
  p.render({
    timezone,
    reminder: null,
    plans: [
      { id: 'a', name: '药A', dose: '1片', active: true, times: ['09:00', '20:00'] },
      { id: 'b', name: '药B', dose: '半片', active: true, times: ['09:00'] },
    ],
    records: [
      {
        id: recordId('a', date, '09:00'),
        planId: 'a',
        date,
        time: '09:00',
        name: '药A',
        dose: '1片',
        status: 'taken',
        recordedLocal: date + 'T09:00',
      },
    ],
  });
  p.run = async (action, value) => {
    assert.equal(action, 'markGroup');
    input = value;
    calls++;
    return true;
  };
  const event = { currentTarget: { dataset: { time: '09:00', status: 'skipped' } } },
    pending = p.markSlot(event);
  assert.equal(p.data.markingSlot, true);
  await p.markSlot(event);
  assert.equal(calls, 0);
  assert.match(modal.content, /药B · 半片/);
  assert.doesNotMatch(modal.content, /药A/);
  resolve({ confirm: true });
  await pending;
  assert.equal(calls, 1);
  assert.deepEqual(Array.from(input.planIds), ['b']);
  assert.equal(input.date, date);
  assert.equal(input.time, '09:00');
  assert.equal(input.status, 'skipped');
  assert.equal(p.data.markingSlot, false);
  const cancelled = p.markSlot(event);
  resolve({ confirm: false });
  await cancelled;
  assert.equal(calls, 1);
  await p.markSlot({ currentTarget: { dataset: { time: '12:00', status: 'taken' } } });
  assert.equal(calls, 1);
});

test('slot edit opens all medicines, preserves mixed fields until touched and locks the same uncertain submission', async () => {
  const p = page().page,
    plans = [
      {
        id: 'a',
        name: 'A',
        dose: '1片',
        note: '备注A',
        startDate: '2020-01-01',
        endDate: '2099-12-31',
        active: true,
        times: ['09:00', '20:00'],
      },
      { id: 'b', name: 'B', dose: '半片', note: '备注B', active: true, times: ['09:00'] },
    ];
  p.render({ plans, records: [], reminder: null, timezone: { offsetMinutes: 540 } });
  p.editSlot({ currentTarget: { dataset: { time: '09:00', scope: 'active' } } });
  assert.equal(p.data.editingSlot, true);
  assert.equal(p.data.medicines.length, 2);
  assert.equal(p.data.note, '');
  assert.equal(p.data.slotMixedFields.note, true);
  const submissions = [];
  p.run = async (action, input) => {
    assert.equal(action, 'updateSlot');
    submissions.push(input);
    p.lastRunRejected = true;
    return false;
  };
  p.medicineField({
    currentTarget: { dataset: { key: 0, property: 'dose' } },
    detail: { value: '2片' },
  });
  p.time({ currentTarget: { dataset: { index: 0 } }, detail: { value: '10:00' } });
  await p.save();
  assert.equal(p.data.groupLocked, false);
  assert.equal(submissions[0].time, '09:00');
  assert.equal(submissions[0].newTime, '10:00');
  assert.equal(submissions[0].medicines[0].note, '备注A');
  assert.equal(submissions[0].medicines[1].note, '备注B');
  assert.equal(submissions[0].medicines[0].endDate, '2099-12-31');
  assert.equal(plans[0].dose, '1片');
  p.field({ currentTarget: { dataset: { field: 'note' } }, detail: { value: '统一备注' } });
  p.clearDate({ currentTarget: { dataset: { field: 'endDate' } } });
  p.removeMedicine({ currentTarget: { dataset: { key: 1 } } });
  p.addMedicine();
  const added = p.data.medicines.at(-1);
  p.medicineField({
    currentTarget: { dataset: { key: added.key, property: 'name' } },
    detail: { value: 'C' },
  });
  p.medicineField({
    currentTarget: { dataset: { key: added.key, property: 'dose' } },
    detail: { value: '3片' },
  });
  p.run = async (action, input) => {
    submissions.push(input);
    return false;
  };
  await p.save();
  const frozen = submissions.at(-1);
  assert.equal(p.data.groupLocked, true);
  assert.equal(frozen.expectedPlans.length, 2);
  assert.equal(frozen.medicines.length, 2);
  assert.equal(frozen.medicines[1].id, '');
  assert.equal(
    frozen.medicines.every((m) => m.note === '统一备注' && m.endDate === ''),
    true,
  );
  p.field({ currentTarget: { dataset: { field: 'note' } }, detail: { value: '不可改' } });
  p.addMedicine();
  p.closeForm();
  await p.save();
  assert.equal(submissions.at(-1), frozen);
  assert.equal(p.data.note, '统一备注');
  assert.equal(p.data.showForm, true);
});

test('one slot delete confirms every visible medicine and reuses its request after an uncertain result', async () => {
  let answer = true,
    modal;
  const p = page({
    modal: async (options) => {
      modal = options;
      return { confirm: answer };
    },
    t: (text) => text,
  }).page;
  p.render({
    plans: [
      { id: 'a', name: '药A', dose: '1片', active: true, times: ['09:00', '20:00'] },
      { id: 'b', name: '药B', dose: '半片', active: true, times: ['09:00'] },
      { id: 'c', name: '药C', dose: '3片', active: true, times: ['12:00'] },
    ],
    records: [],
    reminder: null,
    timezone: { offsetMinutes: 540 },
  });
  const submissions = [];
  p.run = async (action, input) => {
    assert.equal(action, 'deleteSlot');
    submissions.push(input);
    return false;
  };
  const event = { currentTarget: { dataset: { time: '09:00', scope: 'active' } } };
  await p.deleteSlot(event);
  assert.match(modal.content, /药A · 1片/);
  assert.match(modal.content, /药B · 半片/);
  assert.doesNotMatch(modal.content, /药C/);
  assert.deepEqual(
    Array.from(submissions[0].expectedPlans, (p) => p.id),
    ['a', 'b'],
  );
  assert.equal(submissions[0].time, '09:00');
  await p.deleteSlot(event);
  assert.equal(submissions[0], submissions[1]);
  assert.equal(p.deleting, false);
  answer = false;
  await p.deleteSlot(event);
  assert.equal(submissions.length, 2);
  answer = true;
  p.run = async () => {
    p.lastRunRejected = true;
    return false;
  };
  await p.deleteSlot(event);
  assert.equal(p.slotDeleteSubmission, null);
});

function outdatedStore() {
  const module = { exports: {} };
  const wx = {
    cloud: { callFunction: async () => ({ result: { ok: false, error: '不支持的操作' } }) },
  };
  vm.runInNewContext(fs.readFileSync('miniprogram/services/store.js', 'utf8'), {
    module,
    wx,
    require: (name) =>
      name === '../config'
        ? { demo: false, envId: 'test' }
        : require('../miniprogram/utils/domain'),
  });
  return module.exports;
}
test('an older cloud api reports a translated version error for new slot operations', async () => {
  const store = outdatedStore();
  for (const action of ['updateSlot', 'deleteSlot', 'markGroup'])
    await assert.rejects(
      () => store.call(action),
      (e) =>
        e.code === 'API_VERSION_OUTDATED' &&
        e.rejected === true &&
        e.message === '当前服务尚未更新，暂不支持此功能。',
    );
  await assert.rejects(
    () => store.call('load'),
    (e) => e.rejected === true && !e.code && e.message === '不支持的操作',
  );
});
test('unsupported cloud slot edit keeps the draft intact and unlocks after explicit rejection', async () => {
  const p = page({}, outdatedStore()).page;
  p.render({
    plans: [{ id: 'a', name: 'A', dose: '1片', active: true, times: ['09:00'] }],
    records: [],
    reminder: null,
    timezone: { offsetMinutes: 540 },
  });
  p.editSlot({ currentTarget: { dataset: { time: '09:00', scope: 'active' } } });
  p.medicineField({
    currentTarget: { dataset: { key: 0, property: 'dose' } },
    detail: { value: '2片' },
  });
  await p.save();
  assert.equal(p.data.error, '当前服务尚未更新，暂不支持此功能。');
  assert.equal(p.data.showForm, true);
  assert.equal(p.data.groupLocked, false);
  assert.equal(p.data.medicines[0].dose, '2片');
  assert.equal(p.data.plans[0].dose, '1片');
  assert.equal(p.groupSubmission, null);
});

test('clear requires confirmation and only empties local views after server success', async () => {
  let answer = false,
    calls = 0;
  const p = page({ modal: async () => ({ confirm: answer }), t: (text) => text }).page;
  const state = {
    plans: [{ id: 'a', name: 'A', dose: '1片', active: true, times: ['09:00'] }],
    records: [],
    reminder: null,
    timezone: { offsetMinutes: 540 },
  };
  p.render(state);
  p.data.consent = true;
  p.run = async () => {
    calls++;
    p.lastRunRejected = true;
    return false;
  };
  await p.clear();
  assert.equal(calls, 0);
  assert.equal(p.data.plans.length, 1);
  answer = true;
  await p.clear();
  assert.equal(p.data.consent, true);
  assert.equal(p.data.plans.length, 1);
  assert.equal(p.data.clearingData, false);
  p.groupSubmission = { private: 'draft' };
  p.slotOriginalPlans = [state.plans[0]];
  p.data.note = '私有备注';
  p.run = async (action) => {
    assert.equal(action, 'clear');
    return true;
  };
  await p.clear();
  assert.equal(p.data.plans.length, 0);
  assert.equal(p.data.todaySlots.length, 0);
  assert.equal(p.data.historyDays.length, 0);
  assert.equal(p.data.note, '');
  assert.equal(p.data.consent, false);
  assert.equal(p.lastState, null);
  assert.equal(p.groupSubmission, null);
  assert.equal(p.slotOriginalPlans, null);
});
test('uncertain clear keeps local data and repeated clicks cannot open simultaneous confirmations', async () => {
  let resolve,
    calls = 0;
  const p = page({
    modal: () =>
      new Promise((r) => {
        resolve = r;
      }),
    t: (text) => text,
  }).page;
  p.render({
    plans: [{ id: 'a', name: 'A', dose: '1', active: true, times: ['09:00'] }],
    records: [],
    reminder: null,
    timezone: { offsetMinutes: 540 },
  });
  p.data.consent = true;
  p.run = async () => {
    calls++;
    return false;
  };
  const pending = p.clear();
  await p.clear();
  assert.equal(calls, 0);
  assert.equal(p.data.clearingData, true);
  resolve({ confirm: true });
  await pending;
  assert.equal(calls, 1);
  assert.equal(p.data.error, '删除结果尚未确认，请重新加载后查看。');
  assert.equal(p.data.plans.length, 1);
  assert.equal(p.data.consent, true);
  assert.equal(p.data.clearingData, false);
});

test('client error diagnostics identify response versus transport without logging medicines, notes or raw error text', async () => {
  const logs = [],
    secret = 'PRIVATE_MEDICINE_AND_SECRET',
    input = { name: secret, note: secret };
  let failure = 'response';
  const module = { exports: {} };
  const wx = {
    cloud: {
      callFunction: async () => {
        if (failure === 'transport')
          throw Object.assign(Error(secret), {
            errCode: -504002,
            errMsg: secret,
            requestID: 'request_transport_01',
          });
        return {
          requestID: 'request_response_01',
          result: { ok: false, code: 'DATABASE_PERMISSION_DENIED', error: secret },
        };
      },
    },
  };
  vm.runInNewContext(fs.readFileSync('miniprogram/services/store.js', 'utf8'), {
    module,
    wx,
    console: { info: (...values) => logs.push(values), error: (...values) => logs.push(values) },
    require: (name) =>
      name === '../config'
        ? { demo: false, envId: 'test' }
        : require('../miniprogram/utils/domain'),
  });
  await assert.rejects(
    () => module.exports.call('clear', input),
    (e) =>
      e.rejected === true &&
      e.code === 'DATABASE_PERMISSION_DENIED' &&
      e.requestId === 'request_response_01',
  );
  failure = 'transport';
  await assert.rejects(
    () => module.exports.call('clear', input),
    (e) => e.errCode === -504002 && e.rejected !== true,
  );
  const errors = logs.filter((row) => row[0] === '[api-client-error]').map((row) => row[1]);
  assert.equal(errors[0].phase, 'response');
  assert.equal(errors[0].requestId, 'request_response_01');
  assert.equal(errors[1].phase, 'transport');
  assert.equal(errors[1].code, '-504002');
  assert.equal(logs.filter((row) => row[0] === '[api-client-request]').length, 2);
  assert.equal(JSON.stringify(logs).includes(secret), false);
});
for (const status of ['taken', 'skipped']) {
  for (const outcome of ['success', 'failure', 'cancel']) {
    test(`record ${status}: subscription prompt only after success (${outcome})`, async () => {
      const s = page({ modal: async () => ({ confirm: outcome !== 'cancel' }) });
      const p = s.page;
      p.setData({
        today: [{ planId: 'a', time: '09:00', name: 'A', dose: '1' }],
        date: '2026-11-10',
      });
      let calls = 0;
      p.run = async () => {
        calls++;
        return outcome === 'success';
      };
      await p.markSlot({ currentTarget: { dataset: { time: '09:00', status } } });
      assert.equal(p.data.showSubscribe, outcome === 'success');
      assert.equal(p.data.subscribeAfterRecord, outcome === 'success');
      assert.equal(calls, outcome === 'cancel' ? 0 : 1);
      assert.equal(p.data.markingSlot, false);
    });
  }
}
for (const status of ['taken', 'skipped']) {
  for (const reminderStatus of ['pending', 'sending']) {
    test(`record ${status}: no prompt with ${reminderStatus} reminder`, async () => {
      const p = page({ modal: async () => ({ confirm: true }) }).page;
      p.setData({
        today: [{ planId: 'a', time: '09:00', name: 'A', dose: '1' }],
        date: '2026-11-10',
      });
      p.run = async () => {
        p.setData({ reminder: { status: reminderStatus } });
        return true;
      };
      await p.markSlot({ currentTarget: { dataset: { time: '09:00', status } } });
      assert.equal(p.data.showSubscribe, false);
      assert.equal(p.data.subscribeAfterRecord, false);
    });
  }
}
