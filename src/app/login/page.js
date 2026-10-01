'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

/**
 * Real login form.
 *
 * MEASURED 2026-10-01: this page was NOT a login form. It was a redirect shim:
 *
 *   useEffect(() => { router.replace(nextPath || '/home'); router.refresh(); })
 *
 * Unauthenticated, /home 307s back to /login?next=/home, which redirected
 * straight back to /home, forever. An infinite redirect loop with no password
 * box, so the app could not be logged into at all. It never self-resolved.
 *
 * This did not start when AUTH_PASSWORD was enabled - it started when the auth
 * gate went in. Before the gate, /home was public so the loop was unreachable
 * and harmless. Turning on the gate merely made a pre-existing bug visible.
 * The page looks like it was meant to be a post-login landing shim; the form
 * was never written.
 *
 * Kept deliberately dependency-free. `nextPath` is validated so a crafted
 * ?next=//evil.com cannot be used to bounce a freshly authenticated user offsite.
 *
 * Note: with Cloudflare Access in front of the app this page is unreachable
 * (edge auth happens first). It exists so turning Access off does not lock
 * everyone out of an app with no way to log back in.
 */
function LoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        // Deliberately vague: do not confirm whether the server is reachable or
        // the password was merely wrong.
        setError('Sign-in failed. Check the password and try again.');
        setBusy(false);
        return;
      }
      const raw = search.get('next');
      const nextPath = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/home';
      // full reload so the server-side proxy sees the freshly set cookie on the
      // very first request; a client-side push can race the cookie write.
      window.location.replace(nextPath);
    } catch {
      setError('Sign-in failed. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#040b14] text-slate-100 font-sans p-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm">
        <div className="text-center mb-6">
          <h1 className="text-xl font-semibold">Sign in</h1>
          <p className="text-sm text-slate-400 mt-1">PCTechGuy Studio</p>
        </div>

        <label htmlFor="password" className="block text-sm text-slate-300 mb-2">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
          placeholder="Studio password"
        />

        {error ? (
          <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="mt-5 w-full rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 disabled:cursor-not-allowed px-3 py-2 font-medium"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}