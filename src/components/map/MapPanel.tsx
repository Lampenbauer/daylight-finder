import 'maplibre-gl/dist/maplibre-gl.css';
import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronDown, LoaderCircle, RefreshCw } from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { stepsPerUnit, type FieldVariable } from '../../api/mapFields';
import { reverseGeocode } from '../../api/geocoding';
import { AGREEMENT_SOURCES, fetchAgreementGrid, fetchGrid, GRID_SOURCES, GRID_VARS, gridCost } from '../../api/grid';
import { ApiError, rateLimitStore } from '../../api/http';
import { useApp } from '../../app/context';
import { SOURCE_BY_ID } from '../../config/models';
import { SCORE_CATEGORIES } from '../../config/scoring';
import { drawCells } from '../../domain/cellField';
import { gridCloudiness } from '../../domain/clouds';
import {
  bboxOverlap,
  GRID_LAYERS,
  gridBBox,
  interpolateField,
  layerValues,
  type BBox,
} from '../../domain/gridField';
import { ifsFits } from '../../domain/ifsGrid';
import { shadowState } from '../../domain/shadow';
import { useMediaQuery } from '../../hooks/useEnvironment';
import { useI18n, type MessageId } from '../../i18n';
import { useLocation } from '../../state/location';
import { useSelection } from '../../state/selection';
import { scoringFromSettings, useSettings } from '../../state/settings';
import { DEFAULT_VIEW, DEFAULT_ZOOM, useView, type GridModel, type LayerChoice, type MapCamera } from '../../state/view';
import { CHART_TOKENS } from '../charts/theme';
import { fmtCompass, fmtPct } from '../ui/format';
import { BuildingShadowLayer, SHADOW_LAYER_ID, SHADOW_MIN_ZOOM, shadowBeforeId } from './buildingShadows';
import { legibleLabels } from './labels';
import { layerScale, paintField, RAIN_STOPS, type LayerScale } from './overlayStyle';
import { useFieldCells, type FieldCells } from './useFieldCells';

// MapLibre derives its worker URL from its own module URL, which bundlers rewrite. The worker
// bundle is self-contained, so it is emitted as an asset and passed explicitly.
maplibregl.setWorkerUrl(workerUrl);

const STYLE_URL: Record<'positron' | 'liberty' | 'dark', string> = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
const SOURCE_ID = 'daylight-overlay';
/** Zoom level at which single buildings and their shadows are easy to see. */
const BUILDING_ZOOM = 15.8;
/** The clouds are those of the selected location, so shadows are not shown far away from it (km). */
const SHADOW_RADIUS = 30;
const RASTER_W = 240;
const RASTER_H = 160;
/** Finer raster for the cloud and rain fields, relative to the one above. */
const FIELD_DETAIL = 2;
/** Layers that show cloud or rain fields, and the variable they need. Rain comes on top of the brightness. */
const FIELDS: Partial<Record<LayerChoice, FieldVariable>> = {
  brightness: 'cloud_cover',
  cloud: 'cloud_cover',
  cloudLow: 'cloud_cover_low',
  cloudMid: 'cloud_cover_mid',
  cloudHigh: 'cloud_cover_high',
  precip: 'precipitation',
};
/** Hours of clouds and rain loaded in advance during playback; an hour takes a few seconds and is shown for one. */
const HOURS_AHEAD = 5;

/** The overlay loads unasked, so a short-lived (per-minute) rate limit is retried once after it has passed. */
const RETRY_RATE_LIMIT = {
  retry: (count: number, err: unknown) => err instanceof ApiError && err.kind === 'rate-limit' && count < 1,
  retryDelay: 65_000,
};


export function useMapStyle(): 'positron' | 'liberty' | 'dark' {
  const pref = useSettings((s) => s.mapStyle);
  const { theme } = useApp();
  if (pref === 'auto') return theme === 'dark' ? 'dark' : 'positron';
  return pref;
}

function supportsWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

