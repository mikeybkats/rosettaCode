import type { Diagram } from '@awt/schema';

const LANE = 180;
const BOX_W = 132;
const BOX_H = 38;
const TOP = 14;
const FIRST = TOP + BOX_H + 34;
const STEP = 42;

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Sequence diagrams use a simple lane layout instead of ELK: one column per participant, one row
 * per message. Returns an SVG string styled by the classes in the diagram component's stylesheet.
 */
export function sequenceSvg(diagram: Diagram, focus: ReadonlySet<string>, selected: string | null): string {
  const lane = new Map(diagram.nodes.map((node, index) => [node.id, index * LANE + LANE / 2]));
  const width = Math.max(1, diagram.nodes.length) * LANE;
  const height = FIRST + diagram.messages.length * STEP + 12;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(diagram.title)}">`,
    '<defs>',
    '<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker>',
    '<marker id="open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10" fill="none" stroke="context-stroke" stroke-width="1.5"/></marker>',
    '</defs>',
  ];

  for (const node of diagram.nodes) {
    const x = lane.get(node.id)!;
    const classes = ['participant', node.status, focus.has(node.id) ? 'focus' : 'dim', selected === node.id ? 'selected' : ''].join(' ');
    parts.push(
      `<g class="${classes}" data-node="${esc(node.id)}" tabindex="0" role="button" aria-label="${esc(node.label)}">`,
      `<line class="lifeline" x1="${x}" y1="${TOP + BOX_H}" x2="${x}" y2="${height - 6}"/>`,
      `<rect x="${x - BOX_W / 2}" y="${TOP}" width="${BOX_W}" height="${BOX_H}" rx="${node.type === 'actor' ? BOX_H / 2 : 5}"/>`,
      `<text x="${x}" y="${TOP + BOX_H / 2 + 4}" text-anchor="middle">${esc(node.label)}</text>`,
      '</g>',
    );
  }

  diagram.messages.forEach((message, index) => {
    const from = lane.get(message.from);
    const to = lane.get(message.to);
    if (from === undefined || to === undefined) return;
    const y = FIRST + index * STEP;
    const lit = focus.has(message.from) || focus.has(message.to);
    const classes = ['message', message.kind, message.status, lit ? '' : 'dim'].join(' ');
    const marker = message.kind === 'async' ? 'open' : 'arrow';
    parts.push(`<g class="${classes}">`);
    if (from === to) {
      parts.push(
        `<path d="M${from},${y - 8} h36 v16 h-30" marker-end="url(#${marker})"/>`,
        `<text x="${from + 44}" y="${y + 4}">${esc(message.label)}</text>`,
      );
    } else {
      const inset = from < to ? 2 : -2;
      parts.push(
        `<line x1="${from}" y1="${y}" x2="${to - inset}" y2="${y}" marker-end="url(#${marker})"/>`,
        `<text x="${(from + to) / 2}" y="${y - 7}" text-anchor="middle">${esc(message.label)}</text>`,
      );
    }
    parts.push('</g>');
  });

  parts.push('</svg>');
  return parts.join('');
}
