const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { dateKey, nextDose, validatePlan, mark } = require('../cloudfunctions/api/domain');
const now = Date.parse('2026-09-08T23:59:00+08:00');
test('phone timezone determines local date', () => {
  assert.equal(dateKey(now, { offsetMinutes: 480 }), '2026-09-08');
  assert.equal(dateKey(now, { offsetMinutes: 540 }), '2026-09-09');
});
test('Korean next reminder uses local morning', () => {
  const n = nextDose([{ id: 'a', active: true, name: 'A', dose: '1', times: ['08:00'] }], now, {
    name: 'Asia/Seoul',
    offsetMinutes: 540,
  });
  assert.equal(n.date, '2026-09-09');
  assert.equal(n.dueAt, Date.parse('2026-09-09T08:00:00+09:00'));
});
test('same-minute medicines share a notification', () => {
  const n = nextDose(
    ['a', 'b'].map((id) => ({ id, active: true, name: id, dose: '1', times: ['08:00'] })),
    now,
  );
  assert.equal(n.planIds.length, 2);
  assert.match(n.name, /2项/);
});
test('paused plans do not schedule', () =>
  assert.equal(nextDose([{ id: 'a', active: false, times: ['08:00'] }], now), null));
test('meal labels persist without changing the selected local clock or old plan compatibility', () => {
  const input = {
    id: 'breakfast',
    active: true,
    name: 'A',
    dose: '1片',
    times: ['09:00'],
    timeLabels: { '09:00': 'after_breakfast' },
  };
  const plan = { ...input, ...validatePlan(input) };
  assert.equal(plan.timeLabels['09:00'], 'after_breakfast');
  const dose = nextDose([plan], Date.parse('2026-09-11T08:00:00+09:00'), {
    name: 'Asia/Seoul',
    offsetMinutes: 540,
  });
  assert.equal(dose.dueAt, Date.parse('2026-09-11T09:00:00+09:00'));
  assert.deepEqual(validatePlan({ ...input, timeLabels: undefined }).timeLabels, {});
  assert.throws(() => validatePlan({ ...input, timeLabels: { '09:00': 'unconfirmed' } }));
  const changed = validatePlan({
    ...input,
    times: ['10:00'],
    timeLabels: { '10:00': 'after_breakfast' },
  });
  assert.equal(changed.times[0], '10:00');
});
test('reject invalid schedules and normalize duplicates', () => {
  assert.throws(() => validatePlan({ name: 'A', dose: '1', times: ['24:00'] }));
  assert.deepEqual(validatePlan({ name: ' A ', dose: '1', times: ['08:00', '08:00'] }).times, [
    '08:00',
  ]);
  assert.throws(() => validatePlan({ name: '', dose: '1', times: ['08:00'] }));
});
test('duplicate dose cannot be recorded again', () => {
  const state = {
    timezone: { offsetMinutes: 480 },
    plans: [{ id: 'a', name: 'A', dose: '1', active: true, times: ['08:00'] }],
    records: [],
  };
  const i = { planId: 'a', date: '2026-09-08', time: '08:00', status: 'taken' };
  mark(state, i, now);
  assert.throws(() => mark(state, i, now), /重复/);
  assert.equal(state.records.length, 1);
});
test('half-hour and negative phone offsets schedule correctly', () => {
  const plans = [{ id: 'a', name: 'A', dose: '1', active: true, times: ['08:00'] }];
  const t = Date.parse('2026-09-09T00:00:00Z');
  assert.equal(
    nextDose(plans, t, { offsetMinutes: 330 }).dueAt,
    Date.parse('2026-09-09T02:30:00Z'),
  );
  assert.equal(
    nextDose(plans, t, { offsetMinutes: -240 }).dueAt,
    Date.parse('2026-09-09T12:00:00Z'),
  );
});
test('DST spring gap skips nonexistent time and autumn repeated time occurs once', () => {
  const zone = { name: 'America/New_York', offsetMinutes: -300 };
  const plans = [{ id: 'a', name: 'A', dose: '1', active: true, times: ['02:30'] }];
  assert.equal(
    nextDose(plans, Date.parse('2026-03-08T05:00:00Z'), zone).dueAt,
    Date.parse('2026-03-09T06:30:00Z'),
  );
  plans[0].times = ['01:30'];
  assert.equal(
    nextDose(plans, Date.parse('2026-11-01T04:00:00Z'), zone).dueAt,
    Date.parse('2026-11-01T05:30:00Z'),
  );
  assert.equal(
    nextDose(plans, Date.parse('2026-11-01T05:31:00Z'), zone).dueAt,
    Date.parse('2026-11-02T06:30:00Z'),
  );
});
test('record uses phone day and captures local clock', () => {
  const state = {
    timezone: { name: 'Asia/Seoul', offsetMinutes: 540 },
    plans: [{ id: 'a', name: 'A', dose: '1', active: true, times: ['00:30'] }],
    records: [],
  };
  mark(state, { planId: 'a', date: '2026-09-09', time: '00:30', status: 'taken' }, now);
  assert.equal(state.records[0].recordedLocal, '2026-09-09T00:59');
});
test('reject other days and arbitrary plans', () => {
  const state = { plans: [], records: [] };
  assert.throws(() =>
    mark(state, { planId: 'other', date: '2026-09-08', time: '08:00', status: 'taken' }, now),
  );
});

