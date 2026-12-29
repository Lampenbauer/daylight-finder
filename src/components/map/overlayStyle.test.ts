import { describe, expect, it } from 'vitest';
import { CHART_TOKENS } from '../charts/theme';
import { brightnessColor, cloudedColor, layerScale, RAIN_STOPS, rainColor } from './overlayStyle';

describe('brightness of the map', () => {
  const yellow = (score: number, clouds: number, mode: 'light' | 'dark' = 'light') => {
    const [r, g, b] = brightnessColor(score, mode, clouds);
    return (r + g) / 2 - b;
  };

  it('gets paler with more clouds, but keeps some yellow', () => {
    for (const mode of ['light', 'dark'] as const) {
      const steps = [0, 0.25, 0.5, 0.75, 1].map((c) => yellow(90, c, mode));
      expect(steps).toEqual([...steps].sort((a, b) => b - a));
      expect(steps.at(-1)).toBeGreaterThan(10);
      expect(steps[0]! / steps[3]!).toBeGreaterThan(2);
    }
  });

  it('is as strong with clouds as without, and gloomy places stay the same', () => {
    expect(brightnessColor(90, 'light', 1)[3]).toBe(brightnessColor(90, 'light')[3]);
    expect(brightnessColor(20, 'light', 1)).toEqual(brightnessColor(20, 'light'));
  });
});

describe('cloud fields on the map', () => {
  const modes = ['light', 'dark'] as const;
  const light = ([r, g, b]: readonly number[]) => r! + g! + b!;

  it('leave a clear sky as it is', () => {
    for (const mode of modes) for (const score of [10, 60, 95]) expect(cloudedColor(score, mode, 0)).toEqual(brightnessColor(score, mode));
  });

  it('cover the yellow completely, and are darker where it is gloomier', () => {
    for (const mode of modes) {
      const [r, g, b, a] = cloudedColor(95, mode, 1);
      expect((r + g) / 2 - b).toBeLessThan(15);
      expect(a).toBeLessThan(255);
      expect(light(cloudedColor(20, mode, 1))).toBeLessThan(light(cloudedColor(90, mode, 1)));
    }
  });

  it('replace the veil only where they are known', () => {
    const { color } = layerScale('brightness', CHART_TOKENS.light, [20, 40, 60, 80], 500);
    expect(color(90, 0.5, null)).toEqual(brightnessColor(90, 'light', 0.5));
    expect(color(90, 0.5, 0)).toEqual(brightnessColor(90, 'light'));
    expect(color(90, 0.5, 0.8)).toEqual(cloudedColor(90, 'light', 0.8));
  });
});

describe('rain on the map', () => {
  const modes = ['light', 'dark'] as const;

  it('is transparent when dry', () => {
    for (const mode of modes) for (const mm of [0, 0.03]) expect(rainColor(mm, mode)[3]).toBe(0);
  });

  it('moves away from the basemap with every step: darker in the light theme, lighter in the dark one', () => {
    for (const mode of modes) {
      const steps = [...RAIN_STOPS, 40].map((mm) => rainColor(mm, mode));
      const sums = steps.map(([r, g, b]) => (mode === 'light' ? -1 : 1) * (r + g + b));
      expect(sums).toEqual([...sums].sort((a, b) => a - b));
      expect(new Set(sums).size).toBe(RAIN_STOPS.length);
      for (const [r, , b] of steps) expect(b).toBeGreaterThan(r);
    }
  });

  it('lies in front of light and clouds, and a dry hour changes nothing', () => {
    const { color } = layerScale('brightness', CHART_TOKENS.light, [20, 40, 60, 80], 500);
    expect(color(90, 0, 0.8, 0)).toEqual(color(90, 0, 0.8));
    for (const cover of [0, 0.8]) {
      const [r, , b] = color(90, 0, cover, 0.5);
      expect(b - r).toBeGreaterThan(60);
    }
  });
});
