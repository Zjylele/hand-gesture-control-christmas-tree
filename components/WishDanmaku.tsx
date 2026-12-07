import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Wish } from "../utils/wishes";

const capacity = 8;
const nameColors = ["#f7c87e", "#a8d7c0", "#f3b7b0", "#bfc9fa"];

function shuffled(ids: Iterable<number>, previous: number | null) {
  const queue = Array.from(ids);
  for (let index = queue.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [queue[index], queue[other]] = [queue[other], queue[index]];
  }
  if (queue.length > 1 && queue[0] === previous) {
    const other = 1 + Math.floor(Math.random() * (queue.length - 1));
    [queue[0], queue[other]] = [queue[other], queue[0]];
  }
  return queue.reverse();
}

interface Message {
  id: number;
  key: number;
}

export default function WishDanmaku({ items, published }: { items: Wish[] | null; published: Wish | null }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const visible = useMemo(() => new Map(items?.map((wish) => [wish.id, wish])), [items]);
  const current = useRef(new Map<number, Wish>());
  const queue = useRef<number[]>([]);
  const latest = useRef<number | null>(null);
  const localId = useRef<number | null>(null);
  const lastShown = useRef<number | null>(null);
  const sequence = useRef(0);

  const show = useCallback((ids: number[]) => {
    const additions = ids.slice(-capacity).map((id) => ({ id, key: sequence.current++ }));
    const incoming = new Set(ids);
    lastShown.current = ids.at(-1);
    const available = current.current;
    setMessages((previous) => [
      ...previous.filter(({ id }) => available.has(id) && !incoming.has(id)),
      ...additions,
    ].slice(-capacity));
  }, []);

  const playNext = useCallback(() => {
    if (!queue.current.length) queue.current = shuffled(current.current.keys(), lastShown.current);
    const id = queue.current.pop();
    if (id !== undefined) show([id]);
  }, [show]);

  useEffect(() => {
    const previous = current.current;
    current.current = visible;
    queue.current = queue.current.filter((id) => visible.has(id));
    setMessages((messages) => messages.filter(({ id }) => visible.has(id)));
    if (!items) return;

    const recent: number[] = [];
    let newest = latest.current ?? 0;
    for (const id of visible.keys()) {
      if (id === published?.id) continue;
      newest = Math.max(newest, id);
      if (latest.current !== null && id > latest.current && !previous.has(id)) recent.push(id);
    }
    latest.current = newest;
    recent.sort((a, b) => a - b);
    if (published && visible.has(published.id) && localId.current !== published.id) {
      localId.current = published.id;
      recent.push(published.id);
    }
    if (recent.length) {
      const justShown = new Set(recent);
      queue.current = queue.current.filter((id) => !justShown.has(id));
      show(recent);
    } else if (lastShown.current === null) {
      playNext();
    }
  }, [items, playNext, published, show, visible]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      timer = setTimeout(() => {
        if (!document.hidden) playNext();
        schedule();
      }, 2300 + Math.random() * 1700);
    }
    schedule();
    return () => clearTimeout(timer);
  }, [playNext]);

  return (
    <ol className="wish-danmaku" aria-hidden="true">
      {messages.map(({ id, key }) => {
        const wish = visible.get(id);
        return wish && (
          <li className="wish-danmaku-message" key={key}>
            <strong style={{ color: nameColors[id % nameColors.length] }}>{wish.name ?? "匿名"}</strong>
            <p>{wish.text}</p>
          </li>
        );
      })}
    </ol>
  );
}
