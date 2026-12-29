import { useEffect, useRef } from 'react';
import { useApp } from '../../app/context';
import { RAIN_ON_SKY, RAIN_SLANT, rainDrops, type RainSpan } from './rainTexture';

function draw(canvas: HTMLCanvasElement, area: string, spans: RainSpan[], seed: number, color: string) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx || !w || !h) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  // The outline is given in percent of the box, the strokes in pixels.
  ctx.scale(canvas.width / 100, canvas.height / 100);
  ctx.clip(new Path2D(`${area}Z`));
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const d of rainDrops(spans, w, h, seed)) {
    if (d.snow) continue;
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(d.x + RAIN_SLANT * d.length, d.y + d.length);
  }
  ctx.stroke();
  for (const d of rainDrops(spans, w, h, seed)) {
    if (!d.snow) continue;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 1.5, 0, 2 * Math.PI);
    ctx.fill();
  }
}

/**
 * Rain and snow of one day, over the whole arch of a clear sky: on dull days the light itself is too
 * flat to show them.
 */
export function ArchRain({ area, spans, seed }: { area: string; spans: RainSpan[]; seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { theme } = useApp();
  useEffect(() => {
    const canvas = ref.current!;
    const paint = () => draw(canvas, area, spans, seed, RAIN_ON_SKY[theme]);
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [area, spans, seed, theme]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden="true" data-testid="arch-rain" />;
}
