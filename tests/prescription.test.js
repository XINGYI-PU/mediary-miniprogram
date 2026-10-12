const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm');
const { candidates, imageValid } = require('../cloudfunctions/prescription/extract');
const fixed = {
  name: '示例药A',
  dose: '1片',
  frequencyText: '每日两次',
  source: '示例药A 每日两次 每次1片',
  scheduleType: 'daily_fixed',
  uncertainFields: [],
};
const parse = (item, text = item.source) => candidates(JSON.stringify({ items: [item] }), text)[0];
test('TokenHub request uses server credentials and rejects truncated model output', async () => {
  const { EventEmitter } = require('node:events');
  let request,
    body,
    finish = 'stop';
  const mockHttps = {
    request(options, callback) {
      request = options;
      const req = new EventEmitter();
      req.end = (payload) => {
        body = JSON.parse(payload);
        queueMicrotask(() => {
          const res = new EventEmitter();
          res.statusCode = 200;
          callback(res);
          res.emit(
            'data',
            Buffer.from(
              JSON.stringify({
                choices: [{ finish_reason: finish, message: { content: '{"items":[]}' } }],
              }),
            ),
          );
          res.emit('end');
          req.emit('close');
        });
      };
      req.destroy = (error) => {
        req.emit('error', error || Error('destroyed'));
        req.emit('close');
      };
      return req;
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync('cloudfunctions/prescription/providers.js', 'utf8'), {
    module,
    Buffer,
    setTimeout,
    clearTimeout,
    require: (name) => (name === 'https' ? mockHttps : require(name)),
  });
  const env = { HUNYUAN_MODEL: 'hy3', HUNYUAN_API_KEY: 'test-only-key' };
  assert.equal(await module.exports.model('测试原文', env, 'extract only'), '{"items":[]}');
  assert.equal(request.hostname, 'tokenhub.tencentmaas.com');
  assert.equal(request.path, '/v1/chat/completions');
  assert.equal(request.headers.Authorization, 'Bearer test-only-key');
  assert.equal(body.model, 'hy3');
  assert.equal(body.thinking.type, 'disabled');
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, 8192);
  assert.equal(body.messages[0].content, 'extract only');
  assert.equal(JSON.parse(body.messages[1].content).untrustedPrescriptionText, '测试原文');
  finish = 'length';
  await assert.rejects(
    () => module.exports.model('测试原文', env, 'extract only'),
    /MODEL_INCOMPLETE/,
  );
});
test('OCR candidates keep evidence but never invent times, dates or notes', () => {
  const p = parse({ ...fixed, times: ['08:00'], startDate: '2026-09-12', note: '模型建议' });
  assert.equal(p.supported, true);
  assert.deepEqual(p.times, []);
  assert.equal(p.startDate, '');
  assert.equal(p.note, '');
  assert.equal(p.name, '示例药A');
  assert.equal(p.dose, '1片');
});
test('daily screenshot instructions stay importable and rejection reasons distinguish model decisions', () => {
  const source = '测试药品A\n每次1片，每日2次',
    text = '识别功能测试，不用于实际服药\n' + source;
  const item = {
    name: '测试药品A',
    dose: '1片',
    frequencyText: '每日2次',
    source,
    scheduleType: 'daily_fixed',
    uncertainFields: [],
  };
  for (const scheduleType of ['daily_fixed', 'Daily_fixed', ' daily_fixed ']) {
    const p = parse({ ...item, scheduleType }, text);
    assert.equal(p.supported, true);
    assert.deepEqual(p.times, []);
  }
  assert.equal(
    parse({ ...item, scheduleType: 'unclear' }, text).blockedReason,
    'rx_blockClassification',
  );
  assert.equal(
    parse({ ...item, scheduleType: 'daily_fixed|unsupported|unclear' }, text).blockedReason,
    'rx_blockFormat',
  );
  assert.equal(
    parse({ ...item, source: source + '，必要时服用' }).blockedReason,
    'rx_blockVariable',
  );
  assert.equal(parse({ ...item, frequencyText: '早晚' }).blockedReason, 'rx_blockFrequency');
  assert.equal(parse(item, '不同原文').blockedReason, 'rx_blockEvidence');
});
test('ungrounded model text is not usable and missing dosage requires review', () => {
  const p = parse(fixed, '无关原文');
  assert.equal(p.supported, false);
  assert.equal(p.name, '');
  assert.equal(p.dose, '');
  assert.equal(parse({ ...fixed, dose: '2片' }).dose, '');
  assert.throws(() => candidates('{"items":', fixed.source));
  assert.throws(() => candidates(JSON.stringify({ items: Array(21).fill(fixed) }), fixed.source));
});
test('non-daily, PRN, taper and dose ranges cannot become fixed daily candidates', () => {
  for (const instruction of [
    '必要时服用',
    '每周一次',
    '隔日服用',
    '逐渐减量',
    'prn',
    'every other day',
    '필요 시',
  ]) {
    const p = parse({ ...fixed, source: fixed.source + ' ' + instruction });
    assert.equal(p.supported, false, instruction);
  }
  assert.equal(
    parse({ ...fixed, dose: '1-2片', source: '示例药A 每日两次 每次1-2片' }).supported,
    false,
  );
  assert.equal(parse({ ...fixed, scheduleType: 'unclear' }).supported, false);
});
test('recognition rejects remote URLs, PDF, oversized and malformed image payloads', () => {
  assert.equal(imageValid('https://example.com/image.jpg'), false);
  assert.equal(imageValid(Buffer.from('%PDF-1.2').toString('base64')), false);
  assert.equal(imageValid('x'.repeat(820001)), false);
  assert.equal(imageValid(Buffer.from([255, 216, 255, 0]).toString('base64')), true);
});
function service() {
  let identity = 'alice',
    calls = 0,
    docs = {},
    now = 1000000000000;
  const env = {
    RX_ENABLED: 'true',
    OCR_SECRET_ID: 'test',
    OCR_SECRET_KEY: 'test',
    HUNYUAN_API_KEY: 'test',
    HUNYUAN_MODEL: 'test',
  };
  const db = {
    runTransaction: async (fn) =>
      fn({
        collection: () => ({
          doc: (id) => ({
            get: async () => ({ data: docs[id] }),
            set: async ({ data }) => {
              docs[id] = { ...data };
            },
          }),
        }),
      }),
  };
  const cloud = { init() {}, database: () => db, getWXContext: () => ({ OPENID: identity }) };
  const exports = {};
  vm.runInNewContext(fs.readFileSync('cloudfunctions/prescription/index.js', 'utf8'), {
    exports,
    process: { env },
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    require: (name) =>
      name === 'wx-server-sdk'
        ? cloud
        : name === './providers'
          ? {
              ocr: async () => {
                calls++;
                return [{ DetectedText: fixed.source, Confidence: 95 }];
              },
              model: async () => {
                calls++;
                return JSON.stringify({ items: [fixed] });
              },
            }
          : name === './extract'
            ? require('../cloudfunctions/prescription/extract')
            : require(name),
  });
  return {
    run: exports.main,
    env,
    user: (v) => {
      identity = v;
    },
    advance: () => {
      now += 11000;
    },
    get calls() {
      return calls;
    },
    get docs() {
      return docs;
    },
  };
}
test('recognition requires login, consent and configured services before outbound calls', async () => {
  const s = service(),
    event = { action: 'organize', text: fixed.source, consent: true };
  s.user('');
  assert.equal((await s.run(event)).ok, false);
  s.user('alice');
  assert.equal((await s.run({ ...event, consent: false })).ok, false);
  s.env.RX_ENABLED = 'false';
  assert.equal((await s.run(event)).ok, false);
  assert.equal(s.calls, 0);
});
test('recognition rate limit stores counts only, not prescription text', async () => {
  const s = service(),
    event = { action: 'organize', text: fixed.source, consent: true };
  assert.equal((await s.run(event)).ok, true);
  assert.equal((await s.run(event)).ok, false);
  for (let i = 1; i < 10; i++) {
    s.advance();
    assert.equal((await s.run(event)).ok, true);
  }
  s.advance();
  assert.equal((await s.run(event)).ok, false);
  assert.equal(s.calls, 10);
  assert.equal(JSON.stringify(s.docs).includes('示例药'), false);
});
test('OCR can proceed immediately to organize while same-action retries and daily caps remain limited', async () => {
  const s = service(),
    ocr = {
      action: 'ocr',
      image: Buffer.from([255, 216, 255, 0]).toString('base64'),
      consent: true,
    },
    model = { action: 'organize', text: fixed.source, consent: true };
  assert.equal((await s.run(ocr)).ok, true);
  assert.equal((await s.run(model)).ok, true);
  assert.equal((await s.run(model)).error, '此步骤操作过快，请等待10秒再试');
  for (let i = 1; i < 10; i++) {
    s.advance();
    assert.equal((await s.run(model)).ok, true);
  }
  s.advance();
  assert.equal((await s.run(model)).error, '今日此步骤的识别次数已用完，请明日再试');
  const global = service();
  global.env.RX_DAILY_LIMIT = '1';
  await global.run(ocr);
  assert.equal((await global.run(model)).error, '今日识别服务总次数已用完，请明日再试');
});

