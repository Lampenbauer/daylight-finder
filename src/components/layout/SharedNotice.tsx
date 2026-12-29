import clsx from 'clsx';
import { Link2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { restoreOwnSettings, useSharedSettings } from '../../state/settings';
import { useSky } from '../../state/sky';
import { skyStyle } from '../sky/SkyStage';

/** Shown while settings from a shared link differ from the user's own. */
export function SharedNotice({ onSky }: { onSky: boolean }) {
  const i18n = useI18n();
  const sky = useSky((s) => s.colors);
  const count = useSharedSettings((s) => s.count);
  if (!count) return null;
  return (
    <div className={clsx(onSky ? 'sky sky-flat' : 'border-b border-line bg-accent-soft')} style={onSky ? skyStyle(sky) : undefined} data-testid="shared-notice">
      <div className="shell flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 text-[0.875rem]" role="status">
        <span className="flex min-w-0 items-center gap-2">
          <Link2 size={16} className="shrink-0" aria-hidden="true" />
          {i18n.t('share.notice')}
        </span>
        <button type="button" className="btn !border-current" onClick={restoreOwnSettings}>
          {i18n.t('share.restore')}
        </button>
      </div>
    </div>
  );
}
