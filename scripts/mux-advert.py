"""Combine a video, an optional narration track and an optional music track into an MP4.

Uses PyAV (bundled with ComfyUI's embedded Python). No external ffmpeg needed.

Usage:
  mux-advert.py --video in.webm --out out.mp4 [--narration voice.wav] [--music music.wav]
                [--narration-volume 1.0] [--music-volume 0.35] [--crf 20]
"""
import argparse
import math
import sys
from fractions import Fraction

import av
import numpy as np


def read_audio(path):
    """Return (samples_f32_mono, rate). Decodes first audio stream, downmixes to mono."""
    samples = []
    rate = 44100
    with av.open(path) as container:
        stream = container.streams.audio[0]
        rate = stream.rate or 44100
        for frame in container.decode(stream):
            arr = frame.to_ndarray()
            if arr.dtype == np.int16:
                arr = arr.astype(np.float32) / 32768.0
            elif arr.dtype == np.int32:
                arr = arr.astype(np.float32) / 2147483648.0
            elif arr.dtype == np.int8:
                arr = arr.astype(np.float32) / 128.0
            else:
                arr = arr.astype(np.float32)
            if arr.ndim == 2 and arr.shape[0] > 1:
                arr = arr.mean(axis=0)
            samples.append(arr.reshape(-1))
    if not samples:
        return np.zeros(0, dtype=np.float32), rate
    return np.concatenate(samples).astype(np.float32), rate


def resample(x, src_rate, dst_rate):
    if src_rate == dst_rate or len(x) == 0:
        return x
    idx = np.arange(0, len(x) * dst_rate / src_rate).astype(np.int64)
    idx = np.minimum(idx, len(x) - 1)
    return x[idx]


def mix_track(narration, music, duration_sec, out_rate, nsrc_rate, msrc_rate, nvol, mvol):
    n = int(round(duration_sec * out_rate))
    mix = np.zeros(n, dtype=np.float32)
    if narration is not None and len(narration):
        nr = resample(narration, nsrc_rate, out_rate)
        end = min(n, len(nr))
        mix[:end] += nr[:end] * nvol
    if music is not None and len(music):
        mr = resample(music, msrc_rate, out_rate)
        pos = 0
        while pos < n:
            take = min(n - pos, len(mr))
            mix[pos : pos + take] += mr[:take] * mvol
            pos += take
    return mix


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--video", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--narration")
    ap.add_argument("--music")
    ap.add_argument("--narration-volume", type=float, default=1.0)
    ap.add_argument("--music-volume", type=float, default=0.35)
    ap.add_argument("--crf", type=int, default=20)
    args = ap.parse_args()

    narration = music = None
    nrate = mrate = 44100
    if args.narration:
        narration, nrate = read_audio(args.narration)
    if args.music:
        music, mrate = read_audio(args.music)

    with av.open(args.video) as vin:
        vstream = vin.streams.video[0]
        fps = float(vstream.average_rate)
        width = vstream.width
        height = vstream.height

        out = av.open(args.out, mode="w")
        fps_int = max(1, round(fps))
        vs = out.add_stream("libx264", rate=fps_int)
        vs.time_base = Fraction(1, fps_int)
        vs.width = width
        vs.height = height
        vs.pix_fmt = "yuv420p"
        vs.options = {"crf": str(args.crf), "preset": "medium"}

        frame_no = 0
        for frame in vin.decode(vstream):
            frame.pts = frame_no
            frame.time_base = vs.time_base
            for pkt in vs.encode(frame):
                out.mux(pkt)
            frame_no += 1
        for pkt in vs.encode():
            out.mux(pkt)
        duration = frame_no / fps_int

        has_audio = (narration is not None and len(narration) > 0) or (music is not None and len(music) > 0)
        if has_audio:
            sr = 44100
            mix = mix_track(narration, music, duration, sr, nrate, mrate, args.narration_volume, args.music_volume)
            as_ = out.add_stream("aac", rate=sr)
            as_.layout = "stereo"
            as_.time_base = Fraction(1, sr)

        if has_audio:
            frame_size = 1024
            nframes = max(1, len(mix) // frame_size)
            for i in range(nframes):
                chunk = mix[i * frame_size : (i + 1) * frame_size]
                if len(chunk) < frame_size:
                    chunk = np.pad(chunk, (0, frame_size - len(chunk)))
                stereo = np.stack([chunk, chunk], axis=0)
                aframe = av.AudioFrame.from_ndarray(stereo, format="fltp", layout="stereo")
                aframe.sample_rate = sr
                aframe.pts = i * frame_size
                for pkt in as_.encode(aframe):
                    out.mux(pkt)
            for pkt in as_.encode():
                out.mux(pkt)

        out.close()

    print(f"OK {args.out} ({duration:.1f}s, {width}x{height}, {round(fps)}fps)")


if __name__ == "__main__":
    sys.exit(main())