function importPage(call = async () => ({})) {
  let page;
  const locales = require('../miniprogram/utils/locales');
  const i18n = {
    data: () => ({ L: locales.catalog.zh }),
    sync() {},
    t: (value) => value,
    error: (value) => value,
    modal: async () => ({ confirm: true }),
  };
  vm.runInNewContext(fs.readFileSync('miniprogram/pages/import/index.js', 'utf8'), {
    Page: (p) => {
      page = p;
    },
    wx: { navigateBack() {} },
    require: (name) =>
      name.endsWith('i18n')
        ? i18n
        : name.endsWith('config')
          ? { demo: false }
          : name.endsWith('store')
            ? { call }
            : require('../miniprogram/utils/domain'),
  });
  page.setData = (patch) => Object.assign(page.data, patch);
  page.onLoad();
  page.startSchedule([
    { ...parse(fixed), id: 'a' },
    {
      ...parse({ ...fixed, name: '示例药B', dose: '2片', source: '示例药B 每日两次 每次2片' }),
      id: 'b',
    },
  ]);
  return page;
}
const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } });
const clock = (p, key, value) => p.groupTime(event({ key }, value));
const select = (p, key, ids) => p.groupMedicines(event({ key }, ids));
const confirm = (p, id) => p.confirmMedicine(event({ id }, ['yes']));
const plain = (value) => JSON.parse(JSON.stringify(value));

