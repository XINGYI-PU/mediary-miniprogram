const cloud = require('wx-server-sdk');
const { nextDose, inCourse, dateKey } = require('./domain');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database({ throwOnNotFound: false });
exports.main = async () => {
  if (cloud.getWXContext().OPENID) throw Error('仅允许服务端定时触发');
  const templateId = process.env.TEMPLATE_ID;
  const keys = [process.env.FIELD_NAME, process.env.FIELD_DOSE, process.env.FIELD_TIME];
  if (
    !templateId ||
    !/^thing\d+$/.test(keys[0] || '') ||
    !/^thing\d+$/.test(keys[1] || '') ||
    !/^time\d+$/.test(keys[2] || '') ||
    new Set(keys).size !== 3
  )
    throw Error('请配置模板及药名thing、剂量thing、时间time字段');
  let processed = 0;
  // 有界批处理；积压保留给下一分钟。发送中的任务不自动重发，避免网络超时后重复通知。
  const batch = await db
    .collection('reminders')
    .where({ status: 'pending', dueAt: db.command.lte(Date.now()) })
    .limit(50)
    .get();
  for (const candidate of batch.data) {
    const job = await db.runTransaction(async (tx) => {
      const ref = tx.collection('reminders').doc(candidate._id);
      const current = (await ref.get()).data;
      if (!current) return null;
      if (current.status !== 'pending' || current.dueAt > Date.now()) return null;
      const user = (await tx.collection('users').doc(candidate._id).get()).data;
      if (!user) {
        await ref.remove();
        return null;
      }
      const recorded = current.planIds.every((id) =>
        user.records.some(
          (r) => r.planId === id && r.date === current.date && r.time === current.time,
        ),
      );
      const active = user.plans.some(
        (p) =>
          current.planIds.includes(p.id) &&
          p.active &&
          p.times.includes(current.time) &&
          inCourse(p, current.date) &&
          inCourse(p, dateKey(Date.now(), user.timezone || { offsetMinutes: 480 })),
      );
      const status =
        recorded || !active
          ? 'cancelled'
          : Date.now() - current.dueAt > 600000
            ? 'expired'
            : 'sending';
      const next =
        status !== 'sending' && current.mode === 'longterm'
          ? nextDose(user.plans, Date.now(), user.timezone || { offsetMinutes: 480 })
          : null;
      await ref.update({
        data: next
          ? { ...next, status: 'pending', lastStatus: status, updatedAt: Date.now() }
          : { status, updatedAt: Date.now() },
      });
      return status === 'sending' ? current : null;
    });
    if (!job) continue;
    let status = 'sent',
      errorCode = '';
    try {
      const response = await cloud.openapi.subscribeMessage.send({
        touser: job.openid,
        templateId,
        page: 'pages/home/index',
        miniprogramState: process.env.MINIPROGRAM_STATE || 'formal',
        lang: 'zh_CN',
        data: {
          [keys[0]]: { value: job.name },
          [keys[1]]: { value: job.dose },
          [keys[2]]: { value: job.date + ' ' + job.time },
        },
      });
      if (response.errCode) {
        status = 'failed';
        errorCode = String(response.errCode);
      }
    } catch (error) {
      status = 'unknown';
      errorCode = String(error.errCode || error.code || 'NETWORK');
    }
    await db.runTransaction(async (tx) => {
      const user = (await tx.collection('users').doc(candidate._id).get()).data;
      const next =
        status === 'sent' && job.mode === 'longterm'
          ? nextDose(user.plans, Date.now(), user.timezone || { offsetMinutes: 480 })
          : null;
      await tx
        .collection('reminders')
        .doc(candidate._id)
        .update({
          data: next
            ? { ...next, status: 'pending', lastStatus: 'sent', errorCode, updatedAt: Date.now() }
            : { status, errorCode, updatedAt: Date.now() },
        });
    });
    processed++;
  }
  return { processed };
};
