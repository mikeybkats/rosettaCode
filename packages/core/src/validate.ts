import {
  CROSS_CUTTING,
  DESCRIPTION_WORDS,
  INTRO_ITEM_MAX_WORDS,
  ROLE_RANK,
  VERIFICATION,
  Walkthrough,
  findDependencyCycle,
  sameSha,
  shortSha,
  descriptionParts,
  findGlossaryTerm,
  glossaryKey,
  italicTerms,
  wordCount,
  type Card,
  type Priority,
} from '@awt/schema';
import { changedFiles, countLines, fileAtCommit, parentOf, resolveCommit } from './git.js';
import { WALKTHROUGH_DIR, effectivePriorities } from './files.js';

export type JsonPath = (string | number)[];

export interface Issue {
  severity: 'error' | 'warning';
  /** Stable rule id, e.g. "ref-file-missing". */
  rule: string;
  message: string;
  /** Location in the walkthrough JSON. */
  path: JsonPath;
}

export interface ValidationResult {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  issues: Issue[];
  /** Present when the file matched the schema. */
  walkthrough?: Walkthrough;
}

export interface ValidateOptions {
  /** Repo to check commits, files and line ranges against. Omit to skip the git checks. */
  repoRoot?: string;
  /** Priorities from `.walkthroughs/priorities.json`, used when the file defines none. */
  defaultPriorities?: Priority[];
}

class Report {
  readonly issues: Issue[] = [];
  error(rule: string, path: JsonPath, message: string) {
    this.issues.push({ severity: 'error', rule, message, path });
  }
  warn(rule: string, path: JsonPath, message: string) {
    this.issues.push({ severity: 'warning', rule, message, path });
  }
  result(walkthrough?: Walkthrough): ValidationResult {
    const errors = this.issues.filter((i) => i.severity === 'error');
    const warnings = this.issues.filter((i) => i.severity === 'warning');
    return { ok: errors.length === 0, errors, warnings, issues: this.issues, ...(walkthrough ? { walkthrough } : {}) };
  }
}

/** Runs every rule in section 5.4 of the plan. */
export async function validateWalkthrough(raw: unknown, options: ValidateOptions = {}): Promise<ValidationResult> {
  const report = new Report();
  checkIntroHasNoRefs(raw, report);

  const parsed = Walkthrough.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      report.error('schema', issue.path as JsonPath, issue.message);
    }
    return report.result();
  }
  const walkthrough = parsed.data;
  checkStructure(walkthrough, effectivePriorities(walkthrough.priorities, options.defaultPriorities ?? []), report);
  if (options.repoRoot) await checkAgainstRepo(walkthrough, options.repoRoot, report);
  return report.result(walkthrough);
}

function checkIntroHasNoRefs(raw: unknown, report: Report) {
  const cards = (raw as { cards?: unknown })?.cards;
  if (!Array.isArray(cards)) return;
  cards.forEach((card, index) => {
    if (card && typeof card === 'object' && (card as { kind?: unknown }).kind === 'intro') {
      const refs = (card as { refs?: unknown }).refs;
      if (Array.isArray(refs) ? refs.length > 0 : refs !== undefined) {
        report.error('intro-no-refs', ['cards', index, 'refs'], 'The intro card must not reference code. Move refs to the cards that follow.');
      }
    }
  });
}

function duplicates(ids: string[]): Set<number> {
  const seen = new Set<string>();
  const out = new Set<number>();
  ids.forEach((value, index) => {
    if (seen.has(value)) out.add(index);
    seen.add(value);
  });
  return out;
}

function checkWords(report: Report, path: JsonPath, what: string, text: string) {
  const count = wordCount(text);
  if (count < DESCRIPTION_WORDS.min || count > DESCRIPTION_WORDS.max) {
    report.warn('word-count', path, `${what} is ${count} words; aim for ${DESCRIPTION_WORDS.min}-${DESCRIPTION_WORDS.max}.`);
  }
}

/** Verbs that hide whether something is stored, left unchanged, or still used. */
const VAGUE_VERB = /\b(stay|stays|stayed|staying|keep|keeps|kept|keeping|remain|remains|remained|remaining|hold|holds|holding|lives)\b/i;

function checkVagueVerbs(report: Report, path: JsonPath, text: string) {
  const match = VAGUE_VERB.exec(text);
  if (!match) return;
  report.warn(
    'vague-verb',
    path,
    `"${match[0]}" does not name the operation. Say what is stored, written, read, deleted, or renamed.`,
  );
}

