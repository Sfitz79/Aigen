'use client';

import { Plus } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

const COMFY_CATALOG = [
  { name: 'flux1-schnell-fp8.safetensors', url: 'https://huggingface.co/Comfy-Org/flux1-schnell/resolve/main/flux1-schnell-fp8.safetensors', folder: 'checkpoints' },
  { name: 'flux1-dev-fp8.safetensors', url: 'https://huggingface.co/Comfy-Org/flux1-dev/resolve/main/flux1-dev-fp8.safetensors', folder: 'checkpoints' },
  { name: 'wan_2.1_vae.safetensors', url: 'https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors', folder: 'vae' },
  { name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', url: 'https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors', folder: 'text_encoders' },
];

export default function ModelsPanel() {
  const { models, installs, installForm, setInstallForm, installModel, refreshModels, settings } = useStudio();
  const Section = ({ title, children }) => (
    <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5">
      <PanelLabel>{title}</PanelLabel>
      <div className="mt-3 space-y-2">{children}</div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="grid md:grid-cols-3 gap-4 text-center">
        <Stat label="Ollama models" value={models.ollama?.length ?? '…'} />
        <Stat label="ComfyUI checkpoints" value={models.comfy?.checkpoints?.length ?? '…'} />
        <Stat label="TTS voices" value={models.voices?.length ?? '…'} />
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5">
        <PanelLabel>Install a new model</PanelLabel>
        <div className="mt-3 flex gap-2">
          <input value={installForm.ollama} onChange={(e) => setInstallForm({ ...installForm, ollama: e.target.value })} placeholder="Ollama model, e.g. llama3.2:3b" className="flex-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
          <button onClick={() => { if (installForm.ollama.trim()) { installModel('ollama', installForm.ollama.trim()); setInstallForm({ ollama: '' }); } }} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-sm font-medium flex items-center gap-1.5"><Plus className="w-4 h-4" /> Pull</button>
        </div>
        <p className="text-[11px] text-slate-500 mt-2">ComfyUI models you can install from the Comfy-Org mirrors:</p>
        <div className="mt-2 space-y-1.5">
          {COMFY_CATALOG.map((m) => (
            <button key={m.name} onClick={() => installModel('comfy', m.name, m.url)} className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-600 text-left">
              <span className="font-mono text-xs text-slate-300 truncate">{m.name}</span>
              <span className="text-xs text-[var(--pctg-primary)] shrink-0">Install</span>
            </button>
          ))}
        </div>
      </div>

      <Section title="Install activity">
        {installs.length === 0 && <p className="text-sm text-slate-500">No installs yet.</p>}
        {installs.map((j) => (
          <div key={j.id} className="bg-slate-950 rounded-lg p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-slate-300 truncate">{j.name}</span>
              <span className={`shrink-0 ${j.status === 'done' ? 'text-emerald-400' : j.status === 'error' ? 'text-rose-400' : 'text-amber-300'}`}>{j.status}</span>
            </div>
            <div className="mt-2 h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full bg-[var(--pctg-primary)] transition-all" style={{ width: `${j.progress || 0}%` }} />
            </div>
            <div className="text-[11px] text-slate-500 mt-1 truncate">{j.statusText}{j.error ? ' — ' + j.error : ''}</div>
          </div>
        ))}
      </Section>

      <Section title="Installed locally">
        <ModelChips title="Ollama" items={models.ollama?.map((m) => m.name) || []} />
        <ModelChips title="Checkpoints" items={models.comfy?.checkpoints || []} />
        <ModelChips title="Diffusion models" items={models.comfy?.diffusion || []} />
        <ModelChips title="VAE" items={models.comfy?.vae || []} />
        <ModelChips title="Text encoders" items={models.comfy?.clip || []} />
        <ModelChips title="ControlNet" items={models.comfy?.controlnet || []} />
        <ModelChips title="LoRA" items={models.comfy?.lora || []} />
        <ModelChips title="Voices" items={models.voices?.map((v) => v.label) || []} />
      </Section>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-xl py-5">
      <div className="text-2xl font-bold text-[var(--pctg-primary)]">{value}</div>
      <div className="text-xs text-slate-500 mt-1">{label}</div>
    </div>
  );
}

function ModelChips({ title, items }) {
  if (!items || items.length === 0) return null;
  return (
    <div>
      <span className="text-[10px] text-slate-500 uppercase tracking-wider">{title}</span>
      <div className="flex flex-wrap gap-1.5 mt-1">
        {items.map((n) => <span key={n} className="px-2 py-0.5 bg-slate-950 border border-slate-800 rounded-full font-mono text-[11px] text-slate-300">{n}</span>)}
      </div>
    </div>
  );
}