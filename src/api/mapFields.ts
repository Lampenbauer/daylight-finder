/**
 * Cloud cover and precipitation for the map, on the native grids of two models: ICON-D2 of the DWD
 * (about 2 km, Central Europe, 48 hours) and IFS of the ECMWF (about 9 km, worldwide, 15 days).
 *
 * Open-Meteo publishes every model run as one file per hour in a public bucket. Only the parts with
 * the wanted quantity are read (about 0.2–0.4 MB an hour); these requests do not count towards the API
 * quota. The positions of the ICON-D2 cells are a static file of this app (scripts/icon-d2-grid.py),
 * those of IFS are computed (domain/ifsGrid.ts).
 */
import { z } from 'zod';
import { decodeCellGrid, NO_VALUE, runFor, type CellGrid } from '../domain/cellField';
import { IFS_CELLS, type IfsSection, type IfsSteps } from '../domain/ifsGrid';

const BUCKET = 'https://openmeteo.s3.amazonaws.com/data_spatial';
const FOLDER = { icon: 'dwd_icon_d2_native', ifs: 'ecmwf_ifs' };
export type FieldModel = keyof typeof FOLDER;

const latestSchema = z.object({ reference_time: z.string(), valid_times: z.array(z.string()).min(1) });

export interface LatestRun {
  /** Unix seconds. */
  run: number;
  lastTime: number;
}

const seconds = (iso: string) => {
  const t = Date.parse(iso) / 1000;
  if (!Number.isFinite(t)) throw new Error(`Unexpected time: ${iso}`);
  return t;
};

export async function fetchLatestRun(model: FieldModel, signal?: AbortSignal): Promise<LatestRun> {
  const res = await fetch(`${BUCKET}/${FOLDER[model]}/latest.json`, { signal, cache: 'no-cache' });
  if (!res.ok) throw new Error(`${FOLDER[model]}: HTTP ${res.status}`);
  const d = latestSchema.parse(await res.json());
  return { run: seconds(d.reference_time), lastTime: seconds(d.valid_times.at(-1)!) };
}

function fileUrl(model: FieldModel, run: number, time: number): string {
  const iso = (t: number) => new Date(t * 1000).toISOString();
  const r = iso(run);
  const v = iso(time);
  return `${BUCKET}/${FOLDER[model]}/${r.slice(0, 10).replaceAll('-', '/')}/${r.slice(11, 13)}00Z/${v.slice(0, 13)}${v.slice(14, 16)}.om`;
}

/** Address of the ICON-D2 file for one hour (Unix s), or null if no run covers it. */
export function fieldFileUrl(time: number, latest: LatestRun): string | null {
  const run = runFor(time, latest);
  return run === null ? null : fileUrl('icon', run, time);
}

/** The IFS files of one hour, and the factor for the values of each. */
export function ifsFiles(name: FieldVariable, steps: IfsSteps): Array<{ url: string; share: number }> {
  const parts = name === 'precipitation' ? [{ time: steps.rain.time, share: 1 / steps.rain.hours }] : steps.clouds;
  return parts.map((p) => ({ url: fileUrl('ifs', steps.run, p.time), share: p.share }));
}

export async function fetchCellGrid(signal?: AbortSignal): Promise<CellGrid> {
  const res = await fetch(`${import.meta.env.BASE_URL}icon-d2-grid.bin`, { signal });
  if (!res.ok || !res.body) throw new Error(`ICON-D2 grid: HTTP ${res.status}`);
  const inflated = new Response(res.body.pipeThrough(new DecompressionStream('deflate-raw')));
  return decodeCellGrid(new Uint8Array(await inflated.arrayBuffer()));
}

export type FieldVariable = 'cloud_cover' | 'cloud_cover_low' | 'cloud_cover_mid' | 'cloud_cover_high' | 'precipitation';

/** Largest value that is not NO_VALUE. */
const MAX_VALUE = NO_VALUE - 1;

/** Steps per unit: clouds in whole percent, precipitation in 0.05 mm (up to 12.7 mm, above the end of the colour scale). */
export const stepsPerUnit = (name: FieldVariable) => (name === 'precipitation' ? 20 : 1);

/** Values of the cells as small integers, in steps of the variable. */
export function encodeCells(values: ArrayLike<number>, name: FieldVariable): Uint8Array {
  const steps = stepsPerUnit(name);
  const max = name === 'precipitation' ? MAX_VALUE : 100;
  return Uint8Array.from(values, (v) => (Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v * steps))) : NO_VALUE));
}

/** One quantity for a range of cells: cloud cover in total or of one layer (%), or precipitation (mm) since the previous step. */
async function readCells(url: string, name: FieldVariable, cells: number, start = 0, end = cells): Promise<Float32Array> {
  // The reader and its WebAssembly are only needed here.
  const { LruBlockCache, OmDataType, OmHttpBackend } = await import('@openmeteo/file-reader');
  const root = await new OmHttpBackend({ url }).asCachedReader(new LruBlockCache(32 * 1024, 64));
  try {
    const variable = await root.getChildByName(name);
    if (!variable) throw new Error(`No ${name} in ${url}`);
    try {
      const dims = variable.getDimensions();
      if (dims.at(-1) !== cells) throw new Error(`${url}: ${dims.at(-1)} instead of ${cells} cells`);
      const ranges = dims.map((_, i) => (i === dims.length - 1 ? { start, end } : { start: 0, end: 1 }));
      return await variable.read({ type: OmDataType.FloatArray, ranges });
    } finally {
      variable.dispose();
    }
  } finally {
    root.dispose();
  }
}

export async function fetchIconCells(url: string, name: FieldVariable, cells: number): Promise<Uint8Array> {
  return encodeCells(await readCells(url, name, cells), name);
}

/** The values of an IFS file for the cells of an area. */
export async function readIfsFile(url: string, name: FieldVariable, section: IfsSection): Promise<Float32Array> {
  const band = await readCells(url, name, IFS_CELLS, section.start, section.end);
  return Float32Array.from(section.pick, (i) => band[i]!);
}

/** Adds up the files of an hour, each with its share. */
export function mixIfsCells(name: FieldVariable, parts: Float32Array[], shares: number[]): Uint8Array {
  return encodeCells(parts[0]!.map((_, i) => parts.reduce((sum, p, k) => sum + p[i]! * shares[k]!, 0)), name);
}
