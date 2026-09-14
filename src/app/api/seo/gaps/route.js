import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

const HISTORY_FILE = path.join(process.cwd(), 'public', 'analytics', 'history.json');
const OVERVIEW_FILE = path.join(process.cwd(), 'public', 'analytics', 'overview.json');

export async function GET() {
  let history = [];
  let overview = null;
  try {
    history = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {}
  try {
    overview = JSON.parse(fs.readFileSync(OVERVIEW_FILE, 'utf8'));
  } catch {}

  const deltas = overview?.gsc?.queries || [];
  const byQuery = new Map(history.flatMap((s) => Object.entries(s.positions).map(([q, pos]) => [q.toLowerCase(), { q, pos }])));

  const trends = [...new Map(history.flatMap((s) => Object.entries(s.positions))).keys()].map((q) => {
    const pts = history.map((s) => ({ date: s.date, pos: s.positions[q] })).filter((p) => p.pos != null);
    const latest = pts.length ? pts[pts.length - 1] : null;
    const first = pts.length ? pts[0] : null;
    const best = pts.length ? pts.reduce((a, p) => (p.pos < a.pos ? p : a), pts[0]) : null;
    const move = latest && first ? Math.round((first.pos - latest.pos) * 10) / 10 : null;
    return {
      query: q,
      latestPosition: latest?.pos ?? null,
      firstPosition: first?.pos ?? null,
      bestPosition: best?.pos ?? null,
      move,
      sampled: pts.length,
    };
  });

  const gaps = [];
  for (const t of trends) {
    if (t.move == null || t.sampled < 2) continue;
    if (t.move >= 2.5) gaps.push({ query: t.query, kind: 'rising', label: `improving (${t.move >= 0 ? '+' : ''}${t.move} positions)`, from: t.firstPosition, to: t.latestPosition });
    else if (t.move <= -2.5) gaps.push({ query: t.query, kind: 'declining', label: `slipping (${t.move} positions)`, from: t.firstPosition, to: t.latestPosition });
    else if (t.latestPosition >= 4 && t.latestPosition <= 20) gaps.push({ query: t.query, kind: 'opportunity', label: `near page 1 (pos ${t.latestPosition}) — push with content`, from: t.firstPosition, to: t.latestPosition });
  }

  for (const d of deltas) {
    const dir = d.clicksDelta == null ? null : d.clicksDelta > 0 ? 'up' : d.clicksDelta < 0 ? 'down' : 'flat';
    if (dir === 'down' && !gaps.some((g) => g.query === d.key)) {
      gaps.push({ query: d.key, kind: 'declining', label: `clicks ${d.clicksDelta} vs previous period`, from: d.prevPosition, to: d.position });
    } else if (d.positionDelta != null && d.positionDelta >= 1 && !gaps.some((g) => g.query === d.key)) {
      gaps.push({ query: d.key, kind: 'rising', label: `position ${d.prevPosition} → ${d.position}`, from: d.prevPosition, to: d.position });
    }
  }

  gaps.sort((a, b) => {
    const w = { rising: 0, opportunity: 1, declining: 2 };
    return w[a.kind] - w[b.kind];
  });

  return NextResponse.json({
    history,
    trends: trends.slice(0, 40),
    gaps: gaps.slice(0, 30),
  });
}
