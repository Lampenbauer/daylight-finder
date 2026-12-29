import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { registerServiceWorker } from './pwa';
import { useLocation } from './state/location';
import { useSettings } from './state/settings';
import { startUrlSync } from './state/urlSync';
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      networkMode: 'offlineFirst',
    },
  },
});

/** Forecasts are persisted in IndexedDB so the last result is available offline and on reload. */
const persister = createAsyncStoragePersister({
  storage: {
    getItem: async (key) => (await get<string>(key)) ?? null,
    setItem: (key, value) => set(key, value),
    removeItem: (key) => del(key),
  },
  key: 'daylight-finder.query-cache',
  throttleTime: 2000,
});

// A fixed start-up location (settings) replaces the last-used one before the first render.
if (useSettings.getState().startupLocation === 'fixed') useLocation.getState().goHome();
// A shared link takes precedence over both.
startUrlSync();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: 48 * 3600 * 1000,
        buster: 'v1',
        dehydrateOptions: {
          shouldDehydrateQuery: (q) =>
            (q.queryKey[0] === 'forecast' || q.queryKey[0] === 'meta' || q.queryKey[0] === 'grid') &&
            q.state.status === 'success',
        },
      }}
    >
      <App />
    </PersistQueryClientProvider>
  </StrictMode>,
);

registerServiceWorker();
