'use client';

import { Loader2, Play, Square, Wand2, Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { PButton } from '../../pctg-ui.js';
import { PanelLabel, CopyBtn, StageChip, PreviousCreations } from '../StudioUi.js';
import {
  VIDEO_RESOLUTIONS, VIDEO_FPS, KOKORO_VOICES, ADVERT_STAGES, STORYBOARD_RESOLUTIONS,
  MUSIC_MODELS, VIDEO_MODELS, estimateVideoMb, fmtMb,
} from '../constants.js';
import { useStudio } from '../StudioContext.js';

/** Wan requires frames = 4n+1; snap the requested seconds to the nearest valid frame count. */
function secondsToFrames(fps, sec) {
  const raw = Math.round(fps * sec);
  return Math.min(121, Math.max(17, Math.round((raw - 1) / 4) * 4 + 1));
}

const STORYBOARD_EXAMPLE = `Title — FrostByte XT launch
Scene 1 (0-5s):
Shot: Slow push-in on the FrostByte XT tower, RGB lighting breathing, dark studio
Text Overlay: Built for 1440p, ready for anything
Scene 2 (5-10s):
Shot: Close-up of the GPU and cables, hands closing the tempered-glass side panel
Text Overlay: Hand-built and tested in the UK
Scene 3 (10-15s):
Shot: Wide shot, the finished PC on a desk with a game running, camera drifts past
Text Overlay: From £1,299 — free build and 2-year warranty
Scene 4 (15-20s):
Shot: Side panel removed, internal fans spinning, close-up of RAM modules
Text Overlay: Premium components, endless configurability
Scene 5 (20-25s):
Shot: Camera swoops over the motherboard, CPU cooler illuminated
Text Overlay: UK assembled, rigorously tested
Scene 6 (25-30s):
Shot: Hands picking up the gaming mouse, PC case in the background
Text Overlay: Built for gamers, by gamers
Scene 7 (30-35s):
Shot: Low-angle shot of the tower, side panel LED pulseing rhythmically
Text Overlay: Power and performance combined
Scene 8 (35-40s):
Shot: Close-up of the screen showing a game loading, PC tower in foreground
Text Overlay: Ready for the next level
Scene 9 (40-45s):
Shot: Wide shot of the desk setup, keyboard and mouse, PC central
Text Overlay: Your desk, your rules
Scene 10 (45-50s):
Shot: The PC tower with the side panel off, highlighting the watercooling loop
Text Overlay: Edited for enthusiasts, tuned for victory
Scene 11 (50-55s):
Shot: The completed setup, game running in full glory, camera pulls back
Text Overlay: From £1,299 — free build and 2-year warranty
Voiceover Script: Meet the FrostByte XT. Built for 1440p, and ready for anything. Hand-built, tested, and backed by a two-year warranty. Yours from twelve ninety-nine. From intense gaming sessions to creative projects, this PC handles it all with ease. With free delivery and a two-year warranty, your dream rig is just a few clicks away. Experience the perfect blend of power, style, and reliability — only at pctechguyonline.com.
Music Style: Confident cinematic tech, warm synths, steady build, no vocals
Brand Line: pctechguyonline.com`;

export default function AdvertPanel() {
  const { advert, setAdvert, startAdvert, cancelAdvert, copiedId, copyText, jumpToPoster, setSocialPrefill, setActiveTab } = useStudio();
  const f = advert.form;
  const setForm = (patch) => setAdvert((prev) => ({ ...prev, form: { ...prev.form, ...patch } }));
  const job = advert.job;
  const isRunning = job && (job.stageStatus === 'queued' || job.stageStatus === 'running' || (['storyboard', 'script', 'video', 'music', 'voice', 'mux'].includes(job.stage) && job.stageStatus === 'running'));
  const advertResult = advert.job?.result;
  const storyboard = f.mode === 'storyboard';

  const [uploading, setUploading] = useState(false);
  const [uploadingScene, setUploadingScene] = useState(0);

  const fps = Number(f.fps) || 24;
  const seconds = Number(f.seconds) || 1.4;
  const frames = secondsToFrames(fps, seconds);
  const estMb = estimateVideoMb(f.size, fps, seconds);
  const maxMb = Number(f.maxFileSizeMb) || 0;
  const overLimit = maxMb > 0 && estMb > maxMb;

  const videoModel = VIDEO_MODELS.find((m) => m.id === f.videoModel) || VIDEO_MODELS[0];
  const musicModel = MUSIC_MODELS.find((m) => m.id === f.musicModel) || MUSIC_MODELS[0];
  const sceneImages = Array.isArray(f.sceneImages) ? f.sceneImages : [];
  const sceneImage = (n) => sceneImages.find((s) => Number(s.scene) === n);
  const setSceneImage = (n, url) => {
    const next = sceneImages.filter((s) => Number(s.scene) !== Number(n));
    if (url) next.push({ scene: Number(n), url });
    next.sort((a, b) => a.scene - b.scene);
    setForm({ sceneImages: next });
  };

  // /api/upload reads the field "files" and answers { files: [{ url }] }.
  // This used to post "file" and read json.url, so every attach silently failed.
  const upload = async (file) => {
    const body = new FormData();
    body.append('files', file);
    const res = await fetch('/api/upload', { method: 'POST', body });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || json.files?.[0]?.error || 'Upload failed');
    const url = json.files?.[0]?.url;
    if (!url) throw new Error(json.files?.[0]?.error || 'Upload did not return a usable URL.');
    return url;
  };

  const handleAttach = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      setForm({ referenceImage: await upload(file), attachError: '' });
    } catch (err) {
      setForm({ referenceImage: null, attachError: String(err.message || err) });
    } finally {
      setUploading(false);
    }
  };

  const handleSceneAttach = async (sceneNumber, file) => {
    if (!file) return;
    setUploadingScene(sceneNumber);
    try {
      setSceneImage(sceneNumber, await upload(file));
      setForm({ attachError: '' });
    } catch (err) {
      setForm({ attachError: String(err.message || err) });
    } finally {
      setUploadingScene(0);
    }
  };

  const sceneNumbers = [];
  {
    const re = /^\s*scene\s+(\d+)/i;
    for (const line of String(f.storyboard || '').split(/\r?\n/)) {
      const m = line.match(re);
      if (m) { const n = Number(m[1]); if (!sceneNumbers.includes(n)) sceneNumbers.push(n); }
    }
    sceneNumbers.sort((a, b) => a - b);
  }

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <PanelLabel>Master Video Maker</PanelLabel>
          <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs">
            <button type="button" onClick={() => setForm({ mode: 'quick' })} className={`px-3 py-1.5 ${storyboard ? 'bg-slate-800 text-slate-300' : 'bg-[var(--pctg-primary)] text-white'}`}>Quick</button>
            <button type="button" onClick={() => setForm({ mode: 'storyboard' })} className={`px-3 py-1.5 ${storyboard ? 'bg-[var(--pctg-primary)] text-white' : 'bg-slate-800 text-slate-300'}`}>Storyboard</button>
          </div>
        </div>

        {f.attachError && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">{f.attachError}</div>}

        {!storyboard && f.referenceImage && (
          <div className="flex items-center gap-3 rounded-lg border border-[var(--pctg-primary)]/30 bg-[var(--pctg-primary)]/10 p-3">
            <img src={f.referenceImage} alt="Attached reference" className="h-16 w-24 rounded object-cover border border-slate-700" />
            <div className="text-xs text-slate-300 flex-1">
              <div className="font-medium text-[#b6e0ff]">Image attached</div>
              <div className="text-slate-400 mt-0.5">Will be used as the first frame for image-to-video generation.</div>
            </div>
            <button type="button" onClick={() => setForm({ referenceImage: null })} className="text-xs text-rose-400 hover:text-rose-300 px-2 py-1">Remove</button>
          </div>
        )}

        <form onSubmit={startAdvert} className="space-y-4">
          {storyboard ? (
            <>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider flex items-center justify-between">
                  <span>Paste your storyboard</span>
                  <button type="button" onClick={() => setForm({ storyboard: STORYBOARD_EXAMPLE })} className="normal-case font-normal text-[var(--pctg-primary)] hover:text-[#e0313f]">Load example</button>
                </label>
                <textarea value={f.storyboard} onChange={(e) => setForm({ storyboard: e.target.value })} rows={12}
                  placeholder={'Scene 1 (0-5s):\nShot: ...\nText Overlay: ...\n\nScene 2 (5-10s):\n...\n\nVoiceover Script: ...\nMusic Style: ...'}
                  className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] text-sm font-mono resize-y" />
                <span className="text-[10px] text-slate-500 mt-1 block">Up to 60 seconds total, 15s per scene. Use "Scene N (start-end s):" blocks, a "Voiceover Script:" section and a "Music Style:" line.</span>
              </div>

              {sceneNumbers.length > 0 && (
                <div className="space-y-2">
                  <label className="text-xs text-slate-400 uppercase tracking-wider">Scene images (optional — locks the first frame of each scene)</label>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {sceneNumbers.map((n) => {
                      const img = sceneImage(n);
                      return (
                        <div key={n} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 flex flex-col gap-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-300">Scene {n}</span>
                            {img && <button type="button" onClick={() => setSceneImage(n, null)} className="text-[10px] text-rose-400 hover:text-rose-300">Remove</button>}
                          </div>
                          {img ? (
                            <img src={img.url} alt={`Scene ${n}`} className="h-20 w-full rounded object-cover border border-slate-700" />
                          ) : (
                            <label className="h-20 rounded border border-dashed border-slate-700 flex items-center justify-center text-[11px] text-slate-500 cursor-pointer hover:border-slate-500">
                              {uploadingScene === n ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Attach image'}
                              <input type="file" accept="image/*" className="hidden" disabled={uploadingScene === n} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; handleSceneAttach(n, file); }} />
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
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
            </>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider">Resolution</label>
              <select value={storyboard && !STORYBOARD_RESOLUTIONS.some((r) => r.value === f.size) ? '1344x768' : f.size} onChange={(e) => setForm({ size: e.target.value })} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                {videoModelList(storyboard).map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </div>
            {!storyboard && (
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Frame rate: {fps} fps</label>
                <select value={fps} onChange={(e) => setForm({ fps: Number(e.target.value) })} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                  {VIDEO_FPS.map((v) => <option key={v} value={v}>{v} fps</option>)}
                </select>
              </div>
            )}
            {!storyboard && (
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Duration: {seconds}s ({frames} frames)</label>
                <input type="range" min="1" max="5" step="0.5" value={seconds} onChange={(e) => setForm({ seconds: Number(e.target.value), length: secondsToFrames(fps, Number(e.target.value)) })} className="w-full mt-2 accent-[var(--pctg-primary)]" />
              </div>
            )}
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider">Sampling steps: {f.steps}{storyboard && Number(f.steps) < 20 ? ' (turbo LoRA — draft quality)' : storyboard ? ' (full quality)' : ''}</label>
              <input type="range" min="5" max="40" value={f.steps} onChange={(e) => setForm({ steps: Number(e.target.value) })} className="w-full mt-2 accent-[var(--pctg-primary)]" />
              {storyboard && Number(f.steps) < 20 && <span className="text-[10px] text-amber-400 mt-1 block">Below 20 steps switches on the turbo LoRA. Measured 2026-10-19: at 8 steps it renders ~1.6× faster but the first frame is NO LONGER locked to your attached image (keyframe PSNR 11.3 dB vs 31.7 dB at 20 steps), so attached scene images will drift. Use 20 for accurate replicas.</span>}
              {storyboard && Number(f.steps) >= 20 && <span className="text-[10px] text-slate-500 mt-1 block">20 steps keeps the attached image as the exact first frame. ~19 min per 3-second scene on the 16 GB card.</span>}
            </div>
            {!storyboard && (
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">File size limit: {maxMb ? fmtMb(maxMb) : 'No limit'}</label>
                <input type="range" min="0" max="200" step="5" value={maxMb} onChange={(e) => setForm({ maxFileSizeMb: Number(e.target.value) })} className="w-full mt-2 accent-[var(--pctg-primary)]" />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Estimate: {fmtMb(estMb)} at {f.size} / {fps}fps / {seconds}s
                  {overLimit && <span className="text-amber-400 ml-1">exceeds limit — mux will compress harder</span>}
                </span>
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {!storyboard && (
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-wider">Video model</label>
                <select value={f.videoModel} onChange={(e) => setForm({ videoModel: e.target.value })} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                  {VIDEO_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
                <span className="text-[10px] text-slate-500 mt-1 block">{videoModel.note}</span>
              </div>
            )}
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider flex items-center gap-2 mt-1"><input type="checkbox" checked={f.music} onChange={(e) => setForm({ music: e.target.checked })} className="accent-[var(--pctg-primary)]" /> Background music</label>
              {f.music && (
                <>
                  <select value={f.musicModel} onChange={(e) => setForm({ musicModel: e.target.value })} className="w-full mt-2 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                    {MUSIC_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                  <input value={f.musicPrompt} onChange={(e) => setForm({ musicPrompt: e.target.value })} placeholder={storyboard ? 'Music style (defaults to the storyboard brief)' : 'Music style (defaults to epic tech)'} className="w-full mt-2 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                </>
              )}
            </div>
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider">Voiceover voice</label>
              <select value={f.voice} onChange={(e) => setForm({ voice: e.target.value })} className="w-full mt-1 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                {KOKORO_VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {!storyboard && (
              <label className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm flex items-center gap-2 cursor-pointer">
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {uploading ? 'Uploading…' : 'Attach image (image-to-video)'}
                <input type="file" accept="image/*" className="hidden" onChange={handleAttach} disabled={uploading} />
              </label>
            )}

            <PButton type="submit" disabled={isRunning || (!storyboard && overLimit)}>
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {isRunning ? 'Generating…' : 'Generate video'}
            </PButton>
            {isRunning && <button type="button" onClick={cancelAdvert} className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm flex items-center gap-2"><Square className="w-4 h-4" /> Cancel</button>}
            <span className="text-xs text-slate-500">{storyboard ? 'MiniMax H3 i2v → captions → Kokoro TTS → MP4' : `${videoModel.label.split(' (')[0]} → ${musicModel.label.split(' (')[0]} → Kokoro TTS → MP4`}</span>
          </div>
        </form>
      </div>

      {job && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            {ADVERT_STAGES.filter((s) => storyboard || s.id !== 'storyboard').map((s) => <StageChip key={s.id} stage={s.id} stages={job.stages} />)}
          </div>
          {storyboard && job.stages?.video?.status === 'running' && job.stages?.video?.detail && (
            <div className="text-xs text-slate-400">{job.stages.video.detail}</div>
          )}
          {job.error && <div className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 whitespace-pre-wrap break-all">{job.error}</div>}
          {(job.warnings || job.result?.warnings || []).map((w, i) => (
            <div key={i} className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">{w}</div>
          ))}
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
              {advert.product&&<div className="space-y-2 rounded-lg border border-lime-500/40 p-3"><p className="text-sm text-lime-100">Product link and configuration: {advert.product.title}</p><button type="button" className="rounded border border-lime-400 px-4 py-2 text-sm text-lime-100" onClick={()=>{setSocialPrefill({text:advert.productCaption||'',videoUrl:new URL(advertResult.url,window.location.origin).href,imageUrl:'',product:advert.product,ts:Date.now()});setActiveTab('social');}}>Review and post product video</button></div>}
              <div className="flex items-center justify-center gap-4 text-xs text-slate-400">
                <span className="font-mono">{(advertResult.duration || 0).toFixed(1)}s · {advertResult.frames} frames</span>
                {advertResult.storyboard && <span className="font-mono">{advertResult.storyboard.scenes} scenes</span>}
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

function videoModelList(storyboard) {
  return storyboard ? STORYBOARD_RESOLUTIONS : VIDEO_RESOLUTIONS;
}
