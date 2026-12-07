import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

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
  return v === 'osewatchi' ? 'osewatchi' : 'megantchi';
}

function clean(s, max) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const q = db();
  await q`CREATE TABLE IF NOT EXISTS comments (
    id SERIAL PRIMARY KEY,
    record_id INT NOT NULL,
    game TEXT NOT NULL DEFAULT 'megantchi',
    name TEXT,
    body TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`;
  await q`ALTER TABLE comments ADD COLUMN IF NOT EXISTS del_token_hash TEXT`;

  if (req.method === 'GET') {
    const recordId = parseInt(req.query && req.query.record_id, 10);
    if (!recordId || recordId < 1) return res.status(400).json({ error: 'invalid record_id' });
    const rows = await q`SELECT id, name, body, created_at FROM comments
      WHERE record_id = ${recordId} ORDER BY id DESC LIMIT 50`;
    return res.status(200).json({ comments: rows });
  }

  if (req.method === 'POST') {
    const b = req.body || {};
    if (b.action === 'delete') {
      const cid = parseInt(b.id, 10);
      if (!cid || cid < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`SELECT del_token_hash FROM comments WHERE id = ${cid}`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      if (!adminOk(b.admin) && !tokenOk(b.token, rows[0].del_token_hash)) {
        return res.status(403).json({ error: 'forbidden' });
      }
      await q`DELETE FROM comments WHERE id = ${cid}`;
      return res.status(200).json({ ok: true });
    }
    const recordId = parseInt(b.record_id, 10);
    const game = gameOf(b.game);
    const name = clean(b.name, 20) || 'ななしさん';
    const body = clean(b.body, 100);
    if (!recordId || recordId < 1) return res.status(400).json({ error: 'invalid record_id' });
    if (!body) return res.status(400).json({ error: 'empty body' });
    if (/https?:\/\/|www\./i.test(body) || /https?:\/\/|www\./i.test(name)) {
      return res.status(400).json({ error: 'url not allowed' });
    }
    const rec = await q`SELECT id FROM records WHERE id = ${recordId} AND game = ${game}`;
    if (!rec.length) return res.status(404).json({ error: 'record not found' });
    const tk = makeToken();
    const ins = await q`INSERT INTO comments (record_id, game, name, body, del_token_hash) VALUES (${recordId}, ${game}, ${name}, ${body}, ${tk.hash}) RETURNING id`;
    const rows = await q`SELECT id, name, body, created_at FROM comments
      WHERE record_id = ${recordId} ORDER BY id DESC LIMIT 50`;
    return res.status(200).json({ ok: true, comments: rows, commentId: ins[0].id, delToken: tk.raw });
  }

  return res.status(405).json({ error: 'method not allowed' });
}