test('course validates real dates and order, and keeps optional fields', () => {
  const d = require('../cloudfunctions/api/domain');
  const base = { name: 'A', dose: '1', times: ['08:00'] };
  assert.equal(d.validatePlan({ ...base, startDate: '2028-02-29', note: ' 随餐 ' }).note, '随餐');
  for (const input of [
    { startDate: '2026-02-29' },
    { endDate: '2026-04-31' },
    { startDate: '2026-09-20', endDate: '2026-09-19' },
    { note: 'a'.repeat(201) },
  ])
    assert.throws(() => d.validatePlan({ ...base, ...input }));
  assert.equal(d.validatePlan(base).endDate, '');
});
test('future course schedules beyond four days and includes final local day', () => {
  const d = require('../cloudfunctions/api/domain'),
    zone = { offsetMinutes: 540 };
  const p = {
    id: 'p',
    name: 'A',
    dose: '1',
    active: true,
    times: ['08:00'],
    startDate: '2026-10-01',
    endDate: '2026-10-02',
  };
  assert.equal(d.nextDose([p], Date.parse('2026-09-01T00:00:00Z'), zone).date, '2026-10-01');
  assert.equal(d.nextDose([p], Date.parse('2026-10-01T23:00:00Z') - 1, zone).date, '2026-10-02');
  assert.equal(d.nextDose([p], Date.parse('2026-10-01T23:00:00Z'), zone), null);
  assert.equal(d.inCourse(p, '2026-10-02'), true);
  assert.equal(d.inCourse(p, '2026-10-03'), false);
});
test('mark rejects out-of-course doses and snapshots note', () => {
  const d = require('../cloudfunctions/api/domain'),
    now = Date.parse('2026-09-11T00:00:00Z');
  const p = {
    id: 'p',
    name: 'A',
    dose: '1',
    times: ['08:00'],
    active: true,
    startDate: '2026-09-12',
    note: '按处方',
  };
  const state = { plans: [p], records: [], timezone: { offsetMinutes: 540 } },
    input = { planId: 'p', date: '2026-09-11', time: '08:00', status: 'taken' };
  assert.throws(() => d.mark(state, input, now));
  p.startDate = '2026-09-11';
  d.mark(state, input, now);
  p.note = '修改后';
  assert.equal(state.records[0].note, '按处方');
});
test('manual group requires a clock and validates every medicine with independent courses', () => {
  const { validateGroup } = require('../cloudfunctions/api/domain');
  assert.throws(() => validateGroup({ time: '', medicines: [{ name: 'A', dose: '1' }] }));
  assert.throws(() => validateGroup({ time: '09:00', medicines: [] }));
  assert.throws(() =>
    validateGroup({
      time: '09:00',
      medicines: [
        { name: 'A', dose: '1' },
        { name: 'B', dose: '1', startDate: '2026-10-01', endDate: '2026-09-01' },
      ],
    }),
  );
  const plans = validateGroup({
    time: '11:00',
    medicines: [
      { name: 'A', dose: '1', times: ['09:00'], timeLabels: { '09:00': 'after_breakfast' } },
      { name: 'B', dose: '2', note: '备注' },
    ],
  });
  assert.deepEqual(
    plans.map((p) => p.times),
    [['11:00'], ['11:00']],
  );
  assert.deepEqual(plans[0].timeLabels, {});
  assert.equal(plans[1].note, '备注');
});

test('slot recording preserves existing statuses and snapshots, records pending medicines and replays safely', () => {
  const { markGroup } = require('../cloudfunctions/api/domain');
  const state = {
    timezone: { offsetMinutes: 480 },
    plans: [
      { id: 'a', name: 'A', dose: '1片', note: '备注A', active: true, times: ['08:00', '20:00'] },
      { id: 'b', name: 'B', dose: '半片', note: '备注B', active: true, times: ['08:00'] },
    ],
    records: [],
  };
  mark(state, { planId: 'a', date: '2026-09-08', time: '08:00', status: 'taken' }, now);
  const original = { ...state.records[0] };
  const input = { planIds: ['a', 'b'], date: '2026-09-08', time: '08:00', status: 'skipped' };
  markGroup(state, input, now);
  assert.equal(state.records.length, 2);
  assert.deepEqual(
    state.records.find((r) => r.planId === 'a'),
    original,
  );
  assert.equal(state.records.find((r) => r.planId === 'b').status, 'skipped');
  assert.equal(state.records.find((r) => r.planId === 'b').note, '备注B');
  const before = structuredClone(state.records);
  state.plans[1].dose = '新剂量';
  markGroup(state, { ...input, status: 'taken' }, now);
  assert.deepEqual(state.records, before);
  assert.equal(
    state.records.some((r) => r.time === '20:00'),
    false,
  );
});