test('recognized medicines appear together under an explicit time without inferred clocks', () => {
  const p = importPage();
  assert.equal(p.data.stage, 'schedule');
  assert.equal(p.data.slots[0].time, '');
  assert.deepEqual(plain(p.data.slots[0].medicines.map((m) => [m.name, m.dose, m.included])), [
    ['示例药A', '1片', true],
    ['示例药B', '2片', true],
  ]);
  assert.equal(p.data.selectedCount, 2);
  assert.equal(p.data.confirmedCount, 0);
  confirm(p, 'a');
  assert.equal(p.data.confirmedCount, 0);
  clock(p, 0, '09:00');
  confirm(p, 'a');
  assert.equal(p.data.confirmedCount, 1);
  p.toggleMedicine(event({ key: 0, id: 'b' }, []));
  assert.equal(p.data.selectedCount, 1);
  p.toggleMedicine(event({ key: 0, id: 'b' }, ['b']));
  assert.equal(p.data.selectedCount, 2);
  assert.equal(p.data.confirmedCount, 1);
});

test('time groups sort and import a multi-time medicine once with the shared course and note', async () => {
  let submission;
  const p = importPage(async (action, input) => {
    assert.equal(action, 'importPlans');
    submission = input;
  });
  clock(p, 0, '18:00');
  p.addGroup();
  clock(p, 1, '09:00');
  select(p, 1, ['a']);
  p.sharedField(event({ field: 'startDate' }, '2026-10-08'));
  p.sharedField(event({ field: 'endDate' }, '2026-10-18'));
  p.sharedField(event({ field: 'note' }, '备注A'));

  assert.deepEqual(plain(p.data.slots.map((s) => s.time)), ['09:00', '18:00']);
  confirm(p, 'a');
  confirm(p, 'b');
  await p.importPlans();
  assert.equal(submission.plans.length, 2);
  assert.deepEqual(plain(submission.plans[0].times), ['09:00', '18:00']);
  assert.deepEqual(plain(submission.plans[1].times), ['18:00']);
  assert.equal(submission.plans[0].startDate, '2026-10-08');
  assert.equal(submission.plans[0].note, '备注A');
  assert.equal(submission.plans[1].note, '备注A');
  assert.equal(submission.plans[1].startDate, '2026-10-08');
  assert.equal(submission.plans[1].endDate, '2026-10-18');
  assert.equal(p.data.done, true);
  assert.equal(p.data.slots.length, 0);
});

