import argparse
import re
import sys
from pathlib import Path

import soundfile as sf

from kokoro_onnx import Kokoro


def main():
    parser = argparse.ArgumentParser(description='Kokoro TTS (ONNX)')
    parser.add_argument('--model', required=True, help='Path to kokoro-v1.0.onnx')
    parser.add_argument('--voices', required=True, help='Path to voices-v1.0.bin')
    parser.add_argument('--voice', default='bm_daniel', help='Kokoro voice name')
    parser.add_argument('--out', required=True, help='Output wav path')
    args = parser.parse_args()

    text = sys.stdin.read().strip()
    text = re.sub(r'[\ud800-\udfff]', '', text)
    if not text:
        print('No input text.', file=sys.stderr)
        sys.exit(1)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    kokoro = Kokoro(args.model, args.voices)
    samples, sample_rate = kokoro.create(text, voice=args.voice, speed=1.0)
    sf.write(str(out), samples, sample_rate)
    print(f'OK {out} {sample_rate} {len(samples)}')


if __name__ == '__main__':
    main()
