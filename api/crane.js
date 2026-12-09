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
function hasUrl(s) {
  return /https?:\/\/|www\./i.test(s);
}
function star(v) {
  const n = parseInt(v, 10);
  return n >= 1 && n <= 5 ? n : 0;
}

const PREFS = ['北海道','青森県','岩手県','宮城県','秋田県','山形県','福島県','茨城県','栃木県','群馬県','埼玉県','千葉県','東京都','神奈川県','新潟県','富山県','石川県','福井県','山梨県','長野県','岐阜県','静岡県','愛知県','三重県','滋賀県','京都府','大阪府','兵庫県','奈良県','和歌山県','鳥取県','島根県','岡山県','広島県','山口県','徳島県','香川県','愛媛県','高知県','福岡県','佐賀県','長崎県','熊本県','大分県','宮崎県','鹿児島県','沖縄県'];

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const q = db();
  await q`CREATE TABLE IF NOT EXISTS crane_stores (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    pref TEXT NOT NULL,
    address TEXT,
    del_token_hash TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`;
  await q`CREATE TABLE IF NOT EXISTS crane_reviews (
    id SERIAL PRIMARY KEY,
    store_id INT NOT NULL,
    name TEXT,
    easy INT NOT NULL DEFAULT 0,
    prize INT NOT NULL DEFAULT 0,
    staff INT NOT NULL DEFAULT 0,
    comment TEXT,
    img TEXT,
    likes INT NOT NULL DEFAULT 0,
    del_token_hash TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`;

  if (req.method === 'GET') {
    const imgFor = parseInt(req.query && req.query.img_for, 10);
    if (imgFor) {
      const rows = await q`SELECT img FROM crane_reviews WHERE id = ${imgFor}`;
      if (!rows.length || !rows[0].img) return res.status(404).json({ error: 'not found' });
      const buf = Buffer.from(rows[0].img, 'base64');
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(buf);
    }
    const storeId = parseInt(req.query && req.query.store, 10);
    if (storeId) {
      const srows = await q`SELECT s.id, s.name, s.pref, s.address, s.created_at,
        COUNT(r.id)::int AS review_count,
        AVG(r.easy)::float AS avg_easy, AVG(r.prize)::float AS avg_prize, AVG(r.staff)::float AS avg_staff
        FROM crane_stores s LEFT JOIN crane_reviews r ON r.store_id = s.id
        WHERE s.id = ${storeId} GROUP BY s.id`;
      if (!srows.length) return res.status(404).json({ error: 'not found' });
      const reviews = await q`SELECT id, name, easy, prize, staff, comment, likes, created_at,
        (img IS NOT NULL AND img <> '') AS has_img
        FROM crane_reviews WHERE store_id = ${storeId} ORDER BY id DESC LIMIT 50`;
      return res.status(200).json({ store: srows[0], reviews });
    }
    const rows = await q`SELECT s.id, s.name, s.pref, s.address, s.created_at,
      COUNT(r.id)::int AS review_count,
      AVG(r.easy)::float AS avg_easy, AVG(r.prize)::float AS avg_prize, AVG(r.staff)::float AS avg_staff
      FROM crane_stores s LEFT JOIN crane_reviews r ON r.store_id = s.id
      GROUP BY s.id ORDER BY array_position(ARRAY['北海道','青森県','岩手県','宮城県','秋田県','山形県','福島県','茨城県','栃木県','群馬県','埼玉県','千葉県','東京都','神奈川県','新潟県','富山県','石川県','福井県','山梨県','長野県','岐阜県','静岡県','愛知県','三重県','滋賀県','京都府','大阪府','兵庫県','奈良県','和歌山県','鳥取県','島根県','岡山県','広島県','山口県','徳島県','香川県','愛媛県','高知県','福岡県','佐賀県','長崎県','熊本県','大分県','宮崎県','鹿児島県','沖縄県'], s.pref), s.id LIMIT 1000`;
    return res.status(200).json({ stores: rows });
  }

  if (req.method === 'POST') {
    const b = req.body || {};

    if (b.action === 'add_store') {
      const name = clean(b.name, 50);
      const pref = clean(b.pref, 10);
      const address = clean(b.address, 120);
      if (!name) return res.status(400).json({ error: 'empty name' });
      if (!PREFS.includes(pref)) return res.status(400).json({ error: 'invalid pref' });
      if (hasUrl(name) || hasUrl(address)) return res.status(400).json({ error: 'url not allowed' });
      const tk = makeToken();
      const rows = await q`INSERT INTO crane_stores (name, pref, address, del_token_hash)
        VALUES (${name}, ${pref}, ${address}, ${tk.hash}) RETURNING id`;
      return res.status(200).json({ ok: true, id: rows[0].id, delToken: tk.raw });
    }

    if (b.action === 'add_review') {
      const storeId = parseInt(b.store_id, 10);
      const name = clean(b.name, 20) || 'ななしさん';
      const easy = star(b.easy), prize = star(b.prize), staff = star(b.staff);
      const comment = clean(b.comment, 300);
      const img = typeof b.img === 'string' ? b.img : '';
      if (!storeId || storeId < 1) return res.status(400).json({ error: 'invalid store' });
      if (!easy || !prize || !staff) return res.status(400).json({ error: 'stars required' });
      if (hasUrl(name) || hasUrl(comment)) return res.status(400).json({ error: 'url not allowed' });
      if (img && (img.length > 200000 || !/^[A-Za-z0-9+/=]+$/.test(img))) {
        return res.status(400).json({ error: 'invalid image' });
      }
      const rec = await q`SELECT id FROM crane_stores WHERE id = ${storeId}`;
      if (!rec.length) return res.status(404).json({ error: 'store not found' });
      const tk = makeToken();
      const rows = await q`INSERT INTO crane_reviews (store_id, name, easy, prize, staff, comment, img, del_token_hash)
        VALUES (${storeId}, ${name}, ${easy}, ${prize}, ${staff}, ${comment}, ${img || null}, ${tk.hash}) RETURNING id`;
      return res.status(200).json({ ok: true, id: rows[0].id, delToken: tk.raw });
    }

    if (b.action === 'like') {
      const id = parseInt(b.id, 10);
      const delta = b.delta === -1 ? -1 : 1;
      if (!id || id < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`UPDATE crane_reviews SET likes = GREATEST(0, likes + ${delta}) WHERE id = ${id} RETURNING likes`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      return res.status(200).json({ ok: true, likes: rows[0].likes });
    }

    if (b.action === 'delete_review') {
      const id = parseInt(b.id, 10);
      if (!id || id < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`SELECT del_token_hash FROM crane_reviews WHERE id = ${id}`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      if (!adminOk(b.admin) && !tokenOk(b.token, rows[0].del_token_hash)) {
        return res.status(403).json({ error: 'forbidden' });
      }
      await q`DELETE FROM crane_reviews WHERE id = ${id}`;
      return res.status(200).json({ ok: true });
    }

    if (b.action === 'delete_store') {
      const id = parseInt(b.id, 10);
      if (!id || id < 1) return res.status(400).json({ error: 'invalid id' });
      const rows = await q`SELECT del_token_hash FROM crane_stores WHERE id = ${id}`;
      if (!rows.length) return res.status(404).json({ error: 'not found' });
      if (!adminOk(b.admin) && !tokenOk(b.token, rows[0].del_token_hash)) {
        return res.status(403).json({ error: 'forbidden' });
      }
      await q`DELETE FROM crane_reviews WHERE store_id = ${id}`;
      await q`DELETE FROM crane_stores WHERE id = ${id}`;
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'unknown action' });
  }

  return res.status(405).json({ error: 'method not allowed' });
}
