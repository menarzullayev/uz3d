"""Reads the lines of voices.ts aloud with the Navoiy model (a CosyVoice2 checkpoint), one load for all.

Usage: python voices.py <lines.tsv> <out dir>, with the environment of the model and NAVOIY naming the folder that
holds CosyVoice, CosyVoice2-0.5B and navoiy-tts. Nothing is downloaded and nothing is written there.
"""

import gc
import json
import os
import random
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HOME = Path(os.environ["NAVOIY"])
for part in ("CosyVoice", "CosyVoice/third_party/Matcha-TTS", "navoiy-tts"):
    sys.path.insert(0, str(HOME / part))

import psutil  # noqa: E402
import torch  # noqa: E402
import torchaudio  # noqa: E402
from cosyvoice.cli.cosyvoice import CosyVoice2  # noqa: E402
from uztts.normalize import normalize  # noqa: E402

# Weights are read from the disk as they are needed, not copied into memory first: the model's own loading too.
whole = torch.load
torch.load = lambda f, *a, **kw: whole(f, *a, **({"mmap": True} if isinstance(f, (str, os.PathLike)) else {}), **kw)

lines, out = Path(sys.argv[1]), Path(sys.argv[2])
emotions = json.loads((HOME / "navoiy-tts" / "emotions_40h.json").read_text(encoding="utf-8"))
instruction = next(e for e in emotions if e["uz"] == "mehribon")["instruct"].strip() + "<|endofprompt|>"

model = CosyVoice2(str(HOME / "CosyVoice2-0.5B"), load_jit=False, load_trt=False, fp16=True)
state = torch.load(HOME / "navoiy-tts" / "emotion_600h_joint.pt", map_location="cpu", weights_only=True)
for key in ("state_dict", "model", "llm"):
    if isinstance(state.get(key), dict):
        state = state[key]
result = model.model.llm.load_state_dict(state, strict=False)
assert len(result.missing_keys) < 10, f"the checkpoint does not fit the model: {result.missing_keys[:5]}"
model.model.llm.eval()
del state
gc.collect()

out.mkdir(parents=True, exist_ok=True)
# A man's voice, as everyone one can speak to is a man: the English sample that comes with CosyVoice. Its first six
# seconds are enough to take the voice from; with the whole 14 s an 11 GB card ran out of memory.
wave, rate = torchaudio.load(str(HOME / "CosyVoice" / "asset" / "cross_lingual_prompt.wav"))
reference = str(out / "reference.wav")
torchaudio.save(reference, wave[:, : 6 * rate], rate)
rows = lines.read_text(encoding="utf-8").splitlines()
for i, row in enumerate(rows, 1):
    name, line = row.split("\t")
    text = normalize(line.replace("ʻ", "'").replace("ʼ", "'"), mode="infer")
    random.seed(1986)
    torch.manual_seed(1986)
    torch.cuda.manual_seed_all(1986)
    with torch.inference_mode():
        pieces = model.inference_instruct2(text, instruction, reference, stream=False)
        audio = torch.cat([piece["tts_speech"].cpu() for piece in pieces], dim=1)
    torchaudio.save(str(out / f"{name}.wav"), audio, model.sample_rate)
    # What this wav says: voices.ts does not ask for it again.
    (out / f"{name}.txt").write_text(line, encoding="utf-8")
    torch.cuda.empty_cache()
    print(f"{i}/{len(rows)} {name}: {audio.shape[-1] / model.sample_rate:.1f} s", flush=True)

# What Windows had to promise the process at its highest: other work on the computer shares it.
memory = psutil.Process().memory_info()
print(f"peak memory {getattr(memory, 'peak_pagefile', memory.rss) / 2**30:.1f} GB", flush=True)
