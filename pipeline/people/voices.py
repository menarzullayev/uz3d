"""Reads the lines of voices.ts aloud with the Navoiy model (a CosyVoice2 checkpoint), one load for all.

Usage: python voices.py <lines.tsv> <out dir>, with the environment of the model and NAVOIY naming the folder that
holds CosyVoice, CosyVoice2-0.5B and navoiy-tts. Nothing is downloaded and nothing is written there.
"""

import json
import os
import random
import sys
from pathlib import Path
from types import SimpleNamespace

sys.dont_write_bytecode = True
# The math libraries set buffers aside for every thread of the processor when they are loaded: 1.4 GB with 24 of
# them. The work is on the card, so two are enough. Before the libraries are imported.
for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(name, "2")
HOME = Path(os.environ["NAVOIY"])
for part in ("CosyVoice", "CosyVoice/third_party/Matcha-TTS", "navoiy-tts"):
    sys.path.insert(0, str(HOME / part))

import onnxruntime  # noqa: E402
import psutil  # noqa: E402
import torch  # noqa: E402
import torchaudio  # noqa: E402
from cosyvoice.cli.cosyvoice import CosyVoice2  # noqa: E402
from cosyvoice.cli.frontend import CosyVoiceFrontEnd  # noqa: E402
from transformers import AutoConfig, Qwen2ForCausalLM  # noqa: E402
from uztts.normalize import normalize  # noqa: E402

lines, out = Path(sys.argv[1]), Path(sys.argv[2])
emotions = json.loads((HOME / "navoiy-tts" / "emotions_40h.json").read_text(encoding="utf-8"))
instruction = next(e for e in emotions if e["uz"] == "mehribon")["instruct"].strip() + "<|endofprompt|>"
out.mkdir(parents=True, exist_ok=True)
# A man's voice, as everyone one can speak to is a man: the English sample that comes with CosyVoice. Its first six
# seconds are enough to take the voice from; with the whole 14 s an 11 GB card ran out of memory.
wave, rate = torchaudio.load(str(HOME / "CosyVoice" / "asset" / "cross_lingual_prompt.wav"))
reference = str(out / "reference.wav")
torchaudio.save(reference, wave[:, : 6 * rate], rate)

# Other work shares this computer. Loaded as CosyVoice does it, the model took 10.8 GB: weights read only to be
# overwritten by the next file or held twice on the way to the card, and a reader of the sample voice that stays. So
# the steps come in the order that needs the least at any one time.

# 1. The sample voice as tokens, by CosyVoice's own code, before the model is there; its reader is then dropped.
session = onnxruntime.InferenceSession
reader = SimpleNamespace(
    speech_tokenizer_session=session(
        str(HOME / "CosyVoice2-0.5B" / "speech_tokenizer_v2.onnx"), providers=["CPUExecutionProvider"]
    ),
    device="cpu",
)
tokens = CosyVoiceFrontEnd._extract_speech_token(reader, reference)
del reader
CosyVoiceFrontEnd._extract_speech_token = lambda self, wav: tuple(t.to(self.device) for t in tokens)
onnxruntime.InferenceSession = lambda f, *a, **kw: None if "speech_tokenizer" in str(f) else session(f, *a, **kw)

# 2. Our checkpoint goes straight into the language model, on the card and in half precision (its matrix work runs so
# anyway, fp16 below), instead of the weights CosyVoice would read first. The few weights outside it are kept aside.
whole = torch.load
ours, asked = {}, False


def blank(path, *a, **kw):
    with torch.device("cuda"):
        qwen = Qwen2ForCausalLM._from_config(AutoConfig.from_pretrained(path), torch_dtype=torch.float16)
    # Except its norms, a few thousand numbers that half precision would round: they stay as they were. (Its word
    # table is rounded too, and never used: CosyVoice gives the model embeddings of its own.)
    for part in qwen.modules():
        if type(part).__name__ == "Qwen2RMSNorm":
            part.float()
    state = whole(HOME / "navoiy-tts" / "emotion_600h_joint.pt", map_location="cpu", weights_only=True, mmap=True)
    qwen.load_state_dict({k.removeprefix("llm.model."): v for k, v in state.items() if k.startswith("llm.model.")})
    # "epoch" and "step" say how long it was trained: not weights.
    ours.update({k: v.clone() for k, v in state.items() if torch.is_tensor(v) and not k.startswith("llm.model.")})
    # Those already in place, so that the model's own strict loading finds everything.
    ours.update({f"llm.model.{k}": v for k, v in qwen.state_dict().items()})
    return qwen


def load(f, *a, **kw):
    """Ours in place of the model's llm.pt; its other files are read from the disk as needed."""
    global asked
    if not isinstance(f, (str, os.PathLike)):
        return whole(f, *a, **kw)
    if Path(f).name == "llm.pt":
        asked = True
        return ours
    return whole(f, *a, **{**kw, "mmap": True, "map_location": "cpu"})


Qwen2ForCausalLM.from_pretrained = blank
torch.load = load
model = CosyVoice2(str(HOME / "CosyVoice2-0.5B"), load_jit=False, load_trt=False, fp16=True)
assert asked, "the model did not ask for llm.pt: the voice would not be ours"
ours.clear()
torch.cuda.empty_cache()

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
