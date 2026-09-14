import { NextResponse } from 'next/server';

export function apiOk(data = {}) {
  return NextResponse.json({ ok: true, ...data });
}

export function apiError(error, status = 400, code) {
  const body = { ok: false, error: String(error || 'Unknown error') };
  if (code) body.code = code;
  return NextResponse.json(body, { status });
}

export async function requireAuth() {
  return null;
}

export function sanitizeFilename(name) {
  return String(name || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 255);
}
