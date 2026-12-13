const i18n = require('../../utils/i18n'),
  config = require('../../config');
const { call } = require('../../services/store'),
  { validatePlan } = require('../../utils/domain');
const importId = () =>
  'rx_' +
  Date.now().toString(36) +
  '_' +
  Math.random().toString(36).slice(2) +
  '_' +
  Math.random().toString(36).slice(2);
Page({
  data: {
    ...i18n.data(),
    stage: 'image',
    busy: false,
    error: '',
    imagePath: '',
    text: '',
    lowConfidence: false,
    items: [],
    timeGroups: [],
    slots: [],
    selectedCount: 0,
    confirmedCount: 0,
    startDate: '',
    endDate: '',
    note: '',
    locked: false,
    done: false,
  },
  onShow() {
    i18n.sync(this, '处方识别导入');
    this.renderGroups();
  },
  onLoad() {
    this.version = 0;
    this.id = importId();
  },
  onUnload() {
    this.version++;
    this.submission = null;
    this.data.text = '';
    this.data.imagePath = '';
    this.data.items = [];
    this.data.timeGroups = [];
    this.data.slots = [];
    this.data.startDate = '';
    this.data.endDate = '';
    this.data.note = '';
  },
  async choose() {
    if (this.data.busy) return;
    try {
      const result = await wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
      });
      const file = result.tempFiles[0];
      if (file.size > 600 * 1024) throw Error('请选择不超过600KB的清晰JPG或PNG图片');
      this.setData({ imagePath: file.tempFilePath, error: '' });
    } catch (e) {
      if (!/cancel/.test(e.errMsg || '')) this.setData({ error: i18n.error(e.message) });
    }
  },
  preview() {
    if (this.data.imagePath)
      wx.previewImage({ current: this.data.imagePath, urls: [this.data.imagePath] });
  },
  async request(action, input) {
    if (config.demo) throw Error('处方识别服务尚未配置');
    const { result } = await wx.cloud.callFunction({
      name: 'prescription',
      data: { action, consent: true, ...input },
      config: { timeout: 60000 },
    });
    if (!(result == null ? undefined : result.ok))
      throw Error((result == null ? undefined : result.error) || '识别整理失败，请重试');
    return result.data;
  },
  async recognize() {
    if (this.data.busy || !this.data.imagePath) return;
    const { confirm } = await i18n.modal({
      title: i18n.t('同意上传识别？'),
      content: i18n.t(
        '本次图片将发送到腾讯云OCR提取文字。请先裁剪或遮挡姓名、证件号等无关信息；识别文字经你核对后才发送给腾讯混元整理。本应用不把图片和全文保存到数据库。',
      ),
    });
    if (!confirm) return;
    const version = ++this.version;
    this.setData({ busy: true, error: '' });
    try {
      const image = await new Promise((resolve, reject) =>
        wx.getFileSystemManager().readFile({
          filePath: this.data.imagePath,
          encoding: 'base64',
          success: (r) => resolve(r.data),
          fail: reject,
        }),
      );
      const result = await this.request('ocr', { image });
      if (version === this.version)
        this.setData({ stage: 'text', text: result.text, lowConfidence: result.lowConfidence });
    } catch (e) {
      if (version === this.version) this.setData({ error: i18n.error(e.message) });
    } finally {
      if (version === this.version) this.setData({ busy: false });
    }
  },
  editText(e) {
    this.setData({ text: e.detail.value });
  },
  async organize() {
    if (this.data.busy || !this.data.text.trim()) return;
    const { confirm } = await i18n.modal({
      title: i18n.t('发送文字整理？'),
      content: i18n.t(
        '将当前核对后的文字发送到腾讯混元，只整理用药条目，不生成诊疗建议。请删除与用药无关的个人信息。',
      ),
    });
    if (!confirm) return;
    const version = ++this.version;
    this.setData({ busy: true, error: '' });
    try {
      const result = await this.request('organize', { text: this.data.text });
      if (version !== this.version) return;
      if (!result.items.length) throw Error('未找到可核对条目，请返回修改文字');
      this.startSchedule(result.items);
    } catch (e) {
      if (version === this.version) this.setData({ error: i18n.error(e.message) });
    } finally {
      if (version === this.version) this.setData({ busy: false });
    }
  },
  startSchedule(items) {
    this.groupSequence = 0;
    this.medicineSequence = 0;
    this.submission = null;
    const medicines = items.map((p) => ({
      ...p,
      times: [],
      startDate: '',
      endDate: '',
      note: '',
      confirmed: false,
    }));
    this.setData({
      items: medicines,
      timeGroups: [
        { key: 0, time: '', medicineIds: medicines.filter((p) => p.supported).map((p) => p.id) },
      ],
      stage: 'schedule',
      startDate: '',
      endDate: '',
      note: '',
      locked: false,
      done: false,
      error: '',
    });
    this.renderGroups();
  },
  renderGroups() {
    const items = this.data.items || [],
      groups = this.data.timeGroups || [];
    const scheduled = items.filter(
      (p) => p.supported && groups.some((g) => g.medicineIds.includes(p.id)),
    );
    const slots = groups
      .map((g) => ({
        ...g,
        medicines: items.map((p) => ({
          ...p,
          included: g.medicineIds.includes(p.id),
          timesText: groups
            .filter((s) => s.medicineIds.includes(p.id))
            .map((s) => s.time || i18n.data().L.rx_pickTime)
            .sort()
            .join(' · '),
        })),
      }))
      .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    this.setData({
      slots,
      selectedCount: scheduled.length,
      confirmedCount: scheduled.filter((p) => p.confirmed).length,
    });
  },
  updateGroups(groups, affected) {
    const items = this.data.items.map((p) => ({
      ...p,
      times: groups
        .filter((g) => g.medicineIds.includes(p.id))
        .map((g) => g.time)
        .sort(),
      confirmed: affected.includes(p.id) ? false : p.confirmed,
    }));
    this.setData({ timeGroups: groups, items, error: '' });
    this.renderGroups();
  },
  groupTime(e) {
    if (this.data.busy || this.data.locked) return;
    const key = Number(e.currentTarget.dataset.key),
      time = e.detail.value,
      group = this.data.timeGroups.find((g) => g.key === key);
    if (!group || group.time === time) return;
    if (this.data.timeGroups.some((g) => g.key !== key && g.time === time)) {
      this.setData({ error: i18n.t('该时间已存在，请修改已有时段') });
      return;
    }
    this.updateGroups(
      this.data.timeGroups.map((g) => (g.key === key ? { ...g, time } : g)),
      group.medicineIds,
    );
  },
  addMedicine(e) {
    if (this.data.busy || this.data.locked || this.data.items.length >= 20) return;
    const key = Number(e.currentTarget.dataset.key),
      group = this.data.timeGroups.find((g) => g.key === key);
    if (!group) return;
    let id;
    do {
      id = 'manual_' + ++this.medicineSequence;
    } while (this.data.items.some((p) => p.id === id));
    const medicine = {
      id,
      manual: true,
      name: '',
      dose: '',
      frequencyText: '',
      source: '',
      supported: true,
      uncertain: false,
      confirmed: false,
      times: [group.time],
      startDate: this.data.startDate,
      endDate: this.data.endDate,
      note: this.data.note,
    };
    this.setData({
      items: this.data.items.concat(medicine),
      timeGroups: this.data.timeGroups.map((g) =>
        g.key === key ? { ...g, medicineIds: g.medicineIds.concat(id) } : g,
      ),
      error: '',
    });
    this.renderGroups();
  },
  addGroup() {
    if (this.data.busy || this.data.locked || this.data.timeGroups.length >= 6) return;
    this.updateGroups(
      this.data.timeGroups.concat({ key: ++this.groupSequence, time: '', medicineIds: [] }),
      [],
    );
  },
  removeGroup(e) {
    if (this.data.busy || this.data.locked || this.data.timeGroups.length <= 1) return;
    const key = Number(e.currentTarget.dataset.key),
      group = this.data.timeGroups.find((g) => g.key === key);
    if (group)
      this.updateGroups(
        this.data.timeGroups.filter((g) => g.key !== key),
        group.medicineIds,
      );
  },
  toggleMedicine(e) {
    if (this.data.busy || this.data.locked) return;
    const { key, id } = e.currentTarget.dataset,
      group = this.data.timeGroups.find((g) => g.key === Number(key));
    if (!group) return;
    const ids = group.medicineIds.filter((value) => value !== id);
    if (e.detail.value.includes(id)) ids.push(id);
    this.groupMedicines({ currentTarget: { dataset: { key } }, detail: { value: ids } });
  },
  groupMedicines(e) {
    if (this.data.busy || this.data.locked) return;
    const key = Number(e.currentTarget.dataset.key),
      group = this.data.timeGroups.find((g) => g.key === key);
    if (!group) return;
    const selected = new Set(e.detail.value),
      ids = this.data.items.filter((p) => p.supported && selected.has(p.id)).map((p) => p.id);
    const affected = [...new Set([...group.medicineIds, ...ids])].filter(
      (id) => group.medicineIds.includes(id) !== ids.includes(id),
    );
    this.updateGroups(
      this.data.timeGroups.map((g) => (g.key === key ? { ...g, medicineIds: ids } : g)),
      affected,
    );
  },
  medicineField(e) {
    if (this.data.busy || this.data.locked) return;
    const { id, field } = e.currentTarget.dataset;
    if (!['name', 'dose'].includes(field)) return;
    this.setData({
      items: this.data.items.map((p) =>
        p.id === id ? { ...p, [field]: e.detail.value, confirmed: false } : p,
      ),
      error: '',
    });
    this.renderGroups();
  },
  sharedField(e) {
    if (this.data.busy || this.data.locked) return;
    const field = e.currentTarget.dataset.field;
    if (!['startDate', 'endDate', 'note'].includes(field)) return;
    this.setData({
      [field]: e.detail.value,
      items: this.data.items.map((p) => ({ ...p, [field]: e.detail.value, confirmed: false })),
      error: '',
    });
    this.renderGroups();
  },
  clearSharedDate(e) {
    this.sharedField({ ...e, detail: { value: '' } });
  },
  confirmMedicine(e) {
    if (this.data.busy || this.data.locked) return;
    const id = e.currentTarget.dataset.id,
      item = this.data.items.find((p) => p.id === id);
    if (
      !(item == null ? undefined : item.supported) ||
      !this.data.timeGroups.some((g) => g.medicineIds.includes(id))
    )
      return;
    if (!e.detail.value.includes('yes')) {
      this.setData({
        items: this.data.items.map((p) => (p.id === id ? { ...p, confirmed: false } : p)),
      });
      this.renderGroups();
      return;
    }
    try {
      const plan = validatePlan(item);
      this.setData({
        items: this.data.items.map((p) => (p.id === id ? { ...p, ...plan, confirmed: true } : p)),
        error: '',
      });
      this.renderGroups();
    } catch (e) {
      this.setData({ error: i18n.error(e.message) });
      this.renderGroups();
    }
  },
  async importPlans() {
    if (this.data.busy || this.data.done || !this.data.selectedCount) return;
    const version = this.version;
    if (!this.submission) {
      try {
        const groups = this.data.timeGroups.filter((g) => g.medicineIds.length);
        if (groups.some((g) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(g.time)))
          throw Error('请选择本时段的提醒时间');
        if (this.data.selectedCount !== this.data.confirmedCount)
          throw Error('请逐项确认每日固定计划');
        const plans = this.data.items
          .filter((p) => p.supported && groups.some((g) => g.medicineIds.includes(p.id)))
          .map((p) => ({ ...validatePlan(p), confirmed: true, dailyFixed: true }));
        this.setData({ busy: true, error: '' });
        const { confirm } = await i18n.modal({
          title: i18n.t('导入已确认的计划？'),
          content: i18n.t(
            '仅导入已逐项确认的每日固定计划。原有计划不会被覆盖；现有提醒将重新安排，一次性提醒需要重新订阅。',
          ),
        });
        if (version !== this.version) return;
        if (!confirm) {
          this.setData({ busy: false });
          return;
        }
        this.submission = { importId: this.id, plans };
      } catch (e) {
        if (version === this.version) this.setData({ busy: false, error: i18n.error(e.message) });
        return;
      }
    }
    this.setData({ busy: true, locked: true, error: '' });
    try {
      await call('importPlans', this.submission);
      if (version !== this.version) return;
      this.setData({
        done: true,
        text: '',
        imagePath: '',
        items: [],
        timeGroups: [],
        slots: [],
        selectedCount: 0,
        confirmedCount: 0,
        startDate: '',
        endDate: '',
        note: '',
      });
      this.submission = null;
    } catch (e) {
      if (version !== this.version) return;
      if (e.rejected) {
        this.submission = null;
        this.id = importId();
        this.setData({ locked: false });
      }
      this.setData({ error: i18n.error(e.message) });
    } finally {
      if (version === this.version) this.setData({ busy: false });
    }
  },
  home() {
    wx.navigateBack();
  },
  restart() {
    if (this.data.busy || this.data.locked) return;
    this.version++;
    this.id = importId();
    this.submission = null;
    this.setData({
      stage: 'text',
      items: [],
      timeGroups: [],
      slots: [],
      error: '',
      selectedCount: 0,
      confirmedCount: 0,
      startDate: '',
      endDate: '',
      note: '',
    });
  },
});
