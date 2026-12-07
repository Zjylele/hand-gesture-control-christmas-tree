import { memo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { type Wish, wishDate, wishRequest } from "../utils/wishes";
import { useWishFeed } from "./useWishFeed";
import WishDanmaku from "./WishDanmaku";
import "./WishExperience.css";

function keepArrowKeys(event: KeyboardEvent) {
  if (event.key.startsWith("Arrow")) event.stopPropagation();
}

function WishForm({ expanded, canPublish, flying, onPublished }: {
  expanded: boolean;
  canPublish: boolean;
  flying: boolean;
  onPublished: (wish: Wish) => void;
}) {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [signed, setSigned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<{ text: string; name: string | null; id: string } | null>(null);
  const submitting = useRef(false);
  const disabled = !text.trim() || (signed && !name.trim()) || flying || busy;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const draft = { text: text.trim(), name: signed ? name.trim() : null };
      if (attempt.current?.text !== draft.text || attempt.current?.name !== draft.name) {
        attempt.current = { ...draft, id: crypto.randomUUID() };
      }
      const published = await wishRequest<Wish>("", {
        method: "POST", body: JSON.stringify({ ...draft, requestId: attempt.current.id }),
      });
      setText("");
      attempt.current = null;
      onPublished(published);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "发布失败，请重试");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <form id="scene-wish-form" hidden={!canPublish}
      className={"wish-composer" + (expanded ? " wish-composer-open" : "")} onSubmit={submit}>
      <div className="wish-composer-fields">
        <input required aria-label="愿望" aria-describedby="wish-public-note" placeholder="许个愿望…"
          maxLength={200} value={text} onChange={(event) => setText(event.target.value)} disabled={busy} />
        <button type="submit" disabled={disabled}>{busy ? "发布中…" : "发布愿望"}</button>
      </div>
      <div className="wish-composer-identity">
        <select aria-label="发布署名" value={signed ? "signed" : "anonymous"} disabled={busy}
          onChange={(event) => setSigned(event.target.value === "signed")}>
          <option value="anonymous">匿名</option>
          <option value="signed">署名</option>
        </select>
        {signed && <input required aria-label="昵称" placeholder="填写昵称" maxLength={24}
          value={name} onChange={(event) => setName(event.target.value)} disabled={busy} />}
        <span id="wish-public-note">愿望将公开展示</span>
      </div>
      {error && <p className="wish-error" role="alert">{error}</p>}
    </form>
  );
}

export default memo(function WishExperience({ visible, canPublish, flying, compact, onPublished }: {
  visible: boolean;
  canPublish: boolean;
  flying: boolean;
  compact: boolean;
  onPublished: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [wallOpen, setWallOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [danmaku, setDanmaku] = useState(() => {
    try { return localStorage.getItem("christmas-wish-danmaku") !== "off"; }
    catch { return true; }
  });
  const feed = useWishFeed(wallOpen, visible && danmaku);

  return (
    <>
      {visible && danmaku && <WishDanmaku items={feed.recent} compact={compact} />}
      <section className="wish-experience" hidden={!visible} aria-label="圣诞许愿" onKeyDown={keepArrowKeys}>
        <WishForm expanded={formOpen} canPublish={canPublish} flying={flying} onPublished={(wish) => {
          feed.addPublished(wish);
          onPublished();
          setFormOpen(false);
          setAnnouncement("愿望已发布");
        }} />
        <div className="wish-controls">
          {canPublish && <button type="button" className="wish-compose-toggle"
            aria-expanded={formOpen} aria-controls="scene-wish-form" onClick={() => setFormOpen(!formOpen)}>
            {formOpen ? "收起许愿" : "许愿"}
          </button>}
          <button type="button" aria-haspopup="dialog" onClick={() => {
            dialog.current?.showModal();
            setWallOpen(true);
          }}>愿望墙</button>
          <button type="button" role="switch" aria-checked={danmaku} aria-label="愿望弹幕" onClick={() => {
            setDanmaku(!danmaku);
            try { localStorage.setItem("christmas-wish-danmaku", danmaku ? "off" : "on"); }
            catch { /* The switch also works without browser storage. */ }
          }}>弹幕{danmaku ? "开" : "关"}</button>
        </div>
        <span className="sr-only" role="status">{announcement}</span>
      </section>
      <dialog ref={dialog} className="wish-wall" aria-labelledby="wish-wall-title" onKeyDown={keepArrowKeys} onClose={() => {
        feed.resetWall();
        setWallOpen(false);
      }}>
        <header>
          <h2 id="wish-wall-title">愿望墙</h2>
          <form method="dialog"><button autoFocus aria-label="关闭愿望墙">关闭</button></form>
        </header>
        <div className="wish-wall-content">
          {feed.error && <p role="alert" className="wish-error">{feed.error} <button type="button" onClick={feed.refresh}>重试</button></p>}
          {!feed.wall && !feed.error && <p role="status">正在加载愿望…</p>}
          {feed.wall?.items.length === 0 && <p>还没有公开愿望。</p>}
          <ol className="wish-list">
            {feed.wall?.items.map((wish) => (
              <li key={wish.id}>
                <div className="wish-byline">
                  <strong>{wish.name ?? "匿名"}</strong>
                  <time dateTime={wish.createdAt}>{wishDate.format(new Date(wish.createdAt))}</time>
                </div>
                <p>{wish.text}</p>
              </li>
            ))}
          </ol>
          {feed.wall?.nextBefore != null && <button type="button" disabled={feed.loadingMore || !!feed.error}
            onClick={feed.loadMore}>{feed.loadingMore ? "加载中…" : "查看更多愿望"}</button>}
        </div>
      </dialog>
    </>
  );
});
