import { useEffect, useReducer, useRef, useState } from "react";
import { type Wish, type WishPage, wishRequest } from "../utils/wishes";

interface Wall {
  page: WishPage;
  pages: number;
}

export function useWishFeed(showWall: boolean, showDanmaku: boolean) {
  const [pool, setPool] = useState<Wish[] | null>(null);
  const [published, setPublished] = useState<Wish | null>(null);
  const [wall, setWall] = useState<Wall | null>(null);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState("");
  const [refreshKey, refresh] = useReducer((key: number) => key + 1, 0);
  const currentWall = useRef<Wall | null>(null);
  const poolRevision = useRef<number | null>(null);
  const playbackEnabled = useRef(showDanmaku);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    playbackEnabled.current = showDanmaku;
    if (!showDanmaku) {
      poolRevision.current = null;
      setPool(null);
      setPublished(null);
    }
    if (!showWall && !showDanmaku) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;

    async function syncPool() {
      try {
        const cursor = poolRevision.current === null ? "" : "?revision=" + poolRevision.current;
        const snapshot = await wishRequest<{ revision: number; items: Wish[] | null }>("/playback" + cursor, { signal });
        if (signal.aborted) return;
        poolRevision.current = snapshot.revision;
        if (snapshot.items) setPool(snapshot.items);
      } catch {
        if (!signal.aborted) {
          poolRevision.current = null;
          setPool(null);
        }
      }
    }

    async function syncWall() {
      try {
        const first = await wishRequest<WishPage>("", { signal });
        if (signal.aborted) return;

        if (currentWall.current?.page.revision !== first.revision || currentWall.current.pages !== pages) {
          const items = [...first.items];
          let nextBefore = first.nextBefore;
          for (let index = 1; index < pages && nextBefore !== null; index++) {
            const next = await wishRequest<WishPage>("?before=" + nextBefore, { signal });
            if (signal.aborted) return;
            // If moderation changed the list mid-load, retry from a consistent snapshot.
            if (next.revision !== first.revision) return;
            items.push(...next.items);
            nextBefore = next.nextBefore;
          }
          const nextWall = { page: { ...first, items, nextBefore }, pages };
          currentWall.current = nextWall;
          setWall(nextWall);
        }
        setError("");
      } catch (cause) {
        if (!signal.aborted) {
          setError(cause instanceof Error ? cause.message : "愿望加载失败");
        }
      }
    }

    async function sync() {
      await Promise.all([showDanmaku && syncPool(), showWall && syncWall()]);
      if (!signal.aborted) timer = setTimeout(sync, 5000);
    }

    void sync();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [showWall, showDanmaku, pages, refreshKey]);

  function addPublished(wish: Wish) {
    request.current?.abort();
    if (playbackEnabled.current) {
      setPool((items) => [wish, ...(items ?? []).filter((item) => item.id !== wish.id)]);
      setPublished(wish);
      poolRevision.current = null;
    }
    refresh();
  }

  function resetWall() {
    setPages(1);
    setWall(null);
    setError("");
    currentWall.current = null;
  }

  return {
    pool, published, wall: wall?.page, error, loadingMore: !!wall && wall.pages < pages && !error,
    addPublished, resetWall, refresh, loadMore: () => setPages((count) => count + 1),
  };
}
