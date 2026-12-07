import { neon } from '@neondatabase/serverless';

const FORMS = ['salaryman', 'macho', 'dandy', 'gutara'];
const COMMENTS = [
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
];

let sql;
function db() {
  if (!sql) sql = neon(process.env.DATABASE_URL);
  return sql;
}
let tableReady = false;
async function ensureTable() {
  if (tableReady) return;
  await db()`CREATE TABLE IF NOT EXISTS records (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    form TEXT NOT NULL,
    gen INT NOT NULL,
    days INT NOT NULL,
    weight REAL NOT NULL,
    comment TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  tableReady = true;
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://meganemegane03.github.io');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    await ensureTable();
    if (req.method === 'GET') {
      const rows = await db()`SELECT name, form, gen, days, weight, comment, created_at FROM records ORDER BY id DESC LIMIT 30`;
      const cnt = await db()`SELECT COUNT(*)::int AS total FROM records`;
      return res.status(200).json({ total: cnt[0].total, records: rows });
    }
    if (req.method === 'POST') {
      const b = req.body || {};
      const name = String(b.name ?? '').trim().slice(0, 12);
      const form = String(b.form ?? '');
      const gen = Math.max(1, Math.min(999, parseInt(b.gen, 10) || 1));
      const days = Math.max(1, Math.min(3650, parseInt(b.days, 10) || 1));
      const weight = Math.max(1, Math.min(300, parseFloat(b.weight) || 50));
      const comment = String(b.comment ?? '');
      if (!name) return res.status(400).json({ error: 'name required' });
      if (!FORMS.includes(form)) return res.status(400).json({ error: 'bad form' });
      if (!COMMENTS.includes(comment)) return res.status(400).json({ error: 'bad comment' });
      await db()`INSERT INTO records (name, form, gen, days, weight, comment) VALUES (${name}, ${form}, ${gen}, ${days}, ${weight}, ${comment})`;
      const cnt = await db()`SELECT COUNT(*)::int AS total FROM records`;
      return res.status(200).json({ ok: true, total: cnt[0].total });
    }
    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'server error' });
  }
}
