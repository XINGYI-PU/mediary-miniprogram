const config = require('../config');
const domain = require('../utils/domain');
const KEY = 'medicine-box-v1';
function diagnosticValue(value, fallback = 'UNAVAILABLE') {
  const text = String(value == null ? '' : value);
  return /^[A-Za-z0-9_.:-]{1,100}$/.test(text) ? text : fallback;
}
function logFailure(action, phase, error, requestId) {
  console.error('[api-client-error]', {
    action,
    phase,
    code: diagnosticValue(error.errCode || error.code),
    requestId: diagnosticValue(requestId || error.requestID || error.requestId),
  });
}
async function call(action, input = {}) {
  const timezone = domain.deviceTimezone();
  if (!config.demo) {
    if (!config.envId) throw Error('尚未配置云环境');
    if (action === 'clear') console.info('[api-client-request]', { action: 'clear' });
    let response;
    try {
      response = await wx.cloud.callFunction({ name: 'api', data: { action, input, timezone } });
    } catch (error) {
      logFailure(action, 'transport', error);
      throw error;
    }
    const result = response.result,
      requestId = response.requestID || response.requestId;
    if (!result || !result.ok) {
      const outdated =
        (result == null ? undefined : result.error) === '不支持的操作' &&
        ['updateSlot', 'deleteSlot', 'markGroup'].includes(action);
      const error = Error(
        outdated
          ? '当前服务尚未更新，暂不支持此功能。'
          : (result == null ? undefined : result.error) || '服务暂不可用',
      );
      error.rejected = (result == null ? undefined : result.ok) === false;
      if (outdated) error.code = 'API_VERSION_OUTDATED';
      else if (result == null ? undefined : result.code) error.code = diagnosticValue(result.code);
      error.requestId = diagnosticValue(requestId);
      logFailure(action, 'response', error, requestId);
      throw error;
    }
    if (action === 'clear')
      console.info('[api-client-result]', {
        action: 'clear',
        ok: true,
        requestId: diagnosticValue(requestId),
      });
    return result.data;
  }
  if (action === 'importPlans') throw Error('处方识别服务尚未配置');
  if (action.startsWith('family')) throw Error('家人关怀需要云端模式，请在微信真机体验版中使用');
  const state = wx.getStorageSync(KEY) || { plans: [], records: [], reminder: null };
  state.timezone = timezone;
  state.records = state.records
    .filter((r) => r.date >= domain.dateKey(Date.now() - 89 * 86400000))
    .slice(0, 1500);
  if (action === 'add') {
    if (state.plans.length >= 20) throw Error('最多保存20个计划');
    state.plans.push({ ...domain.validatePlan(input), id: 'p' + Date.now(), active: true });
  }
  if (action === 'addGroup') {
    const plans = domain.validateGroup(input),
      fingerprint = JSON.stringify(plans);
    const receipt = (state.groupReceipts || []).find((r) => r.id === input.requestId);
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) throw Error('导入内容已变化，请重新核对');
      return state;
    }
    if (state.plans.length + plans.length > 20) throw Error('最多保存20个计划');
    const signature = (p) =>
      JSON.stringify([p.name, p.dose, p.times, p.startDate || '', p.endDate || '']);
    const seen = new Set(state.plans.map(signature));
    for (const p of plans) {
      const key = signature(p);
      if (seen.has(key)) throw Error('包含重复计划，请核对后再导入');
      seen.add(key);
    }
    state.plans.push(
      ...plans.map((p, i) => ({
        ...p,
        id: 'p' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2),
        active: true,
      })),
    );
    state.groupReceipts = (state.groupReceipts || [])
      .concat({ id: input.requestId, fingerprint })
      .slice(-50);
  }
  if (action === 'toggle') {
    const p = state.plans.find((p) => p.id === input.id);
    if (p) p.active = !p.active;
  }
  if (action === 'mark') domain.mark(state, input);
  if (action === 'markGroup') domain.markGroup(state, input);
  if (['updateSlot', 'deleteSlot'].includes(action)) {
    const fingerprint = JSON.stringify({ action, input }),
      receipt = (state.slotReceipts || []).find((r) => r.id === input.requestId);
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) throw Error('保存内容已变化，请重新确认');
      return state;
    }
    const mutation = domain.prepareSlotMutation(state.plans, input, action);
    state.plans = mutation.plans.map((p, i) =>
      p.id
        ? p
        : { ...p, id: 'p' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2) },
    );
    state.slotReceipts = (state.slotReceipts || [])
      .concat({ id: input.requestId, fingerprint })
      .slice(-50);
  }
  if (action === 'updatePlan') {
    const plan = state.plans.find((p) => p.id === input.id);
    if (!plan) throw Error('计划不存在，请刷新后重试');
    Object.assign(plan, domain.validatePlan({ ...plan, ...input }));
  }
  if (action === 'deletePlan') {
    if (!state.plans.some((p) => p.id === input.id)) throw Error('计划不存在，请刷新后重试');
    state.plans = state.plans.filter((p) => p.id !== input.id);
  }
  if (action === 'clear') {
    wx.removeStorageSync(KEY);
    return { plans: [], records: [], reminder: null };
  }
  if (action === 'subscribe') throw Error('演示模式不会发送微信通知');
  wx.setStorageSync(KEY, state);
  return state;
}
module.exports = { call };