/** Checks that need only the file itself. */
function checkStructure(w: Walkthrough, priorities: Priority[], report: Report) {
  const sectionIds = w.sections.map((s) => s.id);
  const sectionSet = new Set(sectionIds);
  const priorityIds = new Set(priorities.map((p) => p.id));
  const diagrams = new Map(w.diagrams.map((d) => [d.id, d]));
  const cardIds = new Set(w.cards.map((c) => c.id));

  for (const i of duplicates(sectionIds)) report.error('duplicate-id', ['sections', i, 'id'], `Duplicate section id "${sectionIds[i]}".`);
  for (const i of duplicates(w.cards.map((c) => c.id))) report.error('duplicate-id', ['cards', i, 'id'], `Duplicate card id "${w.cards[i]!.id}".`);
  for (const i of duplicates(w.diagrams.map((d) => d.id))) report.error('duplicate-id', ['diagrams', i, 'id'], `Duplicate diagram id "${w.diagrams[i]!.id}".`);
  for (const i of duplicates(w.priorities.map((p) => p.id))) report.error('duplicate-id', ['priorities', i, 'id'], `Duplicate priority id "${w.priorities[i]!.id}".`);
  const glossaryKeys = w.glossary.map((entry) => glossaryKey(entry.term));
  for (const i of duplicates(glossaryKeys)) {
    report.error('duplicate-id', ['glossary', i, 'term'], `Duplicate glossary term "${w.glossary[i]!.term}".`);
  }
  const glossaryTexts = walkthroughTexts(w);
  for (const { path, text } of glossaryTexts) {
    for (const term of italicTerms(text)) {
      if (!findGlossaryTerm(w.glossary, term)) {
        report.warn('glossary-missing', path, `Italic term "${term}" has no glossary definition. Add { "term": "${term}", "definition": "…" } to "glossary".`);
      }
    }
    checkVagueVerbs(report, path, text);
  }
  w.glossary.forEach((entry, index) => {
    checkVagueVerbs(report, ['glossary', index, 'definition'], entry.definition);
  });

  // Intro: exactly one, first.
  const intros = w.cards.flatMap((c, i) => (c.kind === 'intro' ? [i] : []));
  if (intros.length !== 1) report.error('intro-card', ['cards'], `Expected exactly one intro card, found ${intros.length}.`);
  else if (intros[0] !== 0) report.error('intro-card', ['cards', intros[0]!], 'The intro card must be the first card.');

  // Strategy: exactly one, second.
  const strategies = w.cards.flatMap((c, i) => (c.kind === 'strategy' ? [i] : []));
  if (strategies.length !== 1) report.error('strategy-card', ['cards'], `Expected exactly one strategy card, found ${strategies.length}.`);
  else if (strategies[0] !== 1) report.error('strategy-card', ['cards', strategies[0]!], 'The strategy card must be the second card, right after the intro.');

  // Reading order of change cards.
  const sectionRank = (section: string) =>
    section === CROSS_CUTTING ? sectionIds.length : section === VERIFICATION ? sectionIds.length + 1 : sectionIds.indexOf(section);
  let last: { rank: number; role: number; id: string } | null = null;
  const sectionsWithKey = new Set<string>();

  w.cards.forEach((card, index) => {
    const at: JsonPath = ['cards', index];

    if (card.kind === 'intro') {
      checkWords(report, [...at, 'problem'], 'The intro problem', card.problem);
      card.changes.forEach((change, ci) => {
        if (!sectionSet.has(change.section)) {
          report.error('intro-changes-section', [...at, 'changes', ci, 'section'], `Intro change names section "${change.section}", which isn't declared in "sections".`);
        }
        for (const field of ['what', 'why'] as const) {
          const count = wordCount(change[field]);
          if (count > INTRO_ITEM_MAX_WORDS) {
            report.warn('intro-brevity', [...at, 'changes', ci, field], `Intro "${field}" is ${count} words; keep it to ${INTRO_ITEM_MAX_WORDS} or fewer.`);
          }
        }
      });
    } else {
      checkWords(report, [...at, 'description'], `The description of "${card.id}"`, card.description);
      const cites = descriptionParts(card.description).filter((part) => part.type === 'cite');
      if (cites.length === 0) {
        report.error('cite-missing', [...at, 'description'], `The description of "${card.id}" cites no code. After each claim, add [n], where n is the ref (1, 2, …) that shows it.`);
      }
      for (const part of cites) {
        if (part.n < 1 || part.n > card.refs.length) {
          report.error('cite-ref', [...at, 'description'], `The description of "${card.id}" cites [${part.n}], but this card has ${card.refs.length} ref(s).`);
        }
      }

      // Fit. The diff, the surrounding code and the history of these lines are enough to rate
      // good, mixed or poor. "unknown" is only for a fact the repository does not contain.
      const unknownPriority = card.fit.byPriority.find((entry) => entry.rating === 'unknown');
      if ((card.fit.rating === 'unknown' || unknownPriority) && card.fit.missingInfo.length === 0) {
        const what = card.fit.rating === 'unknown' ? 'is rated "unknown"' : `rates "${unknownPriority!.priority}" as "unknown"`;
        report.error(
          'fit-missing-info',
          [...at, 'fit', 'missingInfo'],
          `Card "${card.id}" ${what} but names no fact outside the repo. If the diff, the surrounding code or the history shows the direction, rate good, mixed or poor instead.`,
        );
      }
      if (card.fit.rating === 'unknown' && card.fit.byPriority.some((entry) => entry.rating !== 'unknown')) {
        report.warn(
          'fit-overall',
          [...at, 'fit', 'rating'],
          `Card "${card.id}" is rated "unknown" overall, but some priorities are rated. Set the overall rating from those, and leave "unknown" only on a priority the repo cannot answer.`,
        );
      }
      card.fit.byPriority.forEach((entry, pi) => {
        if (!priorityIds.has(entry.priority)) {
          report.error('fit-unknown-priority', [...at, 'fit', 'byPriority', pi, 'priority'], `Card "${card.id}" rates priority "${entry.priority}", which isn't defined.`);
        }
      });
      if (priorities.length === 0 && card.fit.rating !== 'unknown') {
        report.warn('fit-no-priorities', [...at, 'fit', 'rating'], `No priorities are defined, so the fit of "${card.id}" should be "unknown" with missing info "No priorities defined".`);
      }

      // Dependencies.
      card.dependsOn.forEach((dep, di) => {
        if (!cardIds.has(dep)) report.error('depends-unknown', [...at, 'dependsOn', di], `Card "${card.id}" depends on unknown card "${dep}".`);
        else if (dep === card.id) report.error('depends-cycle', [...at, 'dependsOn', di], `Card "${card.id}" depends on itself.`);
      });
    }

    // Diagram pointer.
    if (card.diagram) {
      const diagram = diagrams.get(card.diagram.id);
      if (!diagram) {
        report.error('diagram-unknown', [...at, 'diagram', 'id'], `Card "${card.id}" points at diagram "${card.diagram.id}", which doesn't exist.`);
      } else {
        const nodes = new Set(diagram.nodes.map((n) => n.id));
        card.diagram.focus.forEach((nodeId, fi) => {
          if (!nodes.has(nodeId)) {
            report.error('diagram-focus', [...at, 'diagram', 'focus', fi], `Card "${card.id}" focuses node "${nodeId}", which isn't in diagram "${diagram.id}".`);
          }
        });
      }
    }

    if (card.kind !== 'change') return;

    // Section and role.
    const reserved = card.section === CROSS_CUTTING || card.section === VERIFICATION;
    if (!reserved && !sectionSet.has(card.section)) {
      report.error('card-section', [...at, 'section'], `Card "${card.id}" names section "${card.section}". Use a declared section id, "${CROSS_CUTTING}" or "${VERIFICATION}".`);
      return;
    }
    const reservedRole = card.role === 'cross-cutting' || card.role === 'verification';
    if (reserved ? card.role !== card.section : reservedRole) {
      report.error('card-role', [...at, 'role'], reserved
        ? `Card "${card.id}" is in section "${card.section}", so its role must be "${card.section}".`
        : `Card "${card.id}" has role "${card.role}", so its section must be "${card.role}".`);
      return;
    }
    if (card.role === 'key') sectionsWithKey.add(card.section);

    const rank = sectionRank(card.section);
    const role = ROLE_RANK[card.role];
    if (last && rank < last.rank) {
      report.error('card-order', at, `Card "${card.id}" (section "${card.section}") comes after "${last.id}", which belongs to a later section. Cards follow the order of "sections", then cross-cutting, then verification.`);
    } else if (last && rank === last.rank && role < last.role) {
      report.error('card-order', at, `Card "${card.id}" (${card.role}) comes after "${last.id}" in the same section. Within a section the order is key, supporting, effect.`);
    } else {
      last = { rank, role, id: card.id };
    }
  });

  w.sections.forEach((section, index) => {
    if (!sectionsWithKey.has(section.id)) {
      report.error('section-key-card', ['sections', index], `Section "${section.id}" has no "key" card. Every sub-problem needs the change that solves it.`);
    }
  });

  const cycle = findDependencyCycle(w.cards);
  if (cycle && cycle.length > 2) {
    const index = w.cards.findIndex((c) => c.id === cycle[0]);
    report.error('depends-cycle', ['cards', index, 'dependsOn'], `"dependsOn" has a cycle: ${cycle.join(' -> ')}.`);
  }

  // Diagrams.
  w.diagrams.forEach((diagram, di) => {
    const at: JsonPath = ['diagrams', di];
    const nodeIds = diagram.nodes.map((n) => n.id);
    const nodes = new Set(nodeIds);
    const groups = new Set(diagram.groups.map((g) => g.id));
    for (const i of duplicates(nodeIds)) report.error('duplicate-id', [...at, 'nodes', i, 'id'], `Duplicate node id "${nodeIds[i]}" in diagram "${diagram.id}".`);
    diagram.nodes.forEach((node, ni) => {
      if (node.group && !groups.has(node.group)) {
        report.error('diagram-group', [...at, 'nodes', ni, 'group'], `Node "${node.id}" names group "${node.group}", which isn't in diagram "${diagram.id}".`);
      }
    });
    for (const [key, list] of [['edges', diagram.edges], ['messages', diagram.messages]] as const) {
      list.forEach((edge, ei) => {
        for (const end of ['from', 'to'] as const) {
          if (!nodes.has(edge[end])) {
            report.error('diagram-edge', [...at, key, ei, end], `Diagram "${diagram.id}" has ${key === 'edges' ? 'an edge' : 'a message'} ${end} "${edge[end]}", which isn't a node.`);
          }
        }
      });
    }
    if (diagram.kind === 'sequence' && diagram.messages.length === 0) {
      report.error('diagram-sequence', [...at, 'messages'], `Sequence diagram "${diagram.id}" needs an ordered "messages" array.`);
    }
  });
}

