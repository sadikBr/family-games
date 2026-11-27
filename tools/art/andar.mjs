// Emblem for «الأندر أغلى» (100×100, mascot pass): an answer board in two columns — the popular answers
// (right) opened in the teams' blue and orange, the rare ones (left) still hidden, the rarest glowing gold —
// with a big faceted gem above it: the rarer the answer, the more it is worth.
import { svg100 } from './mkit.mjs';
import { ROUND, ROUND_IN, base } from './games2.mjs';

const CREAM = '#FFF4DA';
const BLUE = '#3D7BE9';
const ORANGE = '#F08A3E';
const GOLD = '#F2B33D';
const HIDDEN = '#5B4BA8';

const bar = (x, y, w, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="7.4" rx="2.6" fill="${fill}" ${extra}/>`;

export function andar() {
  const rows = [52, 61.5, 71];
  return svg100(`
    ${base(ROUND, ROUND_IN, '#2B2766', '#8E4FD6', ['#B678F0', '#E3B5FF'])}
    <rect x="22" y="46" width="56" height="35" rx="6" fill="#1B1745" data-shade="0.9"/>
    ${rows.map((y, i) => bar(51.5, y, 22.5, i === 1 ? ORANGE : BLUE)).join('')}
    ${rows.map((y, i) => bar(26, y, 22.5, i === 2 ? GOLD : HIDDEN, i === 2 ? '' : 'data-flat')).join('')}
    ${rows.map((y, i) => `<path d="M${55} ${y + 3.7} H${66}" stroke="${CREAM}" stroke-width="1.6" stroke-linecap="round" opacity="${i === 1 ? 0.9 : 0.75}" data-flat/>`).join('')}
    <path d="M30 74.7 H41" stroke="#7A4A00" stroke-width="1.6" stroke-linecap="round" data-flat/>
    <g transform="translate(50 30)">
      <path d="M-15 -4 L-8 -12 H8 L15 -4 L0 16Z" fill="#53C7F0" data-shade="0.85"/>
      <path d="M-15 -4 H15 M-8 -12 L-4 -4 L0 16 M8 -12 L4 -4 L0 16 M-4 -4 L0 -12 L4 -4" stroke="#E8FBFF" stroke-width="1.1" fill="none" stroke-linejoin="round" data-flat/>
      <path d="M-8 -12 L-4 -4 H-15Z" fill="#A9E9FF" opacity="0.8" data-noline data-noshade/>
    </g>
    <path d="M73 20 l1.4 3 3 1.4 -3 1.4 -1.4 3 -1.4 -3 -3 -1.4 3 -1.4Z" fill="${CREAM}" data-flat/>
    <path d="M27 26 l1 2.2 2.2 1 -2.2 1 -1 2.2 -1 -2.2 -2.2 -1 2.2 -1Z" fill="${CREAM}" data-flat/>
    <circle cx="35.5" cy="40" r="1.3" fill="${CREAM}" data-flat/>`);
}
