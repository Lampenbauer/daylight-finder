/**
 * Keeps the address bar and the app state in step.
 *
 * - On start, and when a link is pasted into an open tab, the shared state is applied.
 * - Afterwards every change is mirrored into the URL with replaceState (no history entries).
 *
 * `history.state` marks URLs written by this tab: going back to one of them must not undo later
 * changes.
 */
import { useLocation } from './location';
import { decodeShare, encodeShare, type SharedState } from './share';
import { useSelection } from './selection';
import { applySharedSettings, useSettings } from './settings';
import { DEFAULT_VIEW, useView } from './view';

const PAGES = ['models', 'methodology'];
const DELAY = 350;

function readHash(): { page: string; query: string } {
  const [path = '', ...rest] = window.location.hash.replace(/^#\/?/, '').split('?');
  return { page: PAGES.includes(path) ? path : '', query: rest.join('?') };
}

const writtenByThisTab = () => Boolean((window.history.state as { daylight?: true } | null)?.daylight);

/** The full link to what is shown right now. */
export function currentShareUrl(): string {
  const { page } = readHash();
  const sel = useSelection.getState();
  const query = encodeShare({
    location: useLocation.getState().current,
    dateKey: sel.dateKey,
    slotEnd: sel.slotEnd,
    settings: useSettings.getState(),
    view: useView.getState(),
  });
  return `${window.location.origin}${window.location.pathname}${window.location.search}#/${page}?${query}`;
}

function write() {
  window.history.replaceState({ daylight: true }, '', currentShareUrl());
}

function apply(shared: SharedState) {
  applySharedSettings(shared.settings);
  // Order matters: a new location clears the selection and the map position.
  if (shared.location) useLocation.getState().showShared(shared.location);
  useSelection.setState({ dateKey: shared.dateKey, slotEnd: shared.slotEnd });
  useView.setState((v) => ({ ...shared.view, linkRevision: v.linkRevision + 1 }));
}

/** Call once before the first render. */
export function startUrlSync(): void {
  // A different place starts with today and a centred map.
  useLocation.subscribe((s, prev) => {
    if (s.current.lat === prev.current.lat && s.current.lon === prev.current.lon) return;
    useSelection.getState().setDate(null);
    useView.setState({ mapCamera: DEFAULT_VIEW.mapCamera, mapArea: DEFAULT_VIEW.mapArea });
  });

  const initial = decodeShare(readHash().query);
  if (initial) apply(initial);
  write();

  // A single change is written at once, so that an immediate reload keeps it. Safari limits how
  // often the URL may change, so quick successions (sliders) are bundled.
  let timer: number | undefined;
  let last = -Infinity;
  const flush = () => {
    timer = undefined;
    last = performance.now();
    write();
  };
  const schedule = () => {
    if (timer !== undefined) return;
    const wait = last + DELAY - performance.now();
    if (wait <= 0) flush();
    else timer = window.setTimeout(flush, wait);
  };
  useSettings.subscribe(schedule);
  useLocation.subscribe(schedule);
  useSelection.subscribe(schedule);
  useView.subscribe(schedule);

  window.addEventListener('hashchange', () => {
    const shared = writtenByThisTab() ? null : decodeShare(readHash().query);
    if (shared) apply(shared);
    write();
  });
}
