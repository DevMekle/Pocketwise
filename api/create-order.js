const { cfg, rzp, send, PRODUCT } = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const c = cfg();
  if (!c.enabled) return send(res, 503, { error: 'Payments are not set up yet.' });
  try {
    const order = await rzp('/orders', c, { method: 'POST', body: JSON.stringify({ amount: c.amount, currency: 'INR', receipt: 'pw_' + Date.now(), notes: { product: PRODUCT } }) });
    send(res, 200, { orderId: order.id, amount: order.amount, keyId: c.keyId, label: 'Pocketwise Plus, 1 year' });
  } catch (e) { send(res, 502, { error: e.message }); }
};