/** A change card explains one file when every non-context ref names that file and no other. */
function changeCardsExplain(w: Walkthrough, file: string): boolean {
  return w.cards.some((card) => {
    if (card.kind !== 'change') return false;
    const files = new Set(card.refs.filter((ref) => ref.role !== 'context').map((ref) => ref.file));
    return files.size === 1 && files.has(file);
  });
}

/** Checks that need the git repo: commits, files, line ranges, per-file cards, staleness. */
async function checkAgainstRepo(w: Walkthrough, root: string, report: Report) {
  const commits = new Map<string, Promise<string | null>>();
  const commit = (sha: string) => {
    let pending = commits.get(sha);
    if (!pending) commits.set(sha, (pending = resolveCommit(root, sha)));
    return pending;
  };
  const lineCounts = new Map<string, Promise<number | null>>();
  const lineCount = (rev: string, file: string) => {
    const key = `${rev}:${file}`;
    let pending = lineCounts.get(key);
    if (!pending) {
      pending = fileAtCommit(root, rev, file).then((content) => (content === null ? null : countLines(content)));
      lineCounts.set(key, pending);
    }
    return pending;
  };
  const requireCommit = async (sha: string, path: JsonPath, what: string) => {
    const full = await commit(sha);
    if (!full) report.error('commit-not-found', path, `${what} ${shortSha(sha)} was not found in the repo.`);
    return full;
  };

  const headSha = await requireCommit(w.range.headSha, ['range', 'headSha'], 'range.headSha');
  const baseSha = await requireCommit(w.range.baseSha, ['range', 'baseSha'], 'range.baseSha');
  await Promise.all(w.range.commits.map((sha, i) => requireCommit(sha, ['range', 'commits', i], 'Commit')));

  const checkFile = async (rev: string, shown: string, file: string, lines: readonly [number, number] | undefined, path: JsonPath, rule: string) => {
    const count = await lineCount(rev, file);
    if (count === null) {
      report.error(`${rule}-file-missing`, [...path, 'file'], `"${file}" does not exist at ${shown}.`);
    } else if (lines && lines[1] > count) {
      report.error(`${rule}-lines`, [...path, 'lines'], `Lines ${lines[0]}-${lines[1]} are outside "${file}" at ${shown}, which has ${count} lines.`);
    }
  };

  const jobs: Promise<void>[] = [];
  w.cards.forEach((card, ci) => {
    if (card.kind === 'intro') return;
    card.refs.forEach((ref, ri) => {
      const path: JsonPath = ['cards', ci, 'refs', ri];
      jobs.push(
        (async () => {
          const full = await requireCommit(ref.commit, [...path, 'commit'], 'Commit');
          if (!full) return;
          // A removed file no longer exists at the commit that removed it; read it from the parent.
          const rev = ref.role === 'removed' ? await parentOf(root, full) : full;
          const shown = ref.role === 'removed' ? `the parent of ${shortSha(ref.commit)}` : shortSha(ref.commit);
          await checkFile(rev, shown, ref.file, ref.lines, path, 'ref');
        })(),
      );
    });
  });
  w.diagrams.forEach((diagram, di) => {
    diagram.nodes.forEach((node, ni) => {
      const path: JsonPath = ['diagrams', di, 'nodes', ni];
      node.commits.forEach((sha, si) => jobs.push(requireCommit(sha, [...path, 'commits', si], 'Commit').then(() => undefined)));
      if (!node.file) return;
      const rev = node.status === 'removed' ? baseSha : headSha;
      if (rev) jobs.push(checkFile(rev, node.status === 'removed' ? 'baseSha' : 'headSha', node.file, node.lines, path, 'node'));
    });
  });
  await Promise.all(jobs);

  if (baseSha && headSha) {
    for (const file of await changedFiles(root, baseSha, headSha)) {
      if (file.path.startsWith(`${WALKTHROUGH_DIR}/`)) continue;
      const explained = changeCardsExplain(w, file.path) || (file.oldPath ? changeCardsExplain(w, file.oldPath) : false);
      if (!explained) {
        report.error(
          'file-card',
          ['cards'],
          `Changed file "${file.path}" (${file.status}) needs its own card explaining why it changed. That card's refs name this file and no other changed file.`,
        );
      }
    }
  }

  if (headSha) {
    const tip = await staleTip(root, w.range.head, headSha);
    if (tip) {
      report.warn('stale', ['range', 'headSha'], `Branch "${w.range.head}" is now at ${shortSha(tip)} but the walkthrough describes ${shortSha(headSha)}. Update it with "rosetta collect --since ${shortSha(headSha)}".`);
    }
  }
}

/**
 * The branch tip if the branch has moved past `headSha`, else null. Commits that only touch
 * `.walkthroughs/` don't count: committing the walkthrough itself must not make it stale.
 */
export async function staleTip(root: string, branch: string, headSha: string): Promise<string | null> {
  const tip = await resolveCommit(root, `refs/heads/${branch}`);
  if (!tip || sameSha(tip, headSha)) return null;
  const head = await resolveCommit(root, headSha);
  if (!head) return tip;
  const moved = (await changedFiles(root, head, tip)).filter((f) => !f.path.startsWith(`${WALKTHROUGH_DIR}/`));
  return moved.length > 0 ? tip : null;
}

function walkthroughTexts(w: Walkthrough): { path: JsonPath; text: string }[] {
  const texts: { path: JsonPath; text: string }[] = [{ path: ['title'], text: w.title }];
  w.sections.forEach((section, index) => {
    texts.push({ path: ['sections', index, 'title'], text: section.title });
    texts.push({ path: ['sections', index, 'problem'], text: section.problem });
  });
  w.cards.forEach((card, index) => {
    texts.push(...cardTexts(card, index));
  });
  return texts;
}

function cardTexts(card: Card, index: number): { path: JsonPath; text: string }[] {
  const at: JsonPath = ['cards', index];
  if (card.kind === 'intro') {
    return [
      { path: [...at, 'title'], text: card.title },
      { path: [...at, 'problem'], text: card.problem },
      ...card.changes.flatMap((change, ci) => [
        { path: [...at, 'changes', ci, 'what'], text: change.what },
        { path: [...at, 'changes', ci, 'why'], text: change.why },
      ]),
    ];
  }
  return [
    { path: [...at, 'title'], text: card.title },
    { path: [...at, 'description'], text: card.description },
    ...card.tradeoffs.flatMap((tradeoff, ti) => [
      { path: [...at, 'tradeoffs', ti, 'pro'], text: tradeoff.pro },
      { path: [...at, 'tradeoffs', ti, 'con'], text: tradeoff.con },
    ]),
    { path: [...at, 'systemic', 'summary'], text: card.systemic.summary },
  ];
}

export function formatIssues(result: ValidationResult, file = 'walkthrough'): string {
  const lines = result.issues.map((issue) => {
    const where = issue.path.length > 0 ? issue.path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${p}`)).join('').replace(/^\./, '') : '(file)';
    return `${issue.severity === 'error' ? 'error  ' : 'warning'}  ${issue.rule.padEnd(22)} ${where}\n         ${issue.message}`;
  });
  const summary = `${file}: ${result.errors.length} error${result.errors.length === 1 ? '' : 's'}, ${result.warnings.length} warning${result.warnings.length === 1 ? '' : 's'}`;
  return [...lines, summary].join('\n');
}
