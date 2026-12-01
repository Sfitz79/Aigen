'use client';

import { readKnowledgeResponse, uploadKnowledgeFiles } from '@/lib/knowledgeUploadClient';

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Loader2, Palette, Image as ImageIcon, ImageOff, Stamp, Quote, Hash, Layers,
  LayoutTemplate, MessageSquare,
  Plus, Trash2, ChevronDown, ChevronRight, Pencil, Check, X, Upload, ExternalLink,
} from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';

const CATEGORY_META = [
  { id: 'logos', label: 'Logos', icon: Stamp, color: 'text-amber-300', desc: 'Your marks for this side of the business' },
  { id: 'images', label: 'Images', icon: ImageIcon, color: 'text-emerald-300', desc: 'Hero shots, product photos, build pics' },
  { id: 'taglines', label: 'Taglines', icon: Quote, color: 'text-sky-300', desc: 'Punchy one-liners to reuse in copy' },
  { id: 'hashtags', label: 'Hashtags', icon: Hash, color: 'text-violet-300', desc: 'The tags that belong on this vertical' },
  { id: 'styles', label: 'Styles', icon: Palette, color: 'text-rose-300', desc: 'Colours, fonts, tone, template rules' },
  { id: 'overlays', label: 'Overlays', icon: Layers, color: 'text-indigo-300', desc: 'Wipe/add-over graphics, borders, stickers' },
  { id: 'scenarios', label: 'Scenario templates', icon: LayoutTemplate, color: 'text-cyan-300', desc: 'Saved canvas layouts the Genie overlays onto media projects' },
];

const VISUAL_KINDS = new Set(['logos', 'images', 'overlays']);
const SCENARIO_FORMATS = ['post', 'poster', 'video', 'advert', 'carousel', 'story', 'email', 'website'];

// Editable "Comment / usage" box shown on every brand kit item — the Boss tags
// what each asset is to be used for. Saves through the brand-kit PATCH route.
function NoteEditor({ asset, onUpdate, compact }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(asset?.note || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (asset) setDraft(asset.note || '');
  }, [asset?.note, asset?.id]);

  const save = async () => {
    setBusy(true);
    try {
      const ok = await onUpdate({ note: draft });
      if (ok === false) return;
      setOpen(false);
    } finally { setBusy(false); }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        title="Edit comment / usage"
        className={`w-full flex items-center gap-1 text-left group/note transition-colors ${compact ? 'text-[9px]' : 'text-[10px]'} ${asset?.note ? 'text-slate-400 hover:text-slate-200' : 'text-slate-300 hover:text-slate-100'}`}
      >
        <MessageSquare className={`shrink-0 ${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'}`} />
        <span className="truncate">{asset?.note || 'Add comment / usage'}</span>
      </button>
    );
  }

  return (
    <div className="w-full flex items-center gap-1.5">
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setOpen(false); }}
        autoFocus
        placeholder="Comment / usage — what is this for?"
        className={`flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-[var(--pctg-primary)] ${compact ? 'text-[9px]' : 'text-[11px]'}`}
      />
      <button onClick={save} disabled={busy} className="p-1 text-emerald-300 hover:text-emerald-200 disabled:opacity-50" title="Save comment">
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
      </button>
      <button onClick={() => setOpen(false)} className="p-1 text-slate-500 hover:text-slate-300" title="Cancel"><X className="w-3 h-3" /></button>
    </div>
  );
}

