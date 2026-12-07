import { useEffect, useReducer, useRef, useState } from "react";
import { type Wish, type WishPage, wishRequest } from "../utils/wishes";

interface Wall {
  page: WishPage;
  pages: number;
}

export function useWishFeed(showWall: boolean, showDanmaku: boolean) {
  const [recent, setRecent] = useState<Wish[]>([]);
  const [wall, setWall] = useState<Wall | null>(null);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState("");
  const [refreshKey, refresh] = useReducer((key: number) => key + 1, 0);
  const currentWall = useRef<Wall | null>(null);

  useEffect(() => {
    if (!showWall && !showDanmaku) {
      setRecent([]);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;

    async function sync() {
      try {
        const first = await wishRequest<WishPage>("", { signal });
        if (signal.aborted) return;
        setRecent(first.items);

        if (showWall && (currentWall.current?.page.revision !== first.revision || currentWall.current.pages !== pages)) {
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
          setRecent([]);
          setError(cause instanceof Error ? cause.message : "愿望加载失败");
        }
      } finally {
        if (!signal.aborted) timer = setTimeout(sync, 5000);
      }
    }

    void sync();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [showWall, showDanmaku, pages, refreshKey]);

  function addPublished(wish: Wish) {
    setRecent((items) => [wish, ...items.filter((item) => item.id !== wish.id)].sort((a, b) => b.id - a.id).slice(0, 30));
    refresh();
  }

  function resetWall() {
    setPages(1);
    setWall(null);
    setError("");
    currentWall.current = null;
  }

  return {
    recent, wall: wall?.page, error, loadingMore: !!wall && wall.pages < pages && !error,
    addPublished, resetWall, refresh, loadMore: () => setPages((count) => count + 1),
  };
}
