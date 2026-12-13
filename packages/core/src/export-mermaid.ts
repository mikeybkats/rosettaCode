import { permalink, type Diagram, type DiagramNode, type Walkthrough } from '@awt/schema';

export interface MermaidOptions {
  /** https URL of the repo page. When set, nodes with a file get a `click` permalink. */
  repoUrl?: string | null;
  headSha: string;
  baseSha: string;
}

const safeId = (id: string) => `n_${id.replace(/[^A-Za-z0-9_]/g, '_')}`;
const label = (text: string) => text.replace(/"/g, '#quot;').replace(/[\r\n]+/g, ' ');
const plain = (text: string) => text.replace(/[;:#"\r\n]+/g, ' ').trim();

const SHAPES: Record<DiagramNode['type'], [string, string]> = {
  module: ['["', '"]'],
  class: ['["', '"]'],
  interface: ['[["', '"]]'],
  function: ['(["', '"])'],
  service: ['{{"', '"}}'],
  datastore: ['[("', '")]'],
  external: ['[/"', '"/]'],
  actor: ['(("', '"))'],
};

const CLASS_DEFS = [
  'classDef added fill:#dafbe1,stroke:#1a7f37,color:#0f2d17',
  'classDef modified fill:#fff8c5,stroke:#9a6700,color:#3b2300',
  'classDef removed fill:#ffebe9,stroke:#cf222e,color:#5c0f14,stroke-dasharray:4 3',
  'classDef unchanged fill:#f6f8fa,stroke:#8c959f,color:#24292f',
];

function nodeLink(node: DiagramNode, options: MermaidOptions): string | null {
  if (!options.repoUrl || !node.file) return null;
  const sha = node.status === 'removed' ? options.baseSha : options.headSha;
  return permalink(options.repoUrl, sha, node.file, node.lines);
}

function flowchart(diagram: Diagram, options: MermaidOptions): string {
  const out = [`flowchart ${diagram.kind === 'component' || diagram.kind === 'dataflow' ? 'LR' : 'TB'}`];
  const nodeLine = (node: DiagramNode) => {
    const [open, close] = SHAPES[node.type];
    const text = node.status === 'removed' ? `<s>${label(node.label)}</s>` : label(node.label);
    return `${safeId(node.id)}${open}${text}${close}:::${node.status}`;
  };
  const grouped = new Set<string>();
  for (const group of diagram.groups) {
    const members = diagram.nodes.filter((n) => n.group === group.id);
    if (members.length === 0) continue;
    out.push(`  subgraph g_${safeId(group.id)}["${label(group.label)}"]`);
    for (const node of members) {
      out.push(`    ${nodeLine(node)}`);
      grouped.add(node.id);
    }
    out.push('  end');
  }
  for (const node of diagram.nodes) if (!grouped.has(node.id)) out.push(`  ${nodeLine(node)}`);
  for (const edge of diagram.edges) {
    const arrow = edge.status === 'removed' ? '-.->' : edge.status === 'unchanged' ? '-->' : '==>';
    const text = edge.label ?? (edge.kind === 'uses' ? '' : edge.kind);
    out.push(`  ${safeId(edge.from)} ${arrow}${text ? `|"${label(text)}"|` : ''} ${safeId(edge.to)}`);
  }
  for (const def of CLASS_DEFS) out.push(`  ${def}`);
  for (const node of diagram.nodes) {
    const url = nodeLink(node, options);
    if (url) out.push(`  click ${safeId(node.id)} href "${url}" "${label(node.file!)}"`);
  }
  return out.join('\n');
}

const CLASS_ARROWS: Record<string, string> = {
  extends: '--|>',
  implements: '..|>',
  composes: '*--',
  aggregates: 'o--',
  calls: '-->',
  uses: '..>',
};

function classDiagram(diagram: Diagram, options: MermaidOptions): string {
  const out = ['classDiagram'];
  for (const node of diagram.nodes) {
    out.push(`  class ${safeId(node.id)}["${label(node.label)}"]`);
    if (node.type === 'interface') out.push(`  <<interface>> ${safeId(node.id)}`);
    else if (node.type !== 'class') out.push(`  <<${node.type}>> ${safeId(node.id)}`);
  }
  for (const edge of diagram.edges) {
    const arrow = CLASS_ARROWS[edge.kind] ?? '-->';
    const text = plain(edge.label ?? (CLASS_ARROWS[edge.kind] && edge.kind !== 'calls' && edge.kind !== 'uses' ? '' : edge.kind));
    out.push(`  ${safeId(edge.from)} ${arrow} ${safeId(edge.to)}${text ? ` : ${text}` : ''}`);
  }
  for (const node of diagram.nodes) {
    const url = nodeLink(node, options);
    if (url) out.push(`  click ${safeId(node.id)} href "${url}" "${label(node.file!)}"`);
  }
  const colours: Record<string, string> = {
    added: 'fill:#dafbe1,stroke:#1a7f37',
    modified: 'fill:#fff8c5,stroke:#9a6700',
    removed: 'fill:#ffebe9,stroke:#cf222e',
  };
  for (const node of diagram.nodes) {
    const style = colours[node.status];
    if (style) out.push(`  style ${safeId(node.id)} ${style}`);
  }
  return out.join('\n');
}

function sequenceDiagram(diagram: Diagram, options: MermaidOptions): string {
  const out = ['sequenceDiagram'];
  for (const node of diagram.nodes) {
    out.push(`  ${node.type === 'actor' ? 'actor' : 'participant'} ${safeId(node.id)} as ${plain(node.label)}`);
    const url = nodeLink(node, options);
    if (url) out.push(`  link ${safeId(node.id)}: ${plain(node.file!.split('/').pop()!)} @ ${url}`);
  }
  for (const message of diagram.messages) {
    const arrow = message.kind === 'return' ? '-->>' : message.kind === 'async' ? '-)' : '->>';
    const mark = message.status === 'added' ? '(new) ' : message.status === 'removed' ? '(removed) ' : '';
    out.push(`  ${safeId(message.from)}${arrow}${safeId(message.to)}: ${mark}${plain(message.label)}`);
  }
  return out.join('\n');
}

/** Mermaid source for one diagram: flowchart, classDiagram or sequenceDiagram by kind. */
export function diagramToMermaid(diagram: Diagram, options: MermaidOptions): string {
  if (diagram.kind === 'class') return classDiagram(diagram, options);
  if (diagram.kind === 'sequence') return sequenceDiagram(diagram, options);
  return flowchart(diagram, options);
}

export function walkthroughToMermaid(walkthrough: Walkthrough, repoUrl?: string | null): { id: string; title: string; source: string }[] {
  const options = { repoUrl: repoUrl ?? null, headSha: walkthrough.range.headSha, baseSha: walkthrough.range.baseSha };
  return walkthrough.diagrams.map((d) => ({ id: d.id, title: d.title, source: diagramToMermaid(d, options) }));
}
