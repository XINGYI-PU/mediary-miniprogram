const { prepareImport } = require('./import');
const { prepareSlotOperation } = require('./slots');
const family = require('./family');
const cloud = require('wx-server-sdk'),
  crypto = require('crypto');
const {
  validatePlan,
  validateGroup,
  nextDose,
  mark,
  markGroup,
  dateKey,
  validateTimezone,
} = require('./domain');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database({ throwOnNotFound: false });
async function read(ref) {
  try {
    return (await ref.get()).data || null;
  } catch (e) {
    const code = String(e.code || e.errCode || ''),
      message = String(e.message || e.errMsg || '');
    if (family.isMissingCollection(e)) throw e;
    const missingDocument =
      ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST'].includes(code) ||
      ((!code || code === '-502005') &&
        !/permission|denied|unauthoriz|forbidden|timeout|network|权限|拒绝|超时|网络/i.test(
          message,
        ) &&
        /document.*(not exist|not found)|文档不存在/i.test(message));
    if (missingDocument) return null;
    throw e;
  }
}
exports.main = async (event) => {
  try {
    const { OPENID } = cloud.getWXContext();
    if (!OPENID) throw Error('请从微信小程序登录');
    const uid = crypto.createHash('sha256').update(OPENID).digest('hex');
    const action = event.action,
      input = event.input || {};
    if (family.actions.includes(action))
      return {
        ok: true,
        data: await db.runTransaction((tx) => family.handle(tx, read, uid, action, input)),
      };
    if (
      ![
        'load',
        'add',
        'addGroup',
        'importPlans',
        'updatePlan',
        'updateSlot',
        'deleteSlot',
        'toggle',
        'deletePlan',
        'mark',
        'markGroup',
        'subscribe',
        'cancel',
        'clear',
      ].includes(action)
    )
      throw Error('不支持的操作');
    const result = await db.runTransaction(async (tx) => {
      const found = await read(tx.collection('users').doc(uid));
      const state = found || { plans: [], records: [], reminder: null };
      delete state._id;
      const imported =
        action === 'importPlans'
          ? prepareImport(input, state)
          : action === 'addGroup'
            ? prepareImport(
                {
                  importId: input.requestId,
                  plans: validateGroup(input).map((p) => ({
                    ...p,
                    confirmed: true,
                    dailyFixed: true,
                  })),
                },
                state,
              )
            : null;
      if (imported?.replayed) return state;
      const slotOperation = ['updateSlot', 'deleteSlot'].includes(action)
        ? prepareSlotOperation(state, input, action)
        : null;
      if (slotOperation?.replayed) return state;
      const jobRef = tx.collection('reminders').doc(uid);
      const previousZone = state.timezone || { offsetMinutes: 480 };
      const zone = event.timezone ? validateTimezone(event.timezone) : previousZone;
      if (JSON.stringify(zone) !== JSON.stringify(previousZone)) {
        const job = await read(jobRef);
        if (job?.status === 'sending') throw Error('提醒正在发送，请稍后重试以同步手机时区');
        if (job?.status === 'pending') {
          const dose = nextDose(state.plans, Date.now(), zone);
          if (dose) await jobRef.update({ data: dose });
          else {
            await jobRef.remove();
            state.reminder = null;
          }
        }
      }
      state.timezone = zone;
      state.records = state.records
        .filter((r) => r.date >= dateKey(Date.now() - 89 * 86400000, zone))
        .slice(0, 1500);
      if (slotOperation) {
        const existing = await read(jobRef),
          before = state.plans;
        const affected =
          existing &&
          (existing.planIds || [existing.planId]).some((id) => {
            if (!slotOperation.changedPlanIds.includes(id)) return false;
            const old = before.find((p) => p.id === id),
              updated = slotOperation.plans.find((p) => p.id === id);
            return (
              !updated ||
              !updated.times.includes(existing.time) ||
              existing.time === input.time ||
              ['name', 'dose', 'startDate', 'endDate', 'note'].some(
                (key) => (old[key] || '') !== (updated[key] || ''),
              )
            );
          });
        if (affected && existing.status === 'sending')
          throw Error('该时段提醒正在发送，请稍后重试');
        state.plans = slotOperation.plans;
        state.slotReceipts = (state.slotReceipts || []).concat(slotOperation.receipt).slice(-50);
        if (
          slotOperation.hasChanges &&
          existing?.mode === 'longterm' &&
          existing.status === 'pending'
        ) {
          const dose = nextDose(state.plans, Date.now(), zone);
          if (dose) await jobRef.update({ data: dose });
          else {
            await jobRef.remove();
            state.reminder = null;
          }
        } else if (affected) {
          await jobRef.remove();
          state.reminder = null;
        }
      }
      if (action === 'updatePlan') {
        const plan = state.plans.find((p) => p.id === input.id);
        if (!plan) throw Error('计划不存在，请刷新后重试');
        const updated = validatePlan({ ...plan, ...input });
        const changed =
          plan.name !== updated.name ||
          plan.dose !== updated.dose ||
          JSON.stringify(plan.times) !== JSON.stringify(updated.times) ||
          (plan.startDate || '') !== updated.startDate ||
          (plan.endDate || '') !== updated.endDate ||
          (plan.note || '') !== updated.note ||
          JSON.stringify(plan.timeLabels || {}) !== JSON.stringify(updated.timeLabels);
        if (changed) {
          const job = await read(jobRef);
          const affected = job && (job.planIds || [job.planId]).includes(plan.id);
          if (affected && job.status === 'sending') throw Error('该计划提醒正在发送，请稍后再编辑');
          Object.assign(plan, updated);
          if (job?.status === 'pending' && job.mode === 'longterm') {
            const dose = nextDose(state.plans, Date.now(), zone);
            if (dose) await jobRef.update({ data: dose });
            else {
              await jobRef.remove();
              state.reminder = null;
            }
          } else if (affected) {
            await jobRef.remove();
            state.reminder = null;
          }
        }
      }
      if (action === 'deletePlan') {
        if (!state.plans.some((p) => p.id === input.id)) throw Error('计划不存在，请刷新后重试');
        const existing = await read(jobRef);
        const affected = existing && (existing.planIds || [existing.planId]).includes(input.id);
        if (affected && existing.status === 'sending')
          throw Error('该计划的提醒正在发送，请稍后再删除');
        state.plans = state.plans.filter((p) => p.id !== input.id);
        if (affected) {
          await jobRef.remove();
          state.reminder = null;
          if (existing.mode === 'longterm' && existing.status === 'pending') {
            const dose = nextDose(state.plans, Date.now(), zone);
            if (dose)
              await jobRef.set({
                data: {
                  ...dose,
                  openid: OPENID,
                  mode: 'longterm',
                  status: 'pending',
                  createdAt: Date.now(),
                },
              });
          }
        }
      }
      if (action === 'add') {
        if (state.plans.length >= 20) throw Error('最多保存20个计划');
        state.plans.push({
          ...validatePlan(input),
          id: crypto.randomBytes(8).toString('hex'),
          active: true,
        });
      }
      if (imported) {
        for (const plan of imported.plans)
          state.plans.push({ ...plan, id: crypto.randomBytes(8).toString('hex'), active: true });
        state.importReceipts = (state.importReceipts || []).concat(imported.receipt).slice(-50);
      }
      if (action === 'toggle') {
        const p = state.plans.find((p) => p.id === input.id);
        if (!p) throw Error('计划不存在');
        p.active = !p.active;
      }
      if (action === 'mark') mark(state, input);
      if (action === 'markGroup') markGroup(state, input);
      if (action === 'subscribe') {
        if (!process.env.TEMPLATE_ID) throw Error('服务端尚未配置订阅模板');
        if (!['longterm', 'once'].includes(process.env.SUBSCRIPTION_MODE))
          throw Error('服务端尚未确认订阅模板类型');
        const dose = nextDose(state.plans, Date.now(), zone);
        if (!dose) throw Error('请先添加并启用用药计划');
        const existing = await read(jobRef);
        if (existing && ['pending', 'sending'].includes(existing.status))
          throw Error('已有待发送提醒，请等待完成或取消后再订阅');
        await jobRef.set({
          data: {
            ...dose,
            openid: OPENID,
            mode: process.env.SUBSCRIPTION_MODE === 'longterm' ? 'longterm' : 'once',
            status: 'pending',
            createdAt: Date.now(),
          },
        });
        state.reminder = { ...dose, status: 'pending' };
      }
      if (['add', 'addGroup', 'importPlans', 'toggle', 'cancel', 'clear'].includes(action)) {
        const existing = await read(jobRef);
        if (existing?.status === 'sending') throw Error('提醒正在发送，请稍后重试');
        if (existing) await jobRef.remove();
        state.reminder = null;
        if (
          ['add', 'addGroup', 'importPlans', 'toggle'].includes(action) &&
          existing?.mode === 'longterm' &&
          existing?.status === 'pending'
        ) {
          const dose = nextDose(state.plans, Date.now(), zone);
          if (dose)
            await jobRef.set({
              data: {
                ...dose,
                openid: OPENID,
                mode: 'longterm',
                status: 'pending',
                createdAt: Date.now(),
              },
            });
        }
      }
      if (action === 'clear') {
        await family.handle(tx, read, uid, 'clear');
        state.plans = [];
        state.records = [];
        if (found) await tx.collection('users').doc(uid).remove();
        return state;
      }
      const job = await read(jobRef);
      if (job) {
        const { openid, _id, ...safe } = job;
        state.reminder = safe;
      }
      state.updatedAt = Date.now();
      await tx.collection('users').doc(uid).set({ data: state });
      return state;
    });
    return { ok: true, data: result };
  } catch (e) {
    console.error('api failed', e.errCode || e.code || 'application');
    return {
      ok: false,
      code: e.errCode || e.code || 'APPLICATION_ERROR',
      error: e.message || '操作失败，请重试',
    };
  }
};
