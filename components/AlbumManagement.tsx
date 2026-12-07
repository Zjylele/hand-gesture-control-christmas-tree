import React, { useEffect, useState } from "react";
import "./AlbumManagement.css";
import WishManagement from "./WishManagement";
import { albumFullEncode, albumThumbEncode, encodeAlbumVariant, loadImageSource } from "../utils/photoUpload";

export interface AlbumSettings {
  photoSpeed: number;
  photoSize: number;
  photoFlow: boolean;
}
interface Photo { id: string; published: boolean; url: string }
interface Album { photos: Photo[]; settings: AlbumSettings }
interface Management extends Album { admin: boolean; remaining: number; capacity: number; guestQuota: number }

export async function albumRequest<T>(path = "", token = "", options: RequestInit = {}): Promise<T> {
  const response = await fetch("/api/album" + path, {
    ...options,
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}) },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? "相册服务暂不可用");
  }
  return response.json();
}

function Preview({ id, token }: { id: string; token: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    fetch("/api/album/review/" + id, {
      headers: { Authorization: "Bearer " + token }, signal: controller.signal,
    }).then((response) => {
      if (!response.ok) throw new Error();
      return response.blob();
    }).then((blob) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {});
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [id, token]);
  return url ? <img src={url} alt="相册照片" className="album-preview" /> : null;
}

function getGuestToken() {
  const key = "christmas-album-submission";
  const generated = "guest." + crypto.randomUUID().replaceAll("-", "");
  try {
    const saved = localStorage.getItem(key);
    if (saved && /^guest\.[a-f0-9]{32}$/.test(saved)) return saved;
    localStorage.setItem(key, generated);
  } catch {
    // The current page can still submit when storage is disabled.
  }
  return generated;
}

