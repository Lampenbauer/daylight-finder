import { useI18n } from '../../i18n';

export function Footer() {
  const i18n = useI18n();
  const link = 'underline decoration-line-strong underline-offset-2 hover:text-ink';
  return (
    <footer className="border-t border-line pb-[calc(2rem+var(--safe-bottom))] pt-6">
      <div className="shell flex flex-col gap-2 text-[0.8125rem] text-ink-2">
        <p className="flex flex-wrap gap-x-6 gap-y-1">
          <span>
            {i18n.t('footer.data')}:{' '}
            <a className={link} href="https://open-meteo.com/" target="_blank" rel="noreferrer">
              Open-Meteo.com
            </a>{' '}
            (
            <a className={link} href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>
            )
          </span>
          <span>
            {i18n.t('footer.map')}: ©{' '}
            <a className={link} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap
            </a>
            ,{' '}
            <a className={link} href="https://openfreemap.org/" target="_blank" rel="noreferrer">
              OpenFreeMap
            </a>
          </span>
          <span>
            {i18n.t('footer.geocoding')}: Open-Meteo / GeoNames,{' '}
            <a className={link} href="https://photon.komoot.io/" target="_blank" rel="noreferrer">
              Photon
            </a>
          </span>
          <a className={link} href="#/methodology">
            {i18n.t('nav.methodology')}
          </a>
          <a className={link} href="#/models">
            {i18n.t('nav.models')}
          </a>
        </p>
        <p className="max-w-[80ch]">{i18n.t('footer.disclaimer')}</p>
      </div>
    </footer>
  );
}
