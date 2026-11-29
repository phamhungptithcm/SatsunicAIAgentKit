"""Render real recorded trials, never substitute fixture values or missing usage."""
from pathlib import Path
import io
import json
import re
import sys
import xml.etree.ElementTree as ET
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter, MaxNLocator

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'docs/assets/benchmarks/live-model-2026-11-29.json'
DATA = json.loads(SOURCE.read_text())
OUT = ROOT / 'docs/assets/benchmarks'
ROWS = DATA['records']
if not ROWS or not any(row.get('model_completed') for row in ROWS):
    raise SystemExit('No completed real-model trials; refusing to draw a performance chart.')

PAPER, INK, MUTED, ACCENT = '#ffffff', '#20252b', '#59616b', '#2455c7'
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 10,
                     'svg.fonttype': 'path', 'svg.hashsalt': 'aak-live-pilot-v1'})
fig, axes = plt.subplots(1, 2, figsize=(12, 5), dpi=100, sharey=True)
fig.patch.set_facecolor(PAPER)
fig.subplots_adjust(left=.265, right=.965, top=.69, bottom=.26, wspace=.18)
fig.text(.04, .90, 'Real fixes, measured runs', fontsize=21, color=INK, weight='normal')
planned = DATA['manifest']['protocol']['max_trials']
passed = sum(bool(row['solved']) for row in ROWS)
fig.text(.04, .83, f'gpt-6-astra · high reasoning · {passed}/{len(ROWS)} passed upstream tests · {len(ROWS)}/{planned} trials recorded', fontsize=10.5, color=MUTED)
groups = [(task, arm) for task in ['p-limit', 'p-map'] for arm in ['baseline', 'candidate']]
ys = [3.2, 2.6, 1.2, .6]
labels = []
for task, arm in groups:
    subset = [r for r in ROWS if r['task'] == task and r['arm'] == arm]
    label = 'Post-Prompt-1' if arm == 'baseline' else '2.0 candidate'
    labels.append(f'{task} · {label}')

missing = 0
for ax, field, divisor, title in zip(axes, ['elapsed_ms', 'total_tokens'], [1000, 1000], ['Supervisor time · seconds', 'Input + output · thousands of tokens']):
    maximum = max((r[field] / divisor for r in ROWS if isinstance(r.get(field), (int, float))), default=1)
    ax.set_xlim(0, max(1, maximum * 1.12))
    ax.set_ylim(0, 3.85)
    ax.set_title(title, loc='left', fontsize=10, color=INK, pad=16)
    ax.xaxis.set_major_locator(MaxNLocator(nbins=4, min_n_ticks=3))
    ax.xaxis.set_major_formatter(FuncFormatter(lambda value, _: f'{value:g}'))
    ax.grid(axis='x', color='#e8ebee', linewidth=.55, zorder=0)
    ax.tick_params(axis='both', length=0, pad=9, labelcolor=MUTED)
    for spine in ax.spines.values():
        spine.set_visible(False)
    for y, (task, arm) in zip(ys, groups):
        subset = sorted((r for r in ROWS if r['task'] == task and r['arm'] == arm), key=lambda r: r['repeat'])
        for i, row in enumerate(subset):
            value = row.get(field)
            if value is None:
                missing += 1
                continue
            offset = (i - (len(subset) - 1) / 2) * .085
            color = MUTED if arm == 'baseline' else ACCENT
            ax.scatter(value / divisor, y + offset, s=24, marker='o' if row['solved'] else 'x',
                       facecolors=PAPER if arm == 'baseline' else color,
                       edgecolors=color, linewidths=.9, zorder=3)
    ax.set_yticks(ys, labels)
axes[1].tick_params(labelleft=False)
legend = 'One dot per run. Hollow: Post-Prompt-1. Solid: 2.0 candidate.'
if any(not row['solved'] for row in ROWS):
    legend += ' Cross: failed evaluation.'
fig.text(.04, .14, legend, fontsize=9, color=MUTED)
fig.text(.04, .085, 'Lower values use less time or tokens. Cached input is included. Review remains required.', fontsize=9, color=MUTED)
if missing:
    fig.text(.04, .035, f'{missing} unavailable measurements are omitted from the plot and retained in the data.', fontsize=8.5, color=MUTED)

buffer = io.StringIO()
fig.savefig(buffer, format='svg', metadata={'Date': None, 'Creator': 'AI Agent Kit / Matplotlib'})
plt.close(fig)
svg = buffer.getvalue()[buffer.getvalue().index('<svg'):]
node = ET.fromstring(svg)
ns = '{http://www.w3.org/2000/svg}'
node.set('viewBox', '0 0 960 400')
node.attrib.pop('width', None)
node.attrib.pop('height', None)
node.set('role', 'img')
node.set('aria-labelledby', 'live-pilot-title live-pilot-desc')
group = ET.Element(ns + 'g', {'transform': 'scale(1.1111111111111112)'})
for child in list(node):
    node.remove(child)
    group.append(child)
title = ET.SubElement(node, ns + 'title', {'id': 'live-pilot-title'})
title.text = 'Real-model bug-fix pilot: time, tokens and upstream test outcomes'
desc = ET.SubElement(node, ns + 'desc', {'id': 'live-pilot-desc'})
desc.text = '; '.join(f"{r['id']}: {'passed' if r['solved'] else 'failed'}, {r['elapsed_ms']/1000:.1f} seconds, {r['total_tokens']} tokens" for r in ROWS)
node.append(group)
ET.register_namespace('', 'http://www.w3.org/2000/svg')
ET.register_namespace('xlink', 'http://www.w3.org/1999/xlink')
svg = '\n'.join(line.rstrip() for line in ET.tostring(node, encoding='unicode').splitlines())
html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Real-model benchmark</title><style>body{{margin:0;background:white;font-family:system-ui,sans-serif}}.diagram-container{{width:100%;overflow-x:auto}}svg{{display:block;width:100%;min-width:960px}}@media print{{svg{{min-width:0}}}}</style></head>
<body><main class="diagram-container">{svg}</main></body></html>'''
(OUT / 'live-model.html').write_text(html)
exported = re.search(r'<svg\b.*?</svg>', html, re.S).group(0)
ET.fromstring(exported)
(OUT / 'live-model.svg').write_text('<?xml version="1.0" encoding="UTF-8"?>\n' + exported + '\n')
print(OUT / 'live-model.svg')
