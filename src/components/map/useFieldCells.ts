import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import {
  fetchCellGrid,
  fetchIconCells,
  fetchLatestRun,
  fieldFileUrl,
  ifsFiles,
  mixIfsCells,
  readIfsFile,
  type FieldVariable,
} from '../../api/mapFields';
import { SOURCE_BY_ID } from '../../config/models';
import type { CellGrid } from '../../domain/cellField';
import { bboxOverlap, type BBox } from '../../domain/gridField';
import { ifsSection, ifsSteps } from '../../domain/ifsGrid';

const ICON_DOMAIN = SOURCE_BY_ID.icon_d2!.domain!;
/** ICON-D2 is only used where it covers at least this share of the area; IFS covers all of it. */
const ICON_MIN_SHARE = 0.75;

const RUN_QUERY = { staleTime: 20 * 60 * 1000, retry: 1 };
const FILE_QUERY = { staleTime: Infinity, gcTime: 10 * 60 * 1000, retry: 1 };

export interface FieldCells {
  grid: CellGrid;
  /** In steps, see `stepsPerUnit`. */
  values: Uint8Array;
}

export interface CellsOfHour {
  /** Null while they are on their way and if there are none; the map then falls back to its sample points. */
  cells: FieldCells | null;
  source: 'icon' | 'ifs' | null;
  /** Length of the forecast step (hours): rain is the mean over it. */
  hours: number;
  /** Why there are no cells: hour too far ahead, area too large, or not loaded. */
  reason: 'late' | 'area' | 'failed' | null;
  pending: boolean;
}

/**
 * The cloud or rain field of an hour (`name`, null for none): from ICON-D2 if it covers the hour and
 * the area, otherwise from the coarser IFS. The hours in `ahead` are loaded in advance.
 */
export function useFieldCells(name: FieldVariable | null, time: number | null, bbox: BBox, ahead: number[]): CellsOfHour {
  const client = useQueryClient();
  const wanted = name !== null && time !== null;

  // ── ICON-D2 ───────────────────────────────────────────────────────────────
  const inIcon = bboxOverlap(ICON_DOMAIN, bbox) >= ICON_MIN_SHARE;
  const iconRun = useQuery({
    queryKey: ['fieldRun', 'icon'],
    queryFn: ({ signal }) => fetchLatestRun('icon', signal),
    enabled: wanted && inIcon,
    ...RUN_QUERY,
  });
  const iconUrl = (t: number) => (inIcon && iconRun.data ? fieldFileUrl(t, iconRun.data) : null);
  const url = wanted ? iconUrl(time) : null;
  const iconGrid = useQuery({
    queryKey: ['iconCells'],
    queryFn: ({ signal }) => fetchCellGrid(signal),
    enabled: url !== null,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
  });
  const count = iconGrid.data?.lat.length ?? 0;
  const iconOptions = (file: string | null) => ({
    queryKey: ['iconFields', name, file],
    // Without the abort signal: an hour takes a few seconds, and playback would cancel each one before it is there.
    queryFn: () => fetchIconCells(file!, name!, count),
    ...FILE_QUERY,
  });
  const icon = useQuery({ ...iconOptions(url), enabled: url !== null && count > 0 });
  const iconFailed = iconRun.isError || iconGrid.isError || icon.isError;

  // ── IFS ───────────────────────────────────────────────────────────────────
  const needsIfs = (t: number) => !inIcon || iconFailed || (iconRun.data !== undefined && iconUrl(t) === null);
  const section = useMemo(() => ifsSection(bbox), [bbox]);
  const ifsRun = useQuery({
    queryKey: ['fieldRun', 'ifs'],
    queryFn: ({ signal }) => fetchLatestRun('ifs', signal),
    enabled: wanted && section !== null && [time, ...ahead].some(needsIfs),
    ...RUN_QUERY,
  });
  const stepsAt = (t: number) => (needsIfs(t) && ifsRun.data ? ifsSteps(t, ifsRun.data) : null);
  const steps = wanted ? stepsAt(time) : null;
  const ifsOptions = (t: number | null, run: number | undefined) => ({
    queryKey: ['ifsFields', name, t, run, bbox],
    queryFn: async () => {
      const files = ifsFiles(name!, ifsSteps(t!, ifsRun.data!)!);
      // Several hours share a file, so files are cached on their own.
      const parts = await Promise.all(
        files.map((f) =>
          client.fetchQuery({ queryKey: ['ifsFile', name, f.url, bbox], queryFn: () => readIfsFile(f.url, name!, section!), ...FILE_QUERY }),
        ),
      );
      return mixIfsCells(name!, parts, files.map((f) => f.share));
    },
    ...FILE_QUERY,
    // The files are already retried.
    retry: false,
  });
  const ifs = useQuery({ ...ifsOptions(time, steps?.run), enabled: steps !== null && section !== null });

  // ── Next hours ────────────────────────────────────────────────────────────
  // Have them ready, so that stepping and playback do not wait for them.
  const iconAhead = wanted && count && !iconFailed ? ahead.map(iconUrl).filter((f) => f !== null).join(' ') : '';
  const ifsAhead = wanted && section ? ahead.filter((t) => stepsAt(t) !== null).join(' ') : '';
  const ifsRunTime = ifsRun.data?.run;
  useEffect(() => {
    if (iconAhead) for (const file of iconAhead.split(' ')) void client.prefetchQuery(iconOptions(file));
    // `iconOptions` only depends on the name and the count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, iconAhead, name, count]);
  useEffect(() => {
    if (!ifsAhead) return;
    for (const t of ifsAhead.split(' ').map(Number)) void client.prefetchQuery(ifsOptions(t, ifsSteps(t, ifsRun.data!)?.run));
    // `ifsOptions` only depends on the name, the latest run and the area.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, ifsAhead, name, ifsRunTime, bbox]);

  const iconCells = useMemo(
    () => (url && iconGrid.data && icon.data ? { grid: iconGrid.data, values: icon.data } : null),
    [url, iconGrid.data, icon.data],
  );
  const ifsCells = useMemo(() => (section && ifs.data ? { grid: section.grid, values: ifs.data } : null), [section, ifs.data]);

  const none: CellsOfHour = { cells: null, source: null, hours: 1, reason: null, pending: false };
  if (!wanted) return none;
  if (iconCells) return { ...none, cells: iconCells, source: 'icon' };
  if (!needsIfs(time)) return { ...none, pending: true };
  if (!section) return { ...none, reason: 'area' };
  if (ifsRun.isError || ifs.isError) return { ...none, reason: 'failed' };
  if (!ifsRun.data) return { ...none, pending: true };
  if (!steps) return { ...none, reason: 'late' };
  return ifsCells ? { ...none, cells: ifsCells, source: 'ifs', hours: steps.rain.hours } : { ...none, pending: true };
}
