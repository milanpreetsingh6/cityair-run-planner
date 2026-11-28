const test = require("node:test"); const assert = require("node:assert");
const { validateInput, suitability, buildPlan, cache } = require("../lib/plan");
const today = new Date().toISOString().slice(0, 10);
const ok = (j) => async () => ({ ok: true, json: async () => j });
const route = (map) => async (url) => { for (const k in map) if (url.includes(k)) return map[k](url); throw new Error("x"); };
const geo = ok([{ lat: "31.52", lon: "74.35", display_name: "Lahore" }]);
const wx = ok({ daily: { time: [today], temperature_2m_max: [28], temperature_2m_min: [18], precipitation_probability_max: [10], wind_speed_10m_max: [12], uv_index_max: [5] } });
const aq = (v) => ok({ hourly: { time: [today + "T09:00", today + "T15:00"], us_aqi: [v - 5, v] } });
test.beforeEach(() => cache.clear());

test("T1 valid input is accepted", () => assert.equal(validateInput({ place: "Lahore", date: today }).ok, true));
test("T2 script-like input is rejected", () => assert.equal(validateInput({ place: "<script>x</script>" }).ok, false));
test("T3 past date is rejected", () => assert.equal(validateInput({ place: "Lahore", date: "2020-01-01" }).ok, false));
test("T4 normal request returns Good", async () => {
  const r = await buildPlan({ place: "Lahore", date: today }, route({ nominatim: geo, "/v1/forecast": wx, "air-quality": aq(40) }));
  assert.equal(r.status, 200); assert.equal(r.body.verdict.level, "Good");
});
test("T5 high AQI gives Avoid", async () => {
  const r = await buildPlan({ place: "Lahore", date: today }, route({ nominatim: geo, "/v1/forecast": wx, "air-quality": aq(180) }));
  assert.equal(r.body.verdict.level, "Avoid");
});
test("T6 unknown place returns 404", async () => {
  const r = await buildPlan({ place: "Zzzzqx", date: today }, route({ nominatim: ok([]) }));
  assert.equal(r.status, 404);
});
test("T7 air API failure still returns weather with warning", async () => {
  const r = await buildPlan({ place: "Lahore", date: today }, route({ nominatim: geo, "/v1/forecast": wx, "air-quality": async () => { throw new Error("timeout"); } }));
  assert.equal(r.status, 200); assert.equal(r.body.warnings.length, 1); assert.ok(r.body.weather);
});
test("T8 geocoder failure returns 502", async () => {
  const r = await buildPlan({ place: "Lahore", date: today }, route({ nominatim: async () => { throw new Error("down"); } }));
  assert.equal(r.status, 502);
});
test("T9 empty air response handled", async () => {
  const r = await buildPlan({ place: "Lahore", date: today }, route({ nominatim: geo, "/v1/forecast": wx, "air-quality": ok({ hourly: { time: [], us_aqi: [] } }) }));
  assert.equal(r.body.air, null);
});
test("T10 repeat request served from cache", async () => {
  let n = 0; const f = route({ nominatim: async (u) => { n++; return geo(u); }, "/v1/forecast": wx, "air-quality": aq(40) });
  await buildPlan({ place: "Lahore", date: today }, f); const r = await buildPlan({ place: "Lahore", date: today }, f);
  assert.equal(n, 1); assert.equal(r.body.cached, true);
});
test("T11 rule thresholds", () => assert.equal(suitability({ rainPct: 80, tMax: 25, tMin: 15, windKmh: 5, uv: 3 }, { aqiMax: 30 }).level, "Caution"));
