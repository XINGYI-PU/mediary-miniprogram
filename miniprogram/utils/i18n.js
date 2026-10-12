const { keys, catalog } = require('./locales');
const KEY = 'medicine-language-v1';
function normalize(value) {
  const code = String(value || '')
    .toLowerCase()
    .replace(/_/g, '-');
  if (/^zh($|-)/.test(code)) return 'zh';
  if (/^ko($|-)/.test(code)) return 'ko';
  return 'en';
}
function preference() {
  try {
    const value = wx.getStorageSync(KEY);
    return ['zh', 'en', 'ko'].includes(value) ? value : 'system';
  } catch (_) {
    return 'system';
  }
}
function language() {
  const saved = preference();
  if (saved !== 'system') return saved;
  try {
    const info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync();
    return normalize(info.language || 'en');
  } catch (_) {
    return 'zh';
  }
}
function setPreference(value) {
  if (!['system', 'zh', 'en', 'ko'].includes(value)) return false;
  wx.setStorageSync(KEY, value);
  return true;
}
function t(text) {
  const key = keys[text];
  return key ? catalog[language()][key] : text;
}
function data() {
  return { L: catalog[language()], language: language(), languagePreference: preference() };
}
function sync(page, title) {
  page.setData(data());
  if (typeof wx !== 'undefined' && wx.setNavigationBarTitle)
    wx.setNavigationBarTitle({ title: t(title) });
}
function error(message) {
  return keys[message] ? t(message) : t('操作失败，请重试');
}
function modal(options) {
  return wx.showModal({ confirmText: t('确定'), cancelText: t('取消'), ...options });
}
module.exports = { normalize, preference, language, setPreference, t, data, sync, error, modal };
