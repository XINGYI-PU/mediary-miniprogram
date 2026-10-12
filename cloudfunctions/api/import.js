const { validatePlan } = require('./domain'),
  crypto = require('crypto');
function prepareImport(input, existing) {
  if (
    typeof input.importId !== 'string' ||
    !/^rx_[A-Za-z0-9_-]{12,80}$/.test(input.importId) ||
    !Array.isArray(input.plans) ||
    !input.plans.length ||
    input.plans.length > 20
  )
    throw Error('请逐项确认后再导入');
  const plans = input.plans.map((p) => {
    if (p.confirmed !== true || p.dailyFixed !== true) throw Error('请逐项确认每日固定计划');
    return validatePlan(p);
  });
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify(plans)).digest('hex');
  const receipt = (existing.importReceipts || []).find((x) => x.id === input.importId);
  if (receipt) {
    if (receipt.fingerprint !== fingerprint) throw Error('导入内容已变化，请重新核对');
    return { replayed: true };
  }
  if (existing.plans.length + plans.length > 20) throw Error('最多保存20个计划');
  const signature = (p) =>
    JSON.stringify([p.name, p.dose, p.times, p.startDate || '', p.endDate || '']);
  const seen = new Set(existing.plans.map(signature));
  for (const p of plans) {
    const key = signature(p);
    if (seen.has(key)) throw Error('包含重复计划，请核对后再导入');
    seen.add(key);
  }
  return { plans, receipt: { id: input.importId, fingerprint, createdAt: Date.now() } };
}
module.exports = { prepareImport };
