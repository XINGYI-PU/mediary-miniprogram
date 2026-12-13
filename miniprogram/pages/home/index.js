const i18n = require('../../utils/i18n');
const config = require('../../config');
const { version: appVersion } = require('../../version');
const { call } = require('../../services/store');
const {
  dateKey,
  recordId,
  localStamp,
  inCourse,
  validateGroup,
  planSnapshot,
} = require('../../utils/domain');
const statuses = {
  pending: '已开启',
  sent: '已发送',
  sending: '发送处理中',
  failed: '发送失败，请重新授权',
  unknown: '发送结果待核实，请重新授权',
  expired: '本次提醒已过期',
  cancelled: '本次提醒已取消',
};
function doseSummary(medicines) {
  const due = medicines.filter((p) => p.dueToday !== false),
    taken = due.filter((p) => p.status === 'taken').length,
    skipped = due.filter((p) => p.status === 'skipped').length;
  const state = !due.length
    ? '尚未开始'
    : taken === due.length
      ? '全部已服'
      : skipped === due.length
        ? '全部已跳过'
        : taken
          ? '部分已服'
          : skipped
            ? '部分已记录'
            : '未记录';
  return {
    taken,
    skipped,
    pending: due.filter((p) => !p.status).length,
    total: due.length,
    statusText: i18n.t(state),
  };
}
function timeSlots(rows) {
  const slots = new Map();
  for (const medicine of rows) {
    if (!slots.has(medicine.time)) slots.set(medicine.time, { time: medicine.time, medicines: [] });
    slots.get(medicine.time).medicines.push(medicine);
  }
  return [...slots.values()]
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((slot) => ({ ...slot, ...doseSummary(slot.medicines) }));
}
Page({
  data: {
    ...i18n.data(),
    appVersion,
    tab: 'today',
    showLanguage: false,
    demo: config.demo,
    longterm: config.subscriptionMode === 'longterm',
    plans: [],
    records: [],
    today: [],
    todaySlots: [],
    planSlots: [],
    otherSlots: [],
    historyDays: [],
    done: 0,
    completion: 0,
    progressRight: 0,
    progressLeft: 0,
    pendingCount: 0,
    skippedCount: 0,
    busy: false,
    markingSlot: false,
    clearingData: false,
    loaded: false,
    error: '',
    showForm: false,
    editingSlot: false,
    slotMixedFields: {},
    slotSharedTouched: {},
    showSubscribe: false,
    subscribeAfterRecord: false,
    name: '',
    dose: '',
    times: ['08:00'],
    consent: false,
  },
  onShow() {
    if (this.data.showForm) this.watchFormKeyboard();
    i18n.sync(this, 'Medic日记');
    if (this.lastState) this.render(this.lastState);
    this.setData({ consent: !!wx.getStorageSync('medicine-consent-v1') });
    if (this.data.consent) this.load();
    this.timer = setInterval(() => {
      if (this.data.consent && !this.data.busy && !this.data.clearingData) this.load();
    }, 60000);
  },
  onHide() {
    clearInterval(this.timer);
    this.stopFormKeyboard();
    this.activeField = '';
    this.keyboardChanged({ height: 0 });
  },
  onUnload() {
    clearInterval(this.timer);
    this.stopFormKeyboard();
    this.formLayoutVersion++;
  },
  agree() {
    wx.setStorageSync('medicine-consent-v1', true);
    this.setData({ consent: true });
    this.load();
  },
  importPrescription() {
    if (this.data.busy || this.data.groupLocked) return;
    this.closeForm();
    wx.navigateTo({ url: '/pages/import/index' });
  },
  family() {
    wx.navigateTo({ url: '/pages/family/index' });
  },
  privacy() {
    wx.navigateTo({ url: '/pages/privacy/index' });
  },
  async load() {
    await this.run('load');
  },
  async run(action, input) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: '' });
    try {
      this.render(await call(action, input));
      return true;
    } catch (e) {
      this.lastRunRejected = e.rejected === true || config.demo;
      this.setData({ error: i18n.error(e.message) });
      return false;
    } finally {
      this.setData({ busy: false });
    }
  },
  render(state) {
    this.lastState = state;
    const date = dateKey(Date.now(), state.timezone),
      today = [];
    for (const p of state.plans.filter((p) => p.active && inCourse(p, date)))
      for (const time of p.times) {
        const id = recordId(p.id, date, time),
          r = state.records.find((r) => r.id === id);
        today.push({
          ...p,
          id,
          planId: p.id,
          time,
          date,
          status: (r == null ? undefined : r.status) || '',
          statusText: r
            ? r.status === 'taken'
              ? i18n.t('已服用')
              : i18n.t('已跳过')
            : i18n.t('待记录'),
        });
      }
    today.sort((a, b) => a.time.localeCompare(b.time));
    const done = today.filter((t) => t.status === 'taken').length;
    const completion = today.length ? Math.round((done / today.length) * 100) : 0;
    const degrees = today.length ? (done / today.length) * 360 : 0;
    this.setData({
      completion,
      progressRight: Math.min(180, degrees),
      progressLeft: Math.max(0, degrees - 180),
      pendingCount: today.filter((t) => !t.status).length,
      skippedCount: today.filter((t) => t.status === 'skipped').length,
      plans: state.plans.map((p) => ({
        ...p,
        timeText: p.times.join(' · '),
        courseText:
          p.startDate || p.endDate
            ? (p.startDate || i18n.t('不限开始日期')) +
              ' — ' +
              (p.endDate || i18n.t('不限结束日期'))
            : '',
        courseStatus:
          p.endDate && date > p.endDate
            ? i18n.t('疗程已结束')
            : p.startDate && date < p.startDate
              ? i18n.t('疗程未开始')
              : '',
      })),
      records: state.records.map((r) => ({
        ...r,
        statusText: r.status === 'taken' ? i18n.t('已服用') : i18n.t('已跳过'),
        actualTime: (
          r.recordedLocal || localStamp(r.recordedAt, r.timezone || { offsetMinutes: 480 })
        ).slice(11, 16),
      })),
      today,
      date,
      done: today.filter((t) => t.status === 'taken').length,
      reminder: state.reminder,
      reminderText: i18n.t(
        statuses[state.reminder == null ? undefined : state.reminder.status] || '尚未开启',
      ),
      loaded: true,
    });
    this.renderPlanSlots();
    this.renderDoseSlots();
  },
  renderPlanSlots() {
    const byTime = new Map(),
      otherPlans = [];
    for (const plan of this.data.plans) {
      if (!plan.active || (plan.endDate && plan.endDate < this.data.date)) {
        otherPlans.push(plan);
        continue;
      }
      for (const time of [...new Set(plan.times)]) {
        if (!byTime.has(time)) byTime.set(time, { time, medicines: [] });
        const dose = this.data.today.find((d) => d.planId === plan.id && d.time === time);
        byTime.get(time).medicines.push({
          ...plan,
          status: (dose == null ? undefined : dose.status) || '',
          statusText: dose ? dose.statusText : plan.courseStatus,
          canMark: !!dose && !dose.status,
          dueToday: !!dose,
        });
      }
    }
    const planSlots = [...byTime.values()]
      .sort((a, b) => a.time.localeCompare(b.time))
      .map((slot) => ({ ...slot, ...doseSummary(slot.medicines) }));
    const otherSlots = timeSlots(
      otherPlans
        .map((plan) =>
          [...new Set(plan.times)].map((time) => ({
            ...plan,
            time,
            dueToday: false,
            statusText: plan.active ? plan.courseStatus : i18n.t('已暂停'),
          })),
        )
        .reduce((all, rows) => all.concat(rows), []),
    );
    this.setData({ planSlots, otherPlans, otherSlots });
  },
  renderDoseSlots() {
    const todaySlots = timeSlots(this.data.today),
      byDate = new Map();
    for (const record of this.data.records) {
      if (!byDate.has(record.date)) byDate.set(record.date, []);
      byDate.get(record.date).push(record);
    }
    const historyDays = [...byDate.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, records]) => ({ date, slots: timeSlots(records) }));
    this.setData({ todaySlots, historyDays });
  },
  toggleLanguage() {
    this.setData({ showLanguage: !this.data.showLanguage });
  },
  chooseLanguage(e) {
    i18n.setPreference(e.currentTarget.dataset.language);
    i18n.sync(this, 'Medic日记');
    if (this.lastState) this.render(this.lastState);
    this.setData({ error: '' });
  },
  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },
  openForm() {
    if (this.data.busy || this.data.groupLocked) return;
    this.groupSubmission = null;
    this.slotOriginalPlans = null;
    this.drugSequence = 0;
    this.watchFormKeyboard();
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    this.formWindowHeight = info.windowHeight;
    this.activeField = '';
    this.formLayoutVersion = (this.formLayoutVersion || 0) + 1;
    this.setData({
      showForm: true,
      editingSlot: false,
      slotMixedFields: {},
      slotSharedTouched: {},
      editingId: '',
      editingPaused: false,
      editReminderWarning: false,
      error: '',
      name: '',
      dose: '',
      times: [''],
      timeLabels: {},
      medicines: [{ key: 0, name: '', dose: '' }],
      groupLocked: false,
      startDate: '',
      endDate: '',
      note: '',
      keyboardHeight: 0,
      formHeight: Math.floor(info.windowHeight * 0.85),
      formScrollTop: 0,
    });
  },
  editSlot(e) {
    if (this.data.busy || this.data.groupLocked) return;
    const { time, scope } = e.currentTarget.dataset,
      slots = scope === 'other' ? this.data.otherSlots : this.data.planSlots,
      slot = slots.find((s) => s.time === time);
    if (!slot) return;
    const originals = slot.medicines.map((p) => planSnapshot(p)),
      shared = {},
      mixed = {};
    for (const field of ['startDate', 'endDate', 'note']) {
      mixed[field] = originals.some((p) => p[field] !== originals[0][field]);
      shared[field] = mixed[field] ? '' : originals[0][field];
    }
    this.openForm();
    this.slotOriginalPlans = originals;
    this.drugSequence = originals.length - 1;
    const reminder = this.data.reminder,
      affected =
        (reminder == null ? undefined : reminder.status) === 'pending' &&
        reminder.mode !== 'longterm' &&
        (reminder.planIds || [reminder.planId]).some((id) => originals.some((p) => p.id === id));
    this.setData({
      editingSlot: true,
      originalTime: time,
      times: [time],
      medicines: originals.map((p, key) => ({
        key,
        id: p.id,
        name: p.name,
        dose: p.dose,
        original: p,
      })),
      ...shared,
      slotMixedFields: mixed,
      slotSharedTouched: {},
      editingPaused: originals.some((p) => !p.active),
      editReminderWarning: !!affected,
      error: '',
    });
  },
  editPlan(e) {
    if (this.data.busy || this.data.groupLocked) return;
    const plan = this.data.plans.find((p) => p.id === e.currentTarget.dataset.id);
    if (!plan) return;
    this.openForm();
    const reminder = this.data.reminder;
    const affected =
      (reminder == null ? undefined : reminder.status) === 'pending' &&
      reminder.mode !== 'longterm' &&
      (reminder.planIds || [reminder.planId]).includes(plan.id);
    this.setData({
      editingId: plan.id,
      editingPaused: !plan.active,
      name: plan.name,
      dose: plan.dose,
      times: [...plan.times],
      timeLabels: { ...plan.timeLabels },
      startDate: plan.startDate || '',
      endDate: plan.endDate || '',
      note: plan.note || '',
      editReminderWarning: !!affected,
    });
  },
  closeForm() {
    if (!this.data.busy && !this.data.groupLocked) {
      this.stopFormKeyboard();
      this.activeField = '';
      this.formLayoutVersion++;
      this.setData({ showForm: false, keyboardHeight: 0 });
      wx.hideKeyboard();
    }
  },
  watchFormKeyboard() {
    clearTimeout(this.blurTimer);
    if (!this.formKeyboardListener && wx.onKeyboardHeightChange) {
      this.formKeyboardListener = (event) => this.keyboardChanged(event);
      wx.onKeyboardHeightChange(this.formKeyboardListener);
    }
  },
  stopFormKeyboard() {
    clearTimeout(this.blurTimer);
    if (this.formKeyboardListener && wx.offKeyboardHeightChange)
      wx.offKeyboardHeightChange(this.formKeyboardListener);
    this.formKeyboardListener = null;
  },
  keyboardChanged(e) {
    if (!this.data.showForm) return;
    const windowHeight = this.formWindowHeight || 600;
    const rawHeight = Number((e.detail || e).height);
    if (!Number.isFinite(rawHeight)) return;
    const height = Math.max(0, Math.min(windowHeight, rawHeight));
    const version = (this.formLayoutVersion = (this.formLayoutVersion || 0) + 1);
    this.setData(
      {
        keyboardHeight: height,
        formHeight: Math.max(
          0,
          Math.min(Math.floor(windowHeight * 0.85), windowHeight - height - 16),
        ),
      },
      () => {
        if (height) this.ensureInputVisible(version);
      },
    );
  },
  ensureInputVisible(version) {
    const field = this.activeField;
    if (
      !this.data.showForm ||
      !(['name', 'dose', 'note'].includes(field) || /^drug\d+_(name|dose|note)$/.test(field))
    )
      return;
    const query = this.createSelectorQuery();
    query.select('.plan-scroll').boundingClientRect();
    query
      .select(
        '#field-' + field + (field === 'note' || /_note$/.test(field) ? ' textarea' : ' input'),
      )
      .boundingClientRect();
    query.select('.plan-scroll').scrollOffset();
    query.exec((results) => {
      if (
        !this.data.showForm ||
        !this.data.keyboardHeight ||
        version !== this.formLayoutVersion ||
        field !== this.activeField
      )
        return;
      const viewport = results && results[0];
      const input = results && results[1];
      const offset = results && results[2];
      if (!viewport || !input || !offset) return;
      const top = viewport.top + 12,
        bottom = viewport.bottom - 12;
      const delta =
        input.height > bottom - top || input.top < top
          ? input.top - top
          : input.bottom > bottom
            ? input.bottom - bottom
            : 0;
      if (Math.abs(delta) < 1) return;
      const scrollTop = Math.max(0, offset.scrollTop + delta);
      // 同步真实滚动位置，确保用户手动滚动后同一个目标仍能再次生效。
      this.setData({ formScrollTop: offset.scrollTop }, () => {
        if (this.data.showForm && version === this.formLayoutVersion)
          this.setData({ formScrollTop: scrollTop });
      });
    });
  },
  inputBlurred(e) {
    if (this.activeField !== e.currentTarget.dataset.field) return;
    this.activeField = '';
    this.formLayoutVersion++;
    clearTimeout(this.blurTimer);
    // Wait for a possible focus transfer; some keyboards omit the final height event.
    this.blurTimer = setTimeout(() => {
      if (this.data.showForm && !this.activeField) this.keyboardChanged({ height: 0 });
    }, 300);
  },
  inputFocused(e) {
    clearTimeout(this.blurTimer);
    this.activeField = e.currentTarget.dataset.field;
    this.keyboardChanged({
      detail: {
        height: e.detail.height === undefined ? this.data.keyboardHeight || 0 : e.detail.height,
      },
    });
  },
  dismissKeyboard() {
    wx.hideKeyboard({ success: () => this.keyboardChanged({ height: 0 }) });
  },
  field(e) {
    if (this.data.busy || this.data.groupLocked) return;
    const field = e.currentTarget.dataset.field;
    if (['name', 'dose', 'startDate', 'endDate', 'note'].includes(field)) {
      const patch = { [field]: e.detail.value };
      if (this.data.editingSlot && ['startDate', 'endDate', 'note'].includes(field))
        patch.slotSharedTouched = { ...this.data.slotSharedTouched, [field]: true };
      this.setData(patch);
    }
  },
  addMedicine() {
    if (this.data.busy || this.data.groupLocked || this.data.medicines.length >= 20) return;
    this.setData({
      medicines: this.data.medicines.concat({ key: ++this.drugSequence, name: '', dose: '' }),
    });
  },
  removeMedicine(e) {
    if (this.data.busy || this.data.groupLocked || this.data.medicines.length <= 1) return;
    this.setData({
      medicines: this.data.medicines.filter((m) => m.key !== Number(e.currentTarget.dataset.key)),
    });
  },
  medicineField(e) {
    if (this.data.busy || this.data.groupLocked) return;
    const { key, property } = e.currentTarget.dataset;
    if (!['name', 'dose'].includes(property)) return;
    this.setData({
      medicines: this.data.medicines.map((m) =>
        m.key === Number(key) ? { ...m, [property]: e.detail.value } : m,
      ),
    });
  },

  clearDate(e) {
    this.field({ ...e, detail: { value: '' } });
  },
  addToSlot(e) {
    if (this.data.busy || this.data.groupLocked) return;
    const slot = this.data.planSlots.find((p) => p.time === e.currentTarget.dataset.time);
    if (!slot) return;
    this.openForm();
    this.setData({ times: [slot.time], timeLabels: {} });
  },
  setSlotTime(index, time, label) {
    if (this.data.groupLocked || this.data.busy) return;
    const times = this.data.times.slice(),
      old = times[index],
      timeLabels = { ...this.data.timeLabels };
    if (times.some((t, i) => i !== index && t === time)) {
      this.setData({ error: i18n.t('该时间已存在，请修改已有时段') });
      return;
    }
    times[index] = time;
    delete timeLabels[old];
    if (label) timeLabels[time] = label;
    this.setData({ times, timeLabels, error: '' });
  },
  time(e) {
    const index = Number(e.currentTarget.dataset.index);
    this.setSlotTime(
      index,
      e.detail.value,
      this.data.timeLabels == null ? undefined : this.data.timeLabels[this.data.times[index]],
    );
  },
  addTime() {
    // New slots require a choice; repeated clicks must not create duplicate noon doses.
    if (this.data.times.length < 6 && !this.data.times.includes(''))
      this.setData({ times: [...this.data.times, ''], error: '' });
  },
  removeTime(e) {
    if (this.data.times.length > 1) {
      const index = Number(e.currentTarget.dataset.index),
        timeLabels = { ...this.data.timeLabels };
      delete timeLabels[this.data.times[index]];
      this.setData({ times: this.data.times.filter((_, i) => i !== index), timeLabels });
    }
  },
  async save() {
    if (this.data.busy) return;
    this.dismissKeyboard();
    const editingId = this.data.editingId,
      editingSlot = this.data.editingSlot;
    let input, action;
    if (editingId) {
      action = 'updatePlan';
      input = {
        id: editingId,
        name: this.data.name,
        dose: this.data.dose,
        times: this.data.times,
        timeLabels: this.data.timeLabels,
        startDate: this.data.startDate,
        endDate: this.data.endDate,
        note: this.data.note,
      };
    } else {
      if (!this.groupSubmission) {
        try {
          const medicines = this.data.medicines.map((m) => {
            const values = { ...m };
            for (const field of ['startDate', 'endDate', 'note'])
              values[field] =
                editingSlot && m.id && !this.data.slotSharedTouched[field]
                  ? m.original[field]
                  : this.data[field];
            return values;
          });
          const group = { time: this.data.times[0], medicines };
          const plans = validateGroup(group);
          const suffix =
            Date.now().toString(36) + '_' + Math.random().toString(36).slice(2).padEnd(10, '0');
          this.groupSubmission = editingSlot
            ? {
                requestId: 'slot_' + suffix,
                time: this.data.originalTime,
                newTime: group.time,
                expectedPlans: this.slotOriginalPlans,
                medicines: plans.map((p, i) => ({ ...p, id: this.data.medicines[i].id || '' })),
              }
            : { requestId: 'rx_' + suffix, time: group.time, medicines: plans };
        } catch (e) {
          this.setData({ error: i18n.error(e.message) });
          return;
        }
      }
      action = editingSlot ? 'updateSlot' : 'addGroup';
      input = this.groupSubmission;
      this.setData({ groupLocked: true });
    }
    this.lastRunRejected = false;
    if (await this.run(action, input)) {
      this.groupSubmission = null;
      this.stopFormKeyboard();
      const scheduled = ['pending', 'sending'].includes(
        this.data.reminder == null ? undefined : this.data.reminder.status,
      );
      const enabled = editingSlot
        ? this.data.plans.some(
            (p) =>
              p.active &&
              p.times.includes(this.data.times[0]) &&
              (!p.endDate || p.endDate >= this.data.date),
          )
        : !editingId || this.data.plans.some((p) => p.id === editingId && p.active);
      this.setData({
        showForm: false,
        tab: 'plans',
        showSubscribe: !scheduled && enabled,
        subscribeAfterRecord: false,
        keyboardHeight: 0,
        groupLocked: false,
      });
      if (scheduled) wx.showToast({ title: i18n.t('计划已保存，提醒已开启'), icon: 'none' });
      else if (!enabled) wx.showToast({ title: i18n.t('已保存，计划仍暂停'), icon: 'none' });
    } else if (!editingId && this.lastRunRejected) {
      this.groupSubmission = null;
      this.setData({ groupLocked: false });
    }
  },
  closeSubscribe() {
    if (!this.data.busy) this.setData({ showSubscribe: false });
  },
  async toggle(e) {
    await this.run('toggle', { id: e.currentTarget.dataset.id });
  },
  async deleteSlot(e) {
    if (this.data.busy || this.deleting || this.data.groupLocked) return;
    const { time, scope } = e.currentTarget.dataset,
      slot = (scope === 'other' ? this.data.otherSlots : this.data.planSlots).find(
        (s) => s.time === time,
      );
    if (!slot) return;
    const expectedPlans = slot.medicines.map((p) => planSnapshot(p));
    const signature = JSON.stringify({ time, scope, expectedPlans });
    this.deleting = true;
    try {
      const { confirm } = await i18n.modal({
        title: i18n.t('删除本时段计划？'),
        content:
          time +
          '\n' +
          expectedPlans.map((p) => p.name + ' · ' + p.dose).join('\n') +
          '\n' +
          i18n.t(
            '将移除以上药品在此时段的安排，其他提醒时间和历史记录保留。此时段的一次性提醒需要重新订阅。',
          ),
        confirmText: i18n.t('删除'),
        confirmColor: '#B33D32',
      });
      if (!confirm) return;
      if (!this.slotDeleteSubmission || this.slotDeleteSignature !== signature) {
        this.slotDeleteSignature = signature;
        this.slotDeleteSubmission = {
          requestId:
            'slot_' +
            Date.now().toString(36) +
            '_' +
            Math.random().toString(36).slice(2).padEnd(10, '0'),
          time,
          expectedPlans,
        };
      }
      this.lastRunRejected = false;
      if (await this.run('deleteSlot', this.slotDeleteSubmission)) {
        this.slotDeleteSubmission = null;
        wx.showToast({ title: i18n.t('本时段计划已删除'), icon: 'success' });
      } else if (this.lastRunRejected) this.slotDeleteSubmission = null;
    } finally {
      this.deleting = false;
    }
  },
  async deletePlan(e) {
    if (this.data.busy || this.deleting) return;
    const plan = this.data.plans.find((p) => p.id === e.currentTarget.dataset.id);
    if (!plan) return;
    this.deleting = true;
    try {
      const reminder = this.data.reminder;
      const affectsOnce =
        (reminder == null ? undefined : reminder.status) === 'pending' &&
        reminder.mode !== 'longterm' &&
        (reminder.planIds || [reminder.planId]).includes(plan.id);
      const { confirm } = await i18n.modal({
        title: i18n.t('删除这项用药计划？'),
        content:
          i18n.t('删除“') +
          plan.name +
          i18n.t('”后，将停止该计划，历史用药记录会保留。') +
          (affectsOnce ? i18n.t('该时段已订阅的提醒也会取消，同一时段其他计划需要重新订阅。') : ''),
        confirmText: i18n.t('删除'),
        confirmColor: '#B33D32',
      });
      if (confirm && (await this.run('deletePlan', { id: plan.id })))
        wx.showToast({ title: i18n.t('计划已删除'), icon: 'success' });
    } finally {
      this.deleting = false;
    }
  },
  async markSlot(e) {
    if (this.data.busy || this.data.markingSlot) return;
    const { time, status } = e.currentTarget.dataset;
    if (!['taken', 'skipped'].includes(status)) return;
    const medicines = this.data.today.filter((p) => p.time === time && !p.status);
    if (!medicines.length) return;
    const input = { planIds: medicines.map((p) => p.planId), time, date: this.data.date, status };
    this.setData({ markingSlot: true });
    try {
      const { confirm } = await i18n.modal({
        title:
          status === 'taken'
            ? i18n.t('确认本时段待记录药品均已服药？')
            : i18n.t('确认跳过本时段全部待记录药品？'),
        content:
          time +
          ' · ' +
          i18n.t('本次记录以下药品：') +
          '\n' +
          medicines.map((p) => p.name + ' · ' + p.dose).join('\n') +
          '\n' +
          i18n.t('请按实际情况确认。已记录药品保持原状态，其他时间不受影响。'),
      });
      if (confirm && (await this.run('markGroup', input))) {
        const scheduled = ['pending', 'sending'].includes(
          this.data.reminder == null ? undefined : this.data.reminder.status,
        );
        this.setData({ showSubscribe: !scheduled, subscribeAfterRecord: !scheduled });
      }
    } finally {
      this.setData({ markingSlot: false });
    }
  },
  subscribe() {
    if (this.data.busy) return;
    if (config.demo)
      return i18n.modal({
        title: i18n.t('演示模式'),
        content: i18n.t(
          '真实微信通知需要注册小程序、开通云开发并获批订阅模板。演示中不会发送通知。',
        ),
        showCancel: false,
      });
    if (!this.data.plans.some((p) => p.active))
      return wx.showToast({ title: i18n.t('请先添加用药计划'), icon: 'none' });
    if (!config.templateId)
      return wx.showToast({ title: i18n.t('尚未配置订阅模板'), icon: 'none' });
    if (
      ['pending', 'sending'].includes(
        this.data.reminder == null ? undefined : this.data.reminder.status,
      )
    )
      return wx.showToast({ title: i18n.t('提醒已开启'), icon: 'none' });
    // 必须在用户点击事件内直接调用，不能先等待网络请求。
    wx.requestSubscribeMessage({
      tmplIds: [config.templateId],
      success: async (res) => {
        if (res[config.templateId] === 'accept' || res[config.templateId] === 'acceptWithAudio') {
          if (await this.run('subscribe')) {
            this.setData({ showSubscribe: false });
            wx.showToast({ title: i18n.t('提醒已开启') });
          }
        } else
          i18n.modal({
            title: i18n.t('未开启通知'),
            content: i18n.t(
              '你仍可使用用药计划和记录。需要通知时，可再次点击授权或检查微信订阅消息设置。',
            ),
            showCancel: false,
          });
      },
      fail: () => wx.showToast({ title: i18n.t('授权未完成，请在真机重试'), icon: 'none' }),
    });
  },
  async cancel() {
    await this.run('cancel');
  },
  async clear() {
    if (this.data.busy || this.data.clearingData) return;
    this.setData({ clearingData: true });
    try {
      const { confirm } = await i18n.modal({
        title: i18n.t('删除全部用药数据？'),
        content: i18n.t('将删除计划和记录、解除家人共享，并停止后续提醒。此操作无法撤销。'),
        confirmText: i18n.t('删除'),
        confirmColor: '#B33D32',
      });
      if (!confirm) return;
      this.lastRunRejected = false;
      if (await this.run('clear')) {
        const timezone = this.lastState == null ? undefined : this.lastState.timezone;
        this.render({ plans: [], records: [], reminder: null, timezone });
        this.lastState = null;
        this.groupSubmission = null;
        this.slotOriginalPlans = null;
        this.slotDeleteSubmission = null;
        this.slotDeleteSignature = '';
        wx.removeStorageSync('medicine-consent-v1');
        wx.removeStorageSync('medicine-box-v1');
        this.setData({
          consent: false,
          showForm: false,
          showSubscribe: false,
          name: '',
          dose: '',
          medicines: [],
          startDate: '',
          endDate: '',
          note: '',
          editingId: '',
          editingSlot: false,
          groupLocked: false,
          slotMixedFields: {},
          slotSharedTouched: {},
          error: '',
        });
        wx.showToast({ title: i18n.t('用药数据已删除'), icon: 'success' });
      } else if (!this.lastRunRejected)
        this.setData({ error: i18n.t('删除结果尚未确认，请重新加载后查看。') });
    } finally {
      this.setData({ clearingData: false });
    }
  },
});
