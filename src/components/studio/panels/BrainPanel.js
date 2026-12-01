'use client';

import { readKnowledgeResponse, uploadKnowledgeFiles } from '@/lib/knowledgeUploadClient';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Loader2, RefreshCw, Brain, Upload, Link2, FileText, Trash2, ChevronDown, ChevronRight, FolderOpen, Image as ImageIcon, Video, File, Plus } from 'lucide-react';
import { PanelLabel, CopyBtn } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';
import BrandKitSection from './BrandKitSection.js';

function BriefBlock({ title, items, color }) {
  return (
    <div className="bg-slate-950 rounded-lg p-4">
      <span className="text-[10px] text-slate-500 uppercase tracking-wider">{title}</span>
      <ul className={`text-xs list-disc ml-4 mt-2 space-y-1 ${color}`}>
        {(items || []).map((it, i) => {
          let text = it;
          if (it && typeof it === 'object') {
            text = [it.product, it.reason, it.name, it.tone, it.pillar, it.format, it.demand, it.title, it.query, it.stockNote].filter((v) => v).join(' — ') || JSON.stringify(it);
          }
          return <li key={i}>{text}</li>;
        })}
      </ul>
    </div>
  );
}

function ManualEntry({ entry, onRemove }) {
  const typeIcons = { file: File, image: ImageIcon, video: Video, url: Link2, text: FileText, folder: FolderOpen };
  const TypeIcon = typeIcons[entry.type] || File;
  const typeColors = { file: 'text-slate-400', image: 'text-emerald-400', video: 'text-sky-400', url: 'text-amber-400', text: 'text-slate-300', folder: 'text-purple-400' };
  return (
    <div className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs group">
      <div className="flex items-center gap-2">
        <TypeIcon className={`w-3.5 h-3.5 ${typeColors[entry.type] || 'text-slate-400'}`} />
        <span className="font-medium text-slate-200 truncate flex-1">{entry.title || entry.name || entry.url}</span>
        <span className="text-[10px] text-slate-400 uppercase">{entry.type}</span>
        {entry.url && entry.type !== 'url' && entry.url.startsWith('/uploads/') && (
          <a href={entry.url} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-slate-400 text-[10px]">view</a>
        )}
        <button onClick={() => onRemove(entry.id)} className="opacity-0 group-hover:opacity-100 text-rose-400 hover:text-rose-300 transition-opacity ml-1">
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
      {entry.description && <p className="text-slate-500 mt-1 line-clamp-1">{entry.description}</p>}
      {entry.content && entry.type === 'url' && <p className="text-slate-500 mt-1 line-clamp-2">{entry.content.slice(0, 200)}</p>}
    </div>
  );
}

