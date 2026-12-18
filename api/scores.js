// Shared leaderboard. Works with Vercel storage from Upstash (REST) or Redis (REDIS_URL).
const env = process.env;
const pick = (suf) => { const k = Object.keys(env).find((k) => k.endsWith(suf) && env[k]); return k && env[k]; };
const REST_URL = pick('KV_REST_API_URL') || pick('UPSTASH_REDIS_REST_URL');
const REST_TOK = pick('KV_REST_API_TOKEN') || pick('UPSTASH_REDIS_REST_TOKEN');
const TCP_URL = pick('REDIS_URL') || pick('KV_URL');
const K = 'cowcount:lb';

let client;
async function redis(cmd) {
  if (REST_URL && REST_TOK) {
    const r = await fetch(REST_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${REST_TOK}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j.result;
  }
  if (!client) {
    const { createClient } = require('redis');
    client = createClient({ url: TCP_URL });
    client.on('error', () => {});
    await client.connect();
  }
  return client.sendCommand(cmd.map(String));
}

async function top() {
  const a = await redis(['ZREVRANGE', K, 0, 9, 'WITHSCORES']);
  const out = [];
  for (let i = 0; i < a.length; i += 2) out.push({ id: a[i], name: String(a[i]).split('|')[0], score: +a[i + 1] });
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const connected = !!((REST_URL && REST_TOK) || TCP_URL);
  if (req.query && 'check' in req.query) {
    let ok = false, error = null;
    if (connected) try { await top(); ok = true; } catch (e) { error = String(e.message || e); }
    return res.status(200).json({ storage: REST_URL ? 'upstash' : TCP_URL ? 'redis' : 'none', working: ok, error });
  }
  if (!connected) return res.status(503).json({ error: 'Leaderboard storage not connected' });
  try {
    if (req.method === 'GET') return res.status(200).json(await top());
    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const name = String(b.name || '').replace(/[|\u0000-\u001f]/g, '').trim().slice(0, 12);
      const score = Math.floor(Number(b.score));
      if (!name || !Number.isFinite(score) || score < 1 || score > 10000000)
        return res.status(400).json({ error: 'Bad name or score' });
      const id = `${name}|${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
      await redis(['ZADD', K, score, id]);
      await redis(['ZREMRANGEBYRANK', K, 0, -101]);
      return res.status(200).json({ id, list: await top() });
    }
    res.status(405).end();
  } catch (e) {
    res.status(500).json({ error: 'Leaderboard error' });
  }
};
