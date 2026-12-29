import { describe, expect, it } from 'vitest';
import { SOURCE_BY_ID } from '../config/models';
import { metadataUrl, parseModelRunInfo } from './metadata';

const NOW = Date.parse('2026-12-04T15:00:00Z') / 1000;
const H = 3600;

describe('model metadata', () => {
  it('reads the run times', () => {
    const info = parseModelRunInfo(
      {
        last_run_initialisation_time: NOW - 9 * H,
        last_run_availability_time: NOW - 5 * H,
        update_interval_seconds: 6 * H,
        data_end_time: NOW + 6 * 24 * H,
      },
      NOW,
    );
    expect(info).toEqual({
      initTime: NOW - 9 * H,
      availableTime: NOW - 5 * H,
      updateIntervalSeconds: 6 * H,
      dataEndTime: NOW + 6 * 24 * H,
    });
  });

  it('ignores metadata whose data already ended (stale path)', () => {
    const stale = { last_run_initialisation_time: NOW - 1431 * H, data_end_time: NOW - 1250 * H };
    expect(parseModelRunInfo(stale, NOW)).toBeNull();
  });

  it('rejects malformed responses', () => {
    expect(parseModelRunInfo({ last_run_initialisation_time: 'yesterday' }, NOW)).toBeNull();
    expect(parseModelRunInfo(null, NOW)).toBeNull();
  });

  it('builds the URL on the matching host and skips sources without metadata', () => {
    expect(metadataUrl(SOURCE_BY_ID.icon_d2!)).toBe('https://api.open-meteo.com/data/dwd_icon_d2/static/meta.json');
    expect(metadataUrl(SOURCE_BY_ID.aifs_ens!)).toBe(
      'https://ensemble-api.open-meteo.com/data/ecmwf_aifs025_ensemble_mean/static/meta.json',
    );
    expect(metadataUrl(SOURCE_BY_ID.icon_eps!)).toBeNull();
  });
});
