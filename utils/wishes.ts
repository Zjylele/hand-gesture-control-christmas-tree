export interface Wish {
  id: number;
  text: string;
  name: string | null;
  createdAt: string;
}

export interface ManagedWish extends Wish {
  visible: boolean;
}

export interface WishPage<T extends Wish = Wish> {
  items: T[];
  nextBefore: number | null;
  revision: number;
}

export async function wishRequest<T>(path = "", options: RequestInit = {}, token = ""): Promise<T> {
  const response = await fetch("/api/wishes" + path, {
    ...options,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error ?? "愿望服务暂不可用");
  return data;
}

export const wishDate = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
});
