import clsx from 'clsx';
import { ChartSpline, Table2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { useView, type TablePanel } from '../../state/view';

/** Frame for a chart: title, subtitle, controls and a chart/table toggle. */
export function ChartCard({
  id,
  title,
  subtitle,
  controls,
  legend,
  chart,
  table,
  standalone = false,
}: {
  id: TablePanel;
  title: string;
  subtitle?: string;
  controls?: ReactNode;
  legend?: ReactNode;
  chart: ReactNode;
  table: () => ReactNode;
  /** A section of its own on the page instead of a part of one. */
  standalone?: boolean;
}) {
  const i18n = useI18n();
  const showTable = useView((s) => s.tables.includes(id));
  const setTable = useView((s) => s.setTable);
  const Heading = standalone ? 'h2' : 'h3';
  return (
    <section className="min-w-0" aria-labelledby={`${id}-title`} data-testid={id}>
      <div className={clsx('flex items-start justify-between gap-x-3 gap-y-2', controls && 'flex-wrap')}>
        <div className="min-w-0">
          <Heading id={`${id}-title`} className={standalone ? 'section-title' : 'sub-title'}>
            {title}
          </Heading>
          {subtitle && <p className={clsx('text-ink-2', standalone ? 'mt-1.5' : 'mt-0.5 text-[0.8125rem]')}>{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {controls}
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setTable(id, !showTable)}
            aria-pressed={showTable}
            aria-label={showTable ? i18n.t('charts.chartView') : i18n.t('charts.tableView')}
            title={showTable ? i18n.t('charts.chartView') : i18n.t('charts.tableView')}
          >
            {showTable ? <ChartSpline size={17} /> : <Table2 size={17} />}
          </button>
        </div>
      </div>
      {legend && !showTable && <div className="mt-3">{legend}</div>}
      <div className="mt-2">
        {showTable ? <div className="scroll-x max-h-[380px] overflow-y-auto" tabIndex={0} role="region" aria-label={title}>{table()}</div> : chart}
      </div>
    </section>
  );
}

export function LegendItem({
  label,
  swatch,
  active = true,
  onToggle,
}: {
  label: string;
  swatch: ReactNode;
  active?: boolean;
  onToggle?: () => void;
}) {
  const content = (
    <>
      <span className="inline-flex w-5 items-center justify-center" aria-hidden="true">
        {swatch}
      </span>
      <span>{label}</span>
    </>
  );
  if (!onToggle) {
    return <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">{content}</span>;
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      className={`inline-flex min-h-7 items-center gap-1.5 rounded-md px-1 text-xs transition-opacity ${
        active ? 'text-ink-2' : 'text-ink-3 line-through opacity-60'
      }`}
    >
      {content}
    </button>
  );
}

export function LineSwatch({ color, dash = 'solid', width = 2 }: { color: string; dash?: 'solid' | 'dashed' | 'dotted'; width?: number }) {
  return (
    <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
      <line
        x1="1"
        y1="4"
        x2="17"
        y2="4"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={dash === 'dashed' ? '4 3' : dash === 'dotted' ? '1 3' : undefined}
      />
    </svg>
  );
}

export function AreaSwatch({ color, pattern }: { color: string; pattern?: boolean }) {
  return (
    <span
      className="inline-block h-2.5 w-4 rounded-[2px]"
      style={{
        background: pattern
          ? `repeating-linear-gradient(135deg, ${color} 0 2px, transparent 2px 5px)`
          : color,
      }}
    />
  );
}
