'use client';

import { useState } from 'react';
import { Loader2, Sparkles, Trash2, Megaphone, Wand2, Video, Image as ImageIcon, Share2 } from 'lucide-react';
import { PButton, PSelect } from '../../pctg-ui.js';
import { PanelLabel, CopyBtn } from '../StudioUi.js';
import { MARKET_KINDS, MARKET_CTA } from '../constants.js';
import { useStudio } from '../StudioContext.js';

export default function MarketingPanel() {
  const { marketKind, setMarketKind, market, setMarket, runMarketing, copiedId, copyText, jumpToAdvert, jumpToPoster, jumpToVideo, jumpToImage, jumpToSocial } = useStudio();
  const [platform, setPlatform] = useState('auto');
  const [adFormat, setAdFormat] = useState('auto');
  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Generate marketing content</PanelLabel>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
          {MARKET_KINDS.map((k) => (
            <button key={k.id} type="button" onClick={() => setMarketKind(k.id)}
              className={`text-left rounded-xl px-4 py-3 border transition-colors ${marketKind === k.id ? 'bg-[var(--pctg-primary)] border-[var(--pctg-primary)] text-white' : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'}`}>
              <div className="text-sm font-semibold leading-tight">{k.label}</div>
              {k.desc && <div className={`mt-1 text-xs leading-snug ${marketKind === k.id ? 'text-white/85' : 'text-slate-500'}`}>{k.desc}</div>}
            </button>
          ))}
        </div>
        <textarea value={market.prompt} onChange={(e) => setMarket({ ...market, prompt: e.target.value })}
          placeholder={marketKind === 'seo' ? 'Paste a build or product description to get an SEO pack…' : 'e.g. RTX 5070 gaming PC from £1,499 — max FPS per pound, free build & testing, 2-year warranty'}
          className="w-full h-28 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] transition-colors resize-none" />
        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          <div>
            <label className="text-[10px] text-slate-500 uppercase tracking-wider">Type of ad</label>
            <select value={adFormat} onChange={(e) => setAdFormat(e.target.value)} className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-md px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
              <option value="auto">Auto / general</option>
              <option value="feed-ad">Feed ad</option>
              <option value="story">Story / Reel (9:16)</option>
              <option value="carousel">Carousel</option>
              <option value="video-ad">Video ad</option>
              <option value="search-ad">Search ad</option>
              <option value="retargeting">Retargeting</option>
              <option value="display-banner">Display / banner</option>
              <option value="shoppable-ad">Shoppable / product ad</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-500 uppercase tracking-wider">Where posting</label>
            <PSelect value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-full mt-1">
              <option value="auto">Auto / not specified</option>
              <option value="facebook">Facebook</option>
              <option value="instagram">Instagram</option>
              <option value="x">X (Twitter)</option>
              <option value="linkedin">LinkedIn</option>
              <option value="youtube">YouTube</option>
              <option value="tiktok">TikTok</option>
              <option value="google">Google Ads</option>
              <option value="email">Email</option>
              <option value="pinterest">Pinterest</option>
              <option value="website">Website / blog</option>
            </PSelect>
          </div>
        </div>
        <div className="flex items-center gap-3 mt-4">
          <PButton type="button" onClick={() => runMarketing(marketKind, market.prompt, { platform, adFormat })}
            disabled={!market.prompt.trim() || market.status === 'running'}>
            {market.status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {MARKET_CTA[marketKind] || 'Generate'}
          </PButton>
          <button type="button" onClick={() => setMarket({ ...market, prompt: '', status: 'idle', text: '', seo: null, error: '' })} className="text-xs text-slate-500 hover:text-rose-400 flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5" /> Clear</button>
        </div>
      </div>

      {market.error && <div className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 whitespace-pre-wrap">{market.error}</div>}
      {market.status === 'running' && <div className="flex items-center gap-3 text-sm text-slate-400"><Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" /> Writing…</div>}
      {market.text && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6">
          <div className="flex items-center justify-between mb-3">
            <PanelLabel>Result</PanelLabel>
            <CopyBtn id="market-text" text={market.text} copiedId={copiedId} onCopy={copyText} />
          </div>
          <pre className="whitespace-pre-wrap text-sm text-slate-300 leading-relaxed bg-slate-950 rounded-lg p-4 max-h-96 overflow-y-auto">{market.text}</pre>
          <div className="flex gap-3 mt-4 flex-wrap">
            <button onClick={() => jumpToAdvert(market.text)} className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><Megaphone className="w-3.5 h-3.5" /> Make a video advert from this</button>
            <button onClick={() => jumpToPoster(market.text)} className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><Wand2 className="w-3.5 h-3.5" /> Make a poster from this</button>
            <button onClick={() => jumpToVideo(market.text)} className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><Video className="w-3.5 h-3.5" /> Open in Video Studio</button>
            <button onClick={() => jumpToImage(market.text)} className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><ImageIcon className="w-3.5 h-3.5" /> Open in Image Studio</button>
            <button onClick={() => jumpToSocial(market.text)} className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><Share2 className="w-3.5 h-3.5" /> Post to Social</button>
          </div>
        </div>
      )}
      {market.seo && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <PanelLabel>SEO pack</PanelLabel>
            <button type="button" onClick={() => setMarket({ ...market, status: 'done', seo: { ...market.seo }, text: '' })} className="text-xs text-slate-500 hover:text-slate-300">Regenerate</button>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            {['title', 'meta_description', 'slug', 'headline'].map((k) => (
              <div key={k} className="bg-slate-950 rounded-lg p-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider">{k.replace('_', ' ')}</span>
                  <CopyBtn id={`seo-${k}`} text={market.seo[k] || ''} copiedId={copiedId} onCopy={copyText} />
                </div>
                <p className="text-slate-300 text-xs break-words">{market.seo[k] || '—'}</p>
              </div>
            ))}
          </div>
          <div className="bg-slate-950 rounded-lg p-3">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">Keywords</span>
              <CopyBtn id="seo-kw" text={(market.seo.keywords || []).join(', ')} copiedId={copiedId} onCopy={copyText} />
            </div>
            <div className="flex flex-wrap gap-1.5">{market.seo.keywords?.map((k) => <span key={k} className="px-2 py-0.5 bg-slate-800 rounded-full text-[11px] text-slate-300">{k}</span>)}</div>
          </div>
          {market.seo.faq?.length > 0 && (
            <div className="bg-slate-950 rounded-lg p-3 space-y-2">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">FAQ (schema-ready)</span>
              {market.seo.faq.map((f, i) => (
                <div key={i} className="text-xs">
                  <p className="text-slate-200 font-medium">Q: {f.q}</p>
                  <p className="text-slate-400 mt-0.5">A: {f.a}</p>
                </div>
              ))}
            </div>
          )}
          {market.seo.schema && (
            <div className="bg-slate-950 rounded-lg p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider">JSON-LD schema</span>
                <CopyBtn id="seo-schema" text={market.seo.schema} copiedId={copiedId} onCopy={copyText} />
              </div>
              <pre className="text-[10px] font-mono text-emerald-300 whitespace-pre-wrap max-h-40 overflow-y-auto break-all">{market.seo.schema}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
