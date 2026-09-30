import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir } from './config';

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

export function readLeads() {
  ensureFile();
  try {
    const raw = fs.readFileSync(CRM_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.leads) ? parsed.leads : [];
  } catch {
    return [];
  }
}

export function writeLeads(leads) {
  ensureFile();
  fs.writeFileSync(CRM_FILE, JSON.stringify({ leads }, null, 2), 'utf8');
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
