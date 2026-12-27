"""How well a speech recogniser understands a voice: the character error rate against the sentence it was given.

Usage: python score.py <lines.tsv> <folder> <name>     reads <folder>/<name>_<key>.wav, writes <folder>/score.json
       python score.py --sinov                          self-check
This measures intelligibility to a machine, not how natural the voice sounds.
The recogniser is the local Uzbek Whisper (nothing is downloaded). Numbers are spelled out on both sides, so
UZTTS must name the folder that holds the `uztts` package: without it the scores of two runs would not compare.
"""
import json
import os
import re
import sys
from pathlib import Path

MODEL = 'Abduqayum/whisper-uzbek-medium-callcenter'
# the recogniser may answer in Cyrillic, which is not a mistake of the voice
CYRILLIC = dict(zip(
    'абвгдежзийклмнопрстуфхцчшщъыьэюяёўқғҳ',
    'a b v g d e j z i y k l m n o p r s t u f x s ch sh sh _ i _ e yu ya yo o q g h'.split(),
))


def plain(text):
    """Letters and digits only, in Latin, without the marks a recogniser rarely writes."""
    text = ''.join(CYRILLIC.get(c, c) for c in text.lower()).replace('_', '')
    return ' '.join(re.sub(r'[^a-z0-9 ]+', ' ', re.sub(r"[ʻʼ’‘'`]", '', text)).split())


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, cb in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (ca != cb))
    return row[-1]


def self_check():
    assert plain("Qo'shiq, Ўзбек!") == 'qoshiq ozbek'
    assert plain('Объект') == 'obekt'
    assert distance('kitob', 'kitob') == 0 and distance('kitob', 'kabob') == 2 and distance('', 'ab') == 2
    print('ok')


def main(lines, folder, name):
    import torch
    import torchaudio
    from transformers import WhisperForConditionalGeneration, WhisperProcessor

    sys.path.insert(0, os.environ['UZTTS'])
    from uztts.normalize import normalize

    def spell(t):
        return normalize(t.replace('ʻ', "'").replace('ʼ', "'"), mode='infer')

    processor = WhisperProcessor.from_pretrained(MODEL, local_files_only=True)
    model = WhisperForConditionalGeneration.from_pretrained(MODEL, local_files_only=True).to('cuda').eval()
    rows, errors, total = [], 0, 0
    wanted = [line.split('\t') for line in Path(lines).read_text(encoding='utf-8').splitlines() if line]
    for index, (key, _, text) in enumerate(wanted, 1):
        wave, rate = torchaudio.load(str(Path(folder) / f'{name}_{key}.wav'))
        wave = torchaudio.functional.resample(wave.mean(0), rate, 16000)
        # the recogniser drops everything after 30 s, and no sentence here is that long
        assert wave.shape[-1] <= 30 * 16000, f'{key}: longer than 30 s'
        features = processor(wave.numpy(), sampling_rate=16000, return_tensors='pt').input_features.to('cuda')
        with torch.inference_mode():
            heard = processor.batch_decode(model.generate(features), skip_special_tokens=True)[0].strip()
        want, got = plain(spell(text)), plain(spell(heard))
        wrong = distance(want, got)
        errors += wrong
        total += len(want)
        rows.append({'key': key, 'heard': heard, 'cer': round(wrong / len(want), 3)})
        print(f'Progress: {index}/{len(wanted)} {key} CER {wrong / len(want):.1%} | {heard}', flush=True)
    result = {'model': name, 'recogniser': MODEL, 'cer': round(errors / total, 4), 'lines': rows}
    (Path(folder) / 'score.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'{name}: CER {errors / total:.1%}')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    self_check() if sys.argv[1:] == ['--sinov'] else main(*sys.argv[1:4])
