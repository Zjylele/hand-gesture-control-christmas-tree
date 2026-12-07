import { useEffect, useState } from "react";
import { type ManagedWish, type WishPage, wishDate, wishRequest } from "../utils/wishes";
import "./WishExperience.css";

const filters = [
  ["all", "全部"],
  ["visible", "显示中"],
  ["hidden", "已隐藏"],
] as const;

type Visibility = (typeof filters)[number][0];

export default function WishManagement({ token }: { token: string }) {
  const [visibility, setVisibility] = useState<Visibility>("all");
  const [page, setPage] = useState<WishPage<ManagedWish> | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const query = "/manage?visibility=" + visibility;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    wishRequest<WishPage<ManagedWish>>(query, { signal }, token).then((result) => {
      if (!signal.aborted) setPage(result);
    }).catch((cause) => {
      if (!signal.aborted) setError(cause.message);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [query, refreshKey, token]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setStatus("");
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "操作失败"); }
    finally { setBusy(false); }
  }

  async function loadMore() {
    if (page?.nextBefore == null) return;
    const next = await wishRequest<WishPage<ManagedWish>>(query + "&before=" + page.nextBefore, {}, token);
    setPage({ ...next, items: [...page.items, ...next.items] });
  }

  function updateWish(id: number, updated: ManagedWish | null) {
    const matches = updated && (visibility === "all" || updated.visible === (visibility === "visible"));
    setPage((current) => current && {
      ...current,
      items: current.items.flatMap((item) => item.id !== id ? [item] : matches ? [updated] : []),
    });
  }

  async function setVisible(wish: ManagedWish) {
    const updated = await wishRequest<ManagedWish>("/manage/" + wish.id, {
      method: "PATCH", body: JSON.stringify({ visible: !wish.visible }),
    }, token);
    updateWish(wish.id, updated);
    setStatus(updated.visible ? "已恢复公开" : "已隐藏愿望");
  }

  async function remove(wish: ManagedWish) {
    await wishRequest("/manage/" + wish.id, { method: "DELETE" }, token);
    updateWish(wish.id, null);
    setStatus("已删除愿望");
  }

  return (
    <main className="album-width album-content">
      <section className="album-panel" aria-label="愿望列表">
        <div className="album-section-heading">
          <div className="album-actions" aria-label="按显示状态筛选">
            {filters.map(([value, label]) => (
              <button type="button" key={value} aria-pressed={visibility === value}
                className={visibility === value ? "album-primary" : undefined} disabled={busy}
                onClick={() => {
                  if (value === visibility) return;
                  setPage(null);
                  setStatus("");
                  setVisibility(value);
                }}>{label}</button>
            ))}
          </div>
          <button type="button" disabled={busy || loading} onClick={() => {
            setStatus("");
            setRefreshKey((key) => key + 1);
          }}>刷新愿望</button>
        </div>
        {error && <p role="alert" className="wish-error">{error}</p>}
        <p role="status">{busy ? "处理中…" : loading ? "正在加载愿望…" : status}</p>
        {!loading && !error && page?.items.length === 0 && <p className="album-empty">暂无愿望。</p>}
        <ol className="wish-list">
          {page?.items.map((wish) => (
            <li key={wish.id}>
              <div className="wish-admin-meta">
                <div className="wish-byline">
                  <strong>{wish.name ?? "匿名"}</strong>
                  <time dateTime={wish.createdAt}>{wishDate.format(new Date(wish.createdAt))}</time>
                </div>
                <span>{wish.visible ? "显示中" : "已隐藏"}</span>
              </div>
              <p>{wish.text}</p>
              <div className="album-actions wish-admin-actions">
                <button type="button" disabled={busy || loading} onClick={() => void run(() => setVisible(wish))}>
                  {wish.visible ? "隐藏" : "显示"}
                </button>
                <button type="button" disabled={busy || loading} onClick={() => {
                  if (window.confirm("永久删除这条愿望？此操作无法撤销。")) void run(() => remove(wish));
                }}>删除</button>
              </div>
            </li>
          ))}
        </ol>
        {page?.nextBefore != null && <button type="button" disabled={busy || loading}
          onClick={() => void run(loadMore)}>查看更多愿望</button>}
      </section>
    </main>
  );
}
