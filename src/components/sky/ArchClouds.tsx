import { useEffect, useRef } from 'react';
import type { ArchCloud } from './arch';
import { CLOUD_LIGHT, cloudAlpha, cloudColor, cloudDepth, cloudShade, fitCover, noiseAt } from './cloudTexture';

/** Height (px) of the arch at which one pixel is one pixel of the noise tile. */
const NOISE_HEIGHT = 230;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Values of the hours, interpolated for every column of the picture. */
function columns(clouds: ArchCloud[], width: number) {
  return Array.from({ length: width }, (_, x) => {
    const at = ((x + 0.5) / width) * 100;
    const i = clouds.findIndex((c) => c.x >= at);
    const b = clouds[i < 0 ? clouds.length - 1 : i]!;
    const a = i > 0 ? clouds[i - 1]! : b;
    const f = b.x > a.x ? (at - a.x) / (b.x - a.x) : 0;
    const lerp = (p: number, q: number) => p + (q - p) * f;
    const score = lerp(a.score, b.score);
    return {
      cover: lerp(a.cover, b.cover),
      opacity: lerp(a.opacity, b.opacity),
      lit: channels(cloudColor(score, 'lit')),
      shade: channels(cloudColor(score, 'shade')),
    };
  });
}

function draw(canvas: HTMLCanvasElement, light: string, clouds: ArchCloud[], seed: number) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx || !w || !h) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);

  // The clouds are soft, so one value per CSS pixel is enough; only the outline has to be sharp.
  const soft = document.createElement('canvas');
  soft.width = w;
  soft.height = h;
  const softCtx = soft.getContext('2d', { willReadFrequently: true })!;
  const scale = NOISE_HEIGHT / h;
  const noiseOf = (x: number, y: number) => noiseAt(x * scale + seed, y * scale + seed * 3);
  const noise = Float32Array.from({ length: w * h }, (_, p) => noiseOf(p % w, Math.floor(p / w)));

  // Which pixels show light: the share of clouds is meant within them.
  softCtx.scale(w / 100, h / 100);
  softCtx.fill(new Path2D(light));
  softCtx.setTransform(1, 0, 0, 1, 0, 0);
  const filled = softCtx.getImageData(0, 0, w, h).data;
  const inside = Uint8Array.from(noise, (_, p) => (filled[p * 4 + 3]! > 127 ? 1 : 0));
  const cols = columns(clouds, w);
  const covers = fitCover(noise, inside, cols.map((c) => c.cover), clouds.map((c) => (c.x / 100) * w));

  const img = softCtx.createImageData(w, h);
  cols.forEach((c, x) => {
    const cover = covers[x]!;
    if (cover <= 0) return;
    for (let y = 0; y < h; y++) {
      const p = y * w + x;
      const alpha = cloudAlpha(noise[p]!, cover, c.opacity);
      if (alpha <= 0) continue;
      const shade = cloudShade(cloudDepth(noise[p]!, cover), cloudDepth(noiseOf(x, y - CLOUD_LIGHT.reach / scale), cover));
      const o = p * 4;
      for (let k = 0; k < 3; k++) img.data[o + k] = c.lit[k]! + (c.shade[k]! - c.lit[k]!) * shade;
      img.data[o + 3] = 235 * alpha;
    }
  });
  softCtx.putImageData(img, 0, 0);

  ctx.scale(canvas.width / 100, canvas.height / 100);
  ctx.clip(new Path2D(light));
  ctx.drawImage(soft, 0, 0, 100, 100);
}

/** Clouds in front of the light of one day. Their area is the forecast cloud cover of the hour. */
export function ArchClouds({ light, clouds, seed }: { light: string; clouds: ArchCloud[]; seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const paint = () => draw(canvas, light, clouds, seed);
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [light, clouds, seed]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden="true" data-testid="arch-clouds" />;
}
