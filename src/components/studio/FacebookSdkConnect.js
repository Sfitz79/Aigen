'use client';

import { useState, useEffect, useRef } from 'react';
import { Loader2, Facebook } from 'lucide-react';

/**
 * Facebook Login for the Web (JS SDK).
 *
 * This is the real implementation of the SDK init snippet, wired to the App ID
 * from server config so only the public ID ever reaches the browser:
 *
 *   window.fbAsyncInit = function() {
 *     FB.init({ appId: <FB_APP_ID>, cookie: true, xfbml: true, version: 'v21.0' });
 *     FB.AppEvents.logPageView();
 *   };
 *   // sdk.js injected once, then FB.login() opens the consent popup.
 *
 * On success the short-lived authResponse.accessToken is POSTed to
 * /api/social/fb-sdk which exchanges it for a long-lived token server-side and
 * stores it exactly like the OAuth redirect flow.
 */
const FB_SCOPES = 'pages_show_list,pages_read_engagement,pages_manage_posts,read_insights,pages_messaging,instagram_basic,instagram_content_publish,public_profile,email';

/**
 * Turn a failed FB.login() response into something actionable.
 *
 * Facebook renders the "The domain of this URL isn't included in the app's
 * domains" message INSIDE the popup iframe and then frequently hands the parent
 * window an empty/unknown status, so the real cause is easy to lose. If the
 * payload carries any of the known strings we surface the specific fix instead
 * of a generic 'login did not return a token'.
 */
function explainFbLoginFailure(res) {
  const raw = [
    res?.error?.message,
    res?.error_message,
    typeof res?.error === 'string' ? res.error : '',
    res?.message,
  ].filter(Boolean).join(' ');

  if (/domain of this URL|isn't included in the app's domains|invalid redirect uri|redirect_uri/i.test(raw)) {
    return "Facebook blocked the popup: this URL's domain is not in the app's whitelist. In the Developer App > Settings > Basic, add the bare domains (pctechguy.app and aigen.pctechguy.app) to 'App Domains' and Save, then reload this page. Note App Domains takes the host only - no https:// and no trailing slash. If you are testing on localhost or the ngrok tunnel, add that exact host too.";
  }
  if (res?.status === 'unknown') {
    return 'Login popup closed without authorising. If Facebook showed a domain or permissions error, fix the App Domains whitelist (Developer App > Settings > Basic > App Domains) and retry.';
  }
  return raw || 'Facebook login did not return a token.';
}

function useFacebookSdk(appId) {
  const [fbReady, setFbReady] = useState(false);
  const [fbError, setFbError] = useState('');
  const [fbLoading, setFbLoading] = useState(false);
  const loadStartedRef = useRef(false);

  const ensureSdk = () => {
    if (typeof window === 'undefined') return;
    if (window.FB) {
      window.FB.init({ appId: appId || undefined, cookie: true, xfbml: true, version: 'v21.0' });
      setFbReady(true);
      return;
    }
    if (loadStartedRef.current) return;
    loadStartedRef.current = true;
    setFbLoading(true);
    setFbError('');
    window.fbAsyncInit = () => {
      if (!window.FB) {
        setFbError('Facebook SDK failed to initialise (window.FB missing).');
        setFbLoading(false);
        return;
      }
      window.FB.init({ appId: appId || undefined, cookie: true, xfbml: true, version: 'v21.0' });
      // The sample tracks a pageview on every init; harmless and expected by FB app review tooling.
      try { window.FB.AppEvents.logPageView(); } catch {}
      setFbReady(true);
      setFbLoading(false);
    };
    const script = document.createElement('script');
    script.id = 'facebook-jssdk';
    script.async = true;
    script.defer = true;
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.onerror = () => { setFbError('Could not load the Facebook SDK.'); setFbLoading(false); };
    document.head.appendChild(script);
  };

  useEffect(() => { if (appId) ensureSdk(); }, [appId]);

  const login = () => new Promise((resolve, reject) => {
    if (!window.FB) { reject(new Error('Facebook SDK not ready.')); return; }
    window.FB.login((res) => {
      if (res?.authResponse?.accessToken) { resolve(res.authResponse.accessToken); return; }
      reject(new Error(explainFbLoginFailure(res)));
    }, { scope: FB_SCOPES });
  });

  return { fbReady, fbError, fbLoading, login };
}

/**
 * Button that runs the full popup connect: init SDK with real App ID → FB.login
 * with our publish/insights/IG scopes → POST token to /api/social/fb-sdk →
 * onError/onConnected callbacks so the Social panel can refresh its status.
 */
export default function FacebookSdkConnect({ appId, onConnected, onError, compact = false }) {
  const { fbReady, fbError, fbLoading, login } = useFacebookSdk(appId);
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    if (!fbReady) { onError?.('Facebook SDK is still loading — try again in a second.'); return; }
    setBusy(true);
    try {
      const token = await login();
      const res = await fetch('/api/social/fb-sdk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || `FB import failed (HTTP ${res.status}).`);
      onConnected?.(data);
    } catch (err) {
      onError?.(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  };

  const label = busy ? 'Connecting…' : fbError ? 'SDK failed — reload?' : !fbReady && fbLoading ? 'Loading FB SDK…' : 'Connect Facebook (popup)';

  return (
    <button
      onClick={connect}
      disabled={busy || (!fbReady && !fbLoading)}
      className={`${compact ? 'px-3 py-1.5 text-[11px]' : 'px-4 py-2 text-sm'} inline-flex items-center gap-2 rounded-xl font-medium bg-[#1877f2] hover:bg-[#0B6FD6] text-white transition-colors disabled:opacity-50`}
      title={fbError || `Facebook Login for the Web — SDK popup (App ID ${appId || '…'}, Graph v21.0)`}
    >
      {busy || fbLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Facebook className="w-4 h-4" />}
      {label}
    </button>
  );
}