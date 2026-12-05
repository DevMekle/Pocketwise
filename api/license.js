const { cfg, readJson, send, verifyToken } = require('./_lib');
module.exports = async (req, res) => {
  const c = cfg();
  if (!c.enabled) return send(res, 200, { valid: null });
  const { token } = await readJson(req);
  const p = verifyToken(token, c.licenceSecret);
  send(res, 200, { valid: !!(p && p.exp > Date.now()), exp: p ? p.exp : null });
};
