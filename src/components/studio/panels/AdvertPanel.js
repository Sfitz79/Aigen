'use client';

import { Loader2, Play, Square, Wand2, Download } from 'lucide-react';
import { PButton } from '../../pctg-ui.js';
import { PanelLabel, CopyBtn, StageChip, PreviousCreations } from '../StudioUi.js';
import { VIDEO_RESOLUTIONS, KOKORO_VOICES, ADVERT_STAGES } from '../constants.js';
import { useStudio } from '../StudioContext.js';

export default function AdvertPanel() {
  const { advert, setAdvert, startAdvert, cancelAdvert, copiedId, copyText, jumpToPoster } = useStudio();
  const f = advert.form;
  const setForm = (patch) => setAdvert((prev) => ({ ...prev, form: { ...prev.form, ...patch } }));
  const job = advert.job;
  const isRunning = job && (job.stageStatus === 'queued' || job.stageStatus === 'running' || ['script', 'video', 'music', 'voice', 'mux'].includes(job.stage) && job.stageStatus === 'running');
  const advertResult = advert.job?.result;

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Create a video advert</PanelLabel>
        {f.referenceImage && (
          <div className="flex items-center gap-3 rounded-lg border border-[var(--pctg-primary)]/30 bg-[var(--pctg-primary)]/10 p-3">
            <img src={f.referenceImage} alt="Generated PC build reference" className="h-16 w-24 rounded object-cover border border-slate-700" />
            <div className="text-xs text-slate-300">
              <div className="font-medium text-[#b6e0ff]">Builder mockup attached</div>
              <div className="text-slate-400 mt-0.5">The advert brief will preserve this build's visual identity and factual component list.</div>
            </div>
          </div>
        )}
        <form onSubmit={startAdvert} className="space-y-4">
          <div>
            <label className="text-xs text-slate-400 uppercase tracking-wider">Topic / product to advertise</label>
            <input value={f.prompt} onChange={(e) => setForm({ prompt: e.target.value })} placeholder="e.g. RTX 5070 gaming PC from £1,499, free build &amp; testing, 2-year warranty" className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] text-sm" />
          </div>
          <div>
            <label className="text-xs text-slate-400 uppercase tracking-wider flex items-center justify-between">
              <span>Voiceover script</span>
              <span className="normal-case font-normal">
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={f.autoScript} onChange={(e) => setForm({ autoScript: e.target.checked })} className="accent-[var(--pctg-primary)]" /> Auto-write script</label>
              </span>
            </label>
            <textarea value={f.script} disabled={f.autoScript} onChange={(e) => setForm({ script: e.target.value })} rows={3}
              placeholder={f.autoScript ? 'The AI will write a short voiceover script from your topic.' : 'Write the voiceover script yourself…'}
              className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] text-sm resize-none disabled:opacity-50" />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider">Resolution</label>
              <select value={f.size} onChange={(e) => setForm({ size: e.target.value })} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                {VIDEO_RESOLUTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider">Frames: {f.length}</label>
              <input type="range" min="17" max="121" step="8" value={f.length} onChange={(e) => setForm({ length: e.target.value })} className="w-full mt-2 accent-[var(--pctg-primary)]" />
            </div>
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider">Steps: {f.steps}</label>
              <input type="range" min="5" max="40" value={f.steps} onChange={(e) => setForm({ steps: e.target.value })} className="w-full mt-2 accent-[var(--pctg-primary)]" />
            </div>
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider flex items-center gap-2 mt-1"><input type="checkbox" checked={f.music} onChange={(e) => setForm({ music: e.target.checked })} className="accent-[var(--pctg-primary)]" /> Background music</label>
              {f.music && <input value={f.musicPrompt} onChange={(e) => setForm({ musicPrompt: e.target.value })} placeholder="Music style (defaults to epic tech)" className="w-full mt-2 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />}
            </div>
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider">Voiceover voice</label>
              <select value={f.voice} onChange={(e) => setForm({ voice: e.target.value })} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                {KOKORO_VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <PButton type="submit" disabled={isRunning}>
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} {isRunning ? 'Generating…' : 'Generate advert'}
            </PButton>
            {isRunning && <button type="button" onClick={cancelAdvert} className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm flex items-center gap-2"><Square className="w-4 h-4" /> Cancel</button>}
            <span className="text-xs text-slate-500">Video (Wan) + music (ACE-Step) + voice (TTS) → MP4</span>
          </div>
        </form>
      </div>

      {job && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            {ADVERT_STAGES.map((s) => <StageChip key={s.id} stage={s.id} stages={job.stages} />)}
          </div>
          {job.error && <div className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 whitespace-pre-wrap break-all">{job.error}</div>}
          {job.script && (
            <div className="bg-slate-950 rounded-lg p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-slate-400 uppercase tracking-wider">Voiceover script</span>
                <CopyBtn id="advert-script" text={job.script} copiedId={copiedId} onCopy={copyText} />
              </div>
              <p className="text-sm text-slate-300 whitespace-pre-wrap">{job.script}</p>
              <button onClick={() => jumpToPoster(job.script)} className="mt-3 text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><Wand2 className="w-3.5 h-3.5" /> Make a poster from this script</button>
            </div>
          )}
          {advertResult && (
            <div className="space-y-3">
              <video controls className="max-h-[420px] mx-auto rounded-lg border border-slate-800 bg-black" src={advertResult.url} />
              <div className="flex items-center justify-center gap-4 text-xs text-slate-400">
                <span className="font-mono">{(advertResult.duration || 0).toFixed(1)}s · {advertResult.frames} frames</span>
                <a href={advertResult.url} download="advert.mp4" className="inline-flex items-center gap-1 text-[var(--pctg-primary)] hover:text-[#e0313f]"><Download className="w-3.5 h-3.5" /> Download MP4</a>
              </div>
            </div>
          )}
        </div>
      )}

      <PreviousCreations kind="video" match=".mp4" limit={8} />
    </div>
  );
}
