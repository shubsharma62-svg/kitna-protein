// Kitna Protein: reads a nutrition label photo with Gemini.
// The key lives only on the server, in the Vercel setting GEMINI_API_KEY.
// Optional: GEMINI_MODEL picks a model; otherwise the list below is tried in order.

const MODELS = (process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []).concat([
  // Models with a free tier first, so a free key gets an answer quickly.
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
]);

const PER_CALL_MS = 15000; // give up on one model after 15 seconds
const TOTAL_MS = 40000; // and answer the app within about 40 seconds in all

async function callModel(model, key, parts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      }),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

const PROMPT =
  'Look at this photo of an Indian packaged-food nutrition label. Reply with only JSON: ' +
  '{"name":"brand and product as printed","per":"100g" or "serving","serving_g":number or null,' +
  '"pack_g":number or null,"kcal":number,"protein":number,"fat":number,"carbs_total":number,' +
  '"fibre":number or null}. Copy numbers exactly as printed. Prefer the per 100 g column when there is one. ' +
  'If it is not a nutrition label, reply {"error":"not a label"}.';

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 && x < 100000 ? x : null;
};

function clean(r) {
  if (!r || typeof r !== 'object' || r.error) return null;
  const out = {
    name: String(r.name || '').slice(0, 80),
    per: r.per === 'serving' ? 'serving' : '100g',
    serving_g: num(r.serving_g),
    pack_g: num(r.pack_g),
    kcal: num(r.kcal),
    protein: num(r.protein),
    fat: num(r.fat),
    carbs_total: num(r.carbs_total),
    fibre: num(r.fibre),
  };
  if (out.kcal == null && out.protein == null) return null;
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.GEMINI_API_KEY;
  if (req.method === 'GET') {
    // Health check: /api/label shows whether the key is set (never the key itself).
    // /api/label?probe=1 sends a tiny text request to each model and shows its status code.
    const out = { ok: true, key_set: !!key };
    if (key && req.query && req.query.probe) {
      out.models = [];
      for (const model of MODELS) {
        try {
          const t0 = Date.now();
          const r = await callModel(model, key, [{ text: 'Reply with {"ok":true}' }], 8000);
          out.models.push({ model, status: r.status, ms: Date.now() - t0 });
        } catch (e) {
          out.models.push({ model, status: e && e.name === 'AbortError' ? 'no answer in 8 s' : 'network error' });
        }
      }
    }
    res.status(200).json(out);
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }
  if (!key) {
    res.status(500).json({ error: 'no_key', message: 'GEMINI_API_KEY is not set in the Vercel project settings.' });
    return;
  }
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  const image = body && body.image;
  const mime = body && body.mime;
  if (typeof image !== 'string' || !/^image\/(jpeg|png|webp)$/.test(mime || '') || image.length < 100 || image.length > 4000000) {
    res.status(400).json({ error: 'bad_image' });
    return;
  }

  const tried = [];
  let limited = 0;
  const start = Date.now();
  for (const model of MODELS) {
    const left = TOTAL_MS - (Date.now() - start);
    if (left < 3000) { tried.push(model + ': skipped, out of time'); continue; }
    let r;
    try {
      r = await callModel(model, key, [{ inline_data: { mime_type: mime, data: image } }, { text: PROMPT }], Math.min(PER_CALL_MS, left));
    } catch (e) {
      tried.push(model + (e && e.name === 'AbortError' ? ': no answer in time' : ': network error'));
      continue;
    }
    if (!r.ok) {
      // 429 can mean this model has no free quota on this key, so try the next one.
      if (r.status === 429) limited++;
      tried.push(model + ': ' + r.status);
      continue;
    }
    const data = await r.json().catch(() => null);
    const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
    const text = Array.isArray(parts) ? parts.filter((p) => !p.thought).map((p) => p.text || '').join('') : '';
    let parsed = null;
    try { parsed = JSON.parse(text.replace(/^```(json)?/i, '').replace(/```$/, '').trim()); } catch (e) { parsed = null; }
    const out = clean(parsed);
    if (!out) {
      res.status(422).json({ error: 'unreadable' });
      return;
    }
    res.status(200).json(out);
    return;
  }
  if (limited === MODELS.length) {
    res.status(429).json({ error: 'rate_limited', detail: tried });
    return;
  }
  res.status(502).json({ error: 'model_unavailable', detail: tried });
};
