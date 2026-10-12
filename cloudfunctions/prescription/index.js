const cloud = require('wx-server-sdk'),
  crypto = require('crypto');
const providers = require('./providers'),
  { PROMPT, candidates, imageValid } = require('./extract');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database({ throwOnNotFound: false });
exports.main = async (event = {}) => {
  try {
    const { OPENID } = cloud.getWXContext();
    if (!OPENID) throw Error('请从微信小程序登录');
    if (event.consent !== true) throw Error('请先同意识别数据处理');
    const env = process.env;
    if (
      env.RX_ENABLED !== 'true' ||
      !env.OCR_SECRET_ID ||
      !env.OCR_SECRET_KEY ||
      !env.HUNYUAN_API_KEY ||
      !env.HUNYUAN_MODEL
    )
      throw Error('处方识别服务尚未配置');
    if (!['ocr', 'organize'].includes(event.action)) throw Error('不支持的操作');
    if (event.action === 'ocr' && !imageValid(event.image))
      throw Error('请选择不超过600KB的清晰JPG或PNG图片');
    if (
      event.action === 'organize' &&
      (typeof event.text !== 'string' || !event.text.trim() || event.text.length > 12000)
    )
      throw Error('请核对识别文字，最多12000字');
    const uid = crypto.createHash('sha256').update(OPENID).digest('hex'),
      now = Date.now(),
      day = new Date(now).toISOString().slice(0, 10);
    await db.runTransaction(async (tx) => {
      const ref = tx.collection('prescriptionQuota').doc(uid),
        found = (await ref.get()).data;
      const state = found?.day === day ? found : { day, ocr: 0, organize: 0, lastAt: 0 };
      if (state[event.action] >= 10) throw Error('今日此步骤的识别次数已用完，请明日再试');
      if (now - (state.actionLastAt?.[event.action] || 0) < 10000)
        throw Error('此步骤操作过快，请等待10秒再试');
      const globalRef = tx.collection('prescriptionQuota').doc('global'),
        globalFound = (await globalRef.get()).data;
      const globalState = globalFound?.day === day ? globalFound : { day, count: 0 };
      const limit = Number(env.RX_DAILY_LIMIT || 100);
      if (!Number.isInteger(limit) || limit < 1 || limit > 10000 || globalState.count >= limit)
        throw Error('今日识别服务总次数已用完，请明日再试');
      delete globalState._id;
      globalState.count++;
      delete state._id;
      state[event.action]++;
      state.lastAt = now;
      state.actionLastAt = { ...state.actionLastAt, [event.action]: now };
      await globalRef.set({ data: globalState });
      await ref.set({ data: state });
    });
    if (event.action === 'ocr') {
      let lines;
      try {
        lines = await providers.ocr(event.image, env);
      } catch (_) {
        throw Error('文字识别失败，请检查图片或稍后重试');
      }
      if (!Array.isArray(lines) || !lines.length) throw Error('没有识别到文字，请重新拍摄');
      const text = lines.map((x) => x.DetectedText || '').join('\n');
      if (text.length > 12000) throw Error('文字过多，请裁剪到用药部分后重试');
      return {
        ok: true,
        data: {
          text,
          lowConfidence: lines.some((x) => typeof x.Confidence !== 'number' || x.Confidence < 90),
        },
      };
    }
    let output;
    try {
      output = await providers.model(event.text, env, PROMPT);
    } catch (_) {
      throw Error('识别整理失败，请重试');
    }
    return { ok: true, data: { items: candidates(output, event.text) } };
  } catch (e) {
    // No image, OCR text, model output, credentials or upstream body in logs.
    const allowed = [
      '请从微信小程序登录',
      '请先同意识别数据处理',
      '处方识别服务尚未配置',
      '不支持的操作',
      '请选择不超过600KB的清晰JPG或PNG图片',
      '请核对识别文字，最多12000字',
      '识别次数已达上限或操作过快，请稍后重试',
      '文字识别失败，请检查图片或稍后重试',
      '没有识别到文字，请重新拍摄',
      '文字过多，请裁剪到用药部分后重试',
      '识别整理失败，请重试',
    ];
    allowed.push(
      '今日此步骤的识别次数已用完，请明日再试',
      '此步骤操作过快，请等待10秒再试',
      '今日识别服务总次数已用完，请明日再试',
    );
    return { ok: false, error: allowed.includes(e.message) ? e.message : '识别整理失败，请重试' };
  }
};
