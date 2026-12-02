const loadImageElement = (file: Blob): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image"));
    };
    img.src = url;
  });

export const loadImageSource = async (
  file: Blob
): Promise<ImageBitmap | HTMLImageElement> => {
  try {
    return await createImageBitmap(file);
  } catch {
    return loadImageElement(file);
  }
};

/** Thumbnail preset: slightly clearer, same long-edge cap as before. */
export const albumThumbEncode = {
  edge: 480,
  budget: 120_000,
  qualities: [0.88, 0.75, 0.6, 0.45, 0.3],
} as const;

/** Display image: one step clearer than the previous 1280px / 0.85 WebP pass. */
export const albumFullEncode = {
  edge: 1600,
  budget: 800_000,
  qualities: [0.95, 0.85, 0.72, 0.58, 0.42],
} as const;

export type AlbumVariant = {
  base64: string;
  quality: number;
  width: number;
  height: number;
  bytes: number;
  mime: string;
};

export const encodeAlbumVariant = async (
  source: ImageBitmap | HTMLImageElement,
  edge: number,
  budget: number,
  qualities: readonly number[] = albumFullEncode.qualities
): Promise<AlbumVariant> => {
  const canvas = document.createElement("canvas");
  const width = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const height = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const context = canvas.getContext("2d");
  if (!context || !width || !height) throw new Error("浏览器无法处理这张图片");
  let type = "image/webp";
  let encoded = false;
  try {
    for (const reduction of [1, 0.8, 0.6, 0.4, 0.25]) {
      const ratio = Math.min(1, edge / Math.max(width, height)) * reduction;
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      for (const quality of qualities) {
        let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
        // Browsers may return PNG when WebP encoding is unavailable.
        if (type === "image/webp" && blob?.type !== type) {
          type = "image/jpeg";
          blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
        }
        if (!blob || blob.type !== type) continue;
        encoded = true;
        if (blob.size > budget) continue;
        const data = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (const byte of data) binary += String.fromCharCode(byte);
        return {
          base64: btoa(binary),
          quality,
          width: canvas.width,
          height: canvas.height,
          bytes: blob.size,
          mime: type,
        };
      }
    }
  } finally {
    canvas.width = canvas.height = 1;
  }
  throw new Error(encoded ? "压缩和缩小后仍超出上传大小限制" : "当前浏览器无法编码图片，请用系统浏览器重试");
};

export const compressImageFile = async (
  file: File,
  maxSize = 2048,
  quality = 0.9
): Promise<Blob> => {
  const source = await loadImageSource(file);
  try {
    const width = source.width;
    const height = source.height;
    const scale = Math.min(1, maxSize / Math.max(width, height));

    if (scale === 1) {
      return file;
    }

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }

    ctx.drawImage(source as CanvasImageSource, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );

    return blob ?? file;
  } finally {
    if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) source.close();
  }
};