test('slot recording rejects invalid members, dates, status and ids without partial mutation', () => {
  const { markGroup } = require('../cloudfunctions/api/domain');
  const state = {
    timezone: { offsetMinutes: 480 },
    plans: [
      { id: 'a', name: 'A', dose: '1', active: true, times: ['08:00'] },
      { id: 'b', name: 'B', dose: '1', active: false, times: ['08:00'] },
    ],
    records: [],
  };
  const input = { planIds: ['a', 'b'], date: '2026-09-08', time: '08:00', status: 'taken' },
    before = JSON.stringify(state);
  for (const changed of [
    {},
    { planIds: ['a', 'missing'] },
    { planIds: ['a', 'a'] },
    { planIds: [] },
    { planIds: 'a' },
    { planIds: ['a'], date: '2026-09-09' },
    { planIds: ['a'], status: 'bad' },
  ]) {
    assert.throws(() => markGroup(state, { ...input, ...changed }, now));
    assert.equal(JSON.stringify(state), before);
  }
});

test('slot edits preserve other times and paused state, validate all rows and support removal plus addition', () => {
  const { planSnapshot, prepareSlotMutation } = require('../cloudfunctions/api/domain');
  const plans = [
      { id: 'a', name: 'A', dose: '1片', note: '备注A', active: true, times: ['09:00', '20:00'] },
      { id: 'b', name: 'B', dose: '半片', active: false, times: ['09:00'] },
      { id: 'c', name: 'C', dose: '1片', active: true, times: ['12:00'] },
    ],
    before = JSON.stringify(plans);
  const expectedPlans = plans.slice(0, 2).map(planSnapshot);
  const input = {
    time: '09:00',
    newTime: '10:00',
    expectedPlans,
    medicines: [
      { ...expectedPlans[0], name: '改名A' },
      { name: 'D', dose: '3片', note: '新增' },
    ],
  };
  const result = prepareSlotMutation(plans, input, 'updateSlot');
  assert.deepEqual(result.plans.find((p) => p.id === 'a').times, ['10:00', '20:00']);
  assert.equal(result.plans.find((p) => p.id === 'a').name, '改名A');
  assert.equal(
    result.plans.some((p) => p.id === 'b'),
    false,
  );
  assert.equal(result.plans.find((p) => p.id === 'c').times[0], '12:00');
  assert.equal(result.plans.find((p) => !p.id).note, '新增');
  assert.equal(JSON.stringify(plans), before);
  const unchanged = prepareSlotMutation(
    plans,
    { time: '09:00', newTime: '09:00', expectedPlans, medicines: expectedPlans },
    'updateSlot',
  );
  assert.equal(unchanged.hasChanges, false);
  assert.equal(unchanged.plans.find((p) => p.id === 'b').active, false);
  const deleted = prepareSlotMutation(plans, { time: '09:00', expectedPlans }, 'deleteSlot');
  assert.deepEqual(deleted.plans.find((p) => p.id === 'a').times, ['20:00']);
  assert.equal(
    deleted.plans.some((p) => p.id === 'b'),
    false,
  );
});

test('slot edits reject stale snapshots, duplicated times, invalid courses and capacity without changing plans', () => {
  const { planSnapshot, prepareSlotMutation } = require('../cloudfunctions/api/domain');
  const plans = [{ id: 'a', name: 'A', dose: '1', active: true, times: ['09:00', '20:00'] }],
    expectedPlans = plans.map(planSnapshot),
    before = JSON.stringify(plans);
  const input = { time: '09:00', newTime: '10:00', expectedPlans, medicines: expectedPlans };
  for (const change of [
    { newTime: '20:00' },
    { expectedPlans: [{ ...expectedPlans[0], dose: 'stale' }] },
    { medicines: [{ ...expectedPlans[0], startDate: '2026-10-10', endDate: '2026-10-08' }] },
    { medicines: [{ ...expectedPlans[0], id: 'other' }] },
  ]) {
    assert.throws(() => prepareSlotMutation(plans, { ...input, ...change }, 'updateSlot'));
    assert.equal(JSON.stringify(plans), before);
  }
  const full = plans.concat(
    Array.from({ length: 19 }, (_, i) => ({
      id: 'p' + i,
      name: '药' + i,
      dose: '1',
      active: true,
      times: ['12:00'],
    })),
  );
  assert.throws(
    () =>
      prepareSlotMutation(
        full,
        { ...input, medicines: expectedPlans.concat({ name: '新增', dose: '1' }) },
        'updateSlot',
      ),
    /20/,
  );
});
