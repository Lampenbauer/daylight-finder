import type { ReactNode } from 'react';
import { FAMILIES, FAMILY_ORDER, SOURCES } from '../../config/models';
import type { AggregationMethod } from '../../domain/types';
import type { WindowPriority } from '../../domain/windows';
import { useI18n, type MessageId } from '../../i18n';
import { useLocation } from '../../state/location';
import {
  HORIZONS,
  useSettings,
  type HorizonDays,
  type LangPref,
  type MapStylePref,
  type TempUnit,
  type ThemePref,
} from '../../state/settings';
import { Sheet } from '../ui/Sheet';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-line py-6 first:pt-1 last:border-0">
      <h3 className="sub-title mb-4">{title}</h3>
      <div className="flex flex-col gap-5">{children}</div>
    </section>
  );
}

function Field({ label, help, children, htmlFor }: { label: string; help?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[0.875rem]">
        {label}
      </label>
      {children}
      {help && <p className="mt-1 text-xs text-ink-2">{help}</p>}
    </div>
  );
}

function Seg<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg flex-wrap" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className="disabled:opacity-40"
                  >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="flex min-h-10 cursor-pointer items-start gap-3 rounded-lg py-1">
      <input type="checkbox" checked={checked} onChange={onChange} className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" />
      <span className="min-w-0 text-sm">{children}</span>
    </label>
  );
}

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const i18n = useI18n();
  const s = useSettings();
  const loc = useLocation();
  const set = s.set;

  return (
    <Sheet open={open} onClose={onClose} title={i18n.t('settings.title')} closeLabel={i18n.t('settings.close')}>
      <Section title={i18n.t('settings.section.general')}>
        <Field label={i18n.t('settings.language')}>
          <Seg<LangPref>
            label={i18n.t('settings.language')}
            value={s.language}
            onChange={(v) => set('language', v)}
            options={[
              { value: 'auto', label: i18n.t('settings.language.auto') },
              { value: 'en', label: 'English' },
              { value: 'de', label: 'Deutsch' },
            ]}
          />
        </Field>
        <Field label={i18n.t('settings.theme')}>
          <Seg<ThemePref>
            label={i18n.t('settings.theme')}
            value={s.theme}
            onChange={(v) => set('theme', v)}
            options={(['system', 'light', 'dark'] as ThemePref[]).map((v) => ({
              value: v,
              label: i18n.t(`settings.theme.${v}` as MessageId),
            }))}
          />
        </Field>
        <Field label={i18n.t('settings.tempUnit')}>
          <Seg<TempUnit>
            label={i18n.t('settings.tempUnit')}
            value={s.tempUnit}
            onChange={(v) => set('tempUnit', v)}
            options={[
              { value: 'c', label: '°C' },
              { value: 'f', label: '°F' },
            ]}
          />
        </Field>
        <Field label={i18n.t('settings.mapStyle')} htmlFor="set-map">
          <select
            id="set-map"
            className="field"
            value={s.mapStyle}
            onChange={(e) => set('mapStyle', e.target.value as MapStylePref)}
          >
            {(['auto', 'positron', 'liberty', 'dark'] as MapStylePref[]).map((v) => (
              <option key={v} value={v}>
                {i18n.t(`settings.mapStyle.${v}` as MessageId)}
              </option>
            ))}
          </select>
        </Field>
      </Section>

      <Section title={i18n.t('settings.section.models')}>
        <Field label={i18n.t('settings.families')}>
          <div className="flex flex-col">
            {FAMILY_ORDER.map((f) => (
              <Check key={f} checked={s.enabledFamilies.includes(f)} onChange={() => s.toggleFamily(f)}>
                <span className="font-medium">{FAMILIES[f].label}</span>
                <span className="text-ink-2"> {FAMILIES[f].provider}</span>
                {FAMILIES[f].noteKey && (
                  <span className="mt-0.5 block text-xs text-ink-3">{i18n.t(FAMILIES[f].noteKey as MessageId)}</span>
                )}
              </Check>
            ))}
          </div>
        </Field>
        <Field label={i18n.t('settings.aggregation')} htmlFor="set-agg">
          <select
            id="set-agg"
            className="field"
            value={s.aggregation}
            onChange={(e) => set('aggregation', e.target.value as AggregationMethod)}
          >
            {(['auto', 'median', 'mean', 'single', 'custom'] as AggregationMethod[]).map((v) => (
              <option key={v} value={v}>
                {i18n.t(`settings.aggregation.${v}` as MessageId)}
              </option>
            ))}
          </select>
        </Field>
        {s.aggregation === 'single' && (
          <Field label={i18n.t('settings.singleSource')} htmlFor="set-single">
            <select id="set-single" className="field" value={s.singleSource} onChange={(e) => set('singleSource', e.target.value)}>
              {SOURCES.filter((src) => s.enabledFamilies.includes(src.family) && !src.noRadiation).map((src) => (
                <option key={src.id} value={src.id}>
                  {src.label} ({FAMILIES[src.family].label})
                </option>
              ))}
            </select>
          </Field>
        )}
        {s.aggregation === 'custom' && (
          <Field label={i18n.t('settings.customFamilies')}>
            <div className="flex flex-col">
              {FAMILY_ORDER.filter((f) => FAMILIES[f].independent && s.enabledFamilies.includes(f)).map((f) => (
                <Check
                  key={f}
                  checked={s.customFamilies.includes(f)}
                  onChange={() =>
                    set(
                      'customFamilies',
                      s.customFamilies.includes(f)
                        ? s.customFamilies.filter((x) => x !== f)
                        : FAMILY_ORDER.filter((x) => x === f || s.customFamilies.includes(x)),
                    )
                  }
                >
                  {FAMILIES[f].label}
                </Check>
              ))}
            </div>
          </Field>
        )}
      </Section>

      <Section title={i18n.t('settings.section.scoring')}>
        <Field label={i18n.t('settings.horizon')}>
          <Seg<HorizonDays>
            label={i18n.t('settings.horizon')}
            value={s.horizonDays}
            onChange={(v) => set('horizonDays', v)}
            options={HORIZONS.map((v) => ({ value: v, label: i18n.t('settings.days', { n: v }) }))}
          />
        </Field>
        <Field label={i18n.t('settings.windowDuration')} help={i18n.t('settings.windowDuration.30')}>
          <Seg<number>
            label={i18n.t('settings.windowDuration')}
            value={s.windowDuration}
            onChange={(v) => v > 0 && set('windowDuration', v as 1 | 2 | 3)}
            options={[
              { value: 0.5, label: '30 min', disabled: true },
              { value: 1, label: i18n.t('settings.hours', { n: 1 }) },
              { value: 2, label: i18n.t('settings.hours', { n: 2 }) },
              { value: 3, label: i18n.t('settings.hours', { n: 3 }) },
            ]}
          />
        </Field>
        <Field label={i18n.t('settings.windowPriority')} htmlFor="set-prio">
          <select
            id="set-prio"
            className="field"
            value={s.windowPriority}
            onChange={(e) => set('windowPriority', e.target.value as WindowPriority)}
          >
            {(['daylight', 'direct', 'diffuse', 'dry', 'confidence'] as WindowPriority[]).map((v) => (
              <option key={v} value={v}>
                {i18n.t(`settings.priority.${v}` as MessageId)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={i18n.t('settings.minGhi')} htmlFor="set-minghi">
          <div className="flex items-center gap-3">
            <input
              id="set-minghi"
              type="range"
              min={0}
              max={300}
              step={10}
              value={s.minGhi}
              onChange={(e) => set('minGhi', Number(e.target.value))}
              className="flex-1 accent-[var(--accent)]"
            />
            <span className="tnum w-20 text-right text-sm text-ink">
              {s.minGhi === 0 ? i18n.t('settings.minGhi.off') : `${s.minGhi} W/m²`}
            </span>
          </div>
        </Field>
        <Field label={i18n.t('settings.categories')}>
          <div className="grid grid-cols-4 gap-2">
            {s.categories.map((b, k) => (
              <label key={k} className="text-[11px] text-ink-2">
                <span className="block truncate">≤ {i18n.t(`cat.${['veryGloomy', 'overcastDark', 'moderate', 'bright'][k]}` as MessageId)}</span>
                <input
                  type="number"
                  min={k === 0 ? 1 : s.categories[k - 1]! + 1}
                  max={k === 3 ? 99 : s.categories[k + 1]! - 1}
                  value={b}
                  onChange={(e) => {
                    const v = Math.round(Number(e.target.value));
                    if (!Number.isFinite(v)) return;
                    const next = [...s.categories] as [number, number, number, number];
                    next[k] = Math.max(k === 0 ? 1 : next[k - 1]! + 1, Math.min(k === 3 ? 99 : next[k + 1]! - 1, v));
                    set('categories', next);
                  }}
                  className="field tnum mt-1 !px-2 text-sm"
                />
              </label>
            ))}
          </div>
        </Field>
        <Field label={i18n.t('settings.turbidity')} help={i18n.t('settings.turbidity.help')} htmlFor="set-tl">
          <div className="flex items-center gap-3">
            <input
              id="set-tl"
              type="range"
              min={2}
              max={5}
              step={0.1}
              value={s.linkeTurbidity}
              onChange={(e) => set('linkeTurbidity', Number(e.target.value))}
              className="flex-1 accent-[var(--accent)]"
            />
            <span className="tnum w-12 text-right text-sm text-ink">{i18n.num(s.linkeTurbidity, 1)}</span>
          </div>
        </Field>
      </Section>

      <Section title={i18n.t('settings.section.location')}>
        <Field label={i18n.t('settings.defaultLocation')}>
          <div className="flex flex-col">
            <label className="flex min-h-10 items-center gap-3 text-sm">
              <input
                type="radio"
                name="startup"
                checked={s.startupLocation === 'last'}
                onChange={() => {
                  set('startupLocation', 'last');
                  loc.setHome(null);
                }}
                className="accent-[var(--accent)]"
              />
              {i18n.t('settings.defaultLocation.last')}
            </label>
            <label className="flex min-h-10 items-center gap-3 text-sm">
              <input
                type="radio"
                name="startup"
                checked={s.startupLocation === 'fixed'}
                onChange={() => {
                  set('startupLocation', 'fixed');
                  loc.setHome(loc.current);
                }}
                className="accent-[var(--accent)]"
              />
              {i18n.t('settings.defaultLocation.current', { name: (s.startupLocation === 'fixed' && loc.home ? loc.home : loc.current).name })}
            </label>
          </div>
        </Field>
      </Section>

      <div className="pt-2">
        <button
          type="button"
          className="btn w-full"
          onClick={() => {
            s.reset();
            loc.setHome(null);
          }}
        >
          {i18n.t('settings.reset')}
        </button>
      </div>
    </Sheet>
  );
}
