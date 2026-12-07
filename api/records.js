import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';
// redeploy: ADMIN_KEY env added 2026-12-08

const GAMES = {
  megantchi: {
    forms: ['salaryman', 'macho', 'dandy', 'gutara'],
    comments: [
      'あまりおやつくれへん飼い主やったわ',
      'おやつくれすぎやで、飼い主',
      'よう遊んでくれる飼い主やったわ',
      'だいたい寝とった気がするわ',
      'ええ飼い主やったで、ほんまに',
      'しつけは厳しめの飼い主やったわ',
      'ごはんの時間だけは正確な飼い主やった',
      'ないしょで夜食くれる飼い主やったわ',
      'まあまあの飼い主やったわ',
      'さいごまで大事にしてくれたわ',
    ],
  },
  osewatchi: {
    forms: ['normal', 'genki', 'oshare', 'gutara', 'macho'],
    comments: [
      'よなかに冷蔵庫あけてたの、バレてたみたいやわ',
      'レアな色に生まれたの、飼い主さんのおかげやで',
      'おやついっぱいで、幸せ太りしてしもたわ',
      '運動いっしょに頑張る飼い主さんやったわ',
      'いっぱい遊んでくれて、ほんま楽しかったわ！',
      'だいたい寝てた気がするけど、嫌いやないで',
      'お世話上手な飼い主さんやったわ',
      'さいごまで大事にしてくれて、ありがとう',
      'ええ飼い主さんやったで、ほんまに',
      'まあまあ楽しい毎日やったわ',
    ],
  },
};

function makeToken() {
  const raw = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  return { raw, hash };
}
function tokenOk(raw, hash) {
  if (!raw || !hash) return false;
  return crypto.createHash('sha256').update(String(raw)).digest('hex') === hash;
}
function adminOk(v) {
  return !!process.env.ADMIN_KEY && typeof v === 'string' && v.length >= 4 && v === process.env.ADMIN_KEY;
}

function gameOf(v) {
  return Object.prototype.hasOwnProperty.call(GAMES, v) ? v : 'megantchi';
}

let sql;
function db() {
  if (!sql) sql = neon(process.env.DATABASE_URL);
  return sql;
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://meganemegane03.github.io');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const q = db();
  await q`CREATE TABLE IF NOT EXISTS records (
    id SERIAL PRIMARY KEY,
    name TEXT,
    form TEXT,
    gen INT,
    days INT,
    weight REAL,
    comment TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`;
  await q`ALTER TABLE records ADD COLUMN IF NOT EXISTS game TEXT NOT NULL DEFAULT 'megantchi'`;
  await q`ALTER TABLE records ADD COLUMN IF NOT EXISTS likes INT NOT NULL DEFAULT 0`;
  await q`ALTER TABLE records ADD COLUMN IF NOT EXISTS del_token_hash TEXT`;
  await q`ALTER TABLE comments ADD COLUMN IF NOT EXISTS del_token_hash TEXT`;
  await q`CREATE TABLE IF NOT EXISTS comments (
    id SERIAL PRIMARY KEY,
    record_id INT NOT NULL,
    game TEXT NOT NULL DEFAULT 'megantchi',
    name TEXT,
    body TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`;

  if (req.method === 'GET') {
    const game = gameOf(req.query && req.query.game);
    const rows = await q`SELECT r.id, r.name, r.form, r.gen, r.days, r.weight, r.comment, r.likes, r.created_at,
      (SELECT COUNT(*)::int FROM comments c WHERE c.record_id = r.id) AS comment_count
      FROM records r WHERE r.game = ${game} ORDER BY r.id DESC LIMIT 30`;
    const cnt = await q`SELECT COUNT(*)::int AS total FROM records WHERE game = ${game}`;
    return res.status(200).json({ total: cnt[0].total, records: rows });
  }

  if (req.method === 'POST') {
    const b = req.body || {};
    if (b.action === 'delete') {
      const id = parseInt(b.id, 10);
      if (!id || id < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`SELECT del_token_hash FROM records WHERE id = ${id} AND game = ${gameOf(b.game)}`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      if (!adminOk(b.admin) && !tokenOk(b.token, rows[0].del_token_hash)) {
        return res.status(403).json({ error: 'forbidden' });
      }
      await q`DELETE FROM comments WHERE record_id = ${id} AND game = ${gameOf(b.game)}`;
      await q`DELETE FROM records WHERE id = ${id}`;
      const totalRows = await q`SELECT COUNT(*)::int AS total FROM records WHERE game = ${gameOf(b.game)}`;
      return res.status(200).json({ ok: true, total: totalRows[0].total });
    }
    if (b.action === 'like') {
      const id = parseInt(b.id, 10);
      const delta = b.delta === -1 ? -1 : 1;
      if (!id || id < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`UPDATE records SET likes = GREATEST(0, likes + ${delta}) WHERE id = ${id} RETURNING likes`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      return res.status(200).json({ ok: true, likes: rows[0].likes });
    }
    const game = gameOf(b.game);
    const conf = GAMES[game];
    const name = String(b.name ?? '').slice(0, 20) || 'ななし';
    const form = conf.forms.includes(b.form) ? b.form : null;
    const gen = Math.min(999, Math.max(1, parseInt(b.gen, 10) || 1));
    const days = Math.min(9999, Math.max(1, parseInt(b.days, 10) || 1));
    const weight = Math.min(999, Math.max(0, parseFloat(b.weight) || 0));
    const comment = conf.comments.includes(b.comment) ? b.comment : null;
    if (!form || !comment) return res.status(400).json({ error: 'invalid form or comment' });
    const tk = makeToken();
    const ins = await q`INSERT INTO records (name, form, gen, days, weight, comment, game, del_token_hash)
      VALUES (${name}, ${form}, ${gen}, ${days}, ${weight}, ${comment}, ${game}, ${tk.hash}) RETURNING id`;
    const cnt = await q`SELECT COUNT(*)::int AS total FROM records WHERE game = ${game}`;
    return res.status(200).json({ ok: true, total: cnt[0].total, id: ins[0].id, delToken: tk.raw });
  }

  return res.status(405).json({ error: 'method not allowed' });
}
