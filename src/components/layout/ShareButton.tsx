import clsx from 'clsx';
import { Check, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { currentShareUrl } from '../../state/urlSync';

/** Opens the system share sheet on touch devices, otherwise copies the link. */
export function ShareButton({ className }: { className?: string }) {
  const i18n = useI18n();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);

  const share = async () => {
    const url = currentShareUrl();
    if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: document.title, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt(i18n.t('share.manual'), url);
    }
  };

  return (
    <button
      type="button"
      className={clsx('btn btn-ghost shrink-0 !px-2.5 !text-[0.9375rem]', className)}
      onClick={() => void share()}
      title={i18n.t('share.button')}
      data-testid="share"
    >
      {copied ? <Check size={16} aria-hidden="true" /> : <Share2 size={16} aria-hidden="true" />}
      {/* Where the text does not fit, the icon alone shows the state. */}
      <span aria-live="polite" className={copied ? 'max-[419px]:sr-only' : 'max-[374px]:sr-only'}>
        {i18n.t(copied ? 'share.copied' : 'share.button')}
      </span>
    </button>
  );
}
