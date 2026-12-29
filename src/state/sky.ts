import { create } from 'zustand';
import type { SkyColors } from '../components/sky/skyColors';

/** Sky of the selected hour, shared by the header and the headline area. Null off the forecast page. */
export const useSky = create<{ colors: SkyColors | null }>()(() => ({ colors: null }));
