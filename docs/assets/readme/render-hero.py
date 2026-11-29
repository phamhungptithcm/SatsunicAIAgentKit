"""Rebuild the compact README wordmark with optional Matplotlib 3.11.2."""
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

out = Path(__file__).resolve().parent
plt.rcParams.update({'font.family': 'DejaVu Sans'})
fig = plt.figure(figsize=(12, 2), dpi=160, facecolor='#101b30')
ax = fig.add_axes([0, 0, 1, 1], xlim=(0, 1200), ylim=(200, 0))
ax.set_axis_off()
ax.text(52, 49, 'HUNPEOLABS / OPEN SOURCE', color='#94a7c7', fontsize=9,
        va='center', weight='normal')
ax.text(50, 104, 'AI Agent Kit', color='#f8fafc', fontsize=36,
        va='center', weight='normal')
ax.text(53, 156, 'From a coding request to a verified change.',
        color='#cbd5e1', fontsize=14, va='center')
# Decorative bracket/check wordmark; it makes no verification-status claim.
ax.plot([1016, 998, 1016], [69, 104, 139], color='#8faeff', linewidth=3,
        solid_capstyle='round', solid_joinstyle='round')
ax.plot([1084, 1102, 1084], [69, 104, 139], color='#8faeff', linewidth=3,
        solid_capstyle='round', solid_joinstyle='round')
ax.plot([1027, 1043, 1073], [104, 120, 88], color='#f8fafc', linewidth=3,
        solid_capstyle='round', solid_joinstyle='round')
fig.savefig(out / 'hero.png', dpi=160, metadata={'Software':'AI Agent Kit / Matplotlib'})
plt.close(fig)
