const crypto = require('crypto');
const { dateKey, recordId, inCourse } = require('./domain');
function isMissingCollection(error) {
  const code = String(error.code || error.errCode || ''),
    message = String(error.message || error.errMsg || '');
  if (
    code !== 'DATABASE_COLLECTION_NOT_EXIST' &&
    /permission|denied|unauthoriz|forbidden|timeout|network|权限|拒绝|超时|网络/i.test(message)
  )
    return false;
  return (
    code === 'DATABASE_COLLECTION_NOT_EXIST' ||
    ((!code || code === '-502005') &&
      /\bDATABASE_COLLECTION_NOT_EXIST\b|collection(?:s)?(?:\s+|[^a-z]+)(?:not exist|does not exist|not found)|集合不存在/i.test(
        message,
      ))
  );
}
const actions = [
  'familyLoad',
  'familyInvite',
  'familyClaim',
  'familyConfirm',
  'familyRevoke',
  'familyView',
];
const validToken = (token) => typeof token === 'string' && /^[a-f0-9]{32}$/.test(token);
const label = (value) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 12)
    throw Error('请填写1至12字的称呼');
  return value.trim();
};
module.exports = {
  actions,
  isMissingCollection,
  async handle(tx, read, uid, action, input = {}) {
    const col = tx.collection('family'),
      now = Date.now();
    const profileRef = (id) => col.doc('p_' + id);
    let storedProfile;
    try {
      storedProfile = await read(profileRef(uid));
    } catch (error) {
      if (action === 'clear' && isMissingCollection(error)) return;
      if (action === 'clear') {
        const failure = Error('家人共享数据暂时无法清理，请稍后重试');
        failure.code = error.code || error.errCode;
        throw failure;
      }
      throw error;
    }
    const profile = storedProfile || {};
    delete profile._id;
    const inviteRef = (token) => col.doc('i_' + token);
    const get = async (token) => (validToken(token) ? read(inviteRef(token)) : null);
    const status = (r) =>
      r && ['invited', 'requested'].includes(r.status) && r.expiresAt <= now
        ? 'expired'
        : r?.status;
    const live = (r) => r && ['invited', 'requested', 'active'].includes(status(r));
    const safe = (r) =>
      r
        ? {
            token: r.token,
            status: status(r),
            ownerLabel: r.ownerLabel,
            memberLabel: r.memberLabel || '',
            expiresAt: r.expiresAt,
            updatedAt: r.updatedAt,
          }
        : null;
    const log = async (r, type) => {
      r.status = type;
      r.updatedAt = now;
      r.events = (r.events || []).concat({ type, actor: uid, at: now }).slice(-8);
      delete r._id;
      await inviteRef(r.token).set({ data: r });
    };
    const revoke = async (r) => {
      if (r && r.status !== 'revoked') await log(r, 'revoked');
    };
    if (action === 'clear') {
      const tokens = [...new Set([profile.outgoing, profile.incoming].filter(validToken))],
        relatedInvites = [],
        otherProfiles = new Map();
      for (const token of tokens) {
        const relation = await get(token);
        if (!relation || (relation.owner !== uid && relation.member !== uid)) continue;
        const other = relation.owner === uid ? relation.member : relation.owner;
        if (other && other !== uid) {
          if (!otherProfiles.has(other)) otherProfiles.set(other, await read(profileRef(other)));
          const otherProfile = otherProfiles.get(other);
          if (otherProfile) {
            delete otherProfile._id;
            if (otherProfile.outgoing === token) delete otherProfile.outgoing;
            if (otherProfile.incoming === token) delete otherProfile.incoming;
          }
        }
        relatedInvites.push(token);
      }
      for (const [other, otherProfile] of otherProfiles) {
        if (!otherProfile) continue;
        if (Object.keys(otherProfile).length) await profileRef(other).set({ data: otherProfile });
        else await profileRef(other).remove();
      }
      for (const token of relatedInvites) await inviteRef(token).remove();
      if (storedProfile) await profileRef(uid).remove();
      return;
    }
    if (action === 'familyInvite') {
      if (live(await get(profile.outgoing))) throw Error('已有邀请或共享关系，请先取消或解除');
      if (validToken(profile.outgoing)) await inviteRef(profile.outgoing).remove();
      const token = crypto.randomBytes(16).toString('hex');
      await log(
        {
          token,
          owner: uid,
          ownerLabel: label(input.ownerLabel),
          expiresAt: now + 24 * 3600000,
          createdAt: now,
        },
        'invited',
      );
      profile.outgoing = token;
      await profileRef(uid).set({ data: profile });
    }
    if (['familyClaim', 'familyConfirm', 'familyRevoke', 'familyView'].includes(action)) {
      const r = await get(input.token);
      if (!r) throw Error('邀请不存在或已失效');
      if (action === 'familyClaim') {
        if (r.owner === uid) throw Error('不能接受自己的邀请');
        if (r.member === uid && ['requested', 'active'].includes(status(r)))
          return { requested: true };
        if (status(r) !== 'invited') throw Error('邀请已过期、被领取或已取消');
        if (live(await get(profile.incoming)))
          throw Error('目前只能关怀一位家人，请先退出现有关系');
        if (validToken(profile.incoming)) await inviteRef(profile.incoming).remove();
        r.member = uid;
        r.memberLabel = label(input.memberLabel);
        await log(r, 'requested');
        profile.incoming = r.token;
        await profileRef(uid).set({ data: profile });
        return { requested: true };
      }
      if (r.owner !== uid && r.member !== uid) throw Error('没有访问权限');
      if (action === 'familyConfirm') {
        if (r.owner !== uid || status(r) !== 'requested') throw Error('仅本人可以确认有效申请');
        await log(r, 'active');
      }
      if (action === 'familyRevoke') await revoke(r);
      if (action === 'familyView') {
        if (r.member !== uid || status(r) !== 'active') throw Error('共享尚未确认或已解除');
        const owner = await read(tx.collection('users').doc(r.owner));
        if (!owner) throw Error('家人尚未建立药盒或已删除数据');
        const zone = owner.timezone || { offsetMinutes: 480 },
          date = dateKey(now, zone);
        const today = [];
        for (const p of owner.plans.filter((p) => p.active && inCourse(p, date)))
          for (const time of p.times) {
            const record = owner.records.find((x) => x.id === recordId(p.id, date, time));
            today.push({
              name: p.name,
              dose: p.dose,
              time,
              status: record?.status || '',
              statusText: record ? (record.status === 'taken' ? '已服用' : '已跳过') : '尚未记录',
            });
          }
        today.sort((a, b) => a.time.localeCompare(b.time));
        // Only today's explicit projection is shared. No account IDs, reminder jobs or history.
        return {
          ownerLabel: r.ownerLabel,
          date,
          today,
          updatedAt: owner.updatedAt || null,
          checkedAt: now,
          timezone: zone,
        };
      }
    }
    return {
      outgoing: safe(await get(profile.outgoing)),
      incoming: safe(await get(profile.incoming)),
    };
  },
};
