#!/bin/sh
# Turns media/raw/*.webm and its captions into media/last-sip-demo.mp4 (1920x1080).
# Needs ffmpeg and python3. Run from the project folder after tools/record-demo.py.
set -e
python3 - <<'PY'
import json, os
caps = json.load(open('media/raw/captions.json'))
# Stretches of waiting are played faster: [start, end, factor] in seconds.
fast = json.load(open('media/raw/fast.json')) if os.path.exists('media/raw/fast.json') else []
def shift(t):
    out = t
    for a, b, k in fast:
        if t > a:
            out -= (min(t, b) - a) * (1 - 1 / k)
    return out
caps = [[shift(a), text, shift(b)] for a, text, b in caps]
parts, at = [], 0
for i, (a, b, k) in enumerate(fast):
    parts.append(f'[0:v]trim={at}:{a},setpts=PTS-STARTPTS[p{i}a]')
    parts.append(f'[0:v]trim={a}:{b},setpts=(PTS-STARTPTS)/{k}[p{i}b]')
    at = b
parts.append(f'[0:v]trim=start={at},setpts=PTS-STARTPTS[pz]')
labels = ''.join(f'[p{i}a][p{i}b]' for i in range(len(fast))) + '[pz]'
parts.append(f'{labels}concat=n={len(fast) * 2 + 1}:v=1:a=0[cut]')
open('media/raw/cut.txt', 'w').write(';'.join(parts))
def ts(t):
    h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return f'{h}:{m:02d}:{s:05.2f}'
head = """[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV
Style: Cap,Last Sip Captions,40,&H00FFF7F3,&H00572B0B,&H00572B0B,0,0,1,0,0,2,80,80,26

[Events]
Format: Layer, Start, End, Style, Text
"""
lines = [f'Dialogue: 0,{ts(a)},{ts(b - 0.05)},Cap,{text}' for a, text, b in caps]
open('media/raw/captions.ass', 'w').write(head + '\n'.join(lines) + '\n')
PY
mkdir -p media/raw/fonts
# libass needs a plain font file: one fixed instance of the variable font.
# (pip install fonttools brotli)
python3 - <<'PY'
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
f = TTFont('assets/fonts/bricolage.woff2')
axes = {t.axisTag: t for t in f['fvar'].axes}
pick = {'wght': 560, 'opsz': 24, 'wdth': 100}
f = instancer.instantiateVariableFont(f, {k: max(axes[k].minValue, min(axes[k].maxValue, v)) for k, v in pick.items() if k in axes})
for rec in f['name'].names:
    if rec.nameID in (1, 4, 16):
        rec.string = 'Last Sip Captions'
f.flavor = None
f.save('media/raw/fonts/captions.ttf')
PY
ffmpeg -y -loglevel error -i media/raw/*.webm -f lavfi -i anullsrc=r=48000:cl=stereo \
  -filter_complex "$(cat media/raw/cut.txt);[cut]scale=1584:990:flags=lanczos,pad=1920:1080:168:0:color=0x0B2257,ass=media/raw/captions.ass:fontsdir=media/raw/fonts[v]" \
  -map "[v]" -map 1:a -shortest -c:v libx264 -preset slow -crf 23 -tune animation -pix_fmt yuv420p -r 30 -c:a aac -b:a 96k -movflags +faststart media/last-sip-demo.mp4
echo media/last-sip-demo.mp4
