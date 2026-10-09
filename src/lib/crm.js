import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir } from './config.js';
import { makeDurable } from './durable.js';

// dataDir() resolves to <cwd>/.local locally (unchanged) and to a writable temp
// dir on Vercel. This file was seeding itself with mkdir+write on EVERY read,
// which threw `ENOENT: mkdir '/var/task/.local'` on the read-only deployment
// filesystem and made /api/crm return 500 on a plain GET.
const CRM_FILE = path.join(dataDir(), 'crm.json');

function ensureFile() {
  fs.mkdirSync(path.dirname(CRM_FILE), { recursive: true });
  if (!fs.existsSync(CRM_FILE)) {
    fs.writeFileSync(CRM_FILE, JSON.stringify({ leads: [] }, null, 2), 'utf8');
  }
}

function readLeadsLocal() {
  ensureFile();
  try {
    const raw = fs.readFileSync(CRM_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.leads) ? parsed.leads : [];
  } catch {
    return [];
  }
}

function writeLeadsLocal(leads) {
  ensureFile();
  fs.writeFileSync(CRM_FILE, JSON.stringify({ leads }, null, 2), 'utf8');
  return leads;
}

/*
 * DURABLE, WITHOUT CHANGING A SINGLE SIGNATURE.
 *
 * MEASURED 2026-10-01 on the deployed app, before this change:
 *   /api/crm        -> {"leads":[],"stats":{"total":0,...}}      159 bytes
 *   /api/leads      -> 37,058 bytes of real UK leads
 * So the Boss's pipeline showed ZERO leads while the app was demonstrably full
 * of them. crm.json lives in dataDir(), which on Vercel is /tmp - wiped on every
 * cold start - so the pipeline was empty in production no matter what was
 * captured. Same class as the org chart and the R&D scout.
 *
 * Note the distinction, because it is easy to get wrong: leads.js reads
 * public/leads/leads.csv, which IS bundled and therefore survives. That is the
 * inbound capture. crm.js is the pipeline - the per-lead status, notes and won
 * value - and that is what was being lost.
 *
 * readLeads()/writeLeads() stay synchronous and keep working exactly as before
 * (same file, same format) so local dev and self-hosted need no database. The
 * database sits behind makeDurable's cache; callers await primeCrm() on the way
 * in and flushCrm() after a mutation.
 */
const durableCrm = makeDurable({
  key: 'crm',
  readLocal: () => ({ leads: readLeadsLocal() }),
  writeLocal: (value) => writeLeadsLocal(value?.leads || []),
  seed: () => ({ leads: [] }),
});

/** Load the durable pipeline into memory. Await once per request. */
export const primeCrm = () => durableCrm.prime();

/** Await the queued durable write. Call after create/update/delete. */
export const flushCrm = () => durableCrm.flush();

/** The pipeline. Same synchronous signature as before - now cache-backed. */
export function readLeads() {
  const v = durableCrm.read();
  return Array.isArray(v?.leads) ? v.leads : [];
}

/** Writes the local file exactly as before, then queues the durable write. */
export function writeLeads(leads) {
  durableCrm.write({ leads: Array.isArray(leads) ? leads : [] });
  return leads;
}

export function getLeadStats(leads = []) {
  const counts = { new: 0, contacted: 0, quoted: 0, follow_up: 0, won: 0, lost: 0 };
  let quoteValue = 0;

  for (const lead of leads) {
    const status = String(lead.status || 'new');
    if (counts[status] !== undefined) counts[status] += 1;
    const budget = Number(lead.budget || 0);
    if (status === 'won' && budget > 0) quoteValue += budget;
  }

  const total = leads.length;
  const hot = leads.filter((lead) => ['new', 'contacted', 'quoted', 'follow_up'].includes(String(lead.status || 'new'))).length;
  return {
    total,
    hot,
    won: counts.won,
    lost: counts.lost,
    quoteValue,
    byStatus: counts,
  };
}

export function createLead(input = {}) {
  const leads = readLeads();
  const now = new Date().toISOString();
  const lead = {
    id: crypto.randomUUID(),
    name: String(input.name || 'New lead').trim() || 'New lead',
    email: String(input.email || '').trim(),
    phone: String(input.phone || '').trim(),
    source: String(input.source || 'website').trim() || 'website',
    budget: Number(input.budget || 0),
    status: String(input.status || 'new').trim() || 'new',
    notes: String(input.notes || '').trim(),
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
  };

  const next = [lead, ...leads];
  writeLeads(next);
  return lead;
}

export function updateLead(id, patch = {}) {
  const leads = readLeads();
  const idx = leads.findIndex((lead) => lead.id === id);
  if (idx === -1) return null;

  const updated = {
    ...leads[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  leads[idx] = updated;
  writeLeads(leads);
  return updated;
}

export function deleteLead(id) {
  const leads = readLeads();
  const next = leads.filter((lead) => lead.id !== id);
  writeLeads(next);
  return next;
}
