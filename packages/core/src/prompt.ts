import { slugify, type Priority } from '@awt/schema';
import { GENERATE_MD } from './generated/instructions.js';
import { CONTEXT_FILE, WALKTHROUGH_DIR, WALKTHROUGH_SUFFIX } from './files.js';

const RANGE_BLOCK = /<!-- range:start -->\n([\s\S]*?)<!-- range:end -->\n?/;

export const INSTRUCTIONS_VERSION = /<!-- instructions-version: ([^ ]+) -->/.exec(GENERATE_MD)?.[1] ?? '0.0.0';

export interface PromptRange {
  repoRoot: string;
  base: string;
  baseSha: string;
  head: string;
  headSha: string;
  commitCount: number;
  priorities: Priority[];
  /** Walkthrough path relative to the repo root. Defaults to one named after the branch. */
  outputPath?: string;
}

export function defaultOutputPath(head: string): string {
  return `${WALKTHROUGH_DIR}/${slugify(head)}${WALKTHROUGH_SUFFIX}`;
}

function formatPriorities(priorities: Priority[]): string {
  if (priorities.length === 0) {
    return '_None defined._ Ask the user for their priorities once. If they have none, rate every card `unknown` with `missingInfo: ["No priorities defined"]`.';
  }
  return priorities
    .map((p) => `- \`${p.id}\` — **${p.label}** (weight ${p.weight})${p.description ? `: ${p.description}` : ''}`)
    .join('\n');
}

const stripVersion = (text: string) => text.replace(/^<!-- instructions-version: [^\n]*-->\n/, '');

/** The instructions with no range filled in. Every agent adapter is built from this. */
export function genericInstructions(): string {
  return stripVersion(GENERATE_MD).replace(
    RANGE_BLOCK,
    `## This run\n\nDo not wait for a pasted prompt. Run \`rosetta collect\` (or the \`collect_context\` MCP tool) to learn the branch, range and priorities; they land in \`.walkthroughs/.cache/context.json\`. Write the walkthrough to \`.walkthroughs/<slug>.walkthrough.json\` (slug from the branch name). Set \`generator.instructionsVersion\` to \`${INSTRUCTIONS_VERSION}\`.\n`,
  );
}

/** The instructions filled in for one branch: what `rosetta prompt` prints. */
export function renderPrompt(range: PromptRange): string {
  const values: Record<string, string> = {
    repoRoot: range.repoRoot,
    base: range.base,
    baseSha: range.baseSha.slice(0, 7),
    head: range.head,
    headSha: range.headSha.slice(0, 7),
    commitCount: String(range.commitCount),
    contextPath: CONTEXT_FILE,
    outputPath: range.outputPath ?? defaultOutputPath(range.head),
    instructionsVersion: INSTRUCTIONS_VERSION,
    priorities: formatPriorities(range.priorities),
  };
  return stripVersion(GENERATE_MD)
    .replace(/<!-- range:(start|end) -->\n/g, '')
    .replace(/\{\{(\w+)\}\}/g, (whole, key: string) => values[key] ?? whole);
}
