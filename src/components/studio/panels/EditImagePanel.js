'use client';

import { Eraser, Paintbrush, Scissors, Loader2, ImagePlus, X, Trash2, ExternalLink, Download, Check, Copy, RefreshCw } from 'lucide-react';
import { PanelLabel, StepBadge, PreviousCreations } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

const EDITOR_MODES = [
  { id: 'remove-bg', label: 'Remove Background', icon: Eraser, desc: 'Strip the background from any product or portrait photo — get a clean transparent PNG.' },
  { id: 'generate-bg', label: 'AI Background Generator', icon: Paintbrush, desc: 'Replace the background with a new AI-generated scene. Describe what you want (e.g. "modern office desk, soft lighting").' },
  { id: 'edit-bg', label: 'Edit Background', icon: Scissors, desc: 'Swap the background for a specific scene or colour while keeping the foreground subject intact.' },
];

export default function EditImagePanel() {
  const { editorImage, setEditorImage, editorUploading, editorMode, setEditorMode, editorPrompt, setEditorPrompt, editorBusy, editorResult, setEditorResult, editorError, setEditorError, uploadEditorImage, processEditorImage, copiedId, copyText } = useStudio();
  const modeMeta = EDITOR_MODES.find((m) => m.id === editorMode) || EDITOR_MODES[0];
  const ModeIcon = modeMeta.icon;

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-5">
        <PanelLabel>Image Editor</PanelLabel>

        {/* Step 1 — choose operation */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <StepBadge n="1" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Choose operation</span>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            {EDITOR_MODES.map((m) => {
              const Icon = m.icon;
              const active = editorMode === m.id;
              return (
                <button key={m.id} type="button" onClick={() => { setEditorMode(m.id); setEditorResult(null); setEditorError(''); }}
                  className={`text-left rounded-xl px-4 py-3 border transition-colors ${active ? 'bg-[var(--pctg-primary)] border-[var(--pctg-primary)] text-white shadow-[0_0_12px_var(--pctg-shadow)]' : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'}`}>
                  <div className="flex items-center gap-2 mb-1">
                    <Icon className="w-4 h-4" />
                    <span className="text-sm font-semibold">{m.label}</span>
                  </div>
                  <div className={`text-xs leading-snug ${active ? 'text-white/80' : 'text-slate-500'}`}>{m.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2 — upload image */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <StepBadge n="2" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Upload image</span>
          </div>
          {editorImage ? (
            <div className="flex items-center gap-4 bg-slate-800/50 rounded-lg p-3">
              <img src={editorImage.url} alt="Source" className="w-20 h-20 object-cover rounded-md border border-slate-700" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-200 truncate">{editorImage.name}</p>
                <p className="text-[11px] text-slate-500">Ready to process</p>
              </div>
              <button type="button" onClick={() => { setEditorImage(null); setEditorResult(null); setEditorError(''); }} className="text-slate-500 hover:text-rose-400"><X className="w-4 h-4" /></button>
            </div>
          ) : (
            <label className="flex items-center gap-3 px-5 py-8 border-2 border-dashed border-slate-700 rounded-xl cursor-pointer hover:border-[var(--pctg-primary)]/50 hover:bg-[var(--pctg-primary)]/5 transition-colors">
              {editorUploading ? (
                <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
              ) : (
                <ImagePlus className="w-6 h-6 text-slate-400" />
              )}
              <div>
                <p className="text-sm text-slate-300 font-medium">{editorUploading ? 'Uploading…' : 'Click to upload or drag & drop'}</p>
                <p className="text-xs text-slate-500 mt-0.5">PNG, JPG, WebP — up to 20 MB</p>
              </div>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadEditorImage(f); e.target.value = ''; }} />
            </label>
          )}
        </div>

        {/* Step 3 — prompt (if needed) */}
        {editorMode !== 'remove-bg' && (
          <div>
            <div className="flex items-center gap-2 mb-3">
              <StepBadge n="3" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Describe the new background</span>
            </div>
            <textarea value={editorPrompt} onChange={(e) => setEditorPrompt(e.target.value)}
              placeholder={editorMode === 'generate-bg'
                ? 'e.g. clean white studio, soft gradient, professional product photography lighting'
                : 'e.g. modern office desk with plants, warm natural light'}
              className="w-full h-24 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] transition-colors resize-none" />
            <p className="text-[11px] text-slate-500 mt-1">The AI will keep your foreground subject and replace everything behind it.</p>
          </div>
        )}

        {/* Action button */}
        <div className="flex items-center gap-3 border-t border-slate-800 pt-4">
          <StepBadge n={editorMode === 'remove-bg' ? '3' : '4'} />
          <button type="button" onClick={processEditorImage} disabled={!editorImage || editorBusy}
            className="flex items-center gap-2 px-5 py-2.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-white rounded-lg text-sm font-medium disabled:opacity-50 transition-colors">
            {editorBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ModeIcon className="w-4 h-4" />}
            {editorBusy ? 'Processing…' : modeMeta.label}
          </button>
          {editorResult && (
            <button type="button" onClick={() => { setEditorResult(null); setEditorError(''); }} className="text-xs text-slate-500 hover:text-rose-400 flex items-center gap-1.5">
              <Trash2 className="w-3.5 h-3.5" /> Clear result
            </button>
          )}
        </div>
      </div>

      {/* Error */}
      {editorError && (
        <div className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 whitespace-pre-wrap">{editorError}</div>
      )}

      {/* Result */}
      {editorResult && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <PanelLabel>Result</PanelLabel>
            <div className="flex items-center gap-2">
              <a href={editorResult.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs text-[var(--pctg-primary)] hover:text-[#e0313f]">
                <ExternalLink className="w-3.5 h-3.5" /> Open full size
              </a>
              <a href={editorResult.url} download className="inline-flex items-center gap-1.5 text-xs text-[var(--pctg-primary)] hover:text-[#e0313f]">
                <Download className="w-3.5 h-3.5" /> Download
              </a>
              <button onClick={() => copyText('editor-result', window.location.origin + editorResult.url)} className="inline-flex items-center gap-1.5 text-xs text-[var(--pctg-primary)] hover:text-[#e0313f]">
                {copiedId === 'editor-result' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {copiedId === 'editor-result' ? 'Copied' : 'Copy link'}
              </button>
            </div>
          </div>
          <div className="flex gap-4">
            {/* Original */}
            <div className="flex-1">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-2">Original</p>
              <div className="rounded-lg border border-slate-700 bg-slate-950 overflow-hidden">
                <img src={editorImage?.url} alt="Original" className="w-full object-contain max-h-[420px]" />
              </div>
            </div>
            {/* Result */}
            <div className="flex-1">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-2">{modeMeta.label}</p>
              <div className="rounded-lg border border-slate-700 bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)] bg-[length:16px_16px] overflow-hidden">
                <img src={editorResult.url} alt="Result" className="w-full object-contain max-h-[420px]" />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">Use this result as input for further editing:</span>
            <button type="button" onClick={() => { setEditorImage({ url: editorResult.url, name: 'previous-result.png' }); setEditorResult(null); setEditorError(''); }}
              className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> Chain edit
            </button>
          </div>
        </div>
      )}

      <PreviousCreations kind="image" match="bgrm" limit={8} />
      <PreviousCreations kind="image" match="ai-bg" limit={8} />
    </div>
  );
}
