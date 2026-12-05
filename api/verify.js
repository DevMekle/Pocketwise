const crypto = require('crypto');
const { cfg, rzp, readJson, send, licenceFor, PRODUCT } = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const c = cfg();
  if (!c.enabled) return send(res, 503, { error: 'Payments are not set up yet.' });
  const b = await readJson(req);
  const orderId = String(b.razorpay_order_id || ''), paymentId = String(b.razorpay_payment_id || ''), sig = String(b.razorpay_signature || '');
  if (!orderId || !paymentId || !sig) return send(res, 400, { error: 'Missing payment details.' });
  const want = crypto.createHmac('sha256', c.secret).update(orderId + '|' + paymentId).digest('hex');
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return send(res, 400, { error: 'Payment signature did not match.' });
  try {
    const order = await rzp('/orders/' + encodeURIComponent(orderId), c);
    if (!order.notes || order.notes.product !== PRODUCT) return send(res, 400, { error: 'This payment is not for Pocketwise Plus.' });
  } catch (e) { return send(res, 502, { error: e.message }); }
  send(res, 200, { licence: licenceFor(paymentId, Date.now(), c) });
};
