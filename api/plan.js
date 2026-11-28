const { buildPlan } = require("../lib/plan");
// Vercel serverless function: no secrets are needed because all three sources are keyless.
module.exports = async (req, res) => {
  const { place, date } = req.query || {};
  const r = await buildPlan({ place, date });
  res.setHeader("Cache-Control", "s-maxage=300");
  res.status(r.status).json(r.body);
};
