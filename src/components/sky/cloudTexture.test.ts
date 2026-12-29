import { describe, expect, it } from 'vitest';
import { cloudAlpha, cloudColor, cloudNoise, fitCover, NOISE_SIZE, noiseAt } from './cloudTexture';
import { contrast } from './skyColors';

const noise = cloudNoise();

describe('cloud pattern', () => {
  it('covers as much area as clouds are forecast', () => {
    const covered = (cover: number) => noise.reduce((sum, n) => sum + cloudAlpha(n / 255, cover), 0) / noise.length;
    expect(covered(0)).toBe(0);
    expect(covered(1)).toBe(1);
    for (const cover of [0.1, 0.25, 0.5, 0.75, 0.9]) expect(Math.abs(covered(cover) - cover)).toBeLessThan(0.07);
  });

  it('is less opaque for thin clouds', () => {
    expect(cloudAlpha(0, 1, 0.35)).toBeCloseTo(0.35);
  });

  it('repeats without a seam', () => {
    let inside = 0;
    let across = 0;
    for (let i = 0; i < NOISE_SIZE; i++) {
      inside += Math.abs(noiseAt(100, i) - noiseAt(101, i)) + Math.abs(noiseAt(i, 100) - noiseAt(i, 101));
      across += Math.abs(noiseAt(NOISE_SIZE - 1, i) - noiseAt(NOISE_SIZE, i)) + Math.abs(noiseAt(i, NOISE_SIZE - 1) - noiseAt(i, NOISE_SIZE));
      expect(noiseAt(i - NOISE_SIZE, 3)).toBe(noiseAt(i, 3));
    }
    expect(across / inside).toBeLessThan(2);
  });

  it('gets brighter with the score, so that clouds never make a dull hour look bright', () => {
    for (const part of ['lit', 'shade'] as const) {
      const light = [0, 25, 50, 75, 100].map((s) => contrast(cloudColor(s, part), '#000000'));
      expect(light).toEqual([...light].sort((a, b) => a - b));
    }
    expect(contrast(cloudColor(20, 'lit'), '#000000')).toBeLessThan(contrast(cloudColor(90, 'shade'), '#000000'));
  });
});

describe('cloud cover of single hours', () => {
  /** Share of clouds drawn in each of eight hours, in a dome of light on a picture of width × height pixels. */
  const drawn = (width: number, height: number, seed: number, cover: (x: number) => number) => {
    const scale = 230 / height;
    const pixels = Array.from({ length: width * height }, (_, p) => [p % width, Math.floor(p / width)] as const);
    const values = pixels.map(([x, y]) => noiseAt(x * scale + seed, y * scale + seed * 3));
    const inside = pixels.map(([x, y]) => Number(1 - (y + 0.5) / height < 0.8 * Math.sin((Math.PI * (x + 0.5)) / width)));
    const wanted = Array.from({ length: width }, (_, x) => cover((x + 0.5) / width));
    const fitted = fitCover(values, inside, wanted, Array.from({ length: 8 }, (_, i) => ((i + 1) * width) / 8));
    return Array.from({ length: 8 }, (_, hour) => {
      const own = pixels.map((_, p) => p).filter((p) => inside[p] && Math.floor((pixels[p]![0] * 8) / width) === hour);
      const mean = (f: (p: number) => number) => own.reduce((sum, p) => sum + f(p), 0) / own.length;
      return { is: mean((p) => cloudAlpha(values[p]!, fitted[p % width]!)), wanted: mean((p) => wanted[p % width]!) };
    });
  };
  /** Phone, narrow and wide columns on larger screens. */
  const SIZES = [[160, 127], [59, 176], [97, 176], [194, 207], [340, 207]] as const;

  it.each(SIZES)('is the forecast one on a picture of %i × %i pixels', (width, height) => {
    let worst = 0;
    for (const seed of [0, 61, 122, 183, 244, 49, 110]) {
      for (const cover of [() => 0.1, () => 0.35, () => 0.6, () => 0.9, (x: number) => 0.7 - 0.5 * x]) {
        for (const h of drawn(width, height, seed, cover)) worst = Math.max(worst, Math.abs(h.is - h.wanted));
      }
    }
    expect(worst).toBeLessThan(0.06);
  });

  it('leaves clear and overcast skies as they are', () => {
    for (const cover of [0, 1]) for (const h of drawn(160, 127, 61, () => cover)) expect(h.is).toBeCloseTo(cover, 6);
  });
});
