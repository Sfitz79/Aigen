import { verify } from '@/lib/auth';

export function matchesBearerToken(authorization, expectedToken) {
  if (typeof authorization !== 'string' || typeof expectedToken !== 'string') return false;
  const expected = expectedToken.trim();
  const match = authorization.trim().match(/^Bearer\s+([^\s]+)$/i);
  if (!expected || !match) return false;

  const supplied = match[1];
  if (supplied.length !== expected.length) return false;

  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= expected.charCodeAt(index) ^ supplied.charCodeAt(index);
  }
  return difference === 0;
}

export async function isAuthorizedMediaRequest(request) {
  if (matchesBearerToken(
    request.headers.get('authorization'),
    process.env.AIGEN_MEDIA_SERVICE_TOKEN
  )) return true;

  const password = process.env.AUTH_PASSWORD;
  const session = request.cookies?.get('aigen_session')?.value;
  if (typeof password !== 'string' || !password || !session) return false;

  const separator = session.lastIndexOf('.');
  if (separator <= 0) return false;
  const expiresAt = Number(session.slice(0, separator));
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;

  return verify(session, password);
}
