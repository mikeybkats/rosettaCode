import {
  commitUrl,
  formatRef,
  groupBySection,
  permalink,
  shortSha,
  type BodyCard,
  type CodeRef,
  type IntroCard,
  type Priority,
  type Walkthrough,
} from '@awt/schema';
import { walkthroughToMermaid } from './export-mermaid.js';

export interface MarkdownOptions {
  /** https URL of the repo page, for permalinks. Without it refs are plain text. */
  repoUrl?: string | null;
  /** Priorities to show when the walkthrough defines none of its own. */
  defaultPriorities?: Priority[];
}

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const RATING: Record<string, string> = { good: '🟢 good', mixed: '🟡 mixed', poor: '🔴 poor', unknown: '⚪ unknown' };

function refLine(ref: CodeRef, repoUrl: string | null | undefined): string {
  const where = `\`${formatRef(ref.file, ref.lines)}\` @ \`${shortSha(ref.commit)}\``;
  const name = ref.label ? `**${ref.label}** — ` : '';
  // Removed files don't exist at the commit that removed them, so link to the commit instead.
  const url = !repoUrl ? null : ref.role === 'removed' ? commitUrl(repoUrl, ref.commit) : permalink(repoUrl, ref.commit, ref.file, ref.lines);
  return `- ${name}${url ? `[${where}](${url})` : where} _(${ref.role})_`;
}

function introSection(w: Walkthrough, intro: IntroCard): string[] {
  const titles = new Map(w.sections.map((s) => [s.id, s.title]));
  const out = [`## ${intro.title}`, '', intro.problem, '', '**What changes, and why**', ''];
  for (const change of intro.changes) {
    out.push(`- **${change.what}** — ${change.why} _(${titles.get(change.section) ?? change.section})_`);
  }
  out.push('', '**Review focus**', '');
  for (const item of intro.reviewFocus) out.push(`- ${item}`);
  if (intro.links.length > 0) {
    out.push('', intro.links.map((l) => `[${l.label}](${l.url})`).join(' · '));
  }
  return out;
}

function cardSection(w: Walkthrough, card: BodyCard, number: number, options: MarkdownOptions): string[] {
  const badge = card.kind === 'strategy' ? 'strategy' : card.role;
  const out = [
    `<a id="card-${card.id}"></a>`,
    `### ${number}. ${card.title}`,
    '',
    `\`${badge}\` · fit: ${RATING[card.fit.rating]} · back-compat: \`${card.systemic.backCompat}\``,
    '',
    card.description,
    '',
    '| Pro | Con |',
    '| --- | --- |',
    ...card.tradeoffs.map((t) => `| ${cell(t.pro)} | ${cell(t.con)} |`),
    '',
    `**Systemic effect.** ${card.systemic.summary}${card.systemic.areas.length > 0 ? ` _Areas: ${card.systemic.areas.join(', ')}._` : ''}`,
  ];
  if (card.systemic.api.length > 0) {
    out.push('');
    for (const api of card.systemic.api) out.push(`- \`${api.symbol}\`: ${api.change}${api.breaking ? ' **(breaking)**' : ''}`);
  }
  if (card.fit.byPriority.length > 0) {
    const labels = new Map([...(options.defaultPriorities ?? []), ...w.priorities].map((p) => [p.id, p.label]));
    out.push('', '| Priority | Fit | Why |', '| --- | --- | --- |');
    for (const entry of card.fit.byPriority) {
      out.push(`| ${cell(labels.get(entry.priority) ?? entry.priority)} | ${RATING[entry.rating]} | ${cell(entry.reason)} |`);
    }
  }
  if (card.fit.missingInfo.length > 0) out.push('', `**Missing information:** ${card.fit.missingInfo.join('; ')}`);
  out.push('', '**Code**', '', ...card.refs.map((ref) => refLine(ref, options.repoUrl)));
  const footer: string[] = [];
  if (card.diagram) {
    const diagram = w.diagrams.find((d) => d.id === card.diagram!.id);
    if (diagram) footer.push(`Diagram: [${diagram.title}](#diagram-${diagram.id})`);
  }
  if (card.dependsOn.length > 0) {
    footer.push(`Builds on: ${card.dependsOn.map((dep) => `[${w.cards.find((c) => c.id === dep)?.title ?? dep}](#card-${dep})`).join(', ')}`);
  }
  if (footer.length > 0) out.push('', footer.join(' · '));
  return out;
}

/** The walkthrough as Markdown with Mermaid diagrams, ready to paste into a PR description. */
export function walkthroughToMarkdown(w: Walkthrough, options: MarkdownOptions = {}): string {
  const out: string[] = [`# ${w.title}`, ''];
  const { range } = w;
  out.push(
    `\`${range.head}\` (\`${shortSha(range.headSha)}\`) → \`${range.base}\` (\`${shortSha(range.baseSha)}\`) · ${range.commits.length} commit${range.commits.length === 1 ? '' : 's'}${w.generator ? ` · written by ${[w.generator.agent, w.generator.model].filter(Boolean).join(' / ')}` : ''}`,
    '',
  );

  const intro = w.cards.find((c): c is IntroCard => c.kind === 'intro');
  if (intro) out.push(...introSection(w, intro), '');

  const groups = groupBySection(w);
  const numbers = new Map<string, number>();
  w.cards.filter((c) => c.kind !== 'intro').forEach((c, i) => numbers.set(c.id, i + 1));

  out.push('## Contents', '');
  for (const group of groups) {
    const cards = group.cards.filter((c) => c.kind !== 'intro');
    if (cards.length === 0) continue;
    out.push(`- **${group.title}**`);
    for (const card of cards) out.push(`  - [${numbers.get(card.id)}. ${card.title}](#card-${card.id})`);
  }
  if (w.diagrams.length > 0) out.push('- [**Diagrams**](#diagrams)');
  out.push('');

  const priorities = w.priorities.length > 0 ? w.priorities : (options.defaultPriorities ?? []);
  if (priorities.length > 0) {
    out.push('## Priorities', '', '| Priority | Weight | Meaning |', '| --- | --- | --- |');
    for (const p of priorities) out.push(`| ${cell(p.label)} | ${p.weight} | ${cell(p.description ?? '')} |`);
    out.push('');
  }

  for (const group of groups) {
    const cards = group.cards.filter((c): c is BodyCard => c.kind !== 'intro');
    if (cards.length === 0) continue;
    out.push(`## ${group.title}`, '');
    if (group.problem) out.push(`> ${group.problem}`, '');
    for (const card of cards) out.push(...cardSection(w, card, numbers.get(card.id)!, options), '');
  }

  const diagrams = walkthroughToMermaid(w, options.repoUrl);
  if (diagrams.length > 0) {
    out.push('<a id="diagrams"></a>', '## Diagrams', '');
    for (const diagram of diagrams) {
      out.push(`<a id="diagram-${diagram.id}"></a>`, `### ${diagram.title}`, '', '```mermaid', diagram.source, '```', '');
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
