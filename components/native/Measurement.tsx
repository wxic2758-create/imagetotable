'use client';
import { useEffect, useRef } from 'react';
import config from '../../lib/site-config.json';
import { browser, report, type Props } from '../../lib/measurement';
type Tags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src: string; domain: string };
};
let initialized = false;
function startTags(tags: Tags) {
  if (initialized) return;
  initialized = true;
  const w = browser();
  function script(src: string, attrs: Record<string, string> = {}) {
    const el = document.createElement('script');
    el.async = true;
    el.src = src;
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    document.head.appendChild(el);
  }
  if (tags.ga4) {
    w.dataLayer ??= [];
    w.gtag = function () {
      w.dataLayer!.push(arguments);
    };
    w.gtag('js', new Date());
    w.gtag('config', tags.ga4, { send_page_view: false });
    script('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(tags.ga4));
  }
  if (tags.gtm) {
    (w.dataLayer ??= []).push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    script('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(tags.gtm));
  }
  if (tags.clarity && !document.querySelector('[data-tool-id], form')) {
    w.clarity = (...args) => {
      (w.clarity!.q ??= []).push(args);
    };
    script('https://www.clarity.ms/tag/' + encodeURIComponent(tags.clarity));
  }
  if (tags.plausible) {
    w.plausible = (...args) => {
      (w.plausible!.q ??= []).push(args);
    };
    script(tags.plausible.src, { 'data-domain': tags.plausible.domain });
  }
  if (tags.cloudflare)
    script('https://static.cloudflareinsights.com/beacon.min.js', {
      'data-cf-beacon': JSON.stringify({ token: tags.cloudflare }),
    });
}
export default function Measurement({ preview, path }: { preview: boolean; path: string }) {
  const last = useRef('');
  useEffect(() => {
    if (last.current === path) return;
    const first = !last.current;
    last.current = path;
    if (!preview && (location.hostname === config.domain || location.hostname === 'www.' + config.domain))
      startTags((config as { analyticsTags?: Tags }).analyticsTags ?? {});
    const props: Props = {};
    let ref = '';
    try {
      if (document.referrer) ref = new URL(document.referrer).hostname;
    } catch {}
    if (
      first &&
      ref !== location.hostname &&
      (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !==
        'reload'
    ) {
      props.entrance = true;
      if (ref) props.referrer = ref;
      const src = new URL(location.href).searchParams.get('utm_source');
      if (src && /^[\w.-]{1,128}$/.test(src)) props.utm_source = src;
    }
    report('page_view', props);
  }, [preview, path]);
  return null;
}
