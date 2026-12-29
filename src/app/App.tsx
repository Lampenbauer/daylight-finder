import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ForecastPage } from '../components/forecast/ForecastPage';
import { Footer } from '../components/layout/Footer';
import { Header } from '../components/layout/Header';
import { SharedNotice } from '../components/layout/SharedNotice';
import { MethodologyPage } from '../components/pages/MethodologyPage';
import { ModelsPage } from '../components/pages/ModelsPage';
import { SettingsSheet } from '../components/settings/SettingsSheet';
import { useHashRoute, useResolvedTheme, useThemeColor } from '../hooks/useEnvironment';
import { useForecast } from '../hooks/useForecast';
import { createI18n, detectLanguage, I18nContext } from '../i18n';
import { useLocation } from '../state/location';
import { useSettings } from '../state/settings';
import { useSky } from '../state/sky';
import { AppContext } from './context';

export function App() {
  const langPref = useSettings((s) => s.language);
  const lang = langPref === 'auto' ? detectLanguage() : langPref;
  const i18n = useMemo(() => createI18n(lang), [lang]);
  const theme = useResolvedTheme();
  const route = useHashRoute();
  const skyTop = useSky((s) => s.colors?.top);
  useThemeColor(skyTop ?? (theme === 'dark' ? '#0e182b' : '#f4f7fa'));
  const forecast = useForecast();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const locKey = useLocation((s) => `${s.current.lat},${s.current.lon}`);

  // Before the first paint: the space reserved for the headline depends on the language.
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const name = useLocation.getState().current.name;
    document.title = `${name}: ${i18n.t('app.tagline')} | ${i18n.t('app.title')}`;
  }, [locKey, i18n]);

  const ctx = useMemo(
    () => ({ forecast, theme, openSettings: () => setSettingsOpen(true) }),
    [forecast, theme],
  );

  return (
    <I18nContext.Provider value={i18n}>
      <AppContext.Provider value={ctx}>
        <div className="flex min-h-dvh flex-col pl-[var(--safe-left)] pr-[var(--safe-right)]">
          <Header route={route} onOpenSettings={() => setSettingsOpen(true)} />
          <main id="main" tabIndex={-1} className="flex-1 outline-none">
            <SharedNotice onSky={route === ''} />
            {route === 'models' ? <ModelsPage /> : route === 'methodology' ? <MethodologyPage /> : <ForecastPage />}
          </main>
          <Footer />
        </div>
        <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      </AppContext.Provider>
    </I18nContext.Provider>
  );
}