function VisualTile({ verticalId, kind, assets, onUpload, onRemove, onUpdateAsset }) {
  const meta = CATEGORY_META.find((c) => c.id === kind);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [noteTarget, setNoteTarget] = useState(null);
  const fileRef = useRef(null);

  const handleFiles = async (files) => {
    if (!files || !files.length) return;
    setBusy(true);
    try {
      await onUpload(verticalId, kind, files);
    } finally { setBusy(false); }
  };

  const activeNoteAsset = assets.find((a) => a.id === noteTarget) || null;

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <meta.icon className={`w-4 h-4 ${meta.color}`} />
        <span className="text-xs font-medium text-slate-200">{meta.label}</span>
        <span className="ml-auto text-[10px] text-slate-400 uppercase">{assets.length}</span>
      </div>
      <p className="text-[10px] text-slate-400 -mt-1">{meta.desc}</p>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFiles(Array.from(e.dataTransfer.files)); }}
        onClick={() => fileRef.current?.click()}
        className={`border-2 border-dashed rounded-lg p-3 text-center cursor-pointer transition-all ${dragOver ? 'border-[var(--pctg-primary)] bg-[var(--pctg-primary)]/10' : 'border-slate-700 hover:border-slate-600'}`}
      >
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { handleFiles(Array.from(e.target.files)); e.target.value = ''; }} />
        {busy ? (
          <div className="flex items-center justify-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading…</div>
        ) : (
          <>
            <Upload className="w-4 h-4 text-slate-400 mx-auto mb-1" />
            <p className="text-[10px] text-slate-500">Drop files or click</p>
          </>
        )}
      </div>

      {assets.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5">
          {assets.map((a) => (
            <div key={a.id} className="group relative rounded-md overflow-hidden bg-slate-800 aspect-square">
              {a.url && !a.fileMissing ? (
                <img src={a.url} alt={a.name || 'brand asset'} title={a.note || a.name || 'brand asset'} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-500">
                  <ImageOff className="w-4 h-4" />
                  {a.fileMissing && <span className="text-[7px] uppercase tracking-wider text-rose-400/80">missing file</span>}
                </div>
              )}
              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                {a.url && !a.fileMissing && (
                  <a href={a.url} target="_blank" rel="noopener noreferrer" className="p-1 text-slate-200 hover:text-white" title="Open"><ExternalLink className="w-3 h-3" /></a>
                )}
                <button onClick={() => setNoteTarget(a.id)} className="p-1 text-amber-300 hover:text-amber-200" title="Comment / usage"><Pencil className="w-3 h-3" /></button>
                <button onClick={() => onRemove(verticalId, kind, a.id)} className="p-1 text-rose-300 hover:text-rose-200" title="Remove"><Trash2 className="w-3 h-3" /></button>
              </div>
              {a.note && (
                <span className="absolute bottom-0 right-0 m-0.5 p-1 bg-black/70 rounded text-[8px] leading-none text-slate-300 pointer-events-none">{a.note.length > 12 ? `${a.note.slice(0, 12)}…` : a.note}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Edit the comment / usage note for the selected visual item */}
      {activeNoteAsset && (
        <div className="border-t border-slate-800 pt-2 space-y-1">
          <p className="text-[9px] text-slate-400 uppercase tracking-wide">Comment / usage — {activeNoteAsset.name}</p>
          <NoteEditor key={activeNoteAsset.id} asset={activeNoteAsset} onUpdate={(patch) => onUpdateAsset(activeNoteAsset.id, patch)} />
          <button onClick={() => setNoteTarget(null)} className="text-[9px] text-slate-400 hover:text-slate-400">Close editor</button>
        </div>
      )}
    </div>
  );
}

function ScenarioTile({ verticalId, assets, onAddScenario, onRemove, onUpdateAsset }) {
  const meta = CATEGORY_META.find((c) => c.id === 'scenarios');
  const [name, setName] = useState('');
  const [format, setFormat] = useState('post');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const handleAdd = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onAddScenario(verticalId, { name: name.trim(), format, text: text.trim(), note: note.trim() });
      setName('');
      setFormat('post');
      setText('');
      setNote('');
    } finally { setBusy(false); }
  };

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <meta.icon className={`w-4 h-4 ${meta.color}`} />
        <span className="text-xs font-medium text-slate-200">{meta.label}</span>
        <span className="ml-auto text-[10px] text-slate-400 uppercase">{assets.length}</span>
      </div>
      <p className="text-[10px] text-slate-400 -mt-1">{meta.desc}</p>

      <div className="flex gap-1.5">
        <select
          value={format}
          onChange={(e) => setFormat(e.target.value)}
          className="text-[11px] bg-slate-900 border border-slate-700 rounded-md px-1.5 py-1.5 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]"
          title="Template format"
        >
          {SCENARIO_FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Template name (e.g. Midnight Deal Poster)"
          className="flex-1 min-w-0 text-[11px] bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-[var(--pctg-primary)]"
        />
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder="Template body — layout, elements, copy slots the Genie should fill (e.g. left-align headline slot, price stamp bottom right, logo top left, gradient bar mid…)"
        className="w-full text-[11px] bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-[var(--pctg-primary)] resize-y"
      />
      <div className="flex gap-1.5">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Comment / usage — what is this template for?"
          className="flex-1 min-w-0 text-[11px] bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-[var(--pctg-primary)]"
        />
        <button onClick={handleAdd} disabled={!text.trim() || busy} title="Add scenario template" className="text-[11px] px-2 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md disabled:opacity-50 shrink-0">
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
        </button>
      </div>

      {assets.length > 0 && (
        <div className="space-y-1 max-h-44 overflow-y-auto">
          {assets.map((a) => (
            <div key={a.id} className="bg-slate-900 border border-slate-800 rounded-md px-2 py-1.5 space-y-1">
              <div className="group flex items-center gap-1.5">
                <span className="text-[10px] text-cyan-300 font-medium uppercase px-1.5 py-0.5 rounded bg-cyan-400/10 shrink-0">{a.format || 'post'}</span>
                <span className="text-[11px] font-medium text-slate-200 truncate flex-1">{a.name}</span>
                <button onClick={() => onRemove(verticalId, 'scenarios', a.id)} className="text-slate-400 hover:text-rose-300 opacity-0 group-hover:opacity-100 transition-opacity"><Trash2 className="w-3 h-3" /></button>
              </div>
              {a.text && <p className="text-[10px] text-slate-400 whitespace-pre-wrap break-words max-h-16 overflow-y-auto">{a.text}</p>}
              <NoteEditor asset={a} onUpdate={(patch) => onUpdateAsset(a.id, patch)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TextTile({ verticalId, kind, assets, onAddText, onRemove, onUpdateAsset }) {
  const meta = CATEGORY_META.find((c) => c.id === kind);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const handleAdd = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onAddText(verticalId, kind, text.trim(), { note: note.trim() });
      setText('');
      setNote('');
    } finally { setBusy(false); }
  };

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <meta.icon className={`w-4 h-4 ${meta.color}`} />
        <span className="text-xs font-medium text-slate-200">{meta.label}</span>
        <span className="ml-auto text-[10px] text-slate-400 uppercase">{assets.length}</span>
      </div>
      <p className="text-[10px] text-slate-400 -mt-1">{meta.desc}</p>

      <div className="flex gap-1.5">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleAdd(); }}
          placeholder={kind === 'hashtags' ? '#PCTechGuy' : kind === 'styles' ? 'e.g. purple + black, bold Montserrat' : 'e.g. Built for nights like this'}
          className="flex-1 min-w-0 text-[11px] bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-[var(--pctg-primary)]"
        />
        <button onClick={handleAdd} disabled={!text.trim() || busy} className="text-[11px] px-2 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md disabled:opacity-50 shrink-0">
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
        </button>
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Comment / usage for the new item (optional)"
        className="w-full text-[10px] bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-300 placeholder-slate-600 focus:outline-none focus:border-[var(--pctg-primary)]"
      />

      {assets.length > 0 && (
        <div className="space-y-1 max-h-40 overflow-y-auto">
          {assets.map((a) => (
            <div key={a.id} className="bg-slate-900 border border-slate-800 rounded-md px-2 py-1.5 space-y-1">
              <div className="group flex items-center gap-1.5">
                <span className={`text-[11px] flex-1 truncate ${kind === 'hashtags' ? 'text-violet-300' : kind === 'styles' ? 'text-rose-300' : 'text-sky-300'}`}>{a.text}</span>
                <button onClick={() => onRemove(verticalId, kind, a.id)} className="text-slate-400 hover:text-rose-300 opacity-0 group-hover:opacity-100 transition-opacity"><Trash2 className="w-3 h-3" /></button>
              </div>
              <NoteEditor asset={a} onUpdate={(patch) => onUpdateAsset(a.id, patch)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function VerticalTab({ v, active, count, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${active ? 'bg-[var(--pctg-primary)] text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
    >
      {v.name}
      <span className={`ml-1.5 text-[10px] ${active ? 'text-white/80' : 'text-slate-500'}`}>{count}</span>
    </button>
  );
}

export default function BrandKitSection() {
  const [verticals, setVerticals] = useState(null);
  const [activeVertical, setActiveVertical] = useState('retail');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(true);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await (await fetch('/api/knowledge/brand-kit')).json();
      setVerticals(d.kit?.verticals || null);
      setMsg('');
    } catch (err) {
      setMsg(String(err?.message || err));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const verticalCount = (v) =>
    Object.values(v.assets || {}).reduce((n, arr) => n + (Array.isArray(arr) ? arr.length : 0), 0);

  const addText = async (vertical, kind, text, extra = {}, label) => {
    const res = await fetch('/api/knowledge/brand-kit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vertical, kind, text, ...extra }),
    });
    const d = await readKnowledgeResponse(res);
    if (d.error) { setMsg(d.error); return false; }
    setMsg(label || `Added ${kind} to ${vertical}`);
    load();
    return true;
  };

  const addScenario = async (vertical, scenario) => {
    return addText(vertical, 'scenarios', scenario.text, {
      name: scenario.name,
      format: scenario.format,
      note: scenario.note,
    }, `Added scenario template "${scenario.name || scenario.text.slice(0, 20)}" to ${vertical}`);
  };

  const upload = async (vertical, kind, files) => {
    try {
      const result = await uploadKnowledgeFiles('/api/knowledge/brand-kit', files, { vertical, kind, name: '', note: '' }, setMsg);
      await load();
      setMsg(`Added ${result.entries.length} ${kind} to ${vertical}${result.errors.length ? '. ' + result.errors.join('; ') : ''}`);
      return result.errors.length === 0;
    } catch (error) { setMsg(String(error?.message || error)); return false; }
  };

  const remove = async (vertical, kind, id) => {
    const res = await fetch(`/api/knowledge/brand-kit?vertical=${vertical}&kind=${kind}&id=${id}`, { method: 'DELETE' });
    const d = await readKnowledgeResponse(res);
    if (d.error) { setMsg(d.error); return; }
    setMsg('Asset removed');
    load();
  };

  const updateAsset = async (vertical, kind, id, patch) => {
    const res = await fetch('/api/knowledge/brand-kit', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vertical, kind, id, ...patch }),
    });
    const d = await readKnowledgeResponse(res);
    if (d.error) { setMsg(d.error); return false; }
    setMsg('Comment / usage saved');
    load();
    return true;
  };

  const saveMeta = async () => {
    setSavingMeta(true);
    try {
      const res = await fetch('/api/knowledge/brand-kit', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vertical: activeVertical, name: nameDraft.trim() || undefined, description: descDraft.trim() }),
      });
      const d = await readKnowledgeResponse(res);
      if (d.error) { setMsg(d.error); return; }
      setMsg('Vertical updated');
      setEditingName(false);
      load();
    } finally { setSavingMeta(false); }
  };

  const active = verticals?.[activeVertical];

  if (loading) {
    return (
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 flex items-center gap-2 text-xs text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading brand kit…
      </div>
    );
  }

  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-xl overflow-hidden">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between px-6 py-4 hover:bg-slate-800/30 transition-colors">
        <div className="flex items-center gap-3">
          <Palette className="w-4 h-4 text-[var(--pctg-primary)]" />
          <div className="text-left">
            <PanelLabel>Brand kit</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-0.5">Logos, images, taglines, hashtags, styles, overlays and scenario templates for each side of the business — Retail, Services, B2B. Tag every item with a comment / usage note.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] bg-[var(--pctg-primary)]/20 text-[var(--pctg-primary)] px-2 py-0.5 rounded-full">
            {verticals ? Object.values(verticals).reduce((n, v) => n + verticalCount(v), 0) : 0} assets
          </span>
          {open ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
        </div>
      </button>

      {open && (
        <div className="px-6 pb-6 space-y-4">
          {/* Vertical tabs */}
          <div className="flex flex-wrap gap-1.5">
            {verticals && Object.values(verticals).map((v) => (
              <VerticalTab key={v.id} v={v} active={activeVertical === v.id} count={verticalCount(v)} onClick={() => setActiveVertical(v.id)} />
            ))}
          </div>

          {/* Vertical meta (editable name + description) */}
          {active && (
            <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
              {editingName ? (
                <div className="space-y-2">
                  <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} placeholder="Vertical name" className="w-full text-xs bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                  <textarea value={descDraft} onChange={(e) => setDescDraft(e.target.value)} rows={2} placeholder="What does this side of the business cover?" className="w-full text-xs bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-300 focus:outline-none focus:border-[var(--pctg-primary)] resize-y" />
                  <div className="flex gap-2">
                    <button onClick={saveMeta} disabled={savingMeta} className="text-[11px] px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50">
                      {savingMeta ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Save
                    </button>
                    <button onClick={() => setEditingName(false)} className="text-[11px] px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5"><X className="w-3 h-3" /> Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-200">{active.name}</span>
                      <button onClick={() => { setNameDraft(active.name); setDescDraft(active.description || ''); setEditingName(true); }} className="text-slate-400 hover:text-slate-300"><Pencil className="w-3 h-3" /></button>
                    </div>
                    {active.description && <p className="text-[11px] text-slate-500 mt-0.5">{active.description}</p>}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Asset categories */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {CATEGORY_META.filter((c) => c.id !== 'scenarios').map((c) => (
              VISUAL_KINDS.has(c.id) ? (
                <VisualTile
                  key={c.id}
                  verticalId={activeVertical}
                  kind={c.id}
                  assets={active?.assets?.[c.id] || []}
                  onUpload={upload}
                  onRemove={remove}
                  onUpdateAsset={(id, patch) => updateAsset(activeVertical, c.id, id, patch)}
                />
              ) : (
                <TextTile
                  key={c.id}
                  verticalId={activeVertical}
                  kind={c.id}
                  assets={active?.assets?.[c.id] || []}
                  onAddText={addText}
                  onRemove={remove}
                  onUpdateAsset={(id, patch) => updateAsset(activeVertical, c.id, id, patch)}
                />
              )
            ))}
            <ScenarioTile
              verticalId={activeVertical}
              assets={active?.assets?.scenarios || []}
              onAddScenario={addScenario}
              onRemove={remove}
              onUpdateAsset={(id, patch) => updateAsset(activeVertical, 'scenarios', id, patch)}
            />
          </div>

          {msg && <div className="text-xs rounded-lg p-2 border border-slate-700 bg-slate-950 text-slate-300">{msg}</div>}
          <p className="text-[11px] text-slate-400">Everything here is injected into the Genie&apos;s prompts, the brand-proofing layer and the media generators — pick the vertical that matches the content you are creating. Scenario templates are the saved canvas layouts the Genie overlays onto posts, posters, videos and adverts.</p>
        </div>
      )}
    </div>
  );
}