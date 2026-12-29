import { create } from 'zustand';
import type { GRID_SOURCES } from '../api/grid';
import type { FamilyId } from '../config/models';
import type { BBox, GridLayer } from '../domain/gridField';

export const DAY_SORTS = ['date', 'score', 'irradiation', 'sunshine', 'confidence'] as const;
export type DaySort = (typeof DAY_SORTS)[number];

export const COMPARE_VARS = ['ghi', 'score', 'csi', 'cloud', 'cloudLow', 'sunshine', 'visibility', 'precip', 'windSpeed', 'windGusts'] as const;
export type CompareVar = (typeof COMPARE_VARS)[number];

/** Panels that can switch between a graphic and a table. */
export const TABLE_PANELS = ['timeline', 'chart-radiation', 'chart-rain', 'chart-models'] as const;
export type TablePanel = (typeof TABLE_PANELS)[number];

export type LayerChoice = 'none' | GridLayer;
export type GridModel = (typeof GRID_SOURCES)[number];

export interface MapCamera {
  lat: number;
  lon: number;
  zoom: number;
}

/** What is currently shown on the forecast page. Not persisted, but part of the shareable URL. */
export interface ViewState {
  daySort: DaySort;
  compareVar: CompareVar;
  hiddenFamilies: FamilyId[];
  tables: TablePanel[];
  mapLayer: LayerChoice;
  mapModel: GridModel;
  mapOpacity: number;
  /** Map position when it differs from the default (centred on the location). */
  mapCamera: MapCamera | null;
  /** Area for which the overlay was reloaded; null = the area around the location. */
  mapArea: BBox | null;
}

export const DEFAULT_ZOOM = 7.2;

export const DEFAULT_VIEW: ViewState = {
  daySort: 'date',
  compareVar: 'ghi',
  hiddenFamilies: [],
  tables: [],
  mapLayer: 'brightness',
  mapModel: 'ifs',
  mapOpacity: 0.75,
  mapCamera: null,
  mapArea: null,
};

interface ViewActions {
  /** Incremented when a link is applied, so that the map moves to the shared position. */
  linkRevision: number;
  setView: (patch: Partial<ViewState>) => void;
  setTable: (panel: TablePanel, on: boolean) => void;
}

export const useView = create<ViewState & ViewActions>()((set) => ({
  ...DEFAULT_VIEW,
  linkRevision: 0,
  setView: (patch) => set(patch),
  setTable: (panel, on) =>
    set((s) => ({ tables: TABLE_PANELS.filter((p) => (p === panel ? on : s.tables.includes(p))) })),
}));
