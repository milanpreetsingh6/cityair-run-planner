// Core logic: validation, API calls, transformation, rule-based suitability.
const cache = new Map();
const TTL_MS = 10 * 60 * 1000;

function validateInput({ place, date }) {
  const p = String(place || "").trim();
  if (p.length < 2 || p.length > 80 || !/^[\p{L}\p{N}\s,.'-]+$/u.test(p))
    return { ok: false, error: "Enter a place name of 2-80 letters or digits." };
  const today = new Date();
  const d = date ? new Date(date + "T00:00:00Z") : today;
  const diff = (d - new Date(today.toISOString().slice(0, 10) + "T00:00:00Z")) / 864e5;
  if (isNaN(d) || diff < 0 || diff > 4)
    return { ok: false, error: "Choose a date from today up to four days ahead." };
  return { ok: true, place: p, date: d.toISOString().slice(0, 10) };
}

async function getJson(url, fetchFn, headers = {}, timeoutMs = 5000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchFn(url, { headers, signal: ctl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function geocode(place, fetchFn) {
  const u = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=" + encodeURIComponent(place);
  const data = await getJson(u, fetchFn, { "User-Agent": "CityAirRunPlanner/1.0 (student project)" });
  if (!Array.isArray(data) || data.length === 0) return null;
  return { lat: +data[0].lat, lon: +data[0].lon, name: data[0].display_name };
}

async function getWeather(lat, lon, date, fetchFn) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,uv_index_max" +
    "&timezone=auto&forecast_days=7";
  const d = await getJson(u, fetchFn);
  const i = d?.daily?.time?.indexOf(date);
  if (i === undefined || i < 0) return null;
  return {
    tMax: d.daily.temperature_2m_max[i], tMin: d.daily.temperature_2m_min[i],
    rainPct: d.daily.precipitation_probability_max[i],
    windKmh: d.daily.wind_speed_10m_max[i], uv: d.daily.uv_index_max[i],
  };
}

async function getAir(lat, lon, date, fetchFn) {
  const u = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
    "&hourly=us_aqi&timezone=auto&forecast_days=5";
  const d = await getJson(u, fetchFn);
  const vals = (d?.hourly?.time || []).map((t, i) => [t, d.hourly.us_aqi[i]])
    .filter(([t, v]) => t.startsWith(date) && v != null).map(([, v]) => v);
  return vals.length ? { aqiMax: Math.max(...vals) } : null;
}

function suitability(w, a) {
  const reasons = []; let level = "Good";
  const bump = (l) => { if (l === "Avoid" || level === "Good") level = l; };
  if (a) {
    if (a.aqiMax > 100) { bump("Avoid"); reasons.push(`Air quality is unhealthy (US AQI ${a.aqiMax}).`); }
    else if (a.aqiMax > 50) { bump("Caution"); reasons.push(`Air quality is moderate (US AQI ${a.aqiMax}).`); }
  }
  if (w) {
    if (w.rainPct > 60) { bump("Caution"); reasons.push(`Rain is likely (${w.rainPct}%).`); }
    if (w.tMax > 35 || w.tMin < 2) { bump("Caution"); reasons.push("Temperature is outside the comfortable range."); }
    if (w.windKmh > 40) { bump("Caution"); reasons.push("Strong wind is forecast."); }
    if (w.uv >= 8) { bump("Caution"); reasons.push("UV index is very high."); }
  }
  if (!w && !a) return { level: "Unknown", reasons: ["No data available."] };
  if (!reasons.length) reasons.push("Conditions are within comfortable limits.");
  return { level, reasons };
}

async function buildPlan(input, fetchFn = fetch) {
  const v = validateInput(input);
  if (!v.ok) return { status: 400, body: { error: v.error } };
  const key = v.place.toLowerCase() + "|" + v.date;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL_MS) return { status: 200, body: { ...hit.body, cached: true } };

  let loc;
  try { loc = await geocode(v.place, fetchFn); }
  catch { return { status: 502, body: { error: "The location service is unavailable. Please try again shortly." } }; }
  if (!loc) return { status: 404, body: { error: "Place not found. Check the spelling or add the country." } };

  const [w, a] = await Promise.allSettled([
    getWeather(loc.lat, loc.lon, v.date, fetchFn), getAir(loc.lat, loc.lon, v.date, fetchFn)]);
  const weather = w.status === "fulfilled" ? w.value : null;
  const air = a.status === "fulfilled" ? a.value : null;
  const warnings = [];
  if (!weather) warnings.push("Weather data is unavailable for this request.");
  if (!air) warnings.push("Air-quality data is unavailable for this request.");
  const body = { location: loc, date: v.date, weather, air, verdict: suitability(weather, air), warnings };
  if (weather || air) cache.set(key, { t: Date.now(), body });
  return { status: 200, body };
}

module.exports = { validateInput, suitability, buildPlan, cache };
