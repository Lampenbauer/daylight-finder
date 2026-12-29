import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { GeoLocation } from '../domain/types';

export const DEFAULT_LOCATION: GeoLocation = {
  name: 'Berlin',
  lat: 52.52,
  lon: 13.41,
  timezone: 'Europe/Berlin',
  countryCode: 'DE',
};

interface LocationState {
  current: GeoLocation;
  /** Location fixed as the start-up location (settings: "always use"). */
  home: GeoLocation | null;
  favourites: GeoLocation[];
  recent: GeoLocation[];
  select: (loc: GeoLocation) => void;
  toggleFavourite: (loc: GeoLocation) => void;
  setHome: (loc: GeoLocation | null) => void;
  /** Shows the place of a shared link for this visit, without storing it as last used. */
  showShared: (loc: GeoLocation) => void;
  /** Called on start-up when a fixed home location is configured. */
  goHome: () => void;
}

export function sameLocation(a: GeoLocation, b: GeoLocation): boolean {
  return Math.abs(a.lat - b.lat) < 0.005 && Math.abs(a.lon - b.lon) < 0.005;
}

function clean(loc: GeoLocation): GeoLocation {
  return {
    ...loc,
    lat: Math.round(loc.lat * 1e4) / 1e4,
    lon: Math.round(loc.lon * 1e4) / 1e4,
  };
}

/** The user's own last location while a shared one is shown; this is what gets persisted. */
let ownCurrent: GeoLocation | null = null;

export const useLocation = create<LocationState>()(
  persist(
    (set, get) => ({
      current: DEFAULT_LOCATION,
      home: null,
      favourites: [],
      recent: [],
      select: (loc) => {
        const l = clean(loc);
        ownCurrent = null;
        set((s) => ({
          current: l,
          recent: [l, ...s.recent.filter((r) => !sameLocation(r, l))].slice(0, 6),
        }));
      },
      toggleFavourite: (loc) =>
        set((s) => {
          const exists = s.favourites.some((f) => sameLocation(f, loc));
          return {
            favourites: exists ? s.favourites.filter((f) => !sameLocation(f, loc)) : [...s.favourites, clean(loc)].slice(0, 20),
          };
        }),
      setHome: (loc) => set({ home: loc ? clean(loc) : null }),
      showShared: (loc) => {
        const { current } = get();
        const l = clean(loc);
        // Links carry three decimals; keep the exact position when it is the same place.
        if (l.name === current.name && Math.abs(l.lat - current.lat) < 0.001 && Math.abs(l.lon - current.lon) < 0.001) return;
        ownCurrent ??= current;
        set({ current: l });
      },
      goHome: () => {
        const h = get().home;
        if (!h) return;
        ownCurrent = null;
        set({ current: h });
      },
    }),
    {
      name: 'daylight-finder.location',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        current: ownCurrent ?? s.current,
        home: s.home,
        favourites: s.favourites,
        recent: s.recent,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<LocationState>;
        const valid = (l: unknown): l is GeoLocation =>
          !!l &&
          typeof (l as GeoLocation).lat === 'number' &&
          typeof (l as GeoLocation).lon === 'number' &&
          Math.abs((l as GeoLocation).lat) <= 90 &&
          Math.abs((l as GeoLocation).lon) <= 180;
        return {
          ...current,
          current: valid(p.current) ? p.current : current.current,
          home: valid(p.home) ? p.home : null,
          favourites: Array.isArray(p.favourites) ? p.favourites.filter(valid) : [],
          recent: Array.isArray(p.recent) ? p.recent.filter(valid) : [],
        };
      },
    },
  ),
);
