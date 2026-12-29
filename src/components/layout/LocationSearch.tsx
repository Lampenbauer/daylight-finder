import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronDown, LoaderCircle, LocateFixed, MapPin, Search, Star, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { reverseGeocode, searchLocations } from '../../api/geocoding';
import type { GeoLocation } from '../../domain/types';
import { useI18n } from '../../i18n';
import { sameLocation, useLocation } from '../../state/location';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

function LocationRow({
  loc,
  active,
  id,
  onPick,
  trailing,
}: {
  loc: GeoLocation;
  active?: boolean;
  id?: string;
  onPick: () => void;
  trailing?: React.ReactNode;
}) {
  return (
    <li id={id} role="option" aria-selected={active} className="flex items-center">
      <button
        type="button"
        onClick={onPick}
        className={clsx(
          'flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 py-1.5 text-left',
          active ? 'bg-panel-2' : 'hover:bg-panel-2',
        )}
      >
        <MapPin size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block truncate font-medium">{loc.name}</span>
          {loc.detail && <span className="block truncate text-xs text-ink-2">{loc.detail}</span>}
        </span>
      </button>
      {trailing}
    </li>
  );
}

export function LocationSearch() {
  const i18n = useI18n();
  const { current, favourites, recent, select, toggleFavourite } = useLocation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [coordError, setCoordError] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const debounced = useDebounced(q.trim(), 300);

  const results = useQuery({
    queryKey: ['geocode', debounced, i18n.lang],
    queryFn: ({ signal }) => searchLocations(debounced, i18n.lang, signal, { lat: current.lat, lon: current.lon }),
    enabled: open && debounced.length >= 2,
    staleTime: 24 * 3600 * 1000,
    retry: false,
  });
  const items = debounced.length >= 2 ? (results.data ?? []) : [];
  const isFav = favourites.some((f) => sameLocation(f, current));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    window.setTimeout(() => input.current?.focus(), 0);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const pick = (loc: GeoLocation) => {
    select(loc);
    setOpen(false);
    setQ('');
  };

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setGeoError(i18n.t('locate.unavailable'));
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        let loc: GeoLocation = { name: i18n.t('locate.myLocation'), lat: latitude, lon: longitude };
        try {
          const named = await reverseGeocode(latitude, longitude, i18n.lang);
          if (named) loc = { ...named, lat: latitude, lon: longitude };
        } catch {
          // Keep the generic name.
        }
        setLocating(false);
        pick(loc);
      },
      (err) => {
        setLocating(false);
        setGeoError(err.code === err.PERMISSION_DENIED ? i18n.t('locate.denied') : i18n.t('locate.unavailable'));
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 },
    );
  };

  const submitCoords = (e: FormEvent) => {
    e.preventDefault();
    const la = Number(lat.replace(',', '.'));
    const lo = Number(lon.replace(',', '.'));
    if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180 || lat === '' || lon === '') {
      setCoordError(true);
      return;
    }
    setCoordError(false);
    pick({ name: `${la.toFixed(3)}°, ${lo.toFixed(3)}°`, detail: i18n.t('search.coordinates'), lat: la, lon: lo });
    void reverseGeocode(la, lo, i18n.lang)
      .then((named) => named && select({ ...named, lat: la, lon: lo }))
      .catch(() => undefined);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = items[active];
      if (it) pick(it);
    }
  };

  return (
    <div ref={root} className="relative min-w-0 flex-1 lg:flex-none">
      <div className="flex min-w-0 items-center">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="dialog"
          className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg px-3 text-left shadow-[inset_0_0_0_1.5px_currentColor] hover:bg-current/8 lg:max-w-[400px]"
          data-testid="location-button"
        >
          <Search size={18} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-medium">{current.name}</span>
          <span className="sr-only">{i18n.t('search.label')}</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon shrink-0"
          onClick={() => toggleFavourite(current)}
          aria-pressed={isFav}
          aria-label={isFav ? i18n.t('fav.remove') : i18n.t('fav.add')}
          title={isFav ? i18n.t('fav.remove') : i18n.t('fav.add')}
        >
          <Star size={20} className={clsx(isFav && 'fill-current')} />
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label={i18n.t('search.label')}
          className="popover fixed inset-x-2 top-[calc(64px+var(--safe-top))] z-50 max-h-[calc(100dvh-80px-var(--safe-top))] overflow-y-auto p-2 sm:absolute sm:inset-x-auto sm:left-0 sm:top-[calc(100%+8px)] sm:w-[420px]"
          onKeyDown={onKeyDown}
        >
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              ref={input}
              type="search"
              inputMode="search"
              autoComplete="off"
              enterKeyHint="search"
              className="field !min-h-11 !pl-9 !pr-9"
              placeholder={i18n.t('search.placeholder')}
              aria-label={i18n.t('search.label')}
              role="combobox"
              aria-expanded={items.length > 0}
              aria-controls={listId}
              aria-activedescendant={items.length ? `${listId}-${active}` : undefined}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
            />
            {q && (
              <button
                type="button"
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-ink-3 hover:text-ink"
                onClick={() => setQ('')}
                aria-label={i18n.t('search.clear')}
              >
                <X size={16} />
              </button>
            )}
          </div>

          {debounced.length >= 2 && (
            <div className="mt-1.5">
              {results.isFetching && !items.length ? (
                <p className="flex items-center gap-2 px-2.5 py-2 text-sm text-ink-2">
                  <LoaderCircle size={15} className="animate-spin" /> {i18n.t('search.searching')}
                </p>
              ) : results.isError ? (
                <p className="px-2.5 py-2 text-sm text-ink-2">{i18n.t('search.error')}</p>
              ) : items.length === 0 && !results.isFetching ? (
                <p className="px-2.5 py-2 text-sm text-ink-2">{i18n.t('search.noResults')}</p>
              ) : (
                <ul id={listId} role="listbox" aria-label={i18n.t('search.label')}>
                  {items.map((l, k) => (
                    <LocationRow key={`${l.lat},${l.lon},${k}`} id={`${listId}-${k}`} loc={l} active={k === active} onPick={() => pick(l)} />
                  ))}
                </ul>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={locate}
            disabled={locating}
            className="mt-1.5 flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 text-left font-medium hover:bg-panel-2"
          >
            {locating ? <LoaderCircle size={16} className="animate-spin" /> : <LocateFixed size={16} />}
            {locating ? i18n.t('locate.busy') : i18n.t('locate.button')}
          </button>
          {geoError && <p className="px-2.5 pb-1 text-xs text-warn">{geoError}</p>}

          <div className="mt-2 border-t border-line pt-2">
            <p className="px-2.5 pb-1 text-[0.8125rem] text-ink-2">{i18n.t('fav.title')}</p>
            {favourites.length === 0 ? (
              <p className="px-2.5 pb-1 text-[0.8125rem] text-ink-3">{i18n.t('fav.empty')}</p>
            ) : (
              <ul role="listbox" aria-label={i18n.t('fav.title')}>
                {favourites.map((f) => (
                  <LocationRow
                    key={`${f.lat},${f.lon}`}
                    loc={f}
                    active={sameLocation(f, current)}
                    onPick={() => pick(f)}
                    trailing={
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon shrink-0"
                        onClick={() => toggleFavourite(f)}
                        aria-label={`${i18n.t('fav.remove')}: ${f.name}`}
                      >
                        <X size={15} className="text-ink-3" />
                      </button>
                    }
                  />
                ))}
              </ul>
            )}
          </div>

          {recent.filter((r) => !favourites.some((f) => sameLocation(f, r))).length > 0 && (
            <div className="mt-2 border-t border-line pt-2">
              <p className="px-2.5 pb-1 text-[0.8125rem] text-ink-2">{i18n.t('search.recent')}</p>
              <ul role="listbox" aria-label={i18n.t('search.recent')}>
                {recent
                  .filter((r) => !favourites.some((f) => sameLocation(f, r)))
                  .slice(0, 4)
                  .map((r) => (
                    <LocationRow key={`${r.lat},${r.lon}`} loc={r} active={sameLocation(r, current)} onPick={() => pick(r)} />
                  ))}
              </ul>
            </div>
          )}

          <details className="group mt-2 border-t border-line pt-2">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-lg px-2.5 font-medium hover:bg-panel-2 [&::-webkit-details-marker]:hidden">
              {i18n.t('search.coordinates')}
              <ChevronDown size={15} className="text-ink-3 transition-transform group-open:rotate-180" />
            </summary>
            <form onSubmit={submitCoords} className="grid grid-cols-2 gap-2 px-2.5 pb-2 pt-1.5">
              <label className="text-xs text-ink-2">
                {i18n.t('search.lat')}
                <input
                  className="field mt-1"
                  inputMode="decimal"
                  placeholder="52.52"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                />
              </label>
              <label className="text-xs text-ink-2">
                {i18n.t('search.lon')}
                <input
                  className="field mt-1"
                  inputMode="decimal"
                  placeholder="13.41"
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                />
              </label>
              {coordError && <p className="col-span-2 text-xs text-warn">{i18n.t('search.invalidCoords')}</p>}
              <button type="submit" className="btn btn-primary col-span-2">
                {i18n.t('search.useCoordinates')}
              </button>
            </form>
          </details>
        </div>
      )}
    </div>
  );
}
