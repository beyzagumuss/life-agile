// Client-side image compression for Vision Board uploads (max 1600 px, WebP/JPEG <= 1.5 MB).
const MAX_DIM = 1600;
const MAX_BYTES = 1_450_000;

export async function compressVisionImage(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // Try WebP first (best compression), fall back to JPEG if browser lacks WebP encoding.
  for (const mime of ["image/webp", "image/jpeg"] as const) {
    for (const quality of [0.85, 0.72, 0.58]) {
      const dataUrl = canvas.toDataURL(mime, quality);
      if (!dataUrl.startsWith(`data:${mime};base64,`)) break;
      const approxBytes = Math.ceil((dataUrl.length * 3) / 4);
      if (approxBytes <= MAX_BYTES) return { dataUrl, width, height };
    }
  }
  throw new Error("Görsel çok büyük (en fazla 1,5 MB).");
}
