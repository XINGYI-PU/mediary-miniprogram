const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path');
function setup() {
  const readFailures = {};
  let documents = { users: {}, reminders: {}, family: {} },
    identity = 'alice',
    sends = [],
    failure = false,
    queue = Promise.resolve();
  const copy = (x) => (x === undefined ? undefined : structuredClone(x));
  function collection(name, data = documents) {
    return {
      doc(id) {
        return {
          async get() {
            if (readFailures[name]) throw readFailures[name];
            return { data: copy(data[name][id]) };
          },
          async set({ data: value }) {
            if (!value || !Object.keys(value).length)
              throw Object.assign(Error('options.data must not be empty'), { errCode: -1 });
            data[name][id] = { ...copy(value), _id: id };
          },
          async update({ data: value }) {
            if (!data[name][id]) throw Error('document not found');
            Object.assign(data[name][id], copy(value));
          },
          async remove() {
            delete data[name][id];
          },
        };
      },
      where(query) {
        return {
          limit(n) {
            return {
              async get() {
                return {
                  data: Object.values(data[name])
                    .filter((x) => x.status === query.status && x.dueAt <= query.dueAt.lte)
                    .slice(0, n)
                    .map(copy),
                };
              },
            };
          },
        };
      },
    };
  }
  const db = {
    collection: (name) => collection(name),
    command: { lte: (n) => ({ lte: n }) },
    runTransaction(fn) {
      const run = queue.then(async () => {
        const snapshot = copy(documents);
        const result = await fn({
          collection: (name) => ({ doc: (id) => collection(name, snapshot).doc(id) }),
        });
        documents = snapshot;
        return result;
      });
      queue = run.catch(() => {});
      return run;
    },
  };
  const cloud = {
    init() {},
    database: () => db,
    getWXContext: () => ({ OPENID: identity }),
    openapi: {
      subscribeMessage: {
        async send(message) {
          sends.push(message);
          if (failure) throw Error('network uncertain');
          return { errCode: 0 };
        },
      },
    },
  };
  const env = {
    TEMPLATE_ID: 'test',
    SUBSCRIPTION_MODE: 'longterm',
    FIELD_NAME: 'thing1',
    FIELD_DOSE: 'thing2',
    FIELD_TIME: 'time3',
  };
  function load(file) {
    const resolved = path.resolve(file),
      exports = {};
    vm.runInNewContext(fs.readFileSync(resolved, 'utf8'), {
      exports,
      require: (name) =>
        name === 'wx-server-sdk'
          ? cloud
          : name.startsWith('.')
            ? require(path.resolve(path.dirname(resolved), name))
            : require(name),
      process: { env },
      console,
      Date,
    });
    return exports.main;
  }
  return {
    api: load('cloudfunctions/api/index.js'),
    remind: load('cloudfunctions/remind/index.js'),
    user(x) {
      identity = x;
    },
    fail() {
      failure = true;
    },
    docs: () => documents,
    failRead(name, error) {
      readFailures[name] = error;
    },
    sends,
    env,
  };
}

