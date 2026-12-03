"""Rebuild the v2.1 README figures from recorded data (optional Matplotlib)."""
from pathlib import Path
import io
import json
import re
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parents[2]
PAPER, INK, MUTED, ACCENT = '#f5f5f5', '#2d3142', '#4f5d75', '#bf4520'
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 11,
                     'svg.fonttype': 'path', 'svg.hashsalt': 'aak-v210'})


def save(fig, directory, slug, title, description):
    directory.mkdir(parents=True, exist_ok=True)
    buffer = io.StringIO()
    fig.savefig(buffer, format='svg', metadata={'Date': None})
    svg = buffer.getvalue()
    svg = svg[svg.index('<svg'):]
    svg = svg.replace('<svg ', f'<svg role="img" aria-labelledby="{slug}-title {slug}-desc" ', 1)
    end = svg.index('>')
    svg = svg[:end+1] + f'<title id="{slug}-title">{title}</title><desc id="{slug}-desc">{description}</desc>' + svg[end+1:]
    width = float(re.search(r'viewBox="0 0 ([\d.]+)', svg).group(1))
    html = f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title><style>body{{margin:0;background:{PAPER}}}.diagram-container{{width:100%;overflow-x:auto}}svg{{display:block;width:100%;min-width:{width}px}}@media print{{.diagram-container{{overflow:visible}}svg{{min-width:0}}}}</style></head><body><main class="diagram-container">{svg}</main></body></html>'
    (directory / f'{slug}.html').write_text(html)
    (directory / f'{slug}.svg').write_text(svg)
    fig.savefig(directory / f'{slug}.png', dpi=200, facecolor=PAPER)
    plt.close(fig)


fig = plt.figure(figsize=(12, 2.15), facecolor=PAPER)
fig.text(.045, .78, 'HUNPEOLABS / OPEN SOURCE', color=MUTED, fontsize=9)
fig.text(.042, .40, 'AI Agent Kit', color=INK, fontsize=36, weight='semibold')
fig.text(.045, .17, 'Your agent. Context that stays. Work you can verify.', color=MUTED, fontsize=13)
fig.text(.93, .44, '{ }', color=ACCENT, fontsize=40, ha='right')
save(fig, ROOT / 'docs/assets/readme', 'hero-v210', 'AI Agent Kit',
     'A workflow, task memory, and verification layer inside your coding agent.')

data = json.loads((ROOT / 'docs/assets/benchmarks/chat-efficiency-2.1.0.json').read_text())
series = {}
for arm in ['direct-verifier', 'session-aware']:
    rows = [r for r in data['rows'] if r['arm'] == arm]
    assert {r['adapter'] for r in rows} == {'codex', 'claude'}
    values = [[x['cumulative_check_runs'] for x in r['observations']] for r in rows]
    assert values[0] == values[1], 'Hosts differ; draw separate series instead of hiding differences'
    series[arm] = values[0]
avoided = series['direct-verifier'][-1] - series['session-aware'][-1]
fig, ax = plt.subplots(figsize=(12, 4.8), facecolor=PAPER)
fig.subplots_adjust(left=.085, right=.66, bottom=.23, top=.71)
ax.set_facecolor(PAPER)
fig.text(.045, .90, 'Reuse evidence. Recheck when code changes.', color=INK, fontsize=21)
fig.text(.045, .82, 'Six completion events · code changes at event 4 · both host adapters return the same counts', color=MUTED, fontsize=10)
for arm, color, label, dash in [('direct-verifier', MUTED, 'Direct verifier', '--'), ('session-aware', ACCENT, 'Session-aware Stop', '-')]:
    ax.plot(range(1, 7), series[arm], dash, color=color, linewidth=2, label=label)
    if arm == 'session-aware': ax.scatter(range(1, 7), series[arm], color=color, s=28, zorder=4)
ax.set_xlim(.8, 6.2); ax.set_ylim(0, 6.6)
ax.set_xticks(range(1, 7)); ax.set_yticks([0, 2, 4, 6])
ax.set_xlabel('Completion event (Stop)', color=MUTED, labelpad=10)
ax.set_ylabel('Cumulative check runs', color=MUTED, labelpad=10)
ax.tick_params(length=0, colors=MUTED, pad=8)
ax.grid(axis='y', color='#d9dcdf', linewidth=.6)
for spine in ax.spines.values(): spine.set_visible(False)
ax.annotate('Code changes', xy=(4, 2), xytext=(4.15, 3.1), color=INK, fontsize=10,
            arrowprops={'arrowstyle': '-', 'color': MUTED, 'lw': .8})
fig.text(.73, .60, f'{series["session-aware"][-1]} vs {series["direct-verifier"][-1]}', color=ACCENT, fontsize=33)
fig.text(.73, .52, 'check executions', color=INK, fontsize=13)
fig.text(.73, .40, f'{avoided} duplicate runs avoided', color=INK, fontsize=12)
fig.text(.73, .33, 'Changed code still reverified.', color=MUTED, fontsize=10)
ax.legend(loc='upper left', bbox_to_anchor=(0, 1.11), frameon=False, ncol=2, fontsize=10)
fig.text(.045, .065, 'Controlled local fixture, same current verifier; not a version comparison. No model calls or cost/speed claim.', color=MUTED, fontsize=9)
save(fig, ROOT / 'docs/assets/benchmarks', 'chat-efficiency-v210',
     'Completion checks without duplicate work',
     'Across six Stop events with a code change at event four, the direct verifier runs six checks and the session-aware handler runs two; both Codex and Claude adapter fixtures match. No model or billing measurement.')
