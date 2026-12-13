const DAY = 86400000;
function deviceTimezone() {
  const offsetMinutes = -new Date().getTimezoneOffset();
  try {
    const formatter = Intl.DateTimeFormat();
    const name = formatter.resolvedOptions().timeZone;
    if (name && typeof formatter.formatToParts === 'function') return { name, offsetMinutes };
  } catch (_) {}
  return { offsetMinutes };
}
function validateTimezone(zone) {
  if (
    !zone ||
    !Number.isInteger(zone.offsetMinutes) ||
    zone.offsetMinutes < -720 ||
    zone.offsetMinutes > 840
  )
    throw Error('手机时区信息无效，请重新打开小程序');
  if (zone.name) {
    if (typeof zone.name !== 'string' || zone.name.length > 100) throw Error('无效时区');
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone.name }).format(0);
    } catch (_) {
      throw Error('不支持的手机时区');
    }
    return { name: zone.name, offsetMinutes: zone.offsetMinutes };
  }
  return { offsetMinutes: zone.offsetMinutes };
}
const formatters = new Map();
function localStamp(now = Date.now(), zone = deviceTimezone()) {
  if (!zone.name) return new Date(now + zone.offsetMinutes * 60000).toISOString().slice(0, 16);
  if (!formatters.has(zone.name)) {
    if (formatters.size > 64) formatters.clear();
    formatters.set(
      zone.name,
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zone.name,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    );
  }
  const parts = {};
  for (const p of formatters.get(zone.name).formatToParts(new Date(now))) parts[p.type] = p.value;
  return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute;
}
function dateKey(now = Date.now(), zone = deviceTimezone()) {
  return localStamp(now, zone).slice(0, 10);
}
function candidates(date, time, zone) {
  const wall = Date.parse(date + 'T' + time + ':00Z');
  if (!zone.name) return [wall - zone.offsetMinutes * 60000];
  const offsets = new Set();
  for (let h = -36; h <= 36; h += 12) {
    const probe = wall + h * 3600000;
    offsets.add(Date.parse(localStamp(probe, zone) + ':00Z') - probe);
  }
  return [...offsets]
    .map((offset) => wall - offset)
    .filter((t) => localStamp(t, zone) === date + 'T' + time)
    .sort((a, b) => a - b);
}
function validDate(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= '1900-01-01' &&
    value <= '9999-12-31' &&
    Number.isFinite(Date.parse(value + 'T00:00:00Z')) &&
    new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
  );
}
function inCourse(plan, date) {
  return (!plan.startDate || date >= plan.startDate) && (!plan.endDate || date <= plan.endDate);
}
function validatePlan(input) {
  const name = String(input.name || '').trim(),
    dose = String(input.dose || '').trim();
  const times = [...new Set(input.times || [])].sort();
  if (!name || name.length > 20 || !dose || dose.length > 20)
    throw Error('药品名称和剂量必填，最多20字');
  if (!times.length || times.length > 6 || times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))
    throw Error('请选择1至6个有效提醒时间');
  const startDate = input.startDate || '',
    endDate = input.endDate || '',
    note = input.note == null ? '' : input.note;
  if ((startDate && !validDate(startDate)) || (endDate && !validDate(endDate)))
    throw Error('请填写有效的疗程日期');
  if (startDate && endDate && startDate > endDate) throw Error('结束日期不能早于开始日期');
  if (typeof note !== 'string' || note.trim().length > 200) throw Error('用药备注最多200字');
  const timeLabels = {};
  if (
    input.timeLabels != null &&
    (typeof input.timeLabels !== 'object' || Array.isArray(input.timeLabels))
  )
    throw Error('请选择有效的服药时段');
  for (const time of times) {
    const label = input.timeLabels == null ? undefined : input.timeLabels[time];
    if (label && label !== 'after_breakfast') throw Error('请选择有效的服药时段');
    if (label) timeLabels[time] = label;
  }
  return { name, dose, times, startDate, endDate, note: note.trim(), timeLabels };
}
function validateGroup(input) {
  if (!input || typeof input.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time))
    throw Error('请选择本时段的提醒时间');
  if (!Array.isArray(input.medicines) || !input.medicines.length || input.medicines.length > 20)
    throw Error('请添加1至20种药品');
  return input.medicines.map((medicine) => {
    if (!medicine || typeof medicine !== 'object') throw Error('请填写每种药品的名称和剂量');
    return validatePlan({ ...medicine, times: [input.time], timeLabels: {} });
  });
}
function nextDose(plans, now = Date.now(), timezone = deviceTimezone()) {
  const today = dateKey(now, timezone),
    choices = [];
  for (const p of plans.filter((p) => p.active))
    for (const time of p.times) {
      for (let day = 0; day < 4; day++) {
        const date = new Date(
          Date.parse((p.startDate && p.startDate > today ? p.startDate : today) + 'T00:00:00Z') +
            day * DAY,
        )
          .toISOString()
          .slice(0, 10);
        if (!inCourse(p, date)) continue;
        // 夏令时回拨只使用第一次出现的时刻，避免同一剂次重复提醒；跳过不存在的时刻。
        const dueAt = candidates(date, time, timezone)[0];
        if (dueAt > now) {
          choices.push({ planId: p.id, name: p.name, dose: p.dose, time, date, dueAt, timezone });
          break;
        }
      }
    }
  choices.sort((a, b) => a.dueAt - b.dueAt || a.planId.localeCompare(b.planId));
  if (!choices.length) return null;
  const first = choices[0],
    group = choices.filter((c) => c.dueAt === first.dueAt);
  return {
    ...first,
    planIds: group.map((c) => c.planId),
    name: group.length > 1 ? '您有' + group.length + '项用药计划' : first.name,
    dose: group.length > 1 ? '请打开小程序查看详情' : first.dose,
  };
}
function recordId(planId, date, time) {
  return planId + '_' + date + '_' + time;
}
function mark(state, input, now = Date.now()) {
  const zone = state.timezone || deviceTimezone();
  const p = state.plans.find((p) => p.id === input.planId && p.active);
  if (
    !p ||
    !inCourse(p, input.date) ||
    !p.times.includes(input.time) ||
    input.date !== dateKey(now, zone)
  )
    throw Error('只能记录今天有效计划中的用药');
  if (!['taken', 'skipped'].includes(input.status)) throw Error('无效记录状态');
  const id = recordId(p.id, input.date, input.time);
  if (state.records.some((r) => r.id === id)) throw Error('此时段已记录，请勿重复服药');
  state.records.unshift({
    id,
    planId: p.id,
    name: p.name,
    dose: p.dose,
    note: p.note || '',
    date: input.date,
    time: input.time,
    status: input.status,
    recordedAt: now,
    recordedLocal: localStamp(now, zone),
    timezone: zone,
  });
  state.records = state.records
    .filter((r) => r.date >= dateKey(now - 89 * DAY, zone))
    .slice(0, 1500);
  return state;
}
function markGroup(state, input, now = Date.now()) {
  if (
    !Array.isArray(input.planIds) ||
    !input.planIds.length ||
    input.planIds.length > 20 ||
    input.planIds.some((id) => typeof id !== 'string' || !id) ||
    new Set(input.planIds).size !== input.planIds.length
  )
    throw Error('请选择本时段的有效药品');
  if (!['taken', 'skipped'].includes(input.status)) throw Error('无效记录状态');
  const zone = state.timezone || deviceTimezone(),
    draft = { ...state, records: state.records.slice() };
  for (const planId of input.planIds) {
    const plan = state.plans.find((p) => p.id === planId && p.active);
    if (
      !plan ||
      !inCourse(plan, input.date) ||
      !plan.times.includes(input.time) ||
      input.date !== dateKey(now, zone)
    )
      throw Error('只能记录今天有效计划中的用药');
    if (draft.records.some((r) => r.id === recordId(planId, input.date, input.time))) continue;
    mark(draft, { planId, date: input.date, time: input.time, status: input.status }, now);
  }
  state.records = draft.records;
  return state;
}
function planSnapshot(plan) {
  return { ...validatePlan(plan), id: plan.id, active: plan.active === true };
}
function prepareSlotMutation(plans, input, action) {
  if (
    !['updateSlot', 'deleteSlot'].includes(action) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time || '') ||
    !Array.isArray(input.expectedPlans) ||
    !input.expectedPlans.length ||
    input.expectedPlans.length > 20
  )
    throw Error('本时段计划已变化，请刷新后重试');
  const expected = new Map();
  for (const snapshot of input.expectedPlans) {
    const current = plans.find((p) => p.id === snapshot.id);
    if (
      !current ||
      expected.has(snapshot.id) ||
      !current.times.includes(input.time) ||
      JSON.stringify(planSnapshot(current)) !== JSON.stringify(planSnapshot(snapshot))
    )
      throw Error('本时段计划已变化，请刷新后重试');
    expected.set(snapshot.id, current);
  }
  let next = plans.map((p) => ({ ...p })),
    changed = new Set(),
    replacements = new Map(),
    additions = [];
  if (action === 'updateSlot') {
    if (
      !Array.isArray(input.medicines) ||
      !input.medicines.length ||
      input.medicines.length > 20 ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.newTime || '')
    )
      throw Error('请填写本时段的有效时间和药品');
    for (const medicine of input.medicines) {
      const id = medicine.id || '',
        original = id ? expected.get(id) : null;
      if (id && (!original || replacements.has(id))) throw Error('本时段计划已变化，请刷新后重试');
      const times = original
        ? original.times.map((t) => (t === input.time ? input.newTime : t))
        : [input.newTime];
      if (new Set(times).size !== times.length) throw Error('该时间已存在，请修改已有时段');
      const timeLabels = { ...((original == null ? undefined : original.timeLabels) || {}) };
      if (input.newTime !== input.time) delete timeLabels[input.time];
      const updated = {
        ...(original || {}),
        ...validatePlan({ ...medicine, times, timeLabels }),
        active: original ? original.active : true,
      };
      if (original) {
        updated.id = id;
        replacements.set(id, updated);
      } else additions.push(updated);
    }
  }
  next = next
    .map((plan) => {
      if (!expected.has(plan.id)) return [plan];
      if (replacements.has(plan.id)) {
        const updated = replacements.get(plan.id);
        if (JSON.stringify(planSnapshot(plan)) !== JSON.stringify(planSnapshot(updated)))
          changed.add(plan.id);
        return [updated];
      }
      changed.add(plan.id);
      const times = plan.times.filter((t) => t !== input.time);
      if (!times.length) return [];
      const timeLabels = { ...(plan.timeLabels || {}) };
      delete timeLabels[input.time];
      return [{ ...plan, times, timeLabels }];
    })
    .reduce((all, rows) => all.concat(rows), [])
    .concat(additions);
  if (next.length > 20) throw Error('最多保存20个计划');
  const signature = (p) =>
    JSON.stringify([p.name, p.dose, [...p.times].sort(), p.startDate || '', p.endDate || '']);
  for (const plan of next.filter(
    (p) => action === 'updateSlot' && (!p.id || (replacements.has(p.id) && changed.has(p.id))),
  )) {
    if (next.some((other) => other !== plan && signature(other) === signature(plan)))
      throw Error('包含重复计划，请核对后再导入');
  }
  return {
    plans: next,
    changedPlanIds: [...changed],
    hasChanges: changed.size > 0 || additions.length > 0,
  };
}
module.exports = {
  validDate,
  inCourse,
  deviceTimezone,
  validateTimezone,
  localStamp,
  dateKey,
  validatePlan,
  validateGroup,
  nextDose,
  recordId,
  mark,
  markGroup,
  planSnapshot,
  prepareSlotMutation,
};
