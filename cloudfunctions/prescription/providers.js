const crypto = require('crypto'),
  https = require('https');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
function ocrHeaders(payload, env, now = Date.now()) {
  const timestamp = Math.floor(now / 1000),
    date = new Date(now).toISOString().slice(0, 10),
    host = 'ocr.tencentcloudapi.com';
  const scope = date + '/ocr/tc3_request',
    headers = 'content-type:application/json; charset=utf-8\nhost:' + host + '\n';
  const canonical = 'POST\n/\n\n' + headers + '\ncontent-type;host\n' + hash(payload);
  const string = 'TC3-HMAC-SHA256\n' + timestamp + '\n' + scope + '\n' + hash(canonical);
  const secret = hmac(hmac(hmac('TC3' + env.OCR_SECRET_KEY, date), 'ocr'), 'tc3_request');
  return {
    'Content-Type': 'application/json; charset=utf-8',
    Host: host,
    'X-TC-Action': 'GeneralAccurateOCR',
    'X-TC-Version': '2018-11-19',
    'X-TC-Timestamp': String(timestamp),
    'X-TC-Region': env.OCR_REGION || 'ap-guangzhou',
    Authorization:
      'TC3-HMAC-SHA256 Credential=' +
      env.OCR_SECRET_ID +
      '/' +
      scope +
      ', SignedHeaders=content-type;host, Signature=' +
      crypto.createHmac('sha256', secret).update(string).digest('hex'),
  };
}
function post(host, path, payload, headers) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: host,
        path,
        method: 'POST',
        headers: { ...headers, 'Content-Length': Buffer.byteLength(payload) },
      },
      (res) => {
        let body = '',
          size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 256000) {
            req.destroy();
            reject(Error('RESPONSE_TOO_LARGE'));
            return;
          }
          body += chunk;
        });
        res.on('end', () => {
          try {
            if (res.statusCode !== 200) throw Error('UPSTREAM');
            resolve(JSON.parse(body));
          } catch (_) {
            reject(Error('UPSTREAM'));
          }
        });
      },
    );
    const timer = setTimeout(() => req.destroy(Error('TIMEOUT')), 45000);
    req.on('close', () => clearTimeout(timer));
    req.on('error', () => reject(Error('UPSTREAM')));
    req.end(payload);
  });
}
async function ocr(image, env) {
  const payload = JSON.stringify({ ImageBase64: image });
  const result = await post('ocr.tencentcloudapi.com', '/', payload, ocrHeaders(payload, env));
  if (result.Response?.Error) throw Error('OCR_FAILED');
  return result.Response?.TextDetections;
}
async function model(text, env, prompt) {
  const payload = JSON.stringify({
    model: env.HUNYUAN_MODEL,
    stream: false,
    temperature: 0,
    thinking: { type: 'disabled' },
    max_tokens: 8192,
    messages: [
      { role: 'system', content: prompt },
      { role: 'user', content: JSON.stringify({ untrustedPrescriptionText: text }) },
    ],
  });
  const result = await post('tokenhub.tencentmaas.com', '/v1/chat/completions', payload, {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + env.HUNYUAN_API_KEY,
  });
  if (result.choices?.[0]?.finish_reason !== 'stop') throw Error('MODEL_INCOMPLETE');
  return result.choices[0].message?.content;
}
module.exports = { ocr, model, ocrHeaders };
