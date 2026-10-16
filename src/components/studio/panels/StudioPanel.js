'use client';

import { Server, ImagePlus, X, Paperclip, StopCircle, Play, Trash2 } from 'lucide-react';
import { PButton } from '../../pctg-ui.js';
import { StepBadge, EmptyState, RunCard, PreviousCreations } from '../StudioUi.js';
import { IMAGE_SIZES, POSTER_SIZES, VIDEO_PRESETS, VIDEO_RESOLUTIONS, KOKORO_VOICES, STUDIO_CTA, fmtMb } from '../constants.js';
import { useStudio } from '../StudioContext.js';

export default function StudioPanel() {
  const {
    activeTab, activeTabMeta, health,
    prompt, setPrompt,
    imageOpts, setImageOpts,
    videoOpts, setVideoOpts, videoPreset, videoMaxLen, videoEstMb, videoOverLimit, selectVideoPreset,
    audioOpts, setAudioOpts,
    posterOpts, setPosterOpts,
    workflowJson, setWorkflowJson, injectCustom, setInjectCustom,
    studioRefImage, setStudioRefImage, studioRefUploading, uploadStudioRef,
    runs, setRuns, cancelRun, handleStudioGenerate,
    assetUrl, copiedId, copyText, lastDoneRunId,
  } = useStudio();

  const visibleRuns = runs.filter((r) => r.mode === activeTab);

  return (
    <>
      {health.comfy === false && (
        <div className="border border-amber-500/30 bg-amber-500/10 rounded-xl p-4 flex items-start gap-3">
          <Server className="w-5 h-5 text-amber-400 mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-medium text-amber-300">ComfyUI is offline</p>
            <p className="text-xs text-amber-400/80 mt-1">Image, video, poster and custom workflow generation need ComfyUI running. Start it from the ComfyUI folder, then click the ComfyUI status pill in the menu bar to confirm it's connected.</p>
          </div>
        </div>
      )}
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6">
        <form onSubmit={handleStudioGenerate} className="space-y-4">
          <div className="flex items-center gap-2">
            <StepBadge n="1" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">What to generate</span>
          </div>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)}
            placeholder={`Describe what you want to generate in the ${activeTabMeta.name.toLowerCase()}…`}
            className="w-full h-28 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] transition-colors resize-none" />

          <div className="border-t border-slate-800 pt-4 flex items-center gap-2">
            <StepBadge n="2" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Settings &amp; style</span>
          </div>

          {activeTab === 'image' && (
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Model type</label>
                <div className="flex gap-1 mt-1">
                  {[
                    { id: 'grok', label: 'Grok Imagine (best)' },
                    { id: 'flux', label: 'Flux' },
                    { id: 'sd', label: 'SD1.5 / SDXL' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      title={
                        p.id === 'grok'
                          ? 'Measured 2026-10-16: 14.7s per 1024px image, and the only model of the four that rendered accurate, legible hardware text. Uses the xAI API.'
                          : p.id === 'flux'
                            ? 'Local FLUX checkpoints. Fast but lower fidelity, and a local model has been measured inventing brand logos on PC shots.'
                            : 'Local SDXL checkpoints. Slowest and the weakest of the four - prefer Grok for build images.'
                      }
                      onClick={() => setImageOpts((o) => ({ ...o, provider: p.id, preset: p.id === 'sd' ? 'sd' : 'flux', steps: p.id === 'sd' ? 28 : 4 }))}
                      className={`flex-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors ${(imageOpts.provider || 'grok') === p.id ? 'bg-[var(--pctg-primary)] text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Size</label>
                <select value={imageOpts.size} onChange={(e) => setImageOpts((o) => ({ ...o, size: e.target.value }))} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                  {IMAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Steps: {imageOpts.steps}</label>
                <input type="range" min="1" max="60" value={imageOpts.steps} onChange={(e) => setImageOpts((o) => ({ ...o, steps: e.target.value }))} className="w-full mt-2 accent-[var(--pctg-primary)]" />
              </div>
            </div>
          )}

          {activeTab === 'poster' && (
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Headline text</label>
                <input value={posterOpts.text} onChange={(e) => setPosterOpts((o) => ({ ...o, text: e.target.value }))} placeholder="Leave blank to use the image prompt" className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Size</label>
                <select value={posterOpts.size} onChange={(e) => setPosterOpts((o) => ({ ...o, size: e.target.value }))} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                  {POSTER_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Position</label>
                <select value={posterOpts.position} onChange={(e) => setPosterOpts((o) => ({ ...o, position: e.target.value }))} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                  {['top', 'center', 'bottom'].map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Text size (% of height): {posterOpts.fontSize}%</label>
                <input type="range" min="0.5" max="50" step="0.5" value={posterOpts.fontSize} onChange={(e) => setPosterOpts((o) => ({ ...o, fontSize: e.target.value }))} className="w-full mt-2 accent-[var(--pctg-primary)]" />
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Text colour</label>
                <input type="color" value={posterOpts.color} onChange={(e) => setPosterOpts((o) => ({ ...o, color: e.target.value }))} className="w-full mt-1 h-8 bg-slate-800 border border-slate-700 rounded-md p-1" />
              </div>
            </div>
          )}

          {activeTab === 'video' && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {VIDEO_PRESETS.map((p) => (
                  <button key={p.id} type="button" onClick={() => selectVideoPreset(p.id)} className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${videoOpts.preset === p.id ? 'bg-[var(--pctg-primary)] text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}>
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs text-slate-400 uppercase tracking-wider">1 · Resolution</label>
                  <select value={videoOpts.resolution} onChange={(e) => setVideoOpts((o) => ({ ...o, resolution: e.target.value }))} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                    {videoPreset.res.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1">{VIDEO_RESOLUTIONS.find((r) => r.value === videoOpts.resolution)?.note}</p>
                </div>
                <div>
                  <label className="text-xs text-slate-400 uppercase tracking-wider">2 · FPS</label>
                  <select value={videoOpts.fps} onChange={(e) => setVideoOpts((o) => ({ ...o, fps: Number(e.target.value) }))} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                    {videoPreset.fps.map((f) => <option key={f} value={f}>{f} fps</option>)}
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1">Wan renders at 16 fps; other rates are re-encoded to match.</p>
                </div>
                <div>
                  <label className="text-xs text-slate-400 uppercase tracking-wider">3 · Length: {Number(videoOpts.length)} s</label>
                  <input type="range" min="1" max={videoMaxLen} step="0.5" value={Number(videoOpts.length)} onChange={(e) => setVideoOpts((o) => ({ ...o, length: e.target.value }))} className="w-full mt-2 accent-[var(--pctg-primary)]" />
                  <p className="text-[10px] text-slate-500 mt-1">≈ {Math.round(Number(videoOpts.length) * 16 / 8) * 8} frames generated.</p>
                </div>
              </div>
              <div className={`flex items-center gap-2 text-xs rounded-md border px-3 py-2 ${videoOverLimit ? 'border-rose-500/40 bg-rose-500/10 text-rose-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>
                <span className={videoOverLimit ? 'text-rose-300' : 'text-slate-400'}>Est. file size ≈</span>
                <span className="font-semibold">{fmtMb(videoEstMb)}</span>
                {videoPreset.maxMb < Infinity && (
                  <span>{videoOverLimit ? `Exceeds ${videoPreset.label}'s ${fmtMb(videoPreset.maxMb)} cap — lower resolution, fps or length.` : `Fits ${videoPreset.label}'s ${fmtMb(videoPreset.maxMb)} cap.`}</span>
                )}
              </div>
              <p className="text-[10px] text-slate-500">{videoPreset.note}</p>
            </div>
          )}

          {activeTab === 'audio' && (
            <div className="space-y-3 max-w-md">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <input id="amTts" type="radio" name="audioMode" checked={audioOpts.mode === 'tts'} onChange={() => setAudioOpts((o) => ({ ...o, mode: 'tts' }))} className="accent-[var(--pctg-primary)]" />
                <label htmlFor="amTts" className="cursor-pointer">Speech (TTS)</label>
                <input id="amMusic" type="radio" name="audioMode" checked={audioOpts.mode === 'music'} onChange={() => setAudioOpts((o) => ({ ...o, mode: 'music' }))} className="accent-[var(--pctg-primary)] ml-3" />
                <label htmlFor="amMusic" className="cursor-pointer">Music (ACE-Step)</label>
              </div>
              {audioOpts.mode === 'tts' && (
                <div>
                  <label className="text-xs text-slate-400 uppercase tracking-wider">Voice</label>
                  <select value={audioOpts.voice} onChange={(e) => setAudioOpts((o) => ({ ...o, voice: e.target.value }))} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                    {KOKORO_VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">Defaults to the voice set in Settings → Genie voice. Override per-generation above.</p>
                </div>
              )}
              {audioOpts.mode === 'music' && (
                <div>
                  <label className="text-xs text-slate-400 uppercase tracking-wider">Duration (seconds)</label>
                  <input type="number" min="1" max="60" value={audioOpts.duration} onChange={(e) => setAudioOpts((o) => ({ ...o, duration: e.target.value }))} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                  <p className="text-[11px] text-slate-500 mt-1">Prompt = music tags, e.g. "epic cinematic tech music, driving drums".</p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'custom' && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <input id="inject" type="checkbox" checked={injectCustom} onChange={(e) => setInjectCustom(e.target.checked)} className="accent-[var(--pctg-primary)]" />
                <label htmlFor="inject" className="cursor-pointer">Auto-inject prompt, random seed and checkpoint into the workflow</label>
              </div>
              <textarea value={workflowJson} onChange={(e) => setWorkflowJson(e.target.value)} spellCheck={false}
                className="w-full h-64 bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-emerald-300 placeholder-slate-600 focus:outline-none focus:border-[var(--pctg-primary)] resize-none"
                placeholder="Paste your workflow JSON here…" />
            </div>
          )}

          {activeTab !== 'audio' && activeTab !== 'custom' && (
            <div className="border-t border-slate-800 pt-4">
              <div className="flex items-center gap-2 mb-2">
                <ImagePlus className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Reference image (optional)</span>
              </div>
              {studioRefImage ? (
                <div className="flex items-center gap-3 bg-slate-800/50 rounded-lg p-2">
                  <img src={studioRefImage.url} alt="Reference" className="w-16 h-16 object-cover rounded-md" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-slate-300 truncate">{studioRefImage.name}</p>
                    <p className="text-[11px] text-slate-500">Attached as reference</p>
                  </div>
                  <button type="button" onClick={() => setStudioRefImage(null)} className="text-slate-500 hover:text-rose-400"><X className="w-4 h-4" /></button>
                </div>
              ) : (
                <label className="flex items-center gap-2 px-4 py-3 border border-dashed border-slate-700 rounded-lg cursor-pointer hover:border-[var(--pctg-primary)]/50 hover:bg-[var(--pctg-primary)]/5 transition-colors">
                  <Paperclip className="w-4 h-4 text-slate-400" />
                  <span className="text-xs text-slate-400">{studioRefUploading ? 'Uploading…' : 'Attach a reference image to guide the generation'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadStudioRef(f); e.target.value = ''; }} />
                </label>
              )}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-slate-800 pt-4">
            <div className="flex items-center gap-3">
              <StepBadge n="3" />
              {visibleRuns.some((r) => r.status === 'running' || r.status === 'queued' || r.status === 'finalizing') ? (
                <button type="button" onClick={() => { const active = visibleRuns.find((r) => r.status === 'running' || r.status === 'queued' || r.status === 'finalizing'); if (active) cancelRun(active); }} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 hover:bg-rose-500/25 hover:text-rose-300 transition-colors text-sm font-medium">
                  <StopCircle className="w-4 h-4" /> Stop Generation
                </button>
              ) : (
                <PButton type="submit"><Play className="w-4 h-4" /> {STUDIO_CTA[activeTab] || 'Generate'}</PButton>
              )}
            </div>
            {visibleRuns.length > 0 && (
              <button type="button" onClick={() => setRuns((prev) => prev.filter((r) => r.mode !== activeTab))} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /> Clear results</button>
            )}
          </div>
        </form>
      </div>

      <div className="space-y-4">
        {visibleRuns.length === 0 && <EmptyState />}
        {visibleRuns.map((r) => <RunCard key={r.id} run={r} assetUrl={assetUrl} copiedId={copiedId} onCopy={copyText} onCancel={cancelRun} />)}
        {activeTab === 'image' && <PreviousCreations kind="image" refreshKey={lastDoneRunId} />}
        {activeTab === 'poster' && <PreviousCreations kind="image" refreshKey={lastDoneRunId} />}
        {activeTab === 'video' && <PreviousCreations kind="video" refreshKey={lastDoneRunId} />}
        {activeTab === 'audio' && <PreviousCreations kind="audio" refreshKey={lastDoneRunId} />}
      </div>
    </>
  );
}
