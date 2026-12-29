/**
 * The native grid and the forecast steps of the ECMWF model IFS (about 9 km, worldwide), for the
 * cloud and rain fields of the map where ICON-D2 has none. Pure functions.
 */
import { runFor, type CellGrid } from './cellField';
import type { BBox } from './gridField';

/** Octahedral reduced Gaussian grid O1280: rows from north to south, each starting at 0° east. */
const HALF = 1280;
const ROWS = 2 * HALF;
const pointsInRow = (row: number) => 4 * (Math.min(row, ROWS - 1 - row) + 1) + 16;
const ROW_START = new Uint32Array(ROWS + 1);
for (let row = 0; row < ROWS; row++) ROW_START[row + 1] = ROW_START[row]! + pointsInRow(row);
export const IFS_CELLS = ROW_START[ROWS]!;

/** Gaussian latitudes are evenly spaced, to within a fraction of a kilometre. */
const ROW_STEP = 180 / (ROWS + 0.5);
const rowLat = (row: number) => 90 - (row + 0.75) * ROW_STEP;
const rowAt = (lat: number) => (90 - lat) / ROW_STEP - 0.75;

/** Reach of a cell when drawn (km), as large relative to the spacing as for ICON-D2. */
const REACH = 5.8;
/** Cells this far outside the area (degrees of latitude) still reach into it. */
const MARGIN = 0.2;
/** Taller areas would need too much data. */
const MAX_SPAN = 30;

/** The cells of a map area. */
export interface IfsSection {
  /** Range of cells to read from a file: all rows of the area, right around the globe. */
  start: number;
  end: number;
  /** Positions of the cells of the area within this range. */
  pick: Uint32Array;
  grid: CellGrid;
}

export const ifsFits = ([, s, , n]: BBox): boolean => n - s <= MAX_SPAN;

/** The cells in and just around an area, or null if it is too large. */
export function ifsSection(bbox: BBox): IfsSection | null {
  if (!ifsFits(bbox)) return null;
  const [w, s, e, n] = bbox;
  const first = Math.max(0, Math.ceil(rowAt(n + MARGIN)));
  const last = Math.min(ROWS - 1, Math.floor(rowAt(s - MARGIN)));
  const start = ROW_START[first]!;
  const pick: number[] = [];
  const lat: number[] = [];
  const lon: number[] = [];
  for (let row = first; row <= last; row++) {
    const count = pointsInRow(row);
    const step = 360 / count;
    const y = rowLat(row);
    const margin = MARGIN / Math.cos((y * Math.PI) / 180);
    // Longitudes go on past 0° and 180°, so that they match the area.
    for (let k = Math.ceil((w - margin) / step), to = Math.floor((e + margin) / step); k <= to; k++) {
      pick.push(ROW_START[row]! - start + (((k % count) + count) % count));
      lat.push(y);
      lon.push(k * step);
    }
  }
  return {
    start,
    end: ROW_START[last + 1]!,
    pick: Uint32Array.from(pick),
    grid: { lat: Float32Array.from(lat), lon: Float32Array.from(lon), reach: REACH },
  };
}

const HOUR = 3600;
/** The runs of 00 and 12 UTC reach 15 days ahead, those in between only 6. */
const LONG_RUN_EVERY = 12 * HOUR;
const LONG_RUN_REACH = 360 * HOUR;

/** Where to take an hour from. */
export interface IfsSteps {
  run: number;
  /** Times with a share each; clouds in between are blended. */
  clouds: Array<{ time: number; share: number }>;
  /** Precipitation is the sum of the `hours` before `time`. */
  rain: { time: number; hours: number };
}

/** The files for an hour (Unix s), or null beyond the end of the forecast. */
export function ifsSteps(time: number, latest: { run: number; lastTime: number }): IfsSteps | null {
  let run = runFor(time, latest, 6 * HOUR);
  if (run === null) {
    run = Math.floor(latest.run / LONG_RUN_EVERY) * LONG_RUN_EVERY;
    if (run === latest.run || time > run + LONG_RUN_REACH) return null;
  }
  const lead = (time - run) / HOUR;
  const hours = lead <= 90 ? 1 : lead <= 144 ? 3 : 6;
  const next = Math.ceil(lead / hours) * hours;
  const share = 1 - (next - lead) / hours;
  const at = (h: number) => run + h * HOUR;
  return {
    run,
    clouds: share === 1 ? [{ time: at(next), share }] : [{ time: at(next - hours), share: 1 - share }, { time: at(next), share }],
    rain: { time: at(next), hours },
  };
}