function markerElement(): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText =
    'width:20px;height:20px;border-radius:50%;background:var(--ink);border:4px solid var(--panel);box-shadow:0 1px 6px rgba(0,0,0,.45)';
  return el;
}

function viewBBox(m: maplibregl.Map): BBox {
  const b = m.getBounds();
  return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
}

/** The map position for the link, or null while the map is still in its default position. */
function readCamera(m: maplibregl.Map, loc: { lat: number; lon: number }): MapCamera | null {
  const c = m.getCenter();
  const zoom = m.getZoom();
  const centred = Math.abs(c.lat - loc.lat) < 0.01 && Math.abs(c.lng - loc.lon) < 0.01;
  return centred && Math.abs(zoom - DEFAULT_ZOOM) < 0.01 ? null : { lat: c.lat, lon: c.wrap().lng, zoom };
}

function corners(b: BBox): [[number, number], [number, number], [number, number], [number, number]] {
  return [
    [b[0], b[3]],
    [b[2], b[3]],
    [b[2], b[1]],
    [b[0], b[1]],
  ];
}

/** Adds (or refreshes) the overlay image source and raster layer below the first label layer. */
function applyOverlay(m: maplibregl.Map, url: string | null, bbox: BBox | null, opacity: number) {
  if (!m.isStyleLoaded()) return;
  applyOverlayNow(m, url, bbox, opacity);
}

function applyOverlayNow(m: maplibregl.Map, url: string | null, bbox: BBox | null, opacity: number) {
  const src = m.getSource(SOURCE_ID) as maplibregl.ImageSource | undefined;
  if (!url || !bbox) {
    if (m.getLayer(SOURCE_ID)) m.removeLayer(SOURCE_ID);
    if (src) m.removeSource(SOURCE_ID);
    return;
  }
  if (src) {
    src.updateImage({ url, coordinates: corners(bbox) });
  } else {
    m.addSource(SOURCE_ID, { type: 'image', url, coordinates: corners(bbox) });
    const firstSymbol = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    // Shadows stay above the overlay, which would otherwise wash them out.
    const before = m.getLayer(SHADOW_LAYER_ID) && shadowBeforeId(m) === firstSymbol ? SHADOW_LAYER_ID : firstSymbol;
    m.addLayer(
      {
        id: SOURCE_ID,
        type: 'raster',
        source: SOURCE_ID,
        paint: { 'raster-opacity': opacity, 'raster-resampling': 'linear', 'raster-fade-duration': 0 },
      },
      before,
    );
  }
  m.setPaintProperty(SOURCE_ID, 'raster-opacity', opacity);
}

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return new maplibregl.LngLat(lon1, lat1).distanceTo(new maplibregl.LngLat(lon2, lat2)) / 1000;
}

