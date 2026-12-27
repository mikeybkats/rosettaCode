import { z } from 'zod';

export const SCHEMA_VERSION = 1;
export const SCHEMA_URL =
  'https://raw.githubusercontent.com/mikeybkats/rosettaCode/main/packages/schema/walkthrough.schema.json';

/** Reserved section ids for cards that come after the problem sections. */
export const CROSS_CUTTING = 'cross-cutting';
export const VERIFICATION = 'verification';

const id = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/, 'ids use letters, digits, ".", "_" and "-"');
const sha = z.string().regex(/^[0-9a-f]{7,40}$/i, 'expected a git commit sha (7-40 hex characters)');
const text = z.string().min(1);

export const LineRange = z
  .tuple([z.number().int().min(1), z.number().int().min(1)])
  .refine(([start, end]) => start <= end, 'line range start must not be after its end')
  .describe('Inclusive [start, end] line numbers, 1-based, at the commit the ref names.');

export const Rating = z.enum(['good', 'mixed', 'poor', 'unknown']);
export const BackCompat = z.enum(['compatible', 'breaking', 'migration-required', 'unknown']);
export const Area = z.enum(['data', 'performance', 'security', 'ops', 'api', 'config', 'tests']);
export const ChangeRole = z.enum(['key', 'supporting', 'effect', 'cross-cutting', 'verification']);
export const RefRole = z.enum(['added', 'modified', 'removed', 'context']);
export const Status = z.enum(['added', 'modified', 'removed', 'unchanged']);
export const NodeType = z.enum([
  'module',
  'class',
  'interface',
  'function',
  'service',
  'datastore',
  'external',
  'actor',
]);
export const DiagramKind = z.enum(['component', 'class', 'sequence', 'dataflow', 'state']);

export const Priority = z.object({
  id,
  label: text,
  weight: z.number().min(0).default(1),
  description: z.string().optional(),
});

export const GlossaryTerm = z.object({
  term: text.describe('The code object name, matching the italic span without asterisks.'),
  definition: text.describe('One or two sentences a reviewer can read without the code.'),
});

export const PrioritiesFile = z.union([
  z.array(Priority),
  z.object({ priorities: z.array(Priority) }).transform((v) => v.priorities),
]);

export const Section = z.object({
  id: id.refine((v) => v !== CROSS_CUTTING && v !== VERIFICATION, {
    message: `"${CROSS_CUTTING}" and "${VERIFICATION}" are reserved section ids`,
  }),
  title: text,
  problem: text.describe('One or two sentences on this sub-problem.'),
});

export const Range = z.object({
  base: text.describe('Base branch name, normally "main".'),
  baseSha: sha.describe('Merge-base with the base branch at generation time.'),
  head: text.describe('Branch the walkthrough describes.'),
  headSha: sha,
  commits: z.array(sha).describe('Commits in the range, oldest first.'),
});

export const CodeRef = z.object({
  file: text.describe('Path relative to the repo root.'),
  lines: LineRange.optional(),
  commit: sha.describe('Commit the file and line numbers are read from.'),
  label: z.string().optional(),
  role: RefRole.default('modified'),
});

export const Tradeoff = z.object({ pro: text, con: text });

export const Systemic = z.object({
  summary: text.describe('One or two sentences on the effect on the wider system.'),
  api: z
    .array(z.object({ symbol: text, change: text, breaking: z.boolean().default(false) }))
    .default([]),
  backCompat: BackCompat,
  areas: z.array(Area).default([]),
});

export const Fit = z.object({
  rating: Rating,
  byPriority: z
    .array(z.object({ priority: id, rating: Rating, reason: text }))
    .default([]),
  missingInfo: z
    .array(text)
    .default([])
    .describe('The fact outside the repo that a rating of "unknown" is waiting on. Empty otherwise.'),
});

export const DiagramPointer = z.object({
  id,
  focus: z.array(id).default([]).describe('Node ids to highlight. Empty highlights every changed node.'),
});

export const IntroCard = z.object({
  id,
  kind: z.literal('intro'),
  title: text.describe('The headline, in plain words.'),
  problem: text.describe('50-100 words: what is wrong today, who it hurts and why it needs fixing now.'),
  changes: z
    .array(z.object({ section: id, what: text, why: text }))
    .min(2, 'the intro lists 2-5 changes')
    .max(5, 'the intro lists 2-5 changes'),
  links: z.array(z.object({ label: text, url: z.url() })).default([]),
  diagram: DiagramPointer.optional(),
});

