import clsx from 'clsx';
import { Settings2 } from 'lucide-react';
import { useI18n, type MessageId } from '../../i18n';
import { useSky } from '../../state/sky';
import { skyStyle } from '../sky/SkyStage';
import { LocationSearch } from './LocationSearch';
import { ShareButton } from './ShareButton';

/** A low sun on the horizon with its arch above. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="none">
      <path d="M3.5 23C5.5 12 10 6 16 6s10.5 6 12.5 17" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeDasharray=".1 4.3" />
      <path d="M8.5 23a7.5 7.5 0 0 1 15 0Z" fill="var(--s5)" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M2.5 23h27" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/** On the forecast page the header is a part of the sky and changes with the selected hour. */
export function Header({ route, onOpenSettings }: { route: string; onOpenSettings: () => void }) {
  const i18n = useI18n();
  const sky = useSky((s) => s.colors);
  const onSky = route === '';
  const nav: Array<{ href: string; key: MessageId; active: boolean }> = [
    { href: '#/', key: 'nav.forecast', active: route === '' },
    { href: '#/methodology', key: 'nav.methodology', active: route === 'methodology' },
  ];
  const links = nav.map((n) => (
    <a
      key={n.href}
      href={n.href}
      aria-current={n.active ? 'page' : undefined}
      className={clsx(
        'flex min-h-10 items-center px-2.5 text-[0.9375rem] decoration-[1.5px] underline-offset-[6px] hover:underline',
        n.active && 'font-medium underline',
      )}
    >
      {i18n.t(n.key)}
    </a>
  ));

  return (
    <header
      className={clsx('relative z-40 pt-[var(--safe-top)]', onSky ? 'sky sky-flat' : 'border-b border-line')}
      style={onSky ? skyStyle(sky) : undefined}
    >
      <a
        href="#main"
        // The hash belongs to the router and the shared state, so only the focus moves.
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only-focusable absolute left-3 top-3 z-50 rounded-lg bg-panel px-3 py-2 text-sm text-ink"
      >
        {i18n.t('nav.skip')}
      </a>
      <div className="shell flex min-h-16 items-center gap-2 lg:min-h-20 lg:gap-6">
        <a href="#/" className="flex shrink-0 items-center gap-2.5" aria-label={i18n.t('app.title')}>
          <Logo className="h-9 w-9" />
          <span className="hidden text-xl font-medium tracking-[-0.03em] lg:inline">{i18n.t('app.title')}</span>
        </a>
        <LocationSearch />
        <nav className="ml-auto hidden items-center lg:flex" aria-label="Main">
          {links}
        </nav>
        <div className="flex shrink-0 items-center lg:-mr-3">
          <ShareButton className="hidden lg:inline-flex" />
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onOpenSettings}
            aria-label={i18n.t('nav.settings')}
            title={i18n.t('nav.settings')}
            data-testid="open-settings"
          >
            <Settings2 size={20} />
          </button>
        </div>
      </div>
      <nav className="shell flex items-center lg:hidden" aria-label="Main">
        <div className="-ml-2.5 flex">{links}</div>
        <ShareButton className="-mr-2.5 ml-auto" />
      </nav>
    </header>
  );
}