export default function MapPanel({ compact = false, slotEnd }: { compact?: boolean; slotEnd: number | null }) {
  const i18n = useI18n();
  const { forecast, theme } = useApp();
  const loc = useLocation((s) => s.current);
  const select = useLocation((s) => s.select);
  const setPlaying = useSelection((s) => s.setPlaying);
  const playing = useSelection((s) => s.playing);
  const setWaiting = useSelection((s) => s.setWaiting);
  const settings = useSettings();
  const style = useMapStyle();
  const rate = useStore(rateLimitStore);
  const section = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const overlay = useRef<{ url: string | null; bbox: BBox | null; layer?: LayerChoice }>({ url: null, bbox: null });
  const [failed] = useState(() => !supportsWebGL());
  const layer = useView((s) => s.mapLayer);
  const model = useView((s) => s.mapModel);
  const opacity = useView((s) => s.mapOpacity);
  const area = useView((s) => s.mapArea);
  const linkRevision = useView((s) => s.linkRevision);
  const setShared = useView((s) => s.setView);
  const opacityRef = useRef(opacity);
  const appliedStyle = useRef(style);
  const [view, setView] = useState<BBox | null>(null);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [shadows] = useState(() => new BuildingShadowLayer());
  const langRef = useRef(i18n.lang);
  const a = forecast.analysis;
  const tz = a?.timezone ?? 'UTC';
  const days = settings.horizonDays;

  useEffect(() => {
    langRef.current = i18n.lang;
  }, [i18n.lang]);
  useEffect(() => {
    opacityRef.current = opacity;
  }, [opacity]);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)!.isIntersecting), { rootMargin: '200px 0px' });
    observer.observe(section.current!);
    return () => observer.disconnect();
  }, []);

  // Create the map once.
  useEffect(() => {
    if (!container.current || failed) return;
    let m: maplibregl.Map;
    const start = useView.getState().mapCamera;
    try {
      m = new maplibregl.Map({
        container: container.current,
        style: STYLE_URL[style],
        transformStyle: (_previous, next) => (appliedStyle.current === 'dark' ? legibleLabels(next) : next),
        center: start ? [start.lon, start.lat] : [loc.lon, loc.lat],
        zoom: start?.zoom ?? DEFAULT_ZOOM,
        attributionControl: {
          compact: true,
          customAttribution: '<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>, <a href="https://www.dwd.de/" target="_blank" rel="noopener">DWD</a>, <a href="https://www.ecmwf.int/" target="_blank" rel="noopener">ECMWF</a>',
        },
        // The map spans the page, so plain scrolling has to move the page and not the map.
        cooperativeGestures: true,
        locale: {
          'CooperativeGesturesHandler.WindowsHelpText': i18n.t('map.gesture.win'),
          'CooperativeGesturesHandler.MacHelpText': i18n.t('map.gesture.mac'),
          'CooperativeGesturesHandler.MobileHelpText': i18n.t('map.gesture.touch'),
        },
        dragRotate: false,
        pitchWithRotate: false,
      });
    } catch (err) {
      console.warn('Map could not be created', err);
      return;
    }
    m.touchZoomRotate.disableRotation();
    // Some OpenFreeMap styles reference sprite icons they do not ship; draw those as nothing.
    m.setMissingStyleImageResolver((id) => {
      if (!m.hasImage(id)) m.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('click', async (e: maplibregl.MapMouseEvent) => {
      const { lat, lng } = e.lngLat;
      const lon = ((((lng + 180) % 360) + 360) % 360) - 180;
      select({ name: `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`, detail: i18n.t('location.mapPick'), lat, lon });
      try {
        const named = await reverseGeocode(lat, lon, langRef.current);
        if (named) select({ ...named, lat, lon });
      } catch {
        // Keep the coordinate name.
      }
    });
    const onMove = () => {
      setView(viewBBox(m));
      setZoom(m.getZoom());
    };
    m.on('load', onMove);
    m.on('moveend', () => {
      onMove();
      setShared({ mapCamera: readCamera(m, useLocation.getState().current) });
    });
    // A style switch removes custom sources: restore the overlay afterwards.
    m.on('style.load', () => applyOverlayNow(m, overlay.current.url, overlay.current.bbox, opacityRef.current));
    // Once all tiles of a view are there: read its buildings (skipped while the view is unchanged).
    m.on('idle', () => {
      if (!m.getLayer(SHADOW_LAYER_ID)) m.addLayer(shadows, shadowBeforeId(m));
      shadows.update();
    });
    map.current = m;
    marker.current = new maplibregl.Marker({ element: markerElement() }).setLngLat([loc.lon, loc.lat]).addTo(m);
    return () => {
      m.remove();
      map.current = null;
      marker.current = null;
    };
    // The map instance lives for the lifetime of the component; later changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const appliedLink = useRef(linkRevision);
  useEffect(() => {
    if (!map.current || appliedStyle.current === style) return;
    appliedStyle.current = style;
    // Without a diff, which would drop the overlay and not report the new style as loaded.
    map.current.setStyle(STYLE_URL[style], { diff: false });
  }, [style]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    marker.current?.setLngLat([loc.lon, loc.lat]);
    // A shared link can bring its own map position.
    const camera = useView.getState().mapCamera;
    if (appliedLink.current !== linkRevision || camera) {
      appliedLink.current = linkRevision;
      const target = camera ?? { lat: loc.lat, lon: loc.lon, zoom: DEFAULT_ZOOM };
      m.jumpTo({ center: [target.lon, target.lat], zoom: target.zoom });
      return;
    }
    const c = m.getCenter();
    if (Math.abs(c.lat - loc.lat) > 0.01 || Math.abs(c.lng - loc.lon) > 0.01) {
      m.easeTo({ center: [loc.lon, loc.lat], duration: 600 });
    } else {
      // Choosing a place drops the shared map position; without a move it has to be noted again.
      const kept = readCamera(m, loc);
      if (kept) setShared({ mapCamera: kept });
    }
  }, [loc, linkRevision, setShared]);

  // ── Overlay data ──────────────────────────────────────────────────────────
  const isAgreement = layer === 'agreement';
  // The overlay loads by itself for the area around the selected location (the initial map view).
  // After panning or zooming, the user reloads it for the new view; that choice is dropped again
  // when the location changes.
  const phone = useMediaQuery('(max-width: 640px)');
  const autoBBox = useMemo(() => {
    // Half the width and height of the initial map view in degrees, plus a margin: gridBBox shrinks and snaps it.
    const pxPerDegree = (512 * 2 ** DEFAULT_ZOOM) / 360;
    const width = compact ? (phone ? 640 : 1024) : Math.max(1440, Math.min(2560, window.innerWidth));
    const dLon = (1.27 * width) / 2 / pxPerDegree;
    const dLat = ((1.27 * (compact ? 400 : 600)) / 2 / pxPerDegree) * Math.cos((loc.lat * Math.PI) / 180);
    return gridBBox([loc.lon - dLon, loc.lat - dLat, loc.lon + dLon, loc.lat + dLat]);
  }, [loc.lat, loc.lon, compact, phone]);
  const requested: BBox = area ?? autoBBox;
  const cost = isAgreement ? gridCost(1, AGREEMENT_SOURCES.length) : gridCost(GRID_VARS.length);
  const quotaLow = rate.blockedUntil !== null || (rate.remaining !== null && rate.remaining < cost * 2);
  const grid = useQuery({
    // The number changes with GRID_VARS, so that stored grids without a new variable are not used.
    queryKey: ['grid', 2, model, requested, days, tz],
    queryFn: ({ signal }) => fetchGrid(requested, model, days, tz, signal),
    enabled: layer !== 'none' && !isAgreement && Boolean(a) && !quotaLow,
    staleTime: 60 * 60 * 1000,
    gcTime: 24 * 3600 * 1000,
    ...RETRY_RATE_LIMIT,
  });
  const agree = useQuery({
    queryKey: ['grid', 'agreement', requested, days, tz],
    queryFn: ({ signal }) => fetchAgreementGrid(requested, days, tz, signal),
    enabled: isAgreement && Boolean(a) && !quotaLow,
    staleTime: 60 * 60 * 1000,
    gcTime: 24 * 3600 * 1000,
    ...RETRY_RATE_LIMIT,
  });
  const active = isAgreement ? agree : grid;

  const scoring = useMemo(
    () => scoringFromSettings({ categories: settings.categories, linkeTurbidity: settings.linkeTurbidity }),
    [settings.categories, settings.linkeTurbidity],
  );

  const ghiMax = useMemo(() => {
    const all = grid.data?.values.ghi?.flat().filter((v): v is number => v !== null) ?? [];
    return Math.max(100, Math.ceil((all.length ? Math.max(...all) : 100) / 50) * 50);
  }, [grid.data]);

  const scale = useMemo(
    () => (layer === 'none' ? null : layerScale(layer, CHART_TOKENS[theme], settings.categories, ghiMax)),
    [layer, theme, settings.categories, ghiMax],
  );

  const values = useMemo(() => {
    if (layer === 'none' || slotEnd === null) return null;
    return layerValues(layer, slotEnd, grid.data ?? null, agree.data ?? null, scoring);
  }, [layer, slotEnd, grid.data, agree.data, scoring]);
  // Clouds and rain of ICON-D2 where it covers the hour and the area, otherwise of IFS. Without
  // either, the brightness gets an even veil without rain, and the other layers show the
  // interpolated values. The fields are not needed for a dark brightness map, and only loaded while
  // the map is in view. Whoever chooses another model for a cloud or rain layer gets the values of
  // that model.
  const fieldLayer = layer !== 'brightness' && FIELDS[layer] !== undefined;
  const hasFields = FIELDS[layer] !== undefined && (!fieldLayer || model === DEFAULT_VIEW.mapModel) && Boolean(values?.some((v) => v !== null));
  const ahead = useMemo(
    () =>
      (a?.slots ?? [])
        .filter((s) => slotEnd !== null && s.end > slotEnd && s.sun.upFraction > 0)
        .slice(0, playing ? HOURS_AHEAD : 1)
        .map((s) => s.end),
    [a, slotEnd, playing],
  );
  const fields = useFieldCells(hasFields && near ? FIELDS[layer]! : null, slotEnd, requested, ahead);
  const rainFields = useFieldCells(hasFields && near && layer === 'brightness' ? 'precipitation' : null, slotEnd, requested, ahead);
  const pending = fields.pending || rainFields.pending;
  const fieldCells = fields.cells;
  const rainCells = rainFields.cells;
  useEffect(() => {
    setWaiting(pending);
    return () => setWaiting(false);
  }, [pending, setWaiting]);
  const veil = useMemo(
    () => (layer === 'brightness' && slotEnd !== null && grid.data ? gridCloudiness(slotEnd, grid.data) : null),
    [layer, slotEnd, grid.data],
  );

  // Paint the overlay for the selected hour.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const data = isAgreement ? agree.data : grid.data;
    if (!values || !scale || !data) {
      overlay.current = { url: null, bbox: null };
      applyOverlay(m, null, null, opacityRef.current);
      return;
    }
    // The fields take a moment: keep the previous hour until then instead of flashing the veil.
    if (pending && overlay.current.url && overlay.current.layer === layer && overlay.current.bbox === data.bbox) return;
    canvas.current ??= document.createElement('canvas');
    const detail = fieldCells || rainCells ? FIELD_DETAIL : 1;
    const [w, h] = [RASTER_W * detail, RASTER_H * detail];
    const raster = (v: (number | null)[]) => interpolateField(v, data.nx, data.ny, data.bbox, w, h);
    const draw = (cells: FieldCells | null, name: FieldVariable, unit = 1) => {
      const steps = stepsPerUnit(name) * unit;
      return cells && drawCells(cells.grid, cells.values, data.bbox, w, h).map((v) => (v === null ? null : v / steps));
    };
    const field = raster(values);
    const fine = fieldLayer ? draw(fieldCells, FIELDS[layer]!) : null;
    const url =
      layer === 'brightness'
        ? paintField(canvas.current, field, w, h, scale, veil && raster(veil), draw(fieldCells, 'cloud_cover', 100), draw(rainCells, 'precipitation'))
        : paintField(canvas.current, fine ? field.map((v, p) => fine[p] ?? v) : field, w, h, scale);
    overlay.current = { url, bbox: data.bbox, layer };
    if (m.isStyleLoaded()) {
      applyOverlay(m, url, data.bbox, opacityRef.current);
      return;
    }
    // The overlay can arrive while the basemap is still loading: draw whatever is current once the
    // map has settled.
    const whenIdle = () => applyOverlay(m, overlay.current.url, overlay.current.bbox, opacityRef.current);
    m.once('idle', whenIdle);
    return () => {
      m.off('idle', whenIdle);
    };
  }, [layer, fieldLayer, values, veil, fieldCells, rainCells, pending, scale, grid.data, agree.data, isAgreement]);

  useEffect(() => {
    const m = map.current;
    if (m?.getLayer(SOURCE_ID)) m.setPaintProperty(SOURCE_ID, 'raster-opacity', opacity);
  }, [opacity]);

  const load = () => {
    const m = map.current;
    if (!m) return;
    setShared({ mapArea: gridBBox(viewBBox(m)) });
  };

  // After zooming in from an area that was too large for cloud fields, the smaller one can be loaded.
  const outdated = view !== null && (bboxOverlap(requested, gridBBox(view)) < 0.6 || (fields.reason === 'area' && ifsFits(gridBBox(view))));
  const loadedData = isAgreement ? agree.data : grid.data;
  const slot = a?.slots.find((s) => s.end === slotEnd);
  // ── Building shadows ──────────────────────────────────────────────────────
  const buildingsShown = zoom >= SHADOW_MIN_ZOOM;
  const centre = view ? { lat: (view[1] + view[3]) / 2, lon: (view[0] + view[2]) / 2 } : loc;
  const farAway = distanceKm(centre.lat, centre.lon, loc.lat, loc.lon) > SHADOW_RADIUS;
  const shadow = slot && buildingsShown && !farAway ? shadowState(slot, centre.lat, centre.lon, forecast.now) : null;
  const darkMap = style === 'dark';
  useEffect(() => {
    shadows.setState(shadow, darkMap);
  }, [shadows, shadow, darkMap]);
  const toggleBuildings = () => {
    const target = { center: [loc.lon, loc.lat] as [number, number], zoom: buildingsShown ? DEFAULT_ZOOM : BUILDING_ZOOM };
    map.current?.flyTo({ ...target, duration: 1500 });
  };
  const shadowText = () => {
    if (farAway) return i18n.t('shadow.far');
    if (!shadow) return i18n.t('shadow.noData');
    const time = i18n.clock(shadow.time, tz);
    if (shadow.status === 'visible') {
      return i18n.t('shadow.visible', {
        time,
        direction: fmtCompass(i18n, shadow.direction),
        length: i18n.num(shadow.lengthPerMetre * 10, 0),
        share: fmtPct(i18n, shadow.directShare! * 100),
      });
    }
    return i18n.t(`shadow.${shadow.status}`, { time });
  };

  const fieldNote = layer === 'precip' ? 'rain' : layer === 'brightness' ? 'brightness' : 'clouds';
  const fieldText = () => {
    if (!near || pending) return i18n.t('map.fields.loading');
    const text = i18n.t(`map.${fieldNote}.${fields.source ?? fields.reason ?? 'failed'}`);
    return fields.source === 'ifs' && fields.hours > 1 && fieldNote !== 'clouds' ? `${text} ${i18n.t('map.rain.mean', { n: fields.hours })}` : text;
  };
  const noTime = loadedData && slotEnd !== null && !loadedData.time.includes(slotEnd);
  const points = loadedData ? loadedData.nx * loadedData.ny : 50;

  return (
    // Isolated, so that nothing of the map covers the hour bar: the scroll hint of MapLibre has a very high z-index.
    <section ref={section} className="isolate" aria-labelledby="map-title" data-testid="map">
      {/* The hour bar right above says what the map shows. */}
      <h2 id="map-title" className="sr-only">
        {i18n.t('map.title')}
      </h2>
      <p className="sr-only">{i18n.t('map.lead')}</p>

      <div className="relative flex flex-col lg:block">
        {failed ? (
          <div className="flex h-[260px] items-center justify-center bg-panel-2 px-6 text-center text-ink-2">{i18n.t('map.noWebgl')}</div>
        ) : (
          <div className="relative order-2">
            {/* Clipped rather than hidden, which would keep the scroll hint from sticking to the visible part. */}
            <div ref={container} className="h-[340px] !overflow-clip sm:h-[400px] lg:h-[600px]" />
            {(active.isFetching || pending) && (
              <div className="popover absolute bottom-3 left-3 flex items-center gap-2 px-3 py-2 text-[0.8125rem] lg:bottom-auto lg:left-1/2 lg:top-5 lg:-translate-x-1/2">
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                {active.isFetching ? i18n.t('map.loading', { n: points }) : i18n.t('map.fields.loading')}
              </div>
            )}
          </div>
        )}

        <div className="contents lg:pointer-events-none lg:absolute lg:inset-0 lg:block">
          <div className="contents lg:mx-auto lg:block lg:h-full lg:max-w-[1440px] lg:px-10 lg:py-6">
            <div className="contents text-[0.8125rem] lg:pointer-events-auto lg:flex lg:max-h-full lg:w-[312px] lg:flex-col lg:gap-3.5 lg:overflow-y-auto lg:rounded-xl lg:bg-panel lg:p-4 lg:shadow-float">
              <div className="order-1 px-4 py-3 sm:px-6 lg:p-0">
                <label className="flex items-center gap-3">
                  <span className="shrink-0 text-ink-2">{i18n.t('map.layer')}</span>
                  <select
                    className="field font-medium"
                    value={layer}
                    onChange={(e) => {
                      setShared({ mapLayer: e.target.value as LayerChoice });
                      setPlaying(false);
                    }}
                    data-testid="map-layer"
                  >
                    <option value="none">{i18n.t('map.layer.none')}</option>
                    {GRID_LAYERS.map((l) => (
                      <option key={l} value={l}>
                        {i18n.t(`map.layer.${l}` as MessageId)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="order-3 flex flex-col gap-3.5 px-4 pt-3 sm:px-6 lg:p-0">
                {layer !== 'none' && loadedData && scale && <MapLegend scale={scale} fields={fieldCells !== null} rain={rainCells !== null} />}
                {hasFields && (
                  // Always as high as four lines, so that nothing moves while the next hour loads.
                  <p className="min-h-[5.5em] text-xs leading-snug text-ink-2" data-testid="map-clouds">
                    {fieldText()}
                  </p>
                )}
                {layer !== 'none' && quotaLow && !loadedData && <p className="text-warn">{i18n.t('map.quotaLow')}</p>}
                {layer !== 'none' && Boolean(active.error) && (
                  <p className="text-warn">
                    {i18n.t('map.error', { reason: active.error instanceof Error ? active.error.message : String(active.error) })}
                  </p>
                )}
                {layer !== 'none' && noTime && <p>{i18n.t('map.noTime')}</p>}
                {layer !== 'none' && outdated && (
                  <div className="flex flex-col items-start gap-2">
                    <p>{i18n.t('map.outdated')}</p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={load}
                      disabled={quotaLow || !a}
                      title={i18n.t('map.cost', { cost })}
                      data-testid="map-load"
                    >
                      <RefreshCw size={15} aria-hidden="true" />
                      {i18n.t('map.load')}
                    </button>
                  </div>
                )}

                {!failed && (
                  <div>
                    <button type="button" className="btn" onClick={toggleBuildings} data-testid="map-buildings">
                      <Building2 size={16} aria-hidden="true" />
                      {i18n.t(buildingsShown ? 'shadow.hide' : 'shadow.show')}
                    </button>
                    {buildingsShown && (
                      <p className="mt-2 leading-snug" title={i18n.t('shadow.note')} data-testid="shadow-status">
                        {shadowText()}
                      </p>
                    )}
                  </div>
                )}

                {layer !== 'none' && (
                  <details className="group">
                    <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1 text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
                      {i18n.t('map.more')}
                      <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden="true" />
                    </summary>
                    <div className="flex flex-col gap-3 pt-2">
                      {!isAgreement && (
                        <label className="flex items-center gap-3">
                          <span className="shrink-0 text-ink-2">{i18n.t('map.model')}</span>
                          <select className="field" value={model} onChange={(e) => setShared({ mapModel: e.target.value as GridModel })}>
                            {GRID_SOURCES.map((id) => (
                              <option key={id} value={id}>
                                {fieldLayer && id === DEFAULT_VIEW.mapModel ? i18n.t('map.model.fields') : SOURCE_BY_ID[id]!.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="flex items-center gap-3">
                        <span className="shrink-0 text-ink-2">{i18n.t('map.opacity')}</span>
                        <input
                          type="range"
                          min={0.2}
                          max={1}
                          step={0.05}
                          value={opacity}
                          onChange={(e) => setShared({ mapOpacity: Number(e.target.value) })}
                          className="min-w-0 flex-1 accent-[var(--accent)]"
                        />
                      </label>
                      {loadedData && !(fieldLayer && fieldCells) && (
                        <p className="text-xs leading-snug text-ink-2">
                          {isAgreement && `${i18n.t('map.agreementNote', { models: agree.data?.models.join(', ') ?? '' })} `}
                          {i18n.t('map.sampled', { n: points, model: (isAgreement ? agree.data?.models.join(' / ') : grid.data?.model) ?? '' })}
                        </p>
                      )}
                    </div>
                  </details>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function MapLegend({ scale, fields, rain }: { scale: LayerScale; fields: boolean; rain: boolean }) {
  const i18n = useI18n();
  const amount = (mm: number) => i18n.num(mm, mm < 1 ? 1 : 0);
  if (scale.kind === 'rain') {
    return (
      <div data-testid="map-legend-rain">
        <div className="grid grid-cols-6 gap-[2px]">
          {RAIN_STOPS.map((mm, k) => (
            <span key={mm} className="tnum text-xs">
              <span className="mb-1 block h-3 rounded-[3px]" style={{ background: `linear-gradient(${scale.legend[k]}, ${scale.legend[k]}), var(--panel-2)` }} aria-hidden="true" />
              {amount(mm)}
            </span>
          ))}
        </div>
        <p className="mt-1 text-xs text-ink-2">{i18n.t('map.legend.rainUnit')}</p>
      </div>
    );
  }
  if (scale.kind === 'categories') {
    return (
      <div className="grid gap-1" aria-label={i18n.t('map.layer.score')}>
        {SCORE_CATEGORIES.map((c, k) => (
          <span key={c} className="inline-flex items-center gap-2">
            <span className="h-3 w-5 rounded-[3px]" style={{ background: scale.legend[k] }} aria-hidden="true" />
            {i18n.t(`cat.${c}` as MessageId)}
          </span>
        ))}
      </div>
    );
  }
  const brightness = scale.kind === 'brightness';
  const cloudColors = fields ? scale.fieldLegend : scale.cloudLegend;
  const rows = [
    {
      colors: scale.legend,
      from: brightness ? i18n.t('map.legend.dim') : i18n.num(scale.min, scale.digits),
      to: brightness ? i18n.t('map.legend.bright') : `${i18n.num(scale.max, scale.digits)} ${scale.unit}`,
    },
    ...(cloudColors ? [{ colors: cloudColors, from: i18n.t('map.legend.sunny'), to: i18n.t('map.legend.cloudy') }] : []),
    ...(rain && scale.rainLegend
      ? [{ colors: scale.rainLegend, from: `${i18n.t('timeline.rain')} ${amount(RAIN_STOPS[0])}`, to: `${amount(RAIN_STOPS.at(-1)!)} mm/h` }]
      : []),
  ];
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-1.5" data-testid={brightness ? 'map-legend-brightness' : undefined}>
      {rows.map((r) => (
        <Fragment key={r.from}>
          <span className="tnum">{r.from}</span>
          <span
            className="h-3 rounded-[3px]"
            style={{ background: `linear-gradient(90deg, ${r.colors.join(', ')}), var(--panel-2)` }}
            aria-hidden="true"
          />
          <span className="tnum">{r.to}</span>
        </Fragment>
      ))}
    </div>
  );
}
