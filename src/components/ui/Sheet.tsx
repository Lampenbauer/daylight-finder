import clsx from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Modal side sheet (bottom sheet on small screens) built on the native <dialog> element, which
 * provides focus trapping, Escape handling and an inert background.
 */
export function Sheet({
  open,
  onClose,
  title,
  closeLabel,
  children,
  side = 'right',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  children: ReactNode;
  side?: 'right' | 'center';
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      document.body.style.overflow = 'hidden';
    } else if (!open && d.open) {
      d.close();
    }
    if (!open) document.body.style.overflow = '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="sheet-title"
      className={clsx(
        'm-0 max-h-none max-w-none overflow-hidden bg-transparent p-0 text-ink backdrop:bg-[#0e1830]/55',
        side === 'right' &&
          'fixed inset-x-0 bottom-0 top-auto h-[92dvh] w-full sm:inset-y-0 sm:left-auto sm:right-0 sm:h-dvh sm:w-[440px]',
        side === 'center' && 'fixed inset-0 m-auto h-fit max-h-[90dvh] w-[min(560px,calc(100vw-24px))]',
      )}
    >
      {open && (
        <div
          className={clsx(
            'flex h-full flex-col border-line bg-panel shadow-2xl',
            side === 'right' && 'rounded-t-2xl sm:rounded-none',
            side === 'center' && 'max-h-[90dvh] rounded-2xl border',
          )}
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
            <h2 id="sheet-title" className="section-title !text-2xl">
              {title}
            </h2>
            <button type="button" className="btn btn-ghost btn-icon -mr-2" onClick={onClose} aria-label={closeLabel}>
              <X size={18} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(1.5rem+var(--safe-bottom))] pt-4">
            {children}
          </div>
        </div>
      )}
    </dialog>
  );
}
