import { createServer } from "node:http";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createWishHandler } from "./wishes.mjs";

const defaultCapacity = 120;
const password = process.env.ALBUM_ADMIN_PASSWORD;
if (!password || password.length < 12) throw new Error("Set ALBUM_ADMIN_PASSWORD (at least 12 characters).");
const directory = resolve(process.env.ALBUM_DATA_DIR || "album-data");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(resolve(directory, "album.sqlite"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS guest_quota (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS album_capacity (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, thumb BLOB NOT NULL, full BLOB NOT NULL,
    published INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS draft (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
`);
const hash = (value) => createHash("sha256").update(value).digest();
const query = (sql, ...params) => db.prepare(sql).get(...params);
const run = (sql, ...params) => db.prepare(sql).run(...params);
const list = (where = "", ...params) => db.prepare(
  `SELECT id,published FROM photos ${where} ORDER BY position`,
).all(...params);
const guestQuota = () => query("SELECT value FROM guest_quota WHERE id=1")?.value ?? 5;
const capacity = () => query("SELECT value FROM album_capacity WHERE id=1")?.value ?? defaultCapacity;
const total = () => query("SELECT count(*) AS n FROM photos").n;
const fail = (status, message) => Object.assign(new Error(message), { status });
const defaults = { photoSpeed: 1, photoSize: 1, photoFlow: false };
const settings = () => JSON.parse(query("SELECT value FROM config WHERE id=1")?.value ?? JSON.stringify(defaults));
const draftSettings = () => JSON.parse(query("SELECT value FROM draft WHERE id=1")?.value ?? JSON.stringify(settings()));
const thumb = (id) => `/api/album/photos/${id}/thumb`;
const rows = (records) => records.map(({ id, published }) => ({ id, published: Boolean(published), url: thumb(id) }));

async function body(request, { limit = 1_400_000, tooLarge = "上传文件过大" } = {}) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    // Base64 of thumb 120KB + full 800KB is about 1.23MB; keep headroom for the JSON wrapper.
    // Presets: utils/photoUpload.ts albumThumbEncode / albumFullEncode.
    if (length > limit) throw fail(413, tooLarge);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw fail(400, "请求格式无效"); }
}

function photoMime(bytes) {
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : "image/webp";
}

function jpegDimensions(bytes) {
  if (bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null;
  const frameMarkers = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf];
  let offset = 2;
  while (offset < bytes.length && bytes[offset] === 0xff) {
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return null;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return null;
    if (frameMarkers.includes(marker) && length >= 8) {
      return { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  return null;
}

function image(value, maxEdge) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw fail(400, "图片格式无效");
  const bytes = Buffer.from(value, "base64");
  if (photoMime(bytes) === "image/jpeg") {
    const dimensions = jpegDimensions(bytes);
    if (!dimensions?.width || !dimensions.height || dimensions.width > maxEdge || dimensions.height > maxEdge) {
      throw fail(400, "JPEG 图片尺寸或编码无效");
    }
    return bytes;
  }
  if (bytes.length < 12 || bytes.toString("ascii", 0, 4) !== "RIFF" ||
      bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) !== bytes.length - 8) {
    throw fail(400, "仅接受处理后的 WebP 或 JPEG 图片");
  }
  const kind = bytes.toString("ascii", 12, 16);
  let width = 0;
  let height = 0;
  if (kind === "VP8 " && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
    width = bytes.readUInt16LE(26) & 0x3fff;
    height = bytes.readUInt16LE(28) & 0x3fff;
  } else if (kind === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
    const packed = bytes.readUInt32LE(21);
    width = (packed & 0x3fff) + 1;
    height = ((packed >>> 14) & 0x3fff) + 1;
  } else if (kind === "VP8X" && bytes.length >= 30 && !(bytes[20] & 2)) {
    width = bytes.readUIntLE(24, 3) + 1;
    height = bytes.readUIntLE(27, 3) + 1;
  }
  if (!width || !height || width > maxEdge || height > maxEdge) throw fail(400, "图片尺寸或编码无效");
  return bytes;
}

function insert(owner, preview, full, admin) {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (total() >= capacity()) throw fail(409, "相册已满");
    if (!admin && query("SELECT count(*) AS n FROM photos WHERE owner=?", owner).n >= guestQuota()) {
      throw fail(409, "你已达到投稿上限");
    }
    const id = randomUUID();
    run("INSERT INTO photos (id,owner,thumb,full,position) VALUES (?,?,?,?,?)",
      id, owner, preview, full, query("SELECT coalesce(max(position),0)+1 AS n FROM photos").n);
    db.exec("COMMIT");
    return id;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const handleWish = createWishHandler(db, { body, fail });

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  const wishRoute = path === "/api/wishes" || path.startsWith("/api/wishes/");
  const method = req.method;
  const secret = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? "";
  const admin = timingSafeEqual(hash(secret), hash(password));
  const owner = hash(secret).toString("hex");
  const guest = /^guest\.[a-f0-9]{32}$/.test(secret);
  const json = (value, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(value));
  };
  try {
    if (wishRoute) return await handleWish(req, url, { admin, json });
    if (method === "GET" && path === "/api/album") return json({ photos: rows(list("WHERE published=1")), settings: settings() });
    const photo = path.match(/^\/api\/album\/photos\/([0-9a-f-]+)\/(thumb|full)$/);
    if (method === "GET" && photo) {
      const result = query(`SELECT ${photo[2]} AS bytes FROM photos WHERE id=? AND published=1`, photo[1]);
      if (!result) throw fail(404, "照片不存在");
      res.writeHead(200, { "Content-Type": photoMime(result.bytes), "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" });
      return res.end(result.bytes);
    }
    if (!admin && !guest) throw fail(401, "登录信息无效");
    if (method === "GET" && path === "/api/album/manage") {
      const photos = admin ? list() : list("WHERE owner=?", owner);
      const seats = capacity() - total();
      const quota = guestQuota();
      return json({
        admin, photos: rows(photos), capacity: capacity(), guestQuota: quota,
        remaining: admin ? seats : Math.max(0, Math.min(seats, quota - photos.length)),
        settings: admin ? draftSettings() : settings(),
      });
    }
    if (method === "GET" && path.match(/^\/api\/album\/review\/[0-9a-f-]+$/)) {
      const result = query("SELECT owner,thumb FROM photos WHERE id=?", path.split("/").at(-1));
      if (!result || (!admin && result.owner !== owner)) throw fail(404, "照片不存在");
      res.writeHead(200, { "Content-Type": photoMime(result.thumb), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(result.thumb);
    }
    if (method === "POST" && path === "/api/album/upload") {
      const data = await body(req);
      const preview = image(data.thumb, 480);
      const full = image(data.full, 1600);
      if (preview.length + full.length > 920_000) throw fail(413, "每张照片的两档图片合计不得超过 920 KB");
      return json({ id: insert(owner, preview, full, admin) }, 201);
    }
    if (method === "DELETE" && path.match(/^\/api\/album\/photos\/[0-9a-f-]+$/)) {
      const id = path.split("/").at(-1);
      const result = admin ? run("DELETE FROM photos WHERE id=?", id)
        : run("DELETE FROM photos WHERE id=? AND owner=? AND published=0", id, owner);
      if (!result.changes) throw fail(404, "照片不存在或无法撤回");
      return json({ ok: true });
    }
    if (!admin) throw fail(403, "需要管理员权限");
    if (method === "PUT" && path === "/api/album/guest-quota") {
      const data = await body(req);
      const next = data?.guestQuota;
      if (!Number.isSafeInteger(next) || next < 1) throw fail(400, "每位访客的投稿上限须为正整数");
      run("INSERT OR REPLACE INTO guest_quota VALUES (1,?)", next);
      return json({ guestQuota: next });
    }
    if (method === "PUT" && path === "/api/album/capacity") {
      const data = await body(req);
      const next = data?.capacity;
      if (!Number.isSafeInteger(next) || next < 1) throw fail(400, "相册上限须为正整数");
      db.exec("BEGIN IMMEDIATE");
      try {
        const count = total();
        if (next < count) throw fail(409, `相册已有 ${count} 张照片，上限不能低于当前数量`);
        run("INSERT OR REPLACE INTO album_capacity VALUES (1,?)", next);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return json({ capacity: next });
    }
    if (method === "POST" && ["/api/album/publish", "/api/album/draft"].includes(path)) {
      const { photoSpeed, photoSize, photoFlow, ids } = await body(req);
      if (![photoSpeed, photoSize].every((v) => typeof v === "number" && v >= .5 && v <= 2) ||
          typeof photoFlow !== "boolean" || !Array.isArray(ids) ||
          new Set(ids).size !== ids.length || !ids.every((id) => typeof id === "string" && query("SELECT id FROM photos WHERE id=?", id))) {
        throw fail(400, "相册设置或照片顺序无效");
      }
      const config = JSON.stringify({ photoSpeed, photoSize, photoFlow });
      if (path.endsWith("/draft")) {
        run("INSERT OR REPLACE INTO draft VALUES (1,?)", config);
        return json({ ok: true });
      }
      db.exec("BEGIN IMMEDIATE");
      try {
        run("UPDATE photos SET published=0, position=position+?", ids.length);
        ids.forEach((id, index) => run("UPDATE photos SET published=1, position=? WHERE id=?", index, id));
        run("INSERT OR REPLACE INTO config VALUES (1,?)", config);
        run("INSERT OR REPLACE INTO draft VALUES (1,?)", config);
        db.exec("COMMIT");
      } catch (error) { db.exec("ROLLBACK"); throw error; }
      return json({ ok: true });
    }
    throw fail(404, "接口不存在");
  } catch (error) {
    if (!error.status) console.error(error);
    const message = wishRoute ? "愿望服务暂不可用" : "服务器暂时无法保存相册";
    if (!res.headersSent) json({ error: error.status ? error.message : message }, error.status || 500);
  }
}).listen(Number(process.env.ALBUM_PORT || 5187), "127.0.0.1");
