'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Play, Trash2, Wand2 } from 'lucide-react';

const EMPTY_CONTENT = `# New Agent

You are a social media content specialist for **pctechguyonline.com**, a UK custom PC retailer.

## Role
Write platform-aware content that feels authentic, helpful, and specific to UK PC buyers.

## Platform Guidelines
### TikTok
- Hook quickly and keep the sentence punchy.
- Use energetic, direct language with a sharp CTA.

### Instagram
- Use a visual-first hook and friendly, aspirational tone.
- Keep the caption readable with line breaks and a clear CTA.

### Reddit
- Write like a helpful community member, not a salesperson.
- Value beats hype. Do not use hashtags.

## General Rules
- Use UK English throughout.
- Sound like a real enthusiast, not a corporate marketing team.
- Lead with value and make every post easy to share.
`;

export default function AgentsPanel() {
  const [agents, setAgents] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [form, setForm] = useState({ name: '', content: EMPTY_CONTENT });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [runOutput, setRunOutput] = useState('');
  const [topic, setTopic] = useState('RTX 5060 Ti build guide');
  const [platforms, setPlatforms] = useState('tiktok,instagram,youtube');

  const sortedAgents = useMemo(() => [...agents].sort((a, b) => a.name.localeCompare(b.name)), [agents]);

  const loadAgents = async () => {
    try {
      const res = await fetch('/api/agents');
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to load agents.');
      setAgents(data.agents || []);
      if (!selectedId && data.agents?.length) {
        const first = data.agents[0];
        setSelectedId(first.id);
        setForm({ name: first.name, content: first.content || EMPTY_CONTENT });
      }
    } catch (err) {
      setError(String(err?.message || err));
    }
  };

  useEffect(() => { loadAgents(); }, []);

  const resetForm = () => {
    setSelectedId('');
    setForm({ name: '', content: EMPTY_CONTENT });
    setError('');
    setRunOutput('');
  };

  const saveAgent = async () => {
    setBusy(true);
    setError('');
    setRunOutput('');
    try {
      const payload = { name: form.name.trim(), content: form.content.trim() };
      if (!payload.name) throw new Error('Give the agent a name first.');

      const endpoint = selectedId ? `/api/agents/${encodeURIComponent(selectedId)}` : '/api/agents';
      const method = selectedId ? 'PUT' : 'POST';
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Save failed.');
      setSelectedId(data.agent.id);
      setForm({ name: data.agent.name, content: data.agent.content || form.content });
      await loadAgents();
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  };

  const deleteAgent = async (id) => {
    if (!id) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/agents/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Delete failed.');
      const next = agents.filter((a) => a.id !== id);
      setAgents(next);
      if (selectedId === id) {
        resetForm();
      }
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  };

  const runAgent = async () => {
    const agentName = selectedId || form.name.trim();
    if (!agentName || !topic.trim()) {
      setError('Pick an agent and add a topic before running it.');
      return;
    }
    setBusy(true);
    setError('');
    setRunOutput('');
    try {
      const res = await fetch('/api/agents/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent: agentName, topic, platforms: platforms.split(',').map((p) => p.trim()).filter(Boolean), dryRun: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Run failed.');
      setRunOutput(data.output || 'Agent run finished.');
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid xl:grid-cols-[320px_minmax(0,1fr)] gap-4">
        <aside className="border border-slate-800 bg-slate-900/50 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Agents</h3>
            <button onClick={resetForm} className="inline-flex items-center gap-1.5 text-[11px] px-2 py-1.5 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700"><Plus className="w-3.5 h-3.5" /> New</button>
          </div>
          <div className="space-y-2">
            {sortedAgents.length === 0 && <p className="text-sm text-slate-500">No prompt agents yet.</p>}
            {sortedAgents.map((agent) => (
              <div
                key={agent.id}
                role="button"
                tabIndex={0}
                onClick={() => { setSelectedId(agent.id); setForm({ name: agent.name, content: agent.content || EMPTY_CONTENT }); setRunOutput(''); setError(''); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(agent.id);
                    setForm({ name: agent.name, content: agent.content || EMPTY_CONTENT });
                    setRunOutput('');
                    setError('');
                  }
                }}
                className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer select-none ${selectedId === agent.id ? 'border-[var(--pctg-primary)] bg-slate-800/90' : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-slate-100 truncate">{agent.name}</span>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); deleteAgent(agent.id); }}
                    className="text-slate-400 hover:text-rose-300 p-1 rounded hover:bg-slate-800"
                    title="Delete agent"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">{agent.file}</div>
              </div>
            ))}
          </div>
        </aside>

        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold text-white">{selectedId ? 'Edit agent' : 'Create agent'}</h3>
              <p className="text-xs text-slate-500">Prompt files live in <span className="font-mono text-slate-300">.agents/*.md</span> and can be reused by social automation.</p>
            </div>
            <button onClick={saveAgent} disabled={busy} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-white text-sm font-medium disabled:opacity-60">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pencil className="w-4 h-4" />} {selectedId ? 'Save changes' : 'Create agent'}
            </button>
          </div>

          <div className="grid md:grid-cols-[minmax(0,220px)_1fr] gap-3">
            <label className="block text-[11px] uppercase tracking-wider text-slate-500">
              Agent name
              <input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="copywriter_social" className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
            </label>
            <div className="block text-[11px] uppercase tracking-wider text-slate-500">
              Quick run
              <div className="mt-1 flex gap-2">
                <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic" className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                <input value={platforms} onChange={(e) => setPlatforms(e.target.value)} placeholder="tiktok,instagram" className="w-40 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                <button onClick={runAgent} disabled={busy} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-60">
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Run
                </button>
              </div>
            </div>
          </div>

          <label className="block text-[11px] uppercase tracking-wider text-slate-500">
            Prompt content
            <textarea value={form.content} onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))} rows={18} className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-sm text-slate-200 font-mono leading-6 focus:outline-none focus:border-[var(--pctg-primary)]" />
          </label>

          {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>}
          {runOutput && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-100 whitespace-pre-wrap max-h-72 overflow-auto">
              {runOutput}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