const cardBody = {
  id,
  title: text,
  description: text.describe('50-100 words: what changed and why. After each claim, [n] cites the nth ref (1 is the first).'),
  tradeoffs: z.array(Tradeoff).min(1, 'every card lists at least one trade-off'),
  systemic: Systemic,
  fit: Fit,
  refs: z.array(CodeRef).min(1, 'every card except the intro references specific code'),
  diagram: DiagramPointer.optional(),
  dependsOn: z.array(id).default([]).describe('Ids of cards that should be read first.'),
};

export const StrategyCard = z.object({
  ...cardBody,
  kind: z.literal('strategy'),
  section: z.null().optional(),
  role: z.null().optional(),
});

export const ChangeCard = z.object({
  ...cardBody,
  kind: z.literal('change'),
  section: id.describe(`A declared section id, "${CROSS_CUTTING}" or "${VERIFICATION}".`),
  role: ChangeRole,
});

export const Card = z.discriminatedUnion('kind', [IntroCard, StrategyCard, ChangeCard]);

export const DiagramNode = z.object({
  id,
  label: text,
  type: NodeType.default('module'),
  status: Status.default('unchanged'),
  file: z.string().optional(),
  lines: LineRange.optional(),
  commits: z.array(sha).default([]),
  group: id.optional(),
});

export const DiagramEdge = z.object({
  from: id,
  to: id,
  kind: z.string().default('uses').describe('calls | uses | extends | implements | reads | writes | emits ...'),
  status: Status.default('unchanged'),
  label: z.string().optional(),
});

export const DiagramMessage = z.object({
  from: id,
  to: id,
  label: text,
  kind: z.enum(['call', 'return', 'async']).default('call'),
  status: Status.default('unchanged'),
});

export const Diagram = z.object({
  id,
  kind: DiagramKind,
  title: text,
  nodes: z.array(DiagramNode).min(1),
  edges: z.array(DiagramEdge).default([]),
  messages: z.array(DiagramMessage).default([]).describe('Sequence diagrams only: ordered messages.'),
  groups: z.array(z.object({ id, label: text })).default([]),
});

export const Generator = z.object({
  agent: z.string(),
  model: z.string().optional(),
  instructionsVersion: z.string().optional(),
});

export const Walkthrough = z.object({
  $schema: z.string().optional(),
  version: z.literal(SCHEMA_VERSION),
  title: text,
  range: Range,
  generatedAt: z.iso.datetime({ offset: true }).optional(),
  generator: Generator.optional(),
  sections: z.array(Section).min(1),
  priorities: z.array(Priority).default([]),
  glossary: z.array(GlossaryTerm).default([]).describe('Definitions for italic code-object names used in the walkthrough.'),
  diagrams: z.array(Diagram).default([]),
  cards: z.array(Card).min(3, 'a walkthrough has an intro, a strategy and at least one change card'),
});

export type Walkthrough = z.infer<typeof Walkthrough>;
export type WalkthroughInput = z.input<typeof Walkthrough>;
export type Priority = z.infer<typeof Priority>;
export type GlossaryTerm = z.infer<typeof GlossaryTerm>;
export type Section = z.infer<typeof Section>;
export type Range = z.infer<typeof Range>;
export type CodeRef = z.infer<typeof CodeRef>;
export type Tradeoff = z.infer<typeof Tradeoff>;
export type Systemic = z.infer<typeof Systemic>;
export type Fit = z.infer<typeof Fit>;
export type Rating = z.infer<typeof Rating>;
export type BackCompat = z.infer<typeof BackCompat>;
export type ChangeRole = z.infer<typeof ChangeRole>;
export type Status = z.infer<typeof Status>;
export type NodeType = z.infer<typeof NodeType>;
export type DiagramKind = z.infer<typeof DiagramKind>;
export type IntroCard = z.infer<typeof IntroCard>;
export type StrategyCard = z.infer<typeof StrategyCard>;
export type ChangeCard = z.infer<typeof ChangeCard>;
export type Card = z.infer<typeof Card>;
export type BodyCard = StrategyCard | ChangeCard;
export type Diagram = z.infer<typeof Diagram>;
export type DiagramNode = z.infer<typeof DiagramNode>;
export type DiagramEdge = z.infer<typeof DiagramEdge>;
export type DiagramMessage = z.infer<typeof DiagramMessage>;
export type DiagramPointer = z.infer<typeof DiagramPointer>;

/** The JSON Schema editors use for autocompletion. Describes the file as written (before defaults). */
export function walkthroughJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(Walkthrough, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  return { $id: SCHEMA_URL, title: 'Architectural walkthrough', ...schema };
}
