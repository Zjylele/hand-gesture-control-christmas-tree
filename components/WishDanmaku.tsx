import { useEffect, useRef, useState } from "react";
import type { Wish } from "../utils/wishes";

interface PlayingWish {
  wish: Wish;
  lane: number;
  started: number;
}

const duration = 9500;

export default function WishDanmaku({ items, compact }: { items: Wish[]; compact: boolean }) {
  const [playing, setPlaying] = useState<PlayingWish[]>([]);
  const current = useRef<PlayingWish[]>([]);
  const recent = useRef<Wish[]>([]);
  const newIds = useRef<number[]>([]);
  const latestId = useRef<number | null>(null);
  const position = useRef(0);
  const visible = new Set(items.map((wish) => wish.id));

  useEffect(() => {
    if (items.length && latestId.current !== null) {
      const previous = latestId.current;
      const added = items.filter((wish) => wish.id > previous).reverse().map((wish) => wish.id);
      newIds.current.push(...added);
    }
    if (items.length) latestId.current = Math.max(latestId.current ?? 0, items[0].id);
    const visibleIds = new Set(items.map((wish) => wish.id));
    newIds.current = newIds.current.filter((id) => visibleIds.has(id));
    current.current = current.current.filter(({ wish }) => visibleIds.has(wish.id));
    recent.current = items;
  }, [items]);

  useEffect(() => {
    const lanes = compact ? [0, 1] : [0, 1, 2];
    function play() {
      if (document.hidden) return;
      const now = performance.now();
      const active = current.current.filter(({ started, lane }) => lane < lanes.length && now - started < duration);
      const lane = lanes.find((candidate) => active.every((item) => item.lane !== candidate));
      const wishes = recent.current;
      if (lane !== undefined && wishes.length) {
        const isFree = (wish: Wish) => active.every((entry) => entry.wish.id !== wish.id);
        const priorityIndex = newIds.current.findIndex((id) => wishes.some((wish) => wish.id === id && isFree(wish)));
        let wish: Wish | undefined;
        if (priorityIndex >= 0) {
          const [id] = newIds.current.splice(priorityIndex, 1);
          wish = wishes.find((candidate) => candidate.id === id);
        } else {
          const start = position.current % wishes.length;
          const eligible = [...wishes.slice(start), ...wishes.slice(0, start)];
          wish = eligible.find(isFree);
          if (wish) position.current = wishes.indexOf(wish) + 1;
        }
        if (wish) active.push({ wish, lane, started: now });
      }
      current.current = active;
      setPlaying(active);
    }
    play();
    const timer = setInterval(play, compact ? 2400 : 1800);
    return () => clearInterval(timer);
  }, [compact]);

  return (
    <div className="wish-danmaku" aria-hidden="true">
      {playing.filter(({ wish, lane }) => visible.has(wish.id) && (!compact || lane < 2)).map(({ wish, lane, started }) => (
        <span className="wish-danmaku-message" key={wish.id + ":" + started}
          style={{ top: lane * 33, animationDuration: duration + "ms" }}>
          <b>{wish.name ?? "匿名"}</b> {wish.text}
        </span>
      ))}
    </div>
  );
}
