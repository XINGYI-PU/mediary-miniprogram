const crypto = require('crypto'),
  { prepareSlotMutation } = require('./domain');
function prepareSlotOperation(state, input, action) {
  if (typeof input.requestId !== 'string' || !/^slot_[A-Za-z0-9_-]{12,80}$/.test(input.requestId))
    throw Error('本时段计划已变化，请刷新后重试');
  const fingerprint = crypto
    .createHash('sha256')
    .update(JSON.stringify({ action, input }))
    .digest('hex');
  const receipt = (state.slotReceipts || []).find((r) => r.id === input.requestId);
  if (receipt) {
    if (receipt.fingerprint !== fingerprint) throw Error('保存内容已变化，请重新确认');
    return { replayed: true };
  }
  const mutation = prepareSlotMutation(state.plans, input, action);
  return {
    ...mutation,
    plans: mutation.plans.map((p) =>
      p.id ? p : { ...p, id: crypto.randomBytes(8).toString('hex') },
    ),
    receipt: { id: input.requestId, fingerprint, createdAt: Date.now() },
  };
}
module.exports = { prepareSlotOperation };
