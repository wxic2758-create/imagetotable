'use client';

import { useState, type FormEvent } from 'react';
import { uiStringsFor } from '../../lib/ui-strings';

export default function Message({ language = 'en' }: { language?: string }) {
  const t = uiStringsFor(language);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get('email') ?? '').trim();
    const message = String(fields.get('message') ?? '').trim();
    if (!message) {
      setStatus(t.contactMissing);
      form.querySelector('textarea')?.focus();
      return;
    }
    setBusy(true);
    setStatus(t.contactSending);
    try {
      const response = await fetch('/api/_site/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, message }),
      });
      if (response.status === 429) {
        setStatus(t.contactRateLimit);
      } else if (!response.ok || (await response.json())?.ok !== true) {
        setStatus(t.contactError);
      } else {
        form.reset();
        setStatus(t.contactSuccess);
      }
    } catch {
      setStatus(t.contactError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form data-shipsite-contact method="post" action="/api/_site/contact" onSubmit={send}>
      <label>{t.contactEmail}<input type="email" name="email" autoComplete="email" required maxLength={254} readOnly={busy} /></label>
      <label>{t.contactMessage}<textarea name="message" required maxLength={4000} rows={5} readOnly={busy} /></label>
      <button type="submit" disabled={busy}>{t.contactSend}</button>
      <p data-shipsite-status role="status" aria-live="polite">{status}</p>
    </form>
  );
}
