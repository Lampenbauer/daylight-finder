import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { defaultEnabledFamilies, FAMILY_ORDER, type FamilyId } from '../config/models';
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import type { AggregationMethod } from '../domain/types';
import type { WindowPriority } from '../domain/windows';

export type ThemePref = 'system' | 'light' | 'dark';
export type LangPref = 'auto' | 'en' | 'de';
export type MapStylePref = 'auto' | 'positron' | 'liberty' | 'dark';
export type TempUnit = 'c' | 'f';
/** Numbers of days to choose from, up to MAX_DAYS of domain/analysis.ts. */
export const HORIZONS = [4, 7, 10] as const;
export type HorizonDays = (typeof HORIZONS)[number];
export type StartupLocation = 'last' | 'fixed';

export interface Settings {
  language: LangPref;
  theme: ThemePref;
  mapStyle: MapStylePref;
  tempUnit: TempUnit;
  enabledFamilies: FamilyId[];
  aggregation: AggregationMethod;
  singleSource: string;
  customFamilies: FamilyId[];
  horizonDays: HorizonDays;
  windowDuration: 1 | 2 | 3;
  windowPriority: WindowPriority;
  minGhi: number;
  categories: [number, number, number, number];
  linkeTurbidity: number;
  startupLocation: StartupLocation;
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  theme: 'system',
  mapStyle: 'auto',
  tempUnit: 'c',
  enabledFamilies: defaultEnabledFamilies(),
  aggregation: 'auto',
  singleSource: 'icon_d2',
  customFamilies: ['icon', 'ifs', 'gfs', 'wn3'],
  horizonDays: 7,
  windowDuration: 2,
  windowPriority: 'daylight',
  minGhi: 0,
  categories: [...DEFAULT_SCORING.categories],
  linkeTurbidity: DEFAULT_SCORING.clearSky.linkeTurbidity,
  startupLocation: 'last',
};

interface SettingsActions {
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  toggleFamily: (f: FamilyId) => void;
  reset: () => void;
}

/**
 * Settings from a shared link apply to this visit only. For each of them, `own` keeps the user's
 * stored value, which is what gets persisted until the user changes that setting themselves.
 */
let own: Partial<Settings> = {};

/** Number of settings currently overridden by a shared link. */
export const useSharedSettings = create<{ count: number }>()(() => ({ count: 0 }));

function setOwn(next: Partial<Settings>) {
  own = next;
  useSharedSettings.setState({ count: Object.keys(next).length });
}

function releaseOwn(key: keyof Settings) {
  if (!(key in own)) return;
  const { [key]: _released, ...rest } = own;
  setOwn(rest);
}

export const useSettings = create<Settings & SettingsActions>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (key, value) => {
        releaseOwn(key);
        set({ [key]: value } as Partial<Settings>);
      },
      toggleFamily: (f) => {
        releaseOwn('enabledFamilies');
        set((s) => {
          const on = s.enabledFamilies.includes(f);
          const next = on ? s.enabledFamilies.filter((x) => x !== f) : [...s.enabledFamilies, f];
          return { enabledFamilies: FAMILY_ORDER.filter((x) => next.includes(x)) };
        });
      },
      reset: () => {
        setOwn({});
        set({ ...DEFAULT_SETTINGS });
      },
    }),
    {
      name: 'daylight-finder.settings',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => {
        const { set: _s, toggleFamily: _t, reset: _r, ...rest } = s;
        return { ...rest, ...own };
      },
      // Unknown or invalid stored values fall back to defaults instead of breaking the app.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Settings>;
        const out = { ...current, ...p };
        if (!Array.isArray(out.enabledFamilies)) out.enabledFamilies = DEFAULT_SETTINGS.enabledFamilies;
        out.enabledFamilies = out.enabledFamilies.filter((f) => FAMILY_ORDER.includes(f));
        if (!HORIZONS.includes(out.horizonDays)) out.horizonDays = DEFAULT_SETTINGS.horizonDays;
        if (![1, 2, 3].includes(out.windowDuration)) out.windowDuration = 2;
        if (!Array.isArray(out.categories) || out.categories.length !== 4) out.categories = DEFAULT_SETTINGS.categories;
        if (!(out.linkeTurbidity >= 1.5 && out.linkeTurbidity <= 7)) out.linkeTurbidity = DEFAULT_SETTINGS.linkeTurbidity;
        return out;
      },
    },
  ),
);

/** Shows the settings of a shared link without replacing the user's stored ones. */
export function applySharedSettings(shared: Partial<Settings>): void {
  const mine: Settings = { ...useSettings.getState(), ...own };
  const next: Partial<Settings> = {};
  for (const key of Object.keys(shared) as Array<keyof Settings>) {
    if (JSON.stringify(mine[key]) !== JSON.stringify(shared[key])) Object.assign(next, { [key]: mine[key] });
  }
  setOwn(next);
  useSettings.setState(shared);
}

/** Returns to the user's own settings after opening a shared link. */
export function restoreOwnSettings(): void {
  const mine = own;
  setOwn({});
  useSettings.setState(mine);
}

/** Scoring configuration derived from the user's settings. */
export function scoringFromSettings(s: Pick<Settings, 'categories' | 'linkeTurbidity'>): ScoringConfig {
  return {
    ...DEFAULT_SCORING,
    categories: s.categories,
    clearSky: { ...DEFAULT_SCORING.clearSky, linkeTurbidity: s.linkeTurbidity },
  };
}
