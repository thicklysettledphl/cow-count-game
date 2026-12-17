// Shared leaderboard stored in Upstash Redis (connect it in Vercel: Storage → Upstash for Redis).
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const K = 'cowcount:lb';

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOK}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function top() {
  const a = await redis(['ZREVRANGE', K, 0, 9, 'WITHSCORES']);
  const out = [];
  for (let i = 0; i < a.length; i += 2) out.push({ id: a[i], name: a[i].split('|')[0], score: +a[i + 1] });
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOK) return res.status(503).json({ error: 'Leaderboard storage not connected' });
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
