'use client';

import { useState, type FormEvent } from 'react';

export default function Message() {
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
      setStatus('Write a message before sending.');
      form.querySelector('textarea')?.focus();
      return;
    }
    setBusy(true);
    setStatus('Sending…');
    try {
      const response = await fetch('/api/_site/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, message }),
      });
      if (response.status === 429) {
        setStatus('Too many messages. Please try again later.');
      } else if (!response.ok || (await response.json())?.ok !== true) {
        setStatus('Could not confirm delivery. Your message is still here.');
      } else {
        form.reset();
        setStatus('Your message was sent.');
      }
    } catch {
      setStatus('Could not confirm delivery. Your message is still here.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form data-shipsite-contact method="post" action="/api/_site/contact" onSubmit={send}>
      <label>Your email<input type="email" name="email" autoComplete="email" required maxLength={254} readOnly={busy} /></label>
      <label>Message<textarea name="message" required maxLength={4000} rows={5} readOnly={busy} /></label>
      <button type="submit" disabled={busy}>Send message</button>
      <p data-shipsite-status role="status" aria-live="polite">{status}</p>
    </form>
  );
}