export default function BrainPanel() {
  const { copiedId, copyText } = useStudio();
  const [status, setStatus] = useState({ status: 'idle', data: null, error: '' });
  const [entries, setEntries] = useState([]);
  const [pulling, setPulling] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [brief, setBrief] = useState(null);
  const [msg, setMsg] = useState('');
  const [progress, setProgress] = useState(null);

  // Manual brain state
  const [manualEntries, setManualEntries] = useState([]);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTab, setManualTab] = useState('file');
  const [urlInput, setUrlInput] = useState('');
  const [urlTitle, setUrlTitle] = useState('');
  const [textInput, setTextInput] = useState('');
  const [textTitle, setTextTitle] = useState('');
  const [folderInput, setFolderInput] = useState('');
  const [folderTitle, setFolderTitle] = useState('');
  const [uploading, setUploading] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);

  const load = async () => {
    try {
      const d = await (await fetch('/api/knowledge/status')).json();
      setStatus({ status: 'done', data: d, error: '' });
      setBrief(d.brief);
      const itemsRes = await (await fetch('/api/knowledge/raw?cache=1')).json();
      setEntries(itemsRes.entries || []);
    } catch (err) { setStatus({ status: 'error', data: null, error: String(err?.message || err) }); }
  };

  const loadManual = async () => {
    try {
      const d = await (await fetch('/api/knowledge/manual')).json();
      setManualEntries(d.entries || []);
    } catch {}
  };

  useEffect(() => { load(); loadManual(); }, []);

  const pull = async () => {
    setPulling(true);
    setProgress({ label: 'Pulling live website, social, advert and post samples', value: 15 });
    setMsg('');
    try {
      setProgress({ label: 'Reading configured sources and local marketing files', value: 55 });
      const d = await (await fetch('/api/knowledge/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) })).json();
      setProgress({ label: 'Saving verified samples and refreshing the brand brain', value: 90 });
      setMsg(d.error || `Pulled ${d.site} website, ${d.facebook} Facebook, ${d.instagram} Instagram, ${d.localAds} local ad files, ${d.history} advert/post history, plus the PCTG Optimizer Pro & Crimson OS software products — ${d.added} new sample(s), ${d.total} total.`);
      load();
    } catch (err) { setMsg(String(err?.message || err)); }
    finally { setProgress(null); }
    setPulling(false);
  };

  const analyze = async () => {
    setAnalyzing(true);
    setProgress({ label: 'Analysing stored samples for recurring brand patterns', value: 35 });
    setMsg('');
    try {
      setProgress({ label: 'Distilling voice, audience, pillars and CTA guidance', value: 75 });
      const d = await (await fetch('/api/knowledge/analyze', { method: 'POST' })).json();
      if (d.error) setMsg(d.error);
      else setBrief(d.brief);
    } catch (err) { setMsg(String(err?.message || err)); }
    finally { setProgress(null); }
    setAnalyzing(false);
  };

  const uploadFiles = useCallback(async (files) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const result = await uploadKnowledgeFiles('/api/knowledge/manual', files, {}, setMsg);
      setMsg(`Added ${result.entries.length} file(s) to the brand brain${result.errors.length ? '. ' + result.errors.join('; ') : ''}`);
      loadManual();
    } catch (err) { setMsg(String(err?.message || err)); }
    finally { setUploading(false); }
  }, []);

  const handleFileDrop = useCallback((e) => {
    e.preventDefault();
    setDragOver(false);
    uploadFiles(Array.from(e.dataTransfer.files));
  }, [uploadFiles]);

  const handleFileSelect = useCallback((e) => {
    uploadFiles(Array.from(e.target.files));
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [uploadFiles]);

  const handleFolderSelect = useCallback((e) => {
    uploadFiles(Array.from(e.target.files));
    if (folderInputRef.current) folderInputRef.current.value = '';
  }, [uploadFiles]);

  const addUrl = async () => {
    if (!urlInput.trim()) return;
    setFetchingUrl(true);
    try {
      const res = await fetch('/api/knowledge/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'url', url: urlInput.trim(), title: urlTitle.trim() || undefined }),
      });
      const d = await readKnowledgeResponse(res);
      if (d.error) { setMsg(d.error); return; }
      setMsg('URL added to brand brain');
      setUrlInput('');
      setUrlTitle('');
      loadManual();
    } catch (err) { setMsg(String(err?.message || err)); }
    finally { setFetchingUrl(false); }
  };

  const addText = async () => {
    if (!textInput.trim()) return;
    try {
      const res = await fetch('/api/knowledge/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'text', content: textInput.trim(), title: textTitle.trim() || undefined }),
      });
      const d = await readKnowledgeResponse(res);
      if (d.error) { setMsg(d.error); return; }
      setMsg('Note added to brand brain');
      setTextInput('');
      setTextTitle('');
      loadManual();
    } catch (err) { setMsg(String(err?.message || err)); }
  };

  const addFolderNotes = async () => {
    if (!folderInput.trim()) return;
    try {
      const res = await fetch('/api/knowledge/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'folder', content: folderInput.trim(), title: folderTitle.trim() || 'Folder notes' }),
      });
      const d = await readKnowledgeResponse(res);
      if (d.error) { setMsg(d.error); return; }
      setMsg('Folder notes added to brand brain');
      setFolderInput('');
      setFolderTitle('');
      loadManual();
    } catch (err) { setMsg(String(err?.message || err)); }
  };

  const removeManual = async (id) => {
    try {
      await fetch(`/api/knowledge/manual?id=${id}`, { method: 'DELETE' });
      loadManual();
    } catch {}
  };

  return (
    <div className="space-y-6">
      {/* Pull & Analyze */}
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <PanelLabel>Brand brain — learn from your past marketing</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">Pulls your website pages, Facebook posts, Instagram captions, every advert studio job, published posts — plus your ad files in the local <span className="font-mono">marketing</span> folder and the PCTG Optimizer Pro &amp; Crimson OS software products — then distils a reusable brand brief that tunes every AI generator in this studio.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={pull} disabled={pulling} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
              {pulling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} {pulling ? 'Pulling…' : 'Pull samples'}
            </button>
            <button onClick={analyze} disabled={analyzing || (status.data?.rawCount || 0) < 3} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50">
              {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />} {analyzing ? 'Learning…' : 'Learn brand voice'}
            </button>
          </div>
        </div>
        {status.data && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Website</span>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">{status.data.website ? '✓' : 'offline'}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Facebook</span>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">{status.data.facebook ? '✓' : 'offline'}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Instagram</span>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">{status.data.instagram ? '✓' : 'offline'}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Local ad files</span>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">{status.data.localAds ? `${status.data.localAdsCount}` : '—'}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Adverts / posts</span>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">{status.data.historyCount}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Samples stored</span>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">{status.data.rawCount}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Manual items</span>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">{manualEntries.length}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Software products</span>
              <div className="text-sm font-semibold text-slate-200 mt-0.5">Optimizer Pro · Crimson OS</div>
            </div>
          </div>
        )}
        {status.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{status.error}</div>}
        {progress && (
          <div className="rounded-lg border border-[var(--pctg-primary)]/30 bg-[var(--pctg-primary)]/10 p-3">
            <div className="flex items-center justify-between text-xs text-[#b6e0ff]"><span>{progress.label}</span><span>{progress.value}%</span></div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-[var(--pctg-primary)] transition-all duration-500" style={{ width: `${progress.value}%` }} /></div>
          </div>
        )}
        {msg && <div className={`text-xs rounded-lg p-2 border ${msg.startsWith('Added') || msg.startsWith('URL') || msg.startsWith('Note') || msg.startsWith('Folder') || msg.startsWith('Pulled') || msg === 'done' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>{msg}</div>}
        <p className="text-[11px] text-slate-500">If Facebook / Instagram show offline, add the tokens in Settings. Facebook pulls use your page token (or user token). Instagram uses your Instagram business account. Local ad files are read from <span className="font-mono">{status.data?.localDir || 'marketing'}</span> — set <span className="font-mono">MARKETING_DIR</span> in .env.local to change it. Publisher (.pub) text, ad copy files and advert/post/video history are all ingested automatically.</p>
      </div>

      {/* Manual Brain Upload */}
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl overflow-hidden">
        <button onClick={() => setManualOpen(!manualOpen)} className="w-full flex items-center justify-between px-6 py-4 hover:bg-slate-800/30 transition-colors">
          <div className="flex items-center gap-3">
            <Upload className="w-4 h-4 text-[var(--pctg-primary)]" />
            <div className="text-left">
              <PanelLabel>Manual brand knowledge</PanelLabel>
              <p className="text-[11px] text-slate-500 mt-0.5">Add files, images, videos, web pages and notes to increase the Genie&apos;s knowledge of your brand</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {manualEntries.length > 0 && <span className="text-[10px] bg-[var(--pctg-primary)]/20 text-[var(--pctg-primary)] px-2 py-0.5 rounded-full">{manualEntries.length}</span>}
            {manualOpen ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
          </div>
        </button>

        {manualOpen && (
          <div className="px-6 pb-6 space-y-4">
            {/* Tab selector */}
            <div className="flex gap-1 bg-slate-950 rounded-lg p-1">
              {[
                { id: 'file', label: 'Files & Images', icon: Upload },
                { id: 'url', label: 'Web URL', icon: Link2 },
                { id: 'text', label: 'Text Note', icon: FileText },
                { id: 'folder', label: 'Folder Notes', icon: FolderOpen },
              ].map(({ id, label, icon: Icon }) => (
                <button key={id} onClick={() => setManualTab(id)} className={`flex-1 flex items-center justify-center gap-1.5 text-xs py-2 rounded-md transition-colors ${manualTab === id ? 'bg-slate-800 text-slate-200' : 'text-slate-500 hover:text-slate-300'}`}>
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>

            {/* File upload tab */}
            {manualTab === 'file' && (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleFileDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-all ${dragOver ? 'border-[var(--pctg-primary)] bg-[var(--pctg-primary)]/10' : 'border-slate-700 hover:border-slate-600 bg-slate-950'}`}
              >
                <input ref={fileInputRef} type="file" multiple onChange={handleFileSelect} className="hidden" accept="image/*,video/*,.txt,.md,.html,.htm,.csv,.xml,.json,.js,.ts,.jsx,.tsx,.css,.py,.yaml,.yml,.pub,.pdf" />
                {uploading ? (
                  <div className="flex items-center justify-center gap-2 text-sm text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" /> Uploading…
                  </div>
                ) : (
                  <>
                    <Upload className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                    <p className="text-sm text-slate-400">Drop files here or click to browse</p>
                    <p className="text-[11px] text-slate-400 mt-1">Images, videos, text files, code — up to 50MB each</p>
                  </>
                )}
              </div>
            )}

            {/* URL tab */}
            {manualTab === 'url' && (
              <div className="space-y-3">
                <input value={urlTitle} onChange={(e) => setUrlTitle(e.target.value)} placeholder="Title (optional)" className="w-full text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-slate-700" />
                <div className="flex gap-2">
                  <input value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="https://example.com/page" className="flex-1 text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-slate-700" />
                  <button onClick={addUrl} disabled={!urlInput.trim() || fetchingUrl} className="text-xs px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap">
                    {fetchingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} Add URL
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">The page content will be extracted and added to your brand knowledge.</p>
              </div>
            )}

            {/* Text note tab */}
            {manualTab === 'text' && (
              <div className="space-y-3">
                <input value={textTitle} onChange={(e) => setTextTitle(e.target.value)} placeholder="Title (optional)" className="w-full text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-slate-700" />
                <textarea value={textInput} onChange={(e) => setTextInput(e.target.value)} rows={5} placeholder="Add notes about your brand, products, competitors, target audience, tone guidelines, anything that helps the Genie understand your business better…" className="w-full text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-slate-700 resize-y" />
                <button onClick={addText} disabled={!textInput.trim()} className="text-xs px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg flex items-center gap-1.5 disabled:opacity-50">
                  <Plus className="w-3.5 h-3.5" /> Add note
                </button>
              </div>
            )}

            {/* Folder notes tab */}
            {manualTab === 'folder' && (
              <div className="space-y-3">
                <p className="text-[11px] text-slate-500">Describe a folder of brand materials — list file names, contents, key details from brochures, spec sheets, or any docs you have locally.</p>
                <input value={folderTitle} onChange={(e) => setFolderTitle(e.target.value)} placeholder="Folder / collection title" className="w-full text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-slate-700" />
                <textarea value={folderInput} onChange={(e) => setFolderInput(e.target.value)} rows={5} placeholder="e.g. PCTG Brochure 2025: Contains product lineup, pricing tiers, warranty info, key selling points…" className="w-full text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-slate-700 resize-y" />
                <div className="flex gap-2">
                  <button onClick={addFolderNotes} disabled={!folderInput.trim()} className="text-xs px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg flex items-center gap-1.5 disabled:opacity-50">
                    <Plus className="w-3.5 h-3.5" /> Add notes
                  </button>
                  <label className="text-xs px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg flex items-center gap-1.5 cursor-pointer">
                    <FolderOpen className="w-3.5 h-3.5" /> Or upload folder files
                    <input ref={folderInputRef} type="file" multiple webkitdirectory="true" onChange={handleFolderSelect} className="hidden" />
                  </label>
                </div>
              </div>
            )}

            {/* Manual entries list */}
            {manualEntries.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider">Added to brain ({manualEntries.length})</span>
                  <span className="text-[10px] text-slate-400">These are injected into every AI generator</span>
                </div>
                <div className="space-y-1.5 max-h-64 overflow-y-auto">
                  {manualEntries.slice().reverse().map((e) => (
                    <ManualEntry key={e.id} entry={e} onRemove={removeManual} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Brand Kit */}
      <BrandKitSection />

      {/* Brand Brief */}
      {brief && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <PanelLabel>Brand brief (used by all generators)</PanelLabel>
            <CopyBtn id="brain-brief" text={JSON.stringify(brief, null, 2)} copiedId={copiedId} onCopy={copyText} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="bg-slate-950 rounded-lg p-4">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Voice</span>
              <p className="text-sm text-slate-200 mt-1">{brief.voice}</p>
              <div className="text-xs text-slate-400 mt-2"><span className="text-slate-500">Audience:</span> {brief.audience}</div>
            </div>
            <BriefBlock title="Tones" items={brief.tones} color="text-slate-300" />
            <BriefBlock title="Content pillars" items={brief.pillars} color="text-[#8ecbff]" />
            <BriefBlock title="Post formats that recur" items={brief.formats} color="text-sky-300" />
            <BriefBlock title="Do" items={brief.doList} color="text-emerald-300" />
            <BriefBlock title="Avoid" items={brief.dontList} color="text-rose-300" />
          </div>
          <div className="bg-slate-950 rounded-lg p-4">
            <span className="text-[10px] text-slate-500 uppercase tracking-wider">CTA style</span>
            <p className="text-sm text-slate-300 mt-1">{brief.cta}</p>
          </div>
        </div>
      )}

      {/* Stored samples */}
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-3">
        <PanelLabel>Stored samples ({entries.length})</PanelLabel>
        {entries.length === 0 && <p className="text-[11px] text-slate-500">Nothing pulled yet — press &quot;Pull samples&quot;.</p>}
        <div className="space-y-1.5">
          {entries.slice().reverse().slice(0, 25).map((e, i) => (
            <div key={i} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs">
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span className="uppercase text-slate-400">{e.channel}</span>
                <span className="truncate flex-1">{e.source}</span>
                {e.date && <span className="whitespace-nowrap">{e.date.slice(0, 10)}</span>}
              </div>
              <p className="text-slate-300 mt-1 line-clamp-2">{e.text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