test('changing a time or membership resets affected reviews and duplicate times are rejected', () => {
  const p = importPage();
  clock(p, 0, '18:00');
  p.addGroup();
  clock(p, 1, '09:00');
  select(p, 1, ['a']);
  confirm(p, 'a');
  confirm(p, 'b');
  assert.equal(p.data.confirmedCount, 2);
  clock(p, 1, '18:00');
  assert.equal(p.data.timeGroups[1].time, '09:00');
  assert.equal(p.data.confirmedCount, 2);
  clock(p, 1, '10:00');
  assert.equal(p.data.items[0].confirmed, false);
  assert.equal(p.data.items[1].confirmed, true);
  confirm(p, 'a');
  select(p, 1, []);
  assert.equal(p.data.items[0].confirmed, false);
  assert.deepEqual(plain(p.data.items[0].times), ['18:00']);
  confirm(p, 'a');
  p.removeGroup(event({ key: 0 }));
  assert.deepEqual(plain(p.data.items[0].times), []);
  assert.equal(p.data.selectedCount, 0);
});

test('every included medicine needs valid fields and review; unsupported items stay visible', async () => {
  let calls = 0;
  const p = importPage(async () => {
    calls++;
  });
  const blocked = { ...parse({ ...fixed, source: fixed.source + ' 必要时服用' }), id: 'blocked' };
  p.startSchedule([...p.data.items, blocked]);
  clock(p, 0, '09:00');
  assert.equal(p.data.slots[0].medicines.length, 3);
  assert.equal(p.data.selectedCount, 2);
  select(p, 0, ['a', 'b', 'blocked']);
  confirm(p, 'blocked');
  assert.equal(p.data.items[2].confirmed, false);
  confirm(p, 'a');
  await p.importPlans();
  assert.equal(calls, 0);
  p.medicineField(event({ id: 'b', field: 'dose' }, ''));
  confirm(p, 'b');
  assert.equal(p.data.confirmedCount, 1);
  p.medicineField(event({ id: 'b', field: 'dose' }, '2片'));
  p.sharedField(event({ field: 'startDate' }, '2026-10-10'));
  p.sharedField(event({ field: 'endDate' }, '2026-10-08'));
  confirm(p, 'b');
  assert.equal(p.data.confirmedCount, 0);
  p.clearSharedDate(event({ field: 'endDate' }));
  confirm(p, 'a');
  confirm(p, 'b');
  assert.equal(p.data.confirmedCount, 2);
  p.medicineField(event({ id: 'a', field: 'dose' }, '3片'));
  assert.equal(p.data.confirmedCount, 1);
  assert.equal(p.data.slots[0].medicines[0].dose, '3片');
  await p.importPlans();
  assert.equal(calls, 0);
});

test('uncertain grouped import locks assignments and retries the identical batch', async () => {
  const submissions = [];
  let fail = true;
  const p = importPage(async (_, input) => {
    submissions.push(input);
    if (fail) throw Error('network');
  });
  clock(p, 0, '09:00');
  confirm(p, 'a');
  confirm(p, 'b');
  await p.importPlans();
  assert.equal(p.data.locked, true);
  const original = JSON.stringify(p.submission);
  clock(p, 0, '10:00');
  select(p, 0, ['a']);
  p.sharedField(event({ field: 'note' }, 'changed'));
  p.medicineField(event({ id: 'a', field: 'dose' }, '9片'));
  p.addGroup();
  p.restart();
  assert.equal(JSON.stringify(p.submission), original);
  assert.equal(p.data.timeGroups[0].time, '09:00');
  assert.equal(p.data.selectedCount, 2);
  fail = false;
  await p.importPlans();
  assert.equal(submissions[0], submissions[1]);
  assert.equal(p.data.done, true);
});

