"""Render the dated README snapshot. Optional docs dependency: matplotlib==3.11.2."""
from pathlib import Path
import io
import json
import re
import xml.etree.ElementTree as ET
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'docs/assets/benchmarks'
DATA = json.loads((OUT / '2026-11-29.json').read_text())
# Retain the kit's navy/blue identity on a light, flat, GitHub-friendly canvas.
PAPER, INK, MUTED, ACCENT = '#f8fafc', '#111d32', '#475569', '#1d4ed8'
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 13,
                     'svg.fonttype': 'path', 'svg.hashsalt': 'aak-readme-2026-11-29'})

def render(slug, title, subtitle, labels, values, value_labels, xlabel, xmax, footer):
    fig, ax = plt.subplots(figsize=(10, 6.25), dpi=96)
    fig.patch.set_facecolor(PAPER)
    ax.set_facecolor(PAPER)
    fig.subplots_adjust(left=.25, right=.89, top=.74, bottom=.22)
    fig.text(.06, .90, title, color=INK, fontsize=25, fontweight='bold')
    fig.text(.06, .84, subtitle, color=MUTED, fontsize=13)
    positions = list(range(len(labels)))
    colors = [ACCENT] + [MUTED] * (len(labels) - 1)
    ax.barh(positions, values, height=.60, color=colors, zorder=3)
    ax.set_yticks(positions, labels, color=INK)
    ax.invert_yaxis()
    ax.set_xlim(0, xmax)
    ax.set_xlabel(xlabel, color=MUTED, labelpad=12)
    ax.xaxis.grid(True, color='#dbe1e8', linewidth=.7, zorder=0)
    ax.tick_params(axis='both', length=0, pad=10, colors=MUTED)
    for spine in ax.spines.values():
        spine.set_visible(False)
    for i, (v, label) in enumerate(zip(values, value_labels)):
        ax.text(v + xmax * .02, i, label, va='center', color=INK, fontsize=13, fontweight='bold')
    fig.text(.06, .075, footer, color=MUTED, fontsize=11)
    buffer = io.StringIO()
    fig.savefig(buffer, format='svg', metadata={'Date': None, 'Creator': 'AI Agent Kit / Matplotlib'})
    plt.close(fig)
    svg = buffer.getvalue()
    svg = svg[svg.index('<svg'):]
    svg = re.sub(r'<svg\b[^>]*>', '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 720 450" role="img" aria-labelledby="'+slug+'-title '+slug+'-desc">', svg, count=1)
    description = '; '.join(f'{label}: {value}' for label, value in zip(labels, value_labels)) + '. ' + xlabel + '.'
    svg = svg.replace('>', f'><title id="{slug}-title">{title}</title><desc id="{slug}-desc">{description}</desc>', 1)
    # Matplotlib works in points. This group provides the doc-inline 960 x 600 canvas.
    node = ET.fromstring(svg)
    node.set('viewBox', '0 0 960 600')
    ns = '{http://www.w3.org/2000/svg}'
    group = ET.Element(ns+'g', {'transform':'scale(1.3333333333333333)'})
    for child in list(node)[2:]:
        node.remove(child)
        group.append(child)
    node.append(group)
    ET.register_namespace('', 'http://www.w3.org/2000/svg')
    ET.register_namespace('xlink', 'http://www.w3.org/1999/xlink')
    svg = '\n'.join(line.rstrip() for line in ET.tostring(node, encoding='unicode').splitlines())
    html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title>
<style>body{{margin:0;background:{PAPER};font-family:system-ui,sans-serif}}.diagram-container{{width:100%;overflow-x:auto}}svg{{display:block;width:100%;min-width:960px}}@media print{{.diagram-container{{overflow:visible}}svg{{min-width:0}}}}</style></head>
<body><main class="diagram-container">{svg}</main></body></html>'''
    (OUT / f'{slug}.html').write_text(html)
    # Export the generated HTML figure; all Matplotlib styles are inline.
    exported = re.search(r'<svg\b.*?</svg>', html, re.S).group(0)
    ET.fromstring(exported)
    (OUT / f'{slug}.svg').write_text('<?xml version="1.0" encoding="UTF-8"?>\n' + exported + '\n')

cases = DATA['routing']['cases']
labels = ['Bug fix', 'Small feature', 'Refactor', 'UI change', 'Database change', 'Investigation', 'Multi-unit change']
values = [c['p95_ms'] for c in cases]
render('routing-latency', 'A short path from request to workflow',
       'Local router · seven requests · 30 samples each · no LLM calls',
       labels, values, [f'{v:.3f}' for v in values], 'p95 latency (ms) · lower is faster', 1.2,
       '2026-11-29 · macOS / Apple M1 Pro / Node 25.9.0 · warm filesystem caches')
refs = DATA['references']
values = [sum(s['detected'] for s in r['seeded_regressions']) for r in refs]
render('regression-detection', 'Known regressions caught',
       '11 known defects seeded into four local reference fixtures',
       [r['name'] for r in refs], values,
       [f"{v} / {len(r['seeded_regressions'])}" for v, r in zip(values, refs)],
       'Seeded regressions detected (count)', 6,
       '2026-11-29 · known seeds only, not exhaustive coverage · advisory lookup unavailable')