export default function AlbumManagement({ adminPage }: { adminPage: boolean }) {
  const [token, setToken] = useState(() => adminPage ? "" : getGuestToken());
  const [secret, setSecret] = useState("");
  const [album, setAlbum] = useState<Management | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [guestQuotaInput, setGuestQuotaInput] = useState("");
  const [capacityInput, setCapacityInput] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [wishPanel, setWishPanel] = useState(false);
  const showWishes = adminPage && !!album?.admin && wishPanel;

  useEffect(() => {
    if (adminPage) return;
    let active = true;
    albumRequest<Management>("/manage", token).then((result) => {
      if (active) setAlbum(result);
    }).catch((error) => {
      if (active) setStatus(error.message);
    });
    return () => { active = false; };
  }, [adminPage, token]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    try { await action(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "操作失败"); }
    finally { setBusy(false); }
  }

  async function refresh() {
    setAlbum(await albumRequest<Management>("/manage", token));
  }

  async function refreshSubmissions() {
    const latest = await albumRequest<Management>("/manage", token);
    const available = new Set(latest.photos.map((photo) => photo.id));
    const previous = new Set(album?.photos.map((photo) => photo.id));
    const newlyPublished = latest.photos.filter((photo) => photo.published && !previous.has(photo.id));
    setSelected((ids) => [...ids.filter((id) => available.has(id)), ...newlyPublished.map((photo) => photo.id)]);
    setAlbum((current) => ({ ...latest, settings: current?.settings ?? latest.settings }));
    setStatus(`已刷新，${latest.photos.filter((photo) => !photo.published).length} 张待发布`);
  }

  function reorder(index: number, offset: number) {
    setSelected((ids) => {
      const next = [...ids];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  }

  return (
    <div className={adminPage ? "album-workspace" : "album-workspace album-submission"}>
      <header className="album-header">
        <div className="album-width album-header-inner">
          <div>
            <a href="/" className="album-back">← 返回圣诞树</a>
            <h1>{showWishes ? "愿望管理" : adminPage ? "相册管理" : "上传照片"}</h1>
            {album && !showWishes && <p className="album-summary">
              已发布 {album.photos.filter((photo) => photo.published).length} 张
              <span aria-hidden="true"> · </span>
              待发布 {album.photos.filter((photo) => !photo.published).length} 张
              <span aria-hidden="true"> · </span>
              {album.admin ? "全相册剩余" : "你还可以上传"} {album.remaining} 张
            </p>}
          </div>
          {adminPage && album?.admin && <div className="album-actions" aria-label="管理入口">
            <button type="button" disabled={busy} onClick={() => setWishPanel(!wishPanel)}>
              {showWishes ? "相册管理" : "愿望管理"}
            </button>
          </div>}
          {album?.admin && !showWishes && <div className="album-actions">
          {<button disabled={busy} onClick={() => void run(async () => {
            await albumRequest("/draft", token, { method: "POST", body: JSON.stringify({ ...album.settings, ids: selected }) });
            setStatus("已保存展示设置草稿");
          })}>保存展示设置草稿</button>}
          {<button className="album-primary" disabled={busy} onClick={() => void run(async () => {
            await albumRequest("/publish", token, { method: "POST", body: JSON.stringify({ ...album.settings, ids: selected }) });
            await refresh();
            setStatus("已发布相册");
          })}>发布相册</button>}
          </div>}
        </div>
      </header>
      {showWishes ? <WishManagement token={token} /> : <main className="album-width album-content">
        {!album ? adminPage ? <form className="album-panel album-login" onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const result = await albumRequest<Management>("/manage", secret);
            if (adminPage && !result.admin) throw new Error("需要管理员密码");
            setToken(secret);
            setSecret("");
            setAlbum(result);
            setCapacityInput(String(result.capacity));
            setGuestQuotaInput(String(result.guestQuota));
            setSelected(result.photos.filter((photo) => photo.published).map((photo) => photo.id));
          });
        }}>
          <label>管理员密码 <input required type="password" autoComplete="current-password"
            value={secret} onChange={(event) => setSecret(event.target.value)} /></label>
          <button disabled={busy} className="album-primary">进入</button>
        </form> : status ? null : <p>正在加载投稿页面…</p> : <>
          <section className="album-panel" aria-labelledby="album-settings">
            <div className="album-section-heading">
              <h2 id="album-settings">{album.admin ? "上传与展示设置" : "添加照片"}</h2>
              {!album.admin && <p>每位访客最多投稿 {album.guestQuota} 张。审核通过后会在圣诞树上显示。</p>}
            </div>
            <div className="album-controls">
          <label className="album-upload"><span>选择照片</span><input type="file" multiple accept="image/*,.jpg,.jpeg,.png,.webp" disabled={busy || album.remaining === 0}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (!files.length) return;
              void run(async () => {
                if (files.length > album.remaining) throw new Error(`最多还能上传 ${album.remaining} 张`);
                let uploaded = 0;
                try {
                  for (const file of files) {
                    if (file.size > 20_000_000) throw new Error("原图不得超过 20 MB");
                    const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
                    const isJpeg = signature[0] === 255 && signature[1] === 216 && signature[2] === 255;
                    const source = isJpeg && file.type !== "image/jpeg"
                      ? file.slice(0, file.size, "image/jpeg") : file;
                    const bitmap = await loadImageSource(source).catch(() => {
                      throw new Error(`无法读取「${file.name}」，请重新选择 JPEG 或 PNG 图片`);
                    });
                    try {
                      const thumb = await encodeAlbumVariant(bitmap, albumThumbEncode.edge, albumThumbEncode.budget, albumThumbEncode.qualities);
                      const full = await encodeAlbumVariant(bitmap, albumFullEncode.edge, albumFullEncode.budget, albumFullEncode.qualities);
                      await albumRequest("/upload", token, { method: "POST", body: JSON.stringify({ thumb: thumb.base64, full: full.base64 }) });
                      uploaded++;
                    } finally { if ("close" in bitmap) bitmap.close(); }
                  }
                } catch (error) {
                  throw new Error(`已保存 ${uploaded} 张。${error instanceof Error ? error.message : "上传中断"}`);
                } finally { await refresh(); }
                setStatus(`已提交 ${uploaded} 张，等待管理员审核`);
              });
            }} /></label>
          {album.admin && <>
            <form className="album-quota" onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const { capacity } = await albumRequest<{ capacity: number }>("/capacity", token, {
                  method: "PUT", body: JSON.stringify({ capacity: Number(capacityInput) }),
                });
                setAlbum((current) => current ? {
                  ...current, capacity, remaining: capacity - current.photos.length,
                } : current);
                setStatus(`相册上限已设为 ${capacity} 张`);
              });
            }}>
              <label>相册照片上限 <input className="album-number" type="number" required min="1" step="1"
                value={capacityInput} onChange={(event) => setCapacityInput(event.target.value)} /></label>
              <button disabled={busy} type="submit">保存上限</button>
            </form>
            <form className="album-quota" onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const { guestQuota } = await albumRequest<{ guestQuota: number }>("/guest-quota", token, {
                  method: "PUT", body: JSON.stringify({ guestQuota: Number(guestQuotaInput) }),
                });
                setAlbum((current) => current ? { ...current, guestQuota } : current);
                setStatus(`每位访客的投稿上限已设为 ${guestQuota} 张`);
              });
            }}>
              <label>每位访客投稿上限 <input className="album-number" type="number" required min="1" step="1"
                value={guestQuotaInput} onChange={(event) => setGuestQuotaInput(event.target.value)} /></label>
              <button disabled={busy} type="submit">保存投稿上限</button>
            </form>
            {(["photoSpeed", "photoSize"] as const).map((key) => (
              <label className="album-slider" key={key}>
                <span>{key === "photoSpeed" ? "照片流速度" : "卡片大小"} <output>{album.settings[key].toFixed(1)}</output></span>
                <input type="range" min=".5" max="2" step=".1" value={album.settings[key]}
                  onChange={(event) => setAlbum({ ...album, settings: { ...album.settings, [key]: Number(event.target.value) } })} />
              </label>
            ))}
            <label><input type="checkbox" checked={album.settings.photoFlow}
              onChange={(event) => setAlbum({ ...album, settings: { ...album.settings, photoFlow: event.target.checked } })} /> 打开页面时进入照片流</label>
          </>}
            </div>
          </section>
          {[false, true].map((published) => {
            const photos = [...album.photos].filter((photo) => photo.published === published);
            photos.sort((left, right) => {
              const position = (id: string) => selected.includes(id) ? selected.indexOf(id) : Infinity;
              return position(left.id) - position(right.id);
            });
            return (
              <section className="album-panel" key={String(published)}>
                <div className="album-section-heading">
                  <h2>{published ? "已发布相册" : "待发布相册"}</h2>
                  <div className="album-actions">
                    {!published && album.admin && (
                      <button type="button" disabled={busy} onClick={() => void run(refreshSubmissions)}>
                        刷新投稿
                      </button>
                    )}
                    <span className={published ? "album-count album-count-live" : "album-count"}>{photos.length} 张</span>
                  </div>
                </div>
                {photos.length === 0 ? <p className="album-empty">
                  {published ? "暂无已发布照片" : "暂无待发布照片"}
                </p> : <ul className="album-grid">
                  {photos.map((photo) => {
              const index = selected.indexOf(photo.id);
              return <li key={photo.id} className="album-card">
                <Preview id={photo.id} token={token} />
                <div className="album-card-actions">
                {album.admin && <>
                  <label><input type="checkbox" checked={index >= 0} onChange={() => setSelected(
                    index >= 0 ? selected.filter((id) => id !== photo.id) : [...selected, photo.id],
                  )} /> 纳入下次发布</label>
                  <button aria-label="上移" disabled={index < 1} onClick={() => reorder(index, -1)}>上移</button>
                  <button aria-label="下移" disabled={index < 0 || index >= selected.length - 1} onClick={() => reorder(index, 1)}>下移</button>
                </>}
                {(album.admin || !photo.published) && <button disabled={busy} onClick={() => {
                  if (!window.confirm("确定移除这张照片？")) return;
                  void run(async () => {
                    await albumRequest("/photos/" + photo.id, token, { method: "DELETE" });
                    setSelected((ids) => ids.filter((id) => id !== photo.id));
                    await refresh();
                  });
                }}>移除</button>}
                </div>
              </li>;
                  })}
                </ul>}
              </section>
            );
          })}

        </>}
        <p className={busy || status ? "album-status album-status-visible" : "album-status"} role="status">
          {busy ? "处理中…" : status}
        </p>
      </main>}
    </div>
  );
}
