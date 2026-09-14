const encoder = new TextEncoder();

function bufToHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return bufToHex(sig);
}

export async function verify(token, secret) {
  if (!token || !secret) return false;
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return false;
  const value = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = await sign(value, secret);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export const SESSION_COOKIE = 'aigen_session';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14;

export async function makeToken(exp, secret) {
  const sig = await sign(String(exp), secret);
  return `${exp}.${sig}`;
}
