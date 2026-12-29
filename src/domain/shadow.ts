/**
 * Building shadows on level ground.
 *
 * - Direction and length follow from the sun's position: a point at height h casts its shadow
 *   h / tan(elevation) away, pointing away from the sun.
 * - The darkness follows from the radiation: ground in the shadow of a building still receives the
 *   diffuse light of the sky, but no direct sunlight. The ratio of shaded to sunlit ground is
 *   therefore diffuse / GHI. Under an overcast sky almost all light is diffuse and the shadow
 *   disappears by itself, without any separate rule for clouds.
 */
import earcut, { flatten } from 'earcut';
import { solarPosition } from './solar';
import type { HourSlot } from './types';

const DEG = Math.PI / 180;
/** Below this elevation shadows get no longer; they would otherwise become infinitely long. */
const MIN_ELEVATION = 1;
/** Shadows with less contrast than this cannot be seen on a map. */
const VISIBLE_SHARE = 0.03;

export interface ShadowState {
  /** Instant for which the sun's position is computed (Unix s). */
  time: number;
  elevation: number;
  /** Direction the shadow points to (deg clockwise from north). */
  direction: number;
  /** Shadow length per metre of building height. */
  lengthPerMetre: number;
  /** Share of direct sunlight in the light on the ground, 0–1; null without radiation data. */
  directShare: number | null;
  status: 'visible' | 'clouds' | 'night' | 'noData';
}

/** The sun moves within the hour: use the current time for the running hour, otherwise its middle. */
export function shadowTime(slot: Pick<HourSlot, 'start' | 'end'>, now: number): number {
  return now >= slot.start && now < slot.end ? now : (slot.start + slot.end) / 2;
}

export function shadowState(
  slot: Pick<HourSlot, 'start' | 'end' | 'consensus'>,
  lat: number,
  lon: number,
  now: number,
): ShadowState {
  const time = shadowTime(slot, now);
  const sun = solarPosition(time, lat, lon);
  const elevation = sun.apparentElevation;
  const base = {
    time,
    elevation,
    direction: (sun.azimuth + 180) % 360,
    lengthPerMetre: 1 / Math.tan(Math.max(MIN_ELEVATION, elevation) * DEG),
  };
  if (elevation <= 0) return { ...base, directShare: 0, status: 'night' };
  const ghi = slot.consensus.ghi?.value;
  const direct = slot.consensus.direct?.value;
  if (ghi === undefined || direct === undefined) return { ...base, directShare: null, status: 'noData' };
  // Direct and global radiation are separate medians, so their ratio can slightly exceed 1.
  const share = ghi > 0 ? Math.max(0, Math.min(1, direct / ghi)) : 0;
  // The solar disc needs a moment to rise; without this, shadows would pop up at full length.
  const directShare = share * Math.min(1, elevation / MIN_ELEVATION);
  return { ...base, directShare, status: directShare >= VISIBLE_SHARE ? 'visible' : 'clouds' };
}

/**
 * Opacity of a black shadow for a given share of direct light. The ratio of light reaching the
 * ground is converted to display brightness (gamma 2.2).
 */
export function shadowOpacity(directShare: number | null): number {
  if (!directShare) return 0;
  return 1 - Math.pow(1 - Math.min(1, directShare), 1 / 2.2);
}

export interface BuildingShape {
  /** Polygons with rings of [east, south] offsets in metres. */
  polygons: Array<Array<Array<[number, number]>>>;
  height: number;
  minHeight: number;
}

/**
 * Triangles (x, y, height) of the building's walls, roof and base. Moving every vertex by
 * `height × shadow vector` gives exactly the area in shadow, so the sun can change without
 * rebuilding the mesh.
 */
export function buildShadowMesh(buildings: BuildingShape[]): Float32Array {
  const out: number[] = [];
  for (const { polygons, height, minHeight } of buildings) {
    if (!(height > minHeight)) continue;
    for (const rings of polygons) {
      const { vertices, holes, dimensions } = flatten(rings);
      const triangles = earcut(vertices, holes, dimensions);
      for (const h of [minHeight, height]) {
        for (const i of triangles) out.push(vertices[i * dimensions]!, vertices[i * dimensions + 1]!, h);
      }
      for (const ring of rings) {
        for (let i = 0; i + 1 < ring.length; i++) {
          const [ax, ay] = ring[i]!;
          const [bx, by] = ring[i + 1]!;
          out.push(ax, ay, minHeight, bx, by, minHeight, bx, by, height);
          out.push(ax, ay, minHeight, bx, by, height, ax, ay, height);
        }
      }
    }
  }
  return new Float32Array(out);
}
