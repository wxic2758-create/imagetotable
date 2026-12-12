type EventName =
  | 'page_view'
  | 'task_start'
  | 'task_complete'
  | 'task_error'
  | 'tool_job'
  | 'export'
  | 'share'
  | 'checkout'
  | 'purchase';
export type Props = Record<string, string | number | boolean>;
type Vendor = ((...args: unknown[]) => void) & { q?: unknown[][] };
export const browser = () =>
  window as Window & {
    __shipsiteEvents?: { name: string; path: string; at: string }[];
    dataLayer?: unknown[];
    gtag?: Vendor;
    clarity?: Vendor;
    plausible?: Vendor;
  };
export function report(name: EventName, props: Props = {}) {
  const w = browser(),
    path = location.pathname;
  (w.__shipsiteEvents ??= []).push({ name, path, at: new Date().toISOString() });
  if (process.env.NODE_ENV === 'development') return;
  const url = '/api/_site/events',
    body = JSON.stringify({ name, path, props });
  let queued = false;
  try {
    queued = navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
  } catch {
    /* fallback for browsers without beacon */
  }
  if (!queued)
    void fetch(url, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
    }).catch(() => {});
  for (const send of [
    () => w.gtag?.('event', name, props),
    () => w.plausible?.(name, { props }),
    () => w.clarity?.('event', name),
    () => w.clarity?.('set', 'funnel_step', name),
  ]) {
    try {
      send();
    } catch {
      /* A vendor must not interrupt conversion. */
    }
  }
}
