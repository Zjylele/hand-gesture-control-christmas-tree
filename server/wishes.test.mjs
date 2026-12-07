import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const password = "local-wishes-test-password";
let directory, endpoint, server, port;

async function start() {
  server = spawn(process.execPath, ["server/album.mjs"], {
    env: { ...process.env, ALBUM_ADMIN_PASSWORD: password, ALBUM_DATA_DIR: directory, ALBUM_PORT: String(port) },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  server.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(stderr);
    const response = await fetch(endpoint + "/api/album").catch(() => null);
    if (response?.ok) return;
    await delay(30);
  }
  throw new Error("Christmas tree server did not start: " + stderr);
}

async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exit = once(server, "exit");
  server.kill();
  await exit;
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "christmas-wishes-"));
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  port = reservation.address().port;
  await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));
  endpoint = "http://127.0.0.1:" + port;
  await start();
});

after(async () => {
  await stop();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function request(path = "", { method = "GET", body, token } = {}) {
  const response = await fetch(endpoint + "/api/wishes" + path, {
    method,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

function publish(text, name = null, requestId = randomUUID()) {
  return request("", { method: "POST", body: { text, name, requestId } });
}

test("publishes anonymous and signed wishes immediately, deduplicates retries, and persists them across restart", async () => {
  const requestId = randomUUID();
  const anonymous = await publish("  平安快乐  ", null, requestId);
  assert.equal(anonymous.status, 201);
  assert.deepEqual(Object.keys(anonymous.data).sort(), ["createdAt", "id", "name", "text"]);
  assert.equal(anonymous.data.name, null);
  assert.equal(anonymous.data.text, "平安快乐");
  assert.deepEqual(await publish("平安快乐", null, requestId), { status: 200, data: anonymous.data });
  const signed = await publish("圣诞快乐", "  小鹿  ");
  assert.equal(signed.status, 201);
  assert.equal(signed.data.name, "小鹿");
  assert.deepEqual((await request()).data.items, [signed.data, anonymous.data]);
  await stop();
  await start();
  assert.deepEqual((await request()).data.items, [signed.data, anonymous.data]);
});

test("paginates in publication order and rejects invalid submissions", async () => {
  const { data: page } = await request("?limit=1");
  const { data: older } = await request("?limit=1&before=" + page.nextBefore);
  assert.equal(page.items[0].text, "圣诞快乐");
  assert.equal(older.items[0].text, "平安快乐");
  assert.equal(older.nextBefore, null);
  assert.equal((await publish("   ")).status, 400);
  assert.equal((await publish("愿".repeat(201))).status, 400);
  assert.equal((await publish("期盼", " ")).status, 400);
  assert.equal((await publish("期盼", "名".repeat(25))).status, 400);
  assert.equal((await request("?before=invalid")).status, 400);
});

test("limits moderation to administrators and removes hidden or deleted wishes from the public feed", async () => {
  const { data: original } = await request();
  const [wish] = original.items;
  const path = "/manage/" + wish.id;
  const hide = { method: "PATCH", body: { visible: false } };
  assert.equal((await request("/manage")).status, 403);
  assert.equal((await request(path, hide)).status, 403);
  assert.equal((await request(path, { method: "DELETE", token: "guest." + "a".repeat(32) })).status, 403);
  const hidden = await request(path, { ...hide, token: password });
  assert.deepEqual(hidden, { status: 200, data: { ...wish, visible: false } });
  const hiddenFeed = (await request()).data;
  assert.ok(hiddenFeed.revision > original.revision);
  assert.ok(!hiddenFeed.items.some((item) => item.id === wish.id));
  const managed = await request("/manage?visibility=hidden", { token: password });
  assert.deepEqual(managed.data.items, [hidden.data]);
  const restored = await request(path, { method: "PATCH", token: password, body: { visible: true } });
  assert.deepEqual(restored.data, { ...wish, visible: true });
  assert.deepEqual((await request()).data.items[0], wish);
  assert.equal((await request(path, { method: "DELETE", token: password })).status, 200);
  assert.ok(!(await request()).data.items.some((item) => item.id === wish.id));
  assert.ok(!(await request("/manage", { token: password })).data.items.some((item) => item.id === wish.id));
});

test("a delayed retry cannot republish a wish an administrator deleted", async () => {
  const requestId = randomUUID();
  const { data: wish } = await publish("晚到的重试", null, requestId);
  assert.equal((await request("/manage/" + wish.id, { method: "DELETE", token: password })).status, 200);
  assert.equal((await publish("晚到的重试", null, requestId)).status, 409);
  assert.ok(!(await request()).data.items.some((item) => item.text === "晚到的重试"));
});

test("the playback pool includes wishes older than the wall's first page and invalidates hidden wishes", async () => {
  const { data: oldest } = await publish("播放池中的较早愿望");
  for (let index = 0; index < 31; index++) {
    assert.equal((await publish("后续公开愿望 " + index)).status, 201);
  }
  assert.ok(!(await request()).data.items.some(({ id }) => id === oldest.id));
  const full = await request("/playback");
  assert.equal(full.status, 200);
  assert.ok(full.data.items.some((wish) => wish.id === oldest.id));
  const cursor = "/playback?revision=" + full.data.revision;
  assert.deepEqual((await request(cursor)).data, { items: null, revision: full.data.revision });
  assert.equal((await request("/manage/" + oldest.id, {
    token: password, method: "PATCH", body: { visible: false },
  })).status, 200);
  const afterHide = (await request(cursor)).data;
  assert.ok(afterHide.revision > full.data.revision);
  assert.ok(!afterHide.items.some(({ id }) => id === oldest.id));
});
