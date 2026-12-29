import clsx from 'clsx';
import {
  ArrowDown,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Cloudy,
  Moon,
  Sun,
  SunDim,
  Sunset,
  type LucideIcon,
} from 'lucide-react';
import { SCORE_CATEGORIES, type ScoreCategory } from '../../config/scoring';
import type { CloudLayer, ConfidenceLevel, HourSlot, LightType } from '../../domain/types';
import { useI18n, type I18n, type MessageId } from '../../i18n';

export function categoryIndex(c: ScoreCategory | null): number {
  return c ? SCORE_CATEGORIES.indexOf(c) + 1 : 0;
}

export function scoreVar(c: ScoreCategory | null): string {
  const i = categoryIndex(c);
  return i ? `var(--s${i})` : 'var(--panel-3)';
}

/** The score as a small sun: the disc gets lighter with the score, the number is always there. */
export function ScoreDisc({
  score,
  category,
  size = 'md',
  showLabel = false,
  className,
}: {
  score: number | null;
  category: ScoreCategory | null;
  size?: 'sm' | 'md';
  showLabel?: boolean;
  className?: string;
}) {
  const i18n = useI18n();
  const label = category ? i18n.t(`cat.${category}` as MessageId) : i18n.t('score.none');
  return (
    <span className={clsx('inline-flex items-center gap-2', className)}>
      <span
        className={clsx(
          'inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none',
          size === 'sm' && 'h-[30px] w-[30px] text-[0.8125rem]',
          size === 'md' && 'h-9 w-9 text-[0.9375rem]',
        )}
        style={
          category
            ? { background: scoreVar(category), color: 'var(--light-ink)' }
            : { boxShadow: 'inset 0 0 0 1.5px color-mix(in srgb, currentColor 45%, transparent)' }
        }
        role="img"
        aria-label={score === null ? label : `${i18n.t('var.score')} ${score}: ${label}`}
        title={label}
      >
        {score === null ? '–' : score}
      </span>
      {showLabel && category && <span className="font-medium text-ink">{label}</span>}
    </span>
  );
}

/** "Daylight Score 66, bright daylight", or the kind of light when there is no score. */
export function scoreText(i18n: I18n, slot: HourSlot): string {
  return slot.score === null || !slot.category
    ? i18n.t(`light.${slot.lightType}` as MessageId)
    : `${i18n.t('var.score')} ${slot.score}, ${i18n.t(`cat.${slot.category}` as MessageId)}`;
}

const CONF_BARS: Record<ConfidenceLevel, number> = { high: 3, moderate: 2, low: 1, insufficient: 0 };

/** Three-bar agreement meter with text label (not colour-coded). */
export function ConfidenceMeter({
  level,
  showLabel = true,
  className,
}: {
  level: ConfidenceLevel;
  showLabel?: boolean;
  className?: string;
}) {
  const i18n = useI18n();
  const n = CONF_BARS[level];
  const label = i18n.t(`conf.${level}` as MessageId);
  return (
    <span className={clsx('inline-flex max-w-full items-center gap-1.5', className)} title={`${label}. ${i18n.t('conf.note')}`}>
      <span className="inline-flex shrink-0 items-end gap-[2px]" aria-hidden="true">
        {[1, 2, 3].map((b) => (
          <span
            key={b}
            className="w-[4px] rounded-[1px]"
            style={{
              height: 4 + b * 3,
              background: 'currentColor',
              opacity: b <= n ? 1 : 0.25,
            }}
          />
        ))}
      </span>
      {showLabel ? <span className="min-w-0 break-words">{label}</span> : <span className="sr-only">{label}</span>}
    </span>
  );
}

export const LIGHT_ICON: Record<LightType, LucideIcon> = {
  night: Moon,
  twilight: Sunset,
  direct: Sun,
  sunAndClouds: CloudSun,
  brightDiffuse: SunDim,
  dull: Cloudy,
  mixed: Cloud,
};

export function LightIcon({ type, size = 16, className }: { type: LightType; size?: number; className?: string }) {
  const i18n = useI18n();
  const Icon = LIGHT_ICON[type];
  return <Icon size={size} className={className} aria-label={i18n.t(`light.${type}` as MessageId)} role="img" />;
}

export function wmoIcon(code: number | null): LucideIcon {
  if (code === null) return Cloud;
  if (code === 0) return Sun;
  if (code <= 2) return CloudSun;
  if (code === 3) return Cloudy;
  if (code === 45 || code === 48) return CloudFog;
  if (code >= 51 && code <= 57) return CloudDrizzle;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return CloudRain;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return CloudSnow;
  if (code >= 95) return CloudLightning;
  return Cloud;
}

export function wmoLabel(i18n: ReturnType<typeof useI18n>, code: number | null): string {
  if (code === null) return '–';
  const key = `wmo.${code}` as MessageId;
  const v = i18n.t(key);
  return v === key ? `WMO ${code}` : v;
}

export function layerLabelKey(l: CloudLayer): MessageId {
  return `layer.${l}` as MessageId;
}

/** Arrow in the direction the wind blows towards (`deg` is where it comes from). */
export function WindArrow({ deg, size = 12 }: { deg: number | null | undefined; size?: number }) {
  if (deg === null || deg === undefined) return <span className="inline-block" style={{ width: size, height: size }} aria-hidden="true" />;
  return <ArrowDown size={size} className="shrink-0" style={{ transform: `rotate(${Math.round(deg)}deg)` }} aria-hidden="true" />;
}