test('manual time group saves all medicines atomically and replays safely', async () => {
  const s = setup(),
    input = {
      requestId: 'rx_manual_group_00001',
      time: '09:00',
      medicines: [
        { name: 'A', dose: '1片', note: '备注A' },
        { name: 'B', dose: '半片', startDate: '2026-09-12', endDate: '2026-10-12' },
      ],
    },
    timezone = { name: 'Asia/Seoul', offsetMinutes: 540 };
  const result = await s.api({ action: 'addGroup', input, timezone });
  assert.equal(result.ok, true);
  assert.equal(result.data.plans.length, 2);
  assert.deepEqual(
    Array.from(result.data.plans, (p) => Array.from(p.times)),
    [['09:00'], ['09:00']],
  );
  assert.equal(result.data.plans[0].note, '备注A');
  assert.equal(result.data.plans[1].endDate, '2026-10-12');
  assert.equal((await s.api({ action: 'addGroup', input, timezone })).data.plans.length, 2);
  const changed = structuredClone(input);
  changed.medicines[1].dose = '2片';
  assert.equal((await s.api({ action: 'addGroup', input: changed, timezone })).ok, false);
  s.user('bob');
  assert.equal((await s.api({ action: 'load' })).data.plans.length, 0);
});
test('invalid or duplicate group cannot create a partial plan or alter reminders', async () => {
  const s = await subscribed(),
    before = structuredClone(s.docs());
  const input = {
    requestId: 'rx_manual_group_00002',
    time: '09:00',
    medicines: [
      { name: 'B', dose: '1片' },
      { name: 'C', dose: '' },
    ],
  };
  assert.equal((await s.api({ action: 'addGroup', input })).ok, false);
  assert.deepEqual(s.docs(), before);
  input.medicines[1] = { name: 'B', dose: '1片' };
  assert.equal((await s.api({ action: 'addGroup', input })).ok, false);
  assert.deepEqual(s.docs(), before);
  input.medicines[1] = { name: 'C', dose: '1片' };
  Object.values(s.docs().reminders)[0].status = 'sending';
  const sending = structuredClone(s.docs());
  assert.equal((await s.api({ action: 'addGroup', input })).ok, false);
  assert.deepEqual(s.docs(), sending);
});
test('cloud isolates identity and rejects missing login', async () => {
  const s = setup();
  assert.equal(
    (await s.api({ action: 'add', input: { name: 'A', dose: '1', times: ['08:00'] } })).ok,
    true,
  );
  s.user('bob');
  assert.equal((await s.api({ action: 'load' })).data.plans.length, 0);
  s.user('');
  assert.equal((await s.api({ action: 'load' })).ok, false);
});
test('breakfast timing labels persist through cloud add, edit and reload', async () => {
  const s = setup(),
    timezone = { name: 'Asia/Seoul', offsetMinutes: 540 };
  const added = await s.api({
    action: 'add',
    timezone,
    input: { name: 'A', dose: '1片', times: ['09:00'], timeLabels: { '09:00': 'after_breakfast' } },
  });
  assert.equal(added.ok, true);
  const id = added.data.plans[0].id;
  const loaded = await s.api({ action: 'load', timezone });
  assert.equal(loaded.data.plans[0].timeLabels['09:00'], 'after_breakfast');
  const edited = await s.api({
    action: 'updatePlan',
    timezone,
    input: { id, times: ['09:30'], timeLabels: { '09:30': 'after_breakfast' } },
  });
  assert.equal(edited.ok, true);
  assert.equal(edited.data.plans[0].timeLabels['09:30'], 'after_breakfast');
  assert.equal(edited.data.plans[0].timeLabels['09:00'], undefined);
});
async function subscribed() {
  const s = setup();
  await s.api({ action: 'add', input: { name: 'A', dose: '1', times: ['08:00', '20:00'] } });
  assert.equal((await s.api({ action: 'subscribe' })).ok, true);
  return s;
}
test('edit preserves identity, paused state and historical snapshots', async () => {
  const s = await subscribed(),
    user = Object.values(s.docs().users)[0],
    id = user.plans[0].id;
  const date = require('../cloudfunctions/api/domain').dateKey(Date.now(), { offsetMinutes: 480 });
  await s.api({ action: 'mark', input: { planId: id, date, time: '08:00', status: 'taken' } });
  await s.api({ action: 'toggle', input: { id } });
  const result = await s.api({
    action: 'updatePlan',
    input: { id, name: '新药名', dose: '2片', times: ['10:00'] },
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.plans.length, 1);
  assert.equal(result.data.plans[0].id, id);
  assert.equal(result.data.plans[0].active, false);
  assert.equal(result.data.records[0].name, 'A');
  assert.equal(result.data.records[0].dose, '1');
  assert.equal((await s.api({ action: 'load' })).data.plans[0].name, '新药名');
});
test('edit cancels affected once reminder and unchanged save preserves it', async () => {
  const s = await subscribed(),
    plan = Object.values(s.docs().users)[0].plans[0];
  Object.values(s.docs().reminders)[0].mode = 'once';
  assert.equal((await s.api({ action: 'updatePlan', input: plan })).ok, true);
  assert.equal(Object.keys(s.docs().reminders).length, 1);
  const result = await s.api({ action: 'updatePlan', input: { ...plan, times: ['11:00'] } });
  assert.equal(result.ok, true);
  assert.equal(result.data.reminder, null);
  assert.equal(Object.keys(s.docs().reminders).length, 0);
});
test('edit rejects invalid values and in-flight changes atomically', async () => {
  const s = await subscribed(),
    plan = Object.values(s.docs().users)[0].plans[0],
    before = structuredClone(s.docs());
  assert.equal(
    (await s.api({ action: 'updatePlan', input: { ...plan, times: ['25:00'] } })).ok,
    false,
  );
  assert.deepEqual(s.docs(), before);
  Object.values(s.docs().reminders)[0].status = 'sending';
  assert.equal(
    (await s.api({ action: 'updatePlan', input: { ...plan, name: 'changed' } })).ok,
    false,
  );
  assert.equal(Object.values(s.docs().users)[0].plans[0].name, 'A');
});
test('edit enforces ownership', async () => {
  const s = await subscribed(),
    plan = Object.values(s.docs().users)[0].plans[0];
  s.user('bob');
  assert.equal(
    (await s.api({ action: 'updatePlan', input: { ...plan, name: 'changed' } })).ok,
    false,
  );
  s.user('alice');
  assert.equal((await s.api({ action: 'load' })).data.plans[0].name, 'A');
});
test('longterm edit recomputes next reminder payload', async () => {
  const s = await subscribed(),
    plan = Object.values(s.docs().users)[0].plans[0];
  const result = await s.api({
    action: 'updatePlan',
    input: { ...plan, name: 'changed', dose: '2片', times: ['11:30'] },
  });
  assert.equal(result.ok, true);
  const job = Object.values(s.docs().reminders)[0];
  assert.equal(job.name, 'changed');
  assert.equal(job.dose, '2片');
  assert.equal(job.time, '11:30');
  assert.equal(job.status, 'pending');
});
test('delete preserves history and cancels affected once reminder', async () => {
  const s = await subscribed(),
    id = Object.values(s.docs().users)[0].plans[0].id;
  Object.values(s.docs().reminders)[0].mode = 'once';
  const date = require('../cloudfunctions/api/domain').dateKey(Date.now(), { offsetMinutes: 480 });
  await s.api({ action: 'mark', input: { planId: id, date, time: '08:00', status: 'taken' } });
  const result = await s.api({ action: 'deletePlan', input: { id } });
  assert.equal(result.ok, true);
  assert.equal(result.data.plans.length, 0);
  assert.equal(result.data.records.length, 1);
  assert.equal(result.data.records[0].name, 'A');
  assert.equal(result.data.reminder, null);
  assert.equal(Object.keys(s.docs().reminders).length, 0);
  assert.equal((await s.api({ action: 'load' })).data.plans.length, 0);
});
test('delete cannot change another account plan', async () => {
  const s = await subscribed(),
    id = Object.values(s.docs().users)[0].plans[0].id;
  s.user('bob');
  assert.equal((await s.api({ action: 'deletePlan', input: { id } })).ok, false);
  s.user('alice');
  assert.equal((await s.api({ action: 'load' })).data.plans.length, 1);
});
test('in-flight reminder blocks affected deletion atomically', async () => {
  const s = await subscribed(),
    id = Object.values(s.docs().users)[0].plans[0].id;
  Object.values(s.docs().reminders)[0].status = 'sending';
  assert.equal((await s.api({ action: 'deletePlan', input: { id } })).ok, false);
  assert.equal(Object.values(s.docs().users)[0].plans.length, 1);
  assert.equal(Object.values(s.docs().reminders)[0].status, 'sending');
});
test('delete unrelated plan preserves pending notification', async () => {
  const s = await subscribed();
  Object.values(s.docs().users)[0].plans.push({
    id: 'unrelated',
    name: 'B',
    dose: '1',
    times: ['09:00'],
    active: false,
  });
  const job = structuredClone(Object.values(s.docs().reminders)[0]);
  assert.equal((await s.api({ action: 'deletePlan', input: { id: 'unrelated' } })).ok, true);
  assert.deepEqual(Object.values(s.docs().reminders)[0], job);
});
test('longterm reminder continues with remaining plans after deletion', async () => {
  const s = await subscribed(),
    state = Object.values(s.docs().users)[0],
    id = state.plans[0].id;
  state.plans.push({ id: 'remaining', name: 'B', dose: '1', times: ['09:00'], active: true });
  assert.equal((await s.api({ action: 'deletePlan', input: { id } })).ok, true);
  const job = Object.values(s.docs().reminders)[0];
  assert.equal(job.status, 'pending');
  assert.deepEqual(job.planIds, ['remaining']);
});
test('longterm advances after send and duplicate invocation does not resend', async () => {
  const s = await subscribed();
  Object.values(s.docs().reminders)[0].dueAt = Date.now() - 1000;
  s.user('');
  await Promise.all([s.remind(), s.remind()]);
  assert.equal(s.sends.length, 1);
  const j = Object.values(s.docs().reminders)[0];
  assert.equal(j.status, 'pending');
  assert.ok(j.dueAt > Date.now());
  assert.equal(j.lastStatus, 'sent');
});
test('uncertain send stops instead of duplicating notification', async () => {
  const s = await subscribed();
  Object.values(s.docs().reminders)[0].dueAt = Date.now() - 1000;
  s.fail();
  s.user('');
  await s.remind();
  await s.remind();
  assert.equal(s.sends.length, 1);
  assert.equal(Object.values(s.docs().reminders)[0].status, 'unknown');
});
test('client cannot invoke scheduler', async () => {
  const s = setup();
  await assert.rejects(s.remind(), /服务端/);
});
test('cancel and clear remove notification tasks and personal state', async () => {
  const s = await subscribed();
  assert.equal((await s.api({ action: 'cancel' })).ok, true);
  assert.equal(Object.keys(s.docs().reminders).length, 0);
  await s.api({ action: 'subscribe' });
  assert.equal((await s.api({ action: 'clear' })).ok, true);
  assert.equal(Object.keys(s.docs().reminders).length, 0);
  assert.equal(Object.keys(s.docs().users).length, 0);
});
test('one-time mode does not schedule another message', async () => {
  const s = setup();
  s.env.SUBSCRIPTION_MODE = 'once';
  await s.api({ action: 'add', input: { name: 'A', dose: '1', times: ['08:00'] } });
  await s.api({ action: 'subscribe' });
  Object.values(s.docs().reminders)[0].dueAt = Date.now() - 1000;
  s.user('');
  await s.remind();
  assert.equal(Object.values(s.docs().reminders)[0].status, 'sent');
});
test('expired longterm task skips stale message and advances', async () => {
  const s = await subscribed();
  Object.values(s.docs().reminders)[0].dueAt = Date.now() - 700000;
  s.user('');
  await s.remind();
  assert.equal(s.sends.length, 0);
  assert.equal(Object.values(s.docs().reminders)[0].status, 'pending');
  assert.ok(Object.values(s.docs().reminders)[0].dueAt > Date.now());
});
test('phone timezone sync rebases pending once reminder without sending', async () => {
  const s = await subscribed();
  Object.values(s.docs().reminders)[0].mode = 'once';
  const zone = { name: 'Asia/Seoul', offsetMinutes: 540 };
  const response = await s.api({ action: 'load', timezone: zone });
  assert.equal(response.ok, true);
  assert.deepEqual(response.data.timezone, zone);
  const job = Object.values(s.docs().reminders)[0];
  assert.equal(job.mode, 'once');
  assert.equal(job.status, 'pending');
  assert.deepEqual(job.timezone, zone);
  const expected = require('../cloudfunctions/api/domain').nextDose(
    response.data.plans,
    Date.now(),
    zone,
  );
  assert.equal(job.dueAt, expected.dueAt);
  assert.equal(s.sends.length, 0);
});
test('invalid timezone is rejected without changing state', async () => {
  const s = await subscribed();
  const before = structuredClone(s.docs());
  assert.equal((await s.api({ action: 'load', timezone: { offsetMinutes: 2000 } })).ok, false);
  assert.deepEqual(s.docs(), before);
});

test('family invitation requires owner confirmation and only shares today projection', async () => {
  const s = setup();
  await s.api({
    action: 'add',
    input: { name: 'A', dose: '1片', times: ['08:00'] },
    timezone: { offsetMinutes: 540 },
  });
  const invited = await s.api({ action: 'familyInvite', input: { ownerLabel: '妈妈' } });
  assert.equal(invited.ok, true);
  const token = invited.data.outgoing.token;
  assert.equal(
    (await s.api({ action: 'familyClaim', input: { token, memberLabel: '本人' } })).ok,
    false,
  );
  s.user('bob');
  assert.equal((await s.api({ action: 'familyView', input: { token } })).ok, false);
  assert.equal(
    (await s.api({ action: 'familyClaim', input: { token, memberLabel: '女儿' } })).ok,
    true,
  );
  assert.equal((await s.api({ action: 'familyView', input: { token } })).ok, false);
  assert.equal((await s.api({ action: 'familyConfirm', input: { token } })).ok, false);
  s.user('alice');
  assert.equal((await s.api({ action: 'familyConfirm', input: { token } })).ok, true);
  s.user('bob');
  const view = await s.api({ action: 'familyView', input: { token } });
  assert.equal(view.ok, true);
  assert.equal(view.data.today[0].name, 'A');
  assert.equal(view.data.today[0].statusText, '尚未记录');
  assert.equal(view.data.records, undefined);
  assert.equal(view.data.reminder, undefined);
  assert.equal(view.data.today[0].planId, undefined);
  assert.equal(view.data.owner, undefined);
  s.user('mallory');
  for (const action of ['familyView', 'familyConfirm', 'familyRevoke', 'familyClaim'])
    assert.equal((await s.api({ action, input: { token, memberLabel: '陌生人' } })).ok, false);
  s.user('alice');
  assert.equal((await s.api({ action: 'familyRevoke', input: { token } })).ok, true);
  s.user('bob');
  assert.equal((await s.api({ action: 'familyView', input: { token } })).ok, false);
});

test('family expiry, one slot and owner deletion revoke access', async () => {
  const s = setup();
  await s.api({ action: 'load' });
  const first = (await s.api({ action: 'familyInvite', input: { ownerLabel: '妈妈' } })).data
    .outgoing.token;
  assert.equal((await s.api({ action: 'familyInvite', input: { ownerLabel: '妈妈' } })).ok, false);
  s.docs().family['i_' + first].expiresAt = Date.now() - 1;
  s.user('bob');
  assert.equal(
    (await s.api({ action: 'familyClaim', input: { token: first, memberLabel: '女儿' } })).ok,
    false,
  );
  s.user('alice');
  const token = (await s.api({ action: 'familyInvite', input: { ownerLabel: '妈妈' } })).data
    .outgoing.token;
  s.user('bob');
  await s.api({ action: 'familyClaim', input: { token, memberLabel: '女儿' } });
  s.user('alice');
  await s.api({ action: 'familyConfirm', input: { token } });
  assert.equal((await s.api({ action: 'clear' })).ok, true);
  s.user('bob');
  assert.equal((await s.api({ action: 'familyView', input: { token } })).ok, false);
  s.user('alice');
  await s.api({ action: 'load' });
  s.user('bob');
  assert.equal((await s.api({ action: 'familyView', input: { token } })).ok, false);
});

test('one invite cannot be claimed twice and member can withdraw', async () => {
  const s = setup();
  const token = (await s.api({ action: 'familyInvite', input: { ownerLabel: '爸爸' } })).data
    .outgoing.token;
  s.user('bob');
  assert.equal(
    (await s.api({ action: 'familyClaim', input: { token, memberLabel: '儿子' } })).ok,
    true,
  );
  s.user('charlie');
  assert.equal(
    (await s.api({ action: 'familyClaim', input: { token, memberLabel: '其他人' } })).ok,
    false,
  );
  s.user('bob');
  assert.equal((await s.api({ action: 'familyRevoke', input: { token } })).ok, true);
  s.user('alice');
  assert.equal((await s.api({ action: 'familyConfirm', input: { token } })).ok, false);
  assert.equal((await s.api({ action: 'familyInvite', input: { ownerLabel: '爸爸' } })).ok, true);
});

test('course edit cancels exhausted longterm job; older clients preserve dates and notes', async () => {
  const s = await subscribed(),
    p = Object.values(s.docs().users)[0].plans[0];
  let result = await s.api({
    action: 'updatePlan',
    input: { ...p, startDate: '2020-01-01', endDate: '2020-01-02', note: '备注' },
  });
  assert.equal(result.ok, true);
  assert.equal(Object.keys(s.docs().reminders).length, 0);
  result = await s.api({
    action: 'updatePlan',
    input: { id: p.id, name: 'changed', dose: p.dose, times: p.times },
  });
  assert.equal(result.data.plans[0].endDate, '2020-01-02');
  assert.equal(result.data.plans[0].note, '备注');
});
test('scheduler cancels a stale job outside course without sending', async () => {
  const s = await subscribed(),
    user = Object.values(s.docs().users)[0],
    job = Object.values(s.docs().reminders)[0];
  user.plans[0].endDate = '2020-01-01';
  job.dueAt = Date.now() - 1000;
  job.mode = 'once';
  s.user('');
  await s.remind();
  assert.equal(s.sends.length, 0);
  assert.equal(Object.values(s.docs().reminders)[0].status, 'cancelled');
});

test('batch import is atomic, idempotent and rejects unconfirmed or duplicate plans', async () => {
  const s = setup(),
    plan = { name: 'imported', dose: '1片', times: ['09:00'], confirmed: true, dailyFixed: true };
  const input = { importId: 'rx_test_batch_12345', plans: [plan, { ...plan, name: 'second' }] };
  let result = await s.api({ action: 'importPlans', input });
  assert.equal(result.ok, true);
  assert.equal(result.data.plans.length, 2);
  const ids = result.data.plans.map((p) => p.id);
  result = await s.api({ action: 'importPlans', input });
  assert.equal(result.ok, true);
  assert.equal(JSON.stringify(result.data.plans.map((p) => p.id)), JSON.stringify(ids));
  assert.equal(
    (await s.api({ action: 'importPlans', input: { ...input, plans: [plan] } })).ok,
    false,
  );
  assert.equal(
    (await s.api({ action: 'importPlans', input: { ...input, importId: 'rx_test_other_12345' } }))
      .ok,
    false,
  );
  assert.equal(
    (
      await s.api({
        action: 'importPlans',
        input: {
          importId: 'rx_bad_batch_12345',
          plans: [
            { ...plan, name: 'third' },
            { ...plan, name: 'fourth', confirmed: false },
          ],
        },
      })
    ).ok,
    false,
  );
  assert.equal(Object.values(s.docs().users)[0].plans.length, 2);
  s.user('bob');
  assert.equal((await s.api({ action: 'importPlans', input })).ok, true);
});
test('batch import rolls back while a reminder is sending', async () => {
  const s = await subscribed();
  Object.values(s.docs().reminders)[0].status = 'sending';
  const result = await s.api({
    action: 'importPlans',
    input: {
      importId: 'rx_busy_batch_12345',
      plans: [{ name: 'new', dose: '1', times: ['10:00'], confirmed: true, dailyFixed: true }],
    },
  });
  assert.equal(result.ok, false);
  assert.equal(Object.values(s.docs().users)[0].plans.length, 1);
  assert.equal(Object.values(s.docs().users)[0].importReceipts, undefined);
});

test('cloud slot recording atomically saves all medicines and retry cannot duplicate or overwrite', async () => {
  const s = setup(),
    timezone = { offsetMinutes: 540 };
  const added = await s.api({
    action: 'addGroup',
    timezone,
    input: {
      requestId: 'rx_record_slot_00001',
      time: '09:00',
      medicines: [
        { name: 'A', dose: '1片', note: '备注A' },
        { name: 'B', dose: '半片', note: '备注B' },
      ],
    },
  });
  const planIds = added.data.plans.map((p) => p.id),
    date = require('../cloudfunctions/api/domain').dateKey(Date.now(), timezone),
    input = { planIds, date, time: '09:00', status: 'taken' };
  const result = await s.api({ action: 'markGroup', timezone, input });
  assert.equal(result.ok, true);
  assert.equal(result.data.records.length, 2);
  assert.equal(
    result.data.records.every((r) => r.status === 'taken'),
    true,
  );
  assert.equal(result.data.records.find((r) => r.name === 'B').dose, '半片');
  const records = structuredClone(result.data.records);
  const repeated = await s.api({
    action: 'markGroup',
    timezone,
    input: { ...input, status: 'skipped' },
  });
  assert.equal(repeated.ok, true);
  assert.deepEqual(repeated.data.records, records);
  s.user('bob');
  const before = structuredClone(s.docs());
  assert.equal((await s.api({ action: 'markGroup', timezone, input })).ok, false);
  assert.deepEqual(s.docs(), before);
});

test('cloud slot recording with an invalid medicine rolls back every record and reminder change', async () => {
  const s = await subscribed(),
    first = Object.values(s.docs().users)[0].plans[0];
  const added = await s.api({ action: 'add', input: { name: 'B', dose: '1', times: ['12:00'] } }),
    second = added.data.plans[1];
  await s.api({ action: 'subscribe' });
  const before = structuredClone(s.docs());
  const input = {
    planIds: [first.id, second.id],
    date: require('../cloudfunctions/api/domain').dateKey(Date.now(), { offsetMinutes: 480 }),
    time: '08:00',
    status: 'taken',
  };
  assert.equal((await s.api({ action: 'markGroup', input })).ok, false);
  assert.deepEqual(s.docs(), before);
});

async function slotFixture() {
  const s = setup(),
    timezone = { offsetMinutes: 540 };
  s.env.SUBSCRIPTION_MODE = 'once';
  const created = await s.api({
    action: 'addGroup',
    timezone,
    input: {
      requestId: 'rx_slot_fixture_0001',
      time: '09:00',
      medicines: [
        { name: 'A', dose: '1片', note: '备注A' },
        { name: 'B', dose: '半片', note: '备注B' },
      ],
    },
  });
  const id = created.data.plans[0].id;
  const updated = await s.api({
    action: 'updatePlan',
    timezone,
    input: { id, times: ['09:00', '20:00'] },
  });
  return {
    s,
    timezone,
    plans: updated.data.plans,
    expectedPlans: updated.data.plans.map(require('../cloudfunctions/api/domain').planSnapshot),
  };
}

test('cloud slot edit is atomic and replay returns latest state without reverting later edits', async () => {
  const { s, timezone, plans, expectedPlans } = await slotFixture();
  const input = {
    requestId: 'slot_edit_request_0001',
    time: '09:00',
    newTime: '10:00',
    expectedPlans,
    medicines: expectedPlans.map((p) => ({ ...p, dose: '2片' })),
  };
  const first = await s.api({ action: 'updateSlot', timezone, input });
  assert.equal(first.ok, true);
  assert.equal(first.data.plans.length, 2);
  assert.deepEqual(first.data.plans[0].times, ['10:00', '20:00']);
  assert.equal(first.data.plans[1].dose, '2片');
  await s.api({ action: 'updatePlan', timezone, input: { id: plans[0].id, name: '后续改名' } });
  const replay = await s.api({ action: 'updateSlot', timezone, input });
  assert.equal(replay.ok, true);
  assert.equal(replay.data.plans[0].name, '后续改名');
  assert.equal(replay.data.slotReceipts.length, 1);
  const before = structuredClone(s.docs());
  assert.equal(
    (await s.api({ action: 'updateSlot', timezone, input: { ...input, newTime: '11:00' } })).ok,
    false,
  );
  assert.deepEqual(s.docs(), before);
});

test('cloud slot deletion keeps other times and history, preserves unrelated reminder and replays safely', async () => {
  const { s, timezone, plans, expectedPlans } = await slotFixture(),
    date = require('../cloudfunctions/api/domain').dateKey(Date.now(), timezone);
  await s.api({
    action: 'markGroup',
    timezone,
    input: { planIds: plans.map((p) => p.id), date, time: '09:00', status: 'taken' },
  });
  await s.api({ action: 'subscribe', timezone });
  const job = Object.values(s.docs().reminders)[0];
  job.time = '20:00';
  job.planIds = [plans[0].id];
  job.planId = plans[0].id;
  const reminder = structuredClone(s.docs().reminders);
  const input = { requestId: 'slot_delete_request_01', time: '09:00', expectedPlans };
  const result = await s.api({ action: 'deleteSlot', timezone, input });
  assert.equal(result.ok, true);
  assert.equal(result.data.plans.length, 1);
  assert.deepEqual(result.data.plans[0].times, ['20:00']);
  assert.equal(result.data.records.length, 2);
  assert.deepEqual(s.docs().reminders, reminder);
  assert.equal((await s.api({ action: 'deleteSlot', timezone, input })).ok, true);
  assert.equal(Object.values(s.docs().users)[0].slotReceipts.length, 1);
});

test('cloud slot changes reject another account, stale state and sending reminders with no partial write', async () => {
  const { s, timezone, plans, expectedPlans } = await slotFixture();
  const input = {
    requestId: 'slot_block_request_001',
    time: '09:00',
    newTime: '10:00',
    expectedPlans,
    medicines: expectedPlans,
  };
  s.user('bob');
  let before = structuredClone(s.docs());
  assert.equal((await s.api({ action: 'updateSlot', timezone, input })).ok, false);
  assert.deepEqual(s.docs(), before);
  s.user('alice');
  await s.api({ action: 'subscribe', timezone });
  const job = Object.values(s.docs().reminders)[0];
  job.time = '09:00';
  job.planIds = plans.map((p) => p.id);
  job.status = 'sending';
  before = structuredClone(s.docs());
  assert.equal((await s.api({ action: 'updateSlot', timezone, input })).ok, false);
  assert.equal(
    (
      await s.api({
        action: 'deleteSlot',
        timezone,
        input: { requestId: 'slot_block_delete_001', time: '09:00', expectedPlans },
      })
    ).ok,
    false,
  );
  assert.deepEqual(s.docs(), before);
  job.status = 'pending';
  await s.api({ action: 'updatePlan', timezone, input: { id: plans[1].id, dose: '3片' } });
  before = structuredClone(s.docs());
  assert.equal((await s.api({ action: 'updateSlot', timezone, input })).ok, false);
  assert.deepEqual(s.docs(), before);
});

test('clear succeeds without a family collection, including document-prefixed missing-collection errors', async () => {
  const s = await subscribed();
  s.failRead(
    'family',
    Object.assign(Error('document.get:fail database collection not exists'), {
      code: 'DATABASE_COLLECTION_NOT_EXIST',
    }),
  );
  const result = await s.api({ action: 'clear' });
  assert.equal(result.ok, true);
  assert.equal(Object.keys(s.docs().users).length, 0);
  assert.equal(Object.keys(s.docs().reminders).length, 0);
  assert.equal((await s.api({ action: 'familyLoad' })).ok, false);
});
test('clear rejects family permission or network failures and rolls back user and reminder deletion', async () => {
  for (const error of [
    Object.assign(Error('permission denied'), { code: 'DATABASE_PERMISSION_DENIED' }),
    Object.assign(Error('document.get permission denied: collection not exists'), {
      code: 'DATABASE_PERMISSION_DENIED',
    }),
    Object.assign(Error('network timeout'), { code: 'NETWORK' }),
  ]) {
    const s = await subscribed(),
      before = structuredClone(s.docs());
    s.failRead('family', error);
    const result = await s.api({ action: 'clear' });
    assert.equal(result.ok, false);
    assert.equal(result.error, '家人共享数据暂时无法清理，请稍后重试');
    assert.deepEqual(s.docs(), before);
  }
});
test('clear removes an empty family profile but refuses during an in-flight reminder', async () => {
  const s = await subscribed(),
    uid = Object.keys(s.docs().users)[0];
  s.docs().family['p_' + uid] = { _id: 'p_' + uid };
  Object.values(s.docs().reminders)[0].status = 'sending';
  const before = structuredClone(s.docs());
  assert.equal((await s.api({ action: 'clear' })).ok, false);
  assert.deepEqual(s.docs(), before);
  Object.values(s.docs().reminders)[0].status = 'pending';
  assert.equal((await s.api({ action: 'clear' })).ok, true);
  assert.equal(Object.keys(s.docs().family).length, 0);
});

async function sharedFixture() {
  const s = await subscribed();
  const token = (await s.api({ action: 'familyInvite', input: { ownerLabel: 'A' } })).data.outgoing
    .token;
  s.user('bob');
  await s.api({ action: 'add', input: { name: 'B药', dose: '1片', times: ['12:00'] } });
  await s.api({ action: 'familyClaim', input: { token, memberLabel: 'B' } });
  s.user('alice');
  await s.api({ action: 'familyConfirm', input: { token } });
  return { s, token };
}
test('clearing an active family relation removes the empty counterpart index and preserves their medication data', async () => {
  const { s, token } = await sharedFixture(),
    bobUid = Object.keys(s.docs().users).find((id) => s.docs().users[id].plans[0].name === 'B药'),
    bobData = structuredClone(s.docs().users[bobUid]);
  const result = await s.api({ action: 'clear' });
  assert.equal(result.ok, true);
  assert.equal(Object.keys(s.docs().family).length, 0);
  assert.deepEqual(s.docs().users[bobUid], bobData);
  assert.equal(Object.keys(s.docs().users).length, 1);
  assert.equal(Object.keys(s.docs().reminders).length, 0);
  s.user('bob');
  assert.equal((await s.api({ action: 'familyView', input: { token } })).ok, false);
});
test('clearing reciprocal sharing merges both counterpart changes before writing', async () => {
  const { s } = await sharedFixture();
  s.user('bob');
  const second = (await s.api({ action: 'familyInvite', input: { ownerLabel: 'B' } })).data.outgoing
    .token;
  s.user('alice');
  await s.api({ action: 'familyClaim', input: { token: second, memberLabel: 'A' } });
  s.user('bob');
  await s.api({ action: 'familyConfirm', input: { token: second } });
  s.user('alice');
  assert.equal((await s.api({ action: 'clear' })).ok, true);
  assert.equal(Object.keys(s.docs().family).length, 0);
});
test('clearing a shared owner preserves the counterpart unrelated outgoing relation', async () => {
  const { s, token } = await sharedFixture();
  s.user('bob');
  const other = (await s.api({ action: 'familyInvite', input: { ownerLabel: 'B' } })).data.outgoing
    .token;
  s.user('charlie');
  await s.api({ action: 'familyClaim', input: { token: other, memberLabel: 'C' } });
  s.user('bob');
  await s.api({ action: 'familyConfirm', input: { token: other } });
  s.user('alice');
  assert.equal((await s.api({ action: 'clear' })).ok, true);
  assert.equal(s.docs().family['i_' + token], undefined);
  assert.equal(s.docs().family['i_' + other].status, 'active');
  const member = Object.values(s.docs().family).find((p) => p.outgoing === other);
  assert.equal(member.incoming, undefined);
  s.user('charlie');
  const view = await s.api({ action: 'familyView', input: { token: other } });
  assert.equal(view.ok, true);
  assert.equal(view.data.today[0].name, 'B药');
});
