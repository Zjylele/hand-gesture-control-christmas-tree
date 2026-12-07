const columns = "id, text, name, created_at AS createdAt";
const requestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function createWishHandler(db, { body, fail }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS wishes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT NOT NULL UNIQUE,
      text TEXT NOT NULL,
      name TEXT,
      created_at TEXT NOT NULL,
      visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0, 1))
    );
    CREATE INDEX IF NOT EXISTS wishes_visibility ON wishes (visible, id);
    CREATE TABLE IF NOT EXISTS deleted_wish_requests (request_id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS wish_revision (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL);
    INSERT OR IGNORE INTO wish_revision VALUES (1, 0);
    CREATE TRIGGER IF NOT EXISTS wishes_inserted AFTER INSERT ON wishes BEGIN
      UPDATE wish_revision SET value = value + 1 WHERE id=1;
    END;
    CREATE TRIGGER IF NOT EXISTS wishes_updated AFTER UPDATE OF visible ON wishes
    WHEN old.visible <> new.visible BEGIN
      UPDATE wish_revision SET value = value + 1 WHERE id=1;
    END;
    CREATE TRIGGER IF NOT EXISTS wishes_deleted AFTER DELETE ON wishes BEGIN
      UPDATE wish_revision SET value = value + 1 WHERE id=1;
    END;
    CREATE TRIGGER IF NOT EXISTS remember_deleted_wish_request AFTER DELETE ON wishes BEGIN
      INSERT INTO deleted_wish_requests VALUES (old.request_id);
    END;
  `);

  const revision = db.prepare("SELECT value FROM wish_revision WHERE id=1");
  const playback = db.prepare(`SELECT ${columns} FROM wishes WHERE visible=1 ORDER BY id DESC`);
  const insert = db.prepare(`
    INSERT INTO wishes (request_id, text, name, created_at)
    SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM deleted_wish_requests WHERE request_id=?1)
    ON CONFLICT(request_id) DO NOTHING
    RETURNING ${columns}
  `);
  const getByRequest = db.prepare(`SELECT ${columns}, visible FROM wishes WHERE request_id=?`);
  const setVisible = db.prepare(`UPDATE wishes SET visible=? WHERE id=? RETURNING ${columns}, visible`);
  const remove = db.prepare("DELETE FROM wishes WHERE id=?");

  function page(params, managing) {
    const limitParam = params.get("limit");
    const beforeParam = params.get("before");
    const limit = Number(limitParam ?? "30");
    const before = beforeParam === null ? null : Number(beforeParam);
    const visibility = managing ? params.get("visibility") ?? "all" : "visible";
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        (before !== null && (!Number.isSafeInteger(before) || before < 1)) ||
        !["all", "visible", "hidden"].includes(visibility)) {
      throw fail(400, "愿望列表参数无效");
    }
    const where = [];
    const args = [];
    if (before !== null) {
      where.push("id < ?");
      args.push(before);
    }
    if (visibility !== "all") {
      where.push("visible = ?");
      args.push(visibility === "visible" ? 1 : 0);
    }
    const rows = db.prepare(`
      SELECT ${columns}${managing ? ", visible" : ""} FROM wishes
      ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY id DESC LIMIT ?
    `).all(...args, limit + 1);
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    return {
      items: managing ? rows.map(adminWish) : rows,
      nextBefore: hasMore ? rows.at(-1).id : null,
      revision: revision.get().value,
    };
  }

  const adminWish = (row) => ({ ...row, visible: Boolean(row.visible) });
  async function readWishBody(req) {
    if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      throw fail(415, "请求须使用 JSON 格式");
    }
    return body(req, { limit: 4096, tooLarge: "愿望请求过大" });
  }

  return async function handleWish(req, url, { admin, json }) {
    const { pathname, searchParams } = url;
    if (pathname === "/api/wishes/playback") {
      if (req.method !== "GET") throw fail(405, "请求方法无效");
      const current = revision.get().value;
      return json({
        revision: current,
        items: searchParams.get("revision") === String(current) ? null : playback.all(),
      });
    }
    if (pathname === "/api/wishes") {
      if (req.method === "GET") return json(page(searchParams, false));
      if (req.method !== "POST") throw fail(405, "请求方法无效");
      const data = await readWishBody(req);
      const text = typeof data?.text === "string" ? data.text.trim() : "";
      const name = typeof data?.name === "string" ? data.name.trim() : null;
      const { requestId } = data ?? {};
      if (!text || text.length > 200) throw fail(400, "愿望须为 1 至 200 个字符");
      if (data.name !== null && (!name || name.length > 24)) throw fail(400, "昵称须为 1 至 24 个字符");
      if (typeof requestId !== "string" || !requestIdPattern.test(requestId)) throw fail(400, "发布标识无效");
      const row = insert.get(requestId, text, name, new Date().toISOString());
      if (row) return json(row, 201);
      const { visible, ...existing } = getByRequest.get(requestId) ?? {};
      if (!visible || existing.text !== text || existing.name !== name) throw fail(409, "此请求无法重复发布");
      return json(existing);
    }

    if (!admin) throw fail(403, "需要管理员权限");
    if (pathname === "/api/wishes/manage" && req.method === "GET") return json(page(searchParams, true));
    const match = pathname.match(/^\/api\/wishes\/manage\/([1-9]\d*)$/);
    if (!match || !Number.isSafeInteger(Number(match[1]))) throw fail(404, "接口不存在");
    const id = Number(match[1]);
    if (req.method === "PATCH") {
      const data = await readWishBody(req);
      if (typeof data?.visible !== "boolean") throw fail(400, "请选择显示或隐藏");
      const row = setVisible.get(Number(data.visible), id);
      if (!row) throw fail(404, "愿望不存在");
      return json(adminWish(row));
    }
    if (req.method === "DELETE") {
      if (!remove.run(id).changes) throw fail(404, "愿望不存在");
      return json({ ok: true });
    }
    throw fail(405, "请求方法无效");
  };
}
