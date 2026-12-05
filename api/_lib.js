const crypto = require('crypto');

const PRODUCT = 'pocketwise-plus';
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function cfg() {
  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const secret = process.env.RAZORPAY_KEY_SECRET || '';
  const amount = parseInt(process.env.PLUS_PRICE_PAISE || '49900', 10);
  return { keyId, secret, amount, enabled: !!(keyId && secret), licenceSecret: process.env.LICENSE_SECRET || secret };
}
function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function sign(payload, secret) {
  const body = b64url(JSON.stringify(payload));
  return body + '.' + b64url(crypto.createHmac('sha256', secret).update(body).digest());
}
function verifyToken(token, secret) {
  if (typeof token !== 'string' || token.indexOf('.') < 0 || !secret) return null;
  const [body, sig] = token.split('.');
  const want = b64url(crypto.createHmac('sha256', secret).update(body).digest());
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { return JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); } catch (e) { return null; }
}
function licenceFor(paymentId, paidAtMs, c) {
  return sign({ v: 1, plan: 'plus', pay: paymentId, exp: paidAtMs + YEAR_MS }, c.licenceSecret);
}
async function rzp(path, c, opts) {
  const res = await fetch('https://api.razorpay.com/v1' + path, Object.assign({
    headers: { Authorization: 'Basic ' + Buffer.from(c.keyId + ':' + c.secret).toString('base64'), 'Content-Type': 'application/json' }
  }, opts || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error((data.error && data.error.description) || 'Razorpay request failed'); e.status = res.status; throw e; }
  return data;
}
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  return {};
}
function send(res, status, obj) { res.setHeader('Cache-Control', 'no-store'); res.status(status).json(obj); }

module.exports = { PRODUCT, cfg, sign, verifyToken, licenceFor, rzp, readJson, send };
