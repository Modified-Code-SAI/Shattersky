"""Makes the game's voice lines from `lines.json`, with a free voice model.

The model is Kokoro-82M (Apache-2.0 weights): https://huggingface.co/hexgrad/Kokoro-82M
It runs on an ordinary processor in a few seconds. Each voice is a blend of two of the
model's voice packs, so it is the voice of neither, and is then shaped with ffmpeg for
each speaker (the announcer, Orrin Vale, Vessa Kirin, Isolde Wren, and Sol Maren).

What it needs:
  pip install kokoro-onnx soundfile numpy
  ffmpeg on the path
  a folder with `model.onnx` and the voice packs named in `lines.json` (`bf_emma.bin`
  and so on), from https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX
  (`onnx/model.onnx` and `voices/*.bin`).

How to run it, from the repository root:
  python tools/assets/voice/make_voices.py --model-dir <that folder>

It writes one MP3 for each line into `apps/client/public/audio/voice/`. Commit what
it writes. Every file there is listed in `docs/licences.md`.
"""

import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
# How loud every line is made, as a share of full: the game sets the final level.
TARGET_RMS = 0.11
PEAK = 0.89


def pack(model_dir: Path, name: str) -> np.ndarray:
    return np.fromfile(model_dir / f"{name}.bin", dtype=np.float32).reshape(-1, 1, 256)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=ROOT / "apps/client/public/audio/voice")
    parser.add_argument("--only", nargs="*", help="Make only these lines.")
    args = parser.parse_args()

    script = json.loads((HERE / "lines.json").read_text(encoding="utf-8"))
    names = sorted({name for voice in script["voices"].values() for name in voice["blend"]})
    with tempfile.TemporaryDirectory() as scratch:
        packs = Path(scratch) / "voices.npz"
        np.savez(packs, **{name: pack(args.model_dir, name) for name in names})
        model = Kokoro(str(args.model_dir / "model.onnx"), str(packs))
        args.out.mkdir(parents=True, exist_ok=True)

        for line_id, line in script["lines"].items():
            if args.only and line_id not in args.only:
                continue
            voice = script["voices"][line["voice"]]
            blend = sum(pack(args.model_dir, name) * share for name, share in voice["blend"].items())
            # The model picks a style by the length of the text, as it does for its own voices.
            samples, rate = model.create(
                line["text"], voice=blend.astype(np.float32), speed=voice["speed"], lang=voice["lang"]
            )
            raw = Path(scratch) / f"{line_id}.wav"
            sf.write(raw, samples, rate)
            shaped = Path(scratch) / f"{line_id}-shaped.wav"
            filters = (
                f"asetrate={round(rate * voice['pitch'])},aresample={rate},"
                f"atempo={voice['tempo']},{voice['filters']}"
            )
            subprocess.run(
                ["ffmpeg", "-loglevel", "error", "-y", "-i", str(raw), "-af", filters, str(shaped)],
                check=True,
            )
            data, rate = sf.read(shaped, dtype="float32")
            # Cut the silence from both ends, leaving a breath of it.
            loud = np.flatnonzero(np.abs(data) > 0.01)
            edge = int(rate * 0.03)
            data = data[max(0, loud[0] - edge) : loud[-1] + int(rate * 0.25)]
            data = data * (TARGET_RMS / np.sqrt(np.mean(data**2)))
            data = np.clip(data, -PEAK, PEAK)
            fade = int(rate * 0.05)
            data[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
            level = Path(scratch) / f"{line_id}-level.wav"
            sf.write(level, data, rate)
            out = args.out / f"{line_id}.mp3"
            subprocess.run(
                ["ffmpeg", "-loglevel", "error", "-y", "-i", str(level), "-ac", "1",
                 "-codec:a", "libmp3lame", "-b:a", "48k", "-map_metadata", "-1",
                 "-fflags", "+bitexact", "-flags:a", "+bitexact", str(out)],
                check=True,
            )
            print(f"{line_id:16} {len(data) / rate:5.2f} s  {out.stat().st_size / 1024:5.1f} KB")


if __name__ == "__main__":
    main()
