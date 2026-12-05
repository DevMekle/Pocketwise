const { cfg, rzp, readJson, send, licenceFor, PRODUCT } = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const c = cfg();
  if (!c.enabled) return send(res, 503, { error: 'Payments are not set up yet.' });
  const { paymentId } = await readJson(req);
  if (!/^pay_[A-Za-z0-9]{6,30}$/.test(String(paymentId || ''))) return send(res, 400, { error: 'Enter a payment ID that starts with pay_.' });
  try {
    const p = await rzp('/payments/' + paymentId, c);
    if (p.status !== 'captured' && p.status !== 'authorized') return send(res, 400, { error: 'That payment did not go through.' });
    const order = p.order_id ? await rzp('/orders/' + p.order_id, c) : null;
    if (!order || !order.notes || order.notes.product !== PRODUCT) return send(res, 400, { error: 'That payment is not for Pocketwise Plus.' });
    const paidAt = (p.created_at || 0) * 1000;
    if (paidAt + 365 * 864e5 < Date.now()) return send(res, 400, { error: 'That purchase has expired.' });
    send(res, 200, { licence: licenceFor(paymentId, paidAt, c) });
  } catch (e) { send(res, e.status === 400 || e.status === 404 ? 404 : 502, { error: e.status === 400 || e.status === 404 ? 'Payment not found.' : e.message }); }
};
