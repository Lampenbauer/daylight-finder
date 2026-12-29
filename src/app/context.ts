import { createContext, useContext } from 'react';
import type { ForecastResult } from '../hooks/useForecast';

export interface AppContextValue {
  forecast: ForecastResult;
  theme: 'light' | 'dark';
  openSettings: () => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(AppContext);
  if (!v) throw new Error('AppContext missing');
  return v;
}