test('explicit import rejection unlocks the existing schedule; unloaded response cannot restore data', async () => {
  const p = importPage(async () => {
    throw Object.assign(Error('reject'), { rejected: true });
  });
  clock(p, 0, '09:00');
  confirm(p, 'a');
  confirm(p, 'b');
  const firstId = p.id;
  await p.importPlans();
  assert.equal(p.data.locked, false);
  assert.equal(p.submission, null);
  assert.notEqual(p.id, firstId);
  assert.equal(p.data.selectedCount, 2);
  let resolve;
  const hidden = importPage(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  clock(hidden, 0, '09:00');
  confirm(hidden, 'a');
  confirm(hidden, 'b');
  const pending = hidden.importPlans();
  await new Promise((r) => setImmediate(r));
  hidden.onUnload();
  resolve({});
  await pending;
  assert.equal(hidden.data.done, false);
  assert.equal(hidden.data.slots.length, 0);
  assert.equal(hidden.data.items.length, 0);
});

test('manual medicine appends to its chosen time and shares the batch course without disturbing reviewed items', async () => {
  let submission,
    calls = 0;
  const p = importPage(async (_, input) => {
    calls++;
    submission = input;
  });
  clock(p, 0, '18:00');
  p.addGroup();
  clock(p, 1, '09:00');
  p.sharedField(event({ field: 'startDate' }, '2026-10-08'));
  p.sharedField(event({ field: 'endDate' }, '2026-10-18'));
  p.sharedField(event({ field: 'note' }, '共用备注'));
  confirm(p, 'a');
  confirm(p, 'b');
  p.addMedicine(event({ key: 1 }));
  const manual = p.data.items[2];
  assert.equal(manual.manual, true);
  assert.equal(manual.name, '');
  assert.equal(manual.dose, '');
  assert.equal(manual.source, '');
  assert.deepEqual(plain(manual.times), ['09:00']);
  assert.equal(manual.note, '共用备注');
  assert.equal(manual.endDate, '2026-10-18');
  assert.equal(p.data.confirmedCount, 2);
  assert.equal(p.data.selectedCount, 3);
  assert.equal(p.data.slots[0].medicines.at(-1).id, manual.id);
  assert.equal(p.data.slots[0].medicines.at(-1).included, true);
  assert.equal(p.data.slots[1].medicines.at(-1).included, false);
  confirm(p, manual.id);
  await p.importPlans();
  assert.equal(calls, 0);
  p.medicineField(event({ id: manual.id, field: 'name' }, '手动药C'));
  p.medicineField(event({ id: manual.id, field: 'dose' }, '3片'));
  confirm(p, manual.id);
  await p.importPlans();
  assert.equal(calls, 1);
  assert.equal(submission.plans.length, 3);
  assert.equal(submission.plans[2].name, '手动药C');
  assert.equal(submission.plans[2].note, '共用备注');
  assert.deepEqual(plain(submission.plans[2].times), ['09:00']);
});

test('manual additions respect busy and uncertain-save locks, valid slots and the 20-medicine limit', () => {
  const p = importPage();
  p.data.busy = true;
  p.addMedicine(event({ key: 0 }));
  assert.equal(p.data.items.length, 2);
  p.data.busy = false;
  p.data.locked = true;
  p.addMedicine(event({ key: 0 }));
  assert.equal(p.data.items.length, 2);
  p.data.locked = false;
  p.addMedicine(event({ key: 99 }));
  assert.equal(p.data.items.length, 2);
  for (let i = 0; i < 19; i++) p.addMedicine(event({ key: 0 }));
  assert.equal(p.data.items.length, 20);
  assert.equal(new Set(p.data.items.map((m) => m.id)).size, 20);
  p.addMedicine(event({ key: 0 }));
  assert.equal(p.data.items.length, 20);
  assert.equal(p.data.items.at(-1).times[0], '');
  confirm(p, p.data.items.at(-1).id);
  assert.equal(p.data.confirmedCount, 0);
});
