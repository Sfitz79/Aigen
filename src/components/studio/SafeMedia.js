'use client';

import { useState } from 'react';
import { ImageOff, VideoOff, VolumeX } from 'lucide-react';

// Normalise any media URL variant we've ever stored (old chat history can contain
// bare filenames like "genie-1788...png" or "generated/genie-....webm") into a
// servable path. External URLs and already-prefixed paths pass through untouched.
export function localMediaUrl(url) {
  if (!url) return '';
  const s = String(url).trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/generated/') || s.startsWith('/uploads/') || s.startsWith('/brand/') || s.startsWith('/api/')) return s;
  // legacy "generated/xxx.webm" or "./generated/xxx.webm" → "/generated/xxx.webm"
  if (/^\.?\/?generated\//i.test(s)) return `/${s.replace(/^\.?\//, '')}`;
  // bare filename (e.g. genie-123.png, advert-x.mp4, tts-x.wav) → /generated/xxx
  if (/^[\w[\].-]+\.\w+$/i.test(s)) return `/generated/${s}`;
  return s.startsWith('/') ? s : `/${s}`;
}

export function MediaUnavailable({ caption, name, type = 'image', compact = false, className = '' }) {
  const Icon = type === 'video' ? VideoOff : type === 'audio' ? VolumeX : ImageOff;
  return (
    <div
      role="img"
      aria-label={`${type} no longer available`}
      title={String(caption || name || '')}
      className={`rounded-lg border border-dashed border-slate-600/70 bg-[var(--pctg-surface)] flex flex-col items-center justify-center text-center text-slate-400 ${compact ? 'p-1.5 gap-0.5' : 'p-3 gap-1'} ${className}`}
    >
      <Icon className={`${compact ? 'w-3.5 h-3.5' : 'w-5 h-5'} shrink-0`} />
      {!compact && <span className="text-[11px] font-medium">Media no longer available</span>}
      {!compact && (caption || name) && (
        <span className="text-[10px] break-all max-h-10 overflow-hidden line-clamp-2">{String(caption || name)}</span>
      )}
    </div>
  );
}

// Renders an image/video/audio element with:
//  - URL normalisation for legacy stored paths
//  - a graceful fallback if the file 404s (e.g. after public/generated was cleaned)
export default function SafeMedia({ type = 'image', src, caption, className = '', compact = false, ...rest }) {
  const [broken, setBroken] = useState(false);
  const url = localMediaUrl(src);
  if (!url || broken) return <MediaUnavailable type={type} caption={caption} name={src} compact={compact} className={className} />;
  const onError = () => setBroken(true);
  if (type === 'video')
    return <video {...rest} src={url} title={caption} preload={rest.preload || 'metadata'} onError={onError} className={className} />;
  if (type === 'audio')
    return <audio {...rest} src={url} title={caption} preload={rest.preload || 'metadata'} onError={onError} className={className} />;
  return <img {...rest} src={url} alt={caption || 'Generated media'} title={caption} onError={onError} className={className} />;
}