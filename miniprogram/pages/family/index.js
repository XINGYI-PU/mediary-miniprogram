const i18n = require('../../utils/i18n');
const { call } = require('../../services/store');
const { localStamp } = require('../../utils/domain');
const statusText = {
  invited: '等待家属领取',
  requested: '等待本人确认',
  active: '共享中',
  expired: '邀请已过期',
  revoked: '共享已解除',
};
const timeText = (n) =>
  n ? localStamp(n, require('../../utils/domain').deviceTimezone()) : i18n.t('尚无同步时间');
Page({
  data: {
    ...i18n.data(),
    busy: false,
    error: '',
    consent: false,
    token: '',
    ownerLabel: '',
    memberLabel: '',
    outgoing: null,
    incoming: null,
    shared: null,
  },
  onLoad(options) {
    this.setData({ token: options.token || '' });
    wx.hideShareMenu();
  },
  onShow() {
    i18n.sync(this, '家人关怀');
    this.hidden = false;
    this.setData({ consent: !!wx.getStorageSync('medicine-consent-v1') });
    if (this.data.consent) this.load();
    this.timer = setInterval(() => {
      if (this.data.consent && !this.data.busy) this.load();
    }, 30000);
  },
  onHide() {
    this.hidden = true;
    clearInterval(this.timer);
    this.setData({ shared: null });
  },
  onUnload() {
    this.hidden = true;
    clearInterval(this.timer);
  },
  privacy() {
    wx.navigateTo({ url: '/pages/privacy/index' });
  },
  agree() {
    wx.setStorageSync('medicine-consent-v1', true);
    this.setData({ consent: true });
    this.load();
  },
  field(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },
  async load() {
    await this.perform('familyLoad');
  },
  async perform(action, input = {}) {
    if (this.data.busy) return false;
    this.setData({ busy: true, error: '', shared: null });
    try {
      const result = await call(action, input);
      const state = action === 'familyClaim' ? await call('familyLoad') : result;
      if (this.hidden) return false;
      const decorate = (r) =>
        r
          ? { ...r, statusText: i18n.t(statusText[r.status]), expiry: timeText(r.expiresAt) }
          : null;
      this.setData({ outgoing: decorate(state.outgoing), incoming: decorate(state.incoming) });
      if ((state.incoming == null ? undefined : state.incoming.status) === 'active') {
        const shared = await call('familyView', { token: state.incoming.token });
        if (this.hidden) return false;
        this.setData({
          shared: {
            ...shared,
            today: shared.today.map((item) => ({
              ...item,
              statusText: i18n.t(
                item.status === 'taken'
                  ? '已服用'
                  : item.status === 'skipped'
                    ? '已跳过'
                    : '待记录',
              ),
            })),
            updatedText: timeText(shared.updatedAt),
            checkedText: timeText(shared.checkedAt),
          },
        });
      }
      return true;
    } catch (e) {
      this.setData({ error: i18n.error(e.message), shared: null });
      return false;
    } finally {
      this.setData({ busy: false });
    }
  },
  async invite() {
    const answer = await i18n.modal({
      title: i18n.t('向一位家属共享今日用药？'),
      content: i18n.t(
        '确认关系后，家属可查看你当天的药名、剂量、计划时间及记录状态。不共享历史记录。你可以随时解除。',
      ),
      confirmText: i18n.t('生成邀请'),
    });
    if (answer.confirm) await this.perform('familyInvite', { ownerLabel: this.data.ownerLabel });
  },
  async claim() {
    if (
      await this.perform('familyClaim', {
        token: this.data.token,
        memberLabel: this.data.memberLabel,
      })
    ) {
      this.setData({ token: '' });
      wx.showToast({ title: i18n.t('请等待本人确认'), icon: 'none' });
    }
  },
  async confirm() {
    const r = this.data.outgoing;
    if (!r) return;
    const answer = await i18n.modal({
      title: i18n.t('确认是你邀请的家属？'),
      content:
        i18n.t('申请人自填称呼为“') +
        r.memberLabel +
        i18n.t('”。请通过微信联系核实对方身份，确认后即可查看你的今日用药。'),
      confirmText: i18n.t('确认共享'),
    });
    if (answer.confirm) await this.perform('familyConfirm', { token: r.token });
  },
  async revoke(e) {
    const token = e.currentTarget.dataset.token;
    const answer = await i18n.modal({
      title: i18n.t('取消邀请或解除共享？'),
      content: i18n.t(
        '解除后将停止后续访问。对方之前已看到或自行保存的内容无法撤回。你的用药记录不会删除。',
      ),
      confirmText: i18n.t('解除'),
    });
    if (answer.confirm) await this.perform('familyRevoke', { token });
  },
  onShareAppMessage() {
    const r = this.data.outgoing;
    if ((r == null ? undefined : r.status) === 'invited')
      return {
        title: i18n.t('邀请你加入我的家人关怀'),
        path: '/pages/family/index?token=' + r.token,
        imageUrl: '/assets/family-share.png',
      };
    return {
      title: i18n.t('Medic日记'),
      path: '/pages/home/index',
      imageUrl: '/assets/family-share.png',
    };
  },
});
