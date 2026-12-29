import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { Analysis } from '../../domain/analysis';
import { useSelection } from '../../state/selection';

const PLAY_MS = 900;
/** Playback waits this many steps at most for the map, so that a slow connection does not stop it. */
const MAX_WAIT = 5;

/** Steps through the daylight hours of all shown days, by hand or in playback. */
export function useHourStepper(analysis: Analysis | null, slotEnd: number | null) {
  const setSlot = useSelection((s) => s.setSlot);
  const setPlaying = useSelection((s) => s.setPlaying);
  const playing = useSelection((s) => s.playing);

  const hours = useMemo(() => {
    if (!analysis) return [];
    const shown = new Set(analysis.days.map((d) => d.dateKey));
    return analysis.slots.filter((s) => s.sun.upFraction > 0 && shown.has(s.dateKey));
  }, [analysis]);

  const move = useCallback(
    (dir: 1 | -1) => {
      if (!hours.length) return;
      const idx = hours.findIndex((s) => s.end === slotEnd);
      let next = idx + dir;
      // From a night hour, continue with the nearest daylight hour in that direction.
      if (idx < 0) {
        const after = hours.findIndex((s) => slotEnd === null || s.end > slotEnd);
        next = dir === 1 ? after : after < 0 ? hours.length - 1 : after - 1;
      }
      const slot = hours[(next + hours.length) % hours.length]!;
      setSlot(slot.end, slot.dateKey);
    },
    [hours, slotEnd, setSlot],
  );

  const latest = useRef(move);
  useEffect(() => {
    latest.current = move;
  }, [move]);
  useEffect(() => {
    if (!playing) return;
    let waited = 0;
    const id = window.setInterval(() => {
      if (useSelection.getState().waiting && waited < MAX_WAIT) {
        waited++;
        return;
      }
      waited = 0;
      latest.current(1);
    }, PLAY_MS);
    return () => window.clearInterval(id);
  }, [playing]);
  useEffect(() => () => setPlaying(false), [setPlaying]);

  const step = useCallback(
    (dir: 1 | -1) => {
      setPlaying(false);
      move(dir);
    },
    [move, setPlaying],
  );
  const toggle = useCallback(() => setPlaying(!useSelection.getState().playing), [setPlaying]);
  return { step, playing, toggle };
}
