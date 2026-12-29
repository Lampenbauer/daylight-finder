import { create } from 'zustand';

/** Shared, non-persisted selection used to link the sky, timeline, charts, details and map. */
interface SelectionState {
  /** Selected local date (YYYY-MM-DD) for the hourly views; null = the day named in the headline. */
  dateKey: string | null;
  /** Selected slot end time (Unix s). */
  slotEnd: number | null;
  /** Whether the hours are being played back. */
  playing: boolean;
  /** Whether the visible map is still loading the selected hour; playback waits for it. */
  waiting: boolean;
  setDate: (dateKey: string | null) => void;
  setSlot: (slotEnd: number | null, dateKey?: string) => void;
  setPlaying: (playing: boolean) => void;
  setWaiting: (waiting: boolean) => void;
}

export const useSelection = create<SelectionState>()((set) => ({
  dateKey: null,
  slotEnd: null,
  playing: false,
  waiting: false,
  setDate: (dateKey) => set({ dateKey, slotEnd: null, playing: false }),
  setSlot: (slotEnd, dateKey) => set((s) => ({ slotEnd, dateKey: dateKey ?? s.dateKey })),
  setPlaying: (playing) => set({ playing }),
  setWaiting: (waiting) => set({ waiting }),
}));
