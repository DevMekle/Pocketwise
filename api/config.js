const { cfg, send } = require('./_lib');
module.exports = (req, res) => {
  const c = cfg();
  send(res, 200, { enabled: c.enabled, keyId: c.enabled ? c.keyId : null, amount: c.amount, currency: 'INR', label: 'Pocketwise Plus, 1 year', testMode: c.keyId.startsWith('rzp_test_') });
};
