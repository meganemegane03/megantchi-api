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

function clean(s, max) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const q = db();
  await q`CREATE TABLE IF NOT EXISTS pet_posts (
    id SERIAL PRIMARY KEY,
    name TEXT,
    line TEXT,
    stats TEXT,
    rare BOOLEAN DEFAULT false,
    img TEXT,
    likes INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
  )`;
  await q`ALTER TABLE pet_posts ADD COLUMN IF NOT EXISTS del_token_hash TEXT`;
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
    const imgFor = parseInt(req.query && req.query.img_for, 10);
    if (imgFor) {
      const rows = await q`SELECT img FROM pet_posts WHERE id = ${imgFor}`;
      if (!rows.length || !rows[0].img) return res.status(404).json({ error: 'not found' });
      const buf = Buffer.from(rows[0].img, 'base64');
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(buf);
    }
    const commentsFor = parseInt(req.query && req.query.comments_for, 10);
    if (commentsFor) {
      const rows = await q`SELECT id, name, body, created_at FROM comments
        WHERE record_id = ${commentsFor} AND game = 'petnokimochi' ORDER BY id DESC LIMIT 50`;
      return res.status(200).json({ comments: rows });
    }
    const totalRows = await q`SELECT COUNT(*)::int AS total FROM pet_posts`;
    const rows = await q`SELECT p.id, p.name, p.line, p.stats, p.rare, p.likes, p.created_at,
      (SELECT COUNT(*)::int FROM comments c WHERE c.record_id = p.id AND c.game = 'petnokimochi') AS comment_count
      FROM pet_posts p ORDER BY p.id DESC LIMIT 30`;
    return res.status(200).json({ total: totalRows[0].total, posts: rows });
  }

  if (req.method === 'POST') {
    const b = req.body || {};

    if (b.action === 'delete') {
      const id = parseInt(b.id, 10);
      if (!id || id < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`SELECT del_token_hash FROM pet_posts WHERE id = ${id}`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      if (!adminOk(b.admin) && !tokenOk(b.token, rows[0].del_token_hash)) {
        return res.status(403).json({ error: 'forbidden' });
      }
      await q`DELETE FROM comments WHERE record_id = ${id} AND game = 'petnokimochi'`;
      await q`DELETE FROM pet_posts WHERE id = ${id}`;
      const totalRows = await q`SELECT COUNT(*)::int AS total FROM pet_posts`;
      return res.status(200).json({ ok: true, total: totalRows[0].total });
    }

    if (b.action === 'delete_comment') {
      const cid = parseInt(b.id, 10);
      if (!cid || cid < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`SELECT del_token_hash FROM comments WHERE id = ${cid} AND game = 'petnokimochi'`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      if (!adminOk(b.admin) && !tokenOk(b.token, rows[0].del_token_hash)) {
        return res.status(403).json({ error: 'forbidden' });
      }
      await q`DELETE FROM comments WHERE id = ${cid}`;
      return res.status(200).json({ ok: true });
    }

    if (b.action === 'like') {
      const id = parseInt(b.id, 10);
      const delta = b.delta === -1 ? -1 : 1;
      if (!id || id < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`UPDATE pet_posts SET likes = GREATEST(0, likes + ${delta}) WHERE id = ${id} RETURNING likes`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      return res.status(200).json({ ok: true, likes: rows[0].likes });
    }

    if (b.action === 'comment') {
      const id = parseInt(b.id, 10);
      const name = clean(b.name, 20) || 'ななしさん';
      const body = clean(b.body, 100);
      if (!id || id < 1) return res.status(400).json({ error: 'invalid id' });
      if (!body) return res.status(400).json({ error: 'empty body' });
      if (/https?:\/\/|www\./i.test(body) || /https?:\/\/|www\./i.test(name)) {
        return res.status(400).json({ error: 'url not allowed' });
      }
      const rec = await q`SELECT id FROM pet_posts WHERE id = ${id}`;
      if (!rec.length) return res.status(404).json({ error: 'not found' });
      const tk = makeToken();
      const ins = await q`INSERT INTO comments (record_id, game, name, body, del_token_hash) VALUES (${id}, 'petnokimochi', ${name}, ${body}, ${tk.hash}) RETURNING id`;
      const rows = await q`SELECT id, name, body, created_at FROM comments
        WHERE record_id = ${id} AND game = 'petnokimochi' ORDER BY id DESC LIMIT 50`;
      return res.status(200).json({ ok: true, comments: rows, commentId: ins[0].id, delToken: tk.raw });
    }

    // default: new post
    const name = clean(b.name, 20) || 'ななしの子';
    const line = clean(b.line, 200);
    const stats = clean(b.stats, 300);
    const rare = b.rare === true;
    const img = typeof b.img === 'string' ? b.img : '';
    if (!line) return res.status(400).json({ error: 'empty line' });
    if (!img || img.length > 200000 || !/^[A-Za-z0-9+/=]+$/.test(img)) {
      return res.status(400).json({ error: 'invalid image' });
    }
    const tk = makeToken();
    const rows = await q`INSERT INTO pet_posts (name, line, stats, rare, img, del_token_hash)
      VALUES (${name}, ${line}, ${stats}, ${rare}, ${img}, ${tk.hash}) RETURNING id`;
    const totalRows = await q`SELECT COUNT(*)::int AS total FROM pet_posts`;
    return res.status(200).json({ ok: true, id: rows[0].id, total: totalRows[0].total, delToken: tk.raw });
  }

  return res.status(405).json({ error: 'method not allowed' });
}
