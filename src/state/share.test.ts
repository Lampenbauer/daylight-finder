import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCATION } from './location';
import { decodeShare, encodeShare, type SharedState } from './share';
import { DEFAULT_SETTINGS } from './settings';
import { DEFAULT_VIEW } from './view';

const { startupLocation: _s, language: _l, theme: _t, ...settings } = DEFAULT_SETTINGS;
const base: SharedState = { location: DEFAULT_LOCATION, dateKey: null, slotEnd: null, settings, view: DEFAULT_VIEW };

describe('shareable URL', () => {
  it('stays short when everything is at its default', () => {
    expect(encodeShare(base)).toBe('loc=52.52,13.41');
    expect(decodeShare('loc=52.52,13.41')).toEqual(base);
  });

  it('round-trips a fully customised state', () => {
    const full: SharedState = {
      location: { name: 'Köln (Altstadt) & Dom', detail: '50667 Köln, NRW', lat: 50.938, lon: 6.957 },
      dateKey: '2026-12-25',
      slotEnd: Date.parse('2026-12-25T12:00:00Z') / 1000,
      settings: {
        mapStyle: 'liberty',
        tempUnit: 'f',
        enabledFamilies: ['icon', 'gfs'],
        aggregation: 'custom',
        singleSource: 'ifs',
        customFamilies: ['icon'],
        horizonDays: 10,
        windowDuration: 3,
        windowPriority: 'direct',
        minGhi: 50,
        categories: [10, 30, 50, 70],
        linkeTurbidity: 3.5,
      },
      view: {
        daySort: 'score',
        compareVar: 'cloud',
        hiddenFamilies: ['wn3'],
        tables: ['timeline', 'chart-models'],
        mapLayer: 'cloudLow',
        mapModel: 'gfs',
        mapOpacity: 0.5,
        mapCamera: { lat: 51.5, lon: 7.25, zoom: 8.25 },
        mapArea: [5.5, 50, 8.5, 52],
      },
    };
    const url = encodeShare(full);
    expect(decodeShare(url)).toEqual(full);
    expect(url).toContain('at=2026-12-25T11:00Z');
    expect(url).not.toMatch(/[ ()]/);
  });

  it('keeps an empty model selection', () => {
    const none = { ...base, settings: { ...settings, enabledFamilies: [] } };
    expect(decodeShare(encodeShare(none))).toEqual(none);
  });

  it('leaves out language and theme', () => {
    const mine = { ...DEFAULT_SETTINGS, language: 'de' as const, theme: 'dark' as const };
    expect(encodeShare({ ...base, settings: mine })).toBe('loc=52.52,13.41');
  });

  it('returns null without parameters', () => {
    expect(decodeShare('')).toBeNull();
  });

  it('replaces invalid values with defaults', () => {
    const bad =
      'loc=999,12&day=tomorrow&at=x&days=99&models=foo&single=constructor&bounds=80,60,40,20&turbidity=99&minghi=-5' +
      '&layer=evil&map=1,2&area=9,50,5,52&opacity=7&hide=foo&table=foo';
    expect(decodeShare(bad)).toEqual({ ...base, location: null });
  });
});
