# Architectural Walkthrough: implementation plan

> Hand-off plan for a coding agent. Start a new repository and build this in the milestone order below. Each milestone should end with working, tested code and a short demo note in `docs/progress.md`.

## 1. Goal

Make PR review easier with an **architectural tour** of a branch's changes. Any coding agent the user already has (Cursor, Copilot, Claude Code, Codex and so on) reads the commits on a worktree's branch compared with `main`. It writes a **walkthrough file** that is checked into the repo. A **VS Code / Cursor extension** shows the file as a set of cards beside an interactive diagram. Clicking a diagram node or a code reference opens the exact file, line range or commit diff in the editor.

## 2. Requirements

These come from the project owner (Michael) and are the acceptance bar.

| # | Requirement | What it means for the build |
|---|---|---|
| R1 | **Portable** | The walkthrough is a plain file in the repo (`.walkthroughs/<name>.walkthrough.json`). It can be reviewed in a PR, diffed and updated over time. |
| R2 | **Organised by the problem** | The tour is organised top-down around the problem, not by file path or by dependency order. It splits the problem into sub-problems, and each sub-problem gets its own section. Within a section, cards go: the key change that solves the sub-problem, then the supporting changes it needs, then what it affects (callers, APIs, data). Cross-cutting effects (back-compat, migrations, config, rollout) and then verification (tests) come after the sections. Every card names the sub-problem it serves and says why it is needed. The viewer can also show the cards in dependency order, for reviewers who want to check bottom-up. |
| R3 | **Trade-offs** | Each card lists trade-offs. There is also a strategy-level card for the overall approach. |
| R4 | **Fit rating against priorities** | Each card is rated `good`, `mixed`, `poor` or `unknown` against priorities the user defines. `unknown` must list the missing information. |
| R5 | **Systemic effect** | Each card says how the change affects the wider system: API changes, back-compat, data/migrations, performance, security, ops. |
| R6 | **Code-specific** | Every card except the introduction references specific code (file + line range + commit). The validator checks that these references are real. |
| R7 | **Visual** | UML-like diagrams (components, classes, sequences) whose nodes link to files and commit ids. |
| R8 | **Card format** | Fixed card fields: title, description, trade-offs, systemic effect, fit rating. The introduction card has its own format (see 5.2). |
| R9 | **Digestible** | Descriptions are 50–100 words. The validator warns outside that range. |
| R10 | **Viewable in VS Code and Cursor** | One extension, published to both the VS Code Marketplace and Open VSX (Cursor uses Open VSX). |
| R11 | **Works with any agent** | Nothing depends on one agent vendor. Generation goes through the `awt` CLI, one instructions file and optional adapters (section 6). |
| R12 | **Introduction card** | The tour opens with one introduction card that tells the story before any code: the problem, the main changes and why each is needed, and what the reviewer should look out for. It links to no specific code. Its job is to make the reviewer want to read on and get them ready for the tour. |

### Non-goals for v1

- No hosted service, accounts or GitHub App.
- No editing of the diagram by hand in the viewer (the JSON file is the source of truth; edit it or regenerate).
- No support for hosts other than git.

## 3. Why this stack

A survey of existing tools found nothing that covers all of the requirements. See the project's report, "Code walkthrough tools and diagram options".

- **Mermaid in Markdown preview was rejected** as the main viewer. VS Code's built-in Mermaid runs with `securityLevel: strict`, which turns off clicks. Even with clicks on, a node can only follow a URL, so it can't open a file range or a commit diff. Mermaid is kept only as an **export** for GitHub PR comments.
- **A webview with Cytoscape.js + ELK (elkjs)** lets a node click send a message to the extension, which can then call editor APIs. Cytoscape.js also gives hover, highlighting, pan/zoom, grouped nodes and styling.
- **Plain JavaScript tools only, no React or other UI framework.** This is the owner's preference. The UI is built from FAST Element web components (not Lit) and bundled with Vite, which matches the owner's other projects. Cytoscape.js and elkjs are plain JavaScript libraries, so they fit inside a web component.
- Ideas borrowed: CodeTour (checked-in steps pinned to a git ref), CodeRabbit Change Stack (group changes, then order them in layers), Archify (validate every diagram node against the real repo).

## 4. Architecture

A TypeScript monorepo (pnpm workspaces).

```
architectural-walkthrough/
├─ packages/
│  ├─ schema/        # Zod schema + generated JSON Schema + TS types for the walkthrough file
│  ├─ core/          # git helpers, validator, Mermaid/Markdown exporter, instructions/generate.md
│  ├─ cli/           # `awt` CLI: collect | validate | export | prompt | init | mcp
│  ├─ mcp/           # MCP server wrapping core (collect, schema, validate, export), started by `awt mcp`
│  ├─ viewer/        # FAST Element web components + Cytoscape.js + elkjs, built with Vite for the webview; also runs standalone in a browser
│  └─ vscode/        # VS Code extension host: commands, webview panel, file watcher, editor actions
├─ examples/         # sample repos/branches + expected walkthroughs used in tests
└─ docs/
```

### Data flow

```
git worktree (branch)                         .walkthroughs/foo.walkthrough.json
      │                                                   ▲            │
      ▼                                                   │            ▼
 awt collect ──► .walkthroughs/.cache/context.json ──► any agent ──► awt validate
 (commits, diff, files,                               (writes the     (schema, refs,
  symbols, stats)                                       the file)       word counts)
                                                                        │
                                                                        ▼
                                              VS Code / Cursor extension (webview)
                                              cards ◄──► diagram ──► open file / commit diff
                                                                        │
                                                                        ▼
                                                          awt export --mermaid (PR comment)
```

## 5. The walkthrough file

Location: `.walkthroughs/<slug>.walkthrough.json`. JSON (not YAML) so the schema, validator and viewer share one parser. A JSON Schema is published so editors give autocompletion.

### 5.1 Top-level shape

```jsonc
{
  "$schema": "https://…/walkthrough.schema.json",
  "version": 1,
  "title": "Move session storage to Redis",
  "range": {
    "base": "main",
    "baseSha": "1a2b3c4",          // merge-base with main at generation time
    "head": "feature/redis-sessions",
    "headSha": "9f8e7d6",
    "commits": ["c1d2e3f", "a4b5c6d", "9f8e7d6"]
  },
  "generatedAt": "2026-12-12T15:00:00Z",
  "generator": { "agent": "cursor", "model": "…", "instructionsVersion": "0.1.0" },

  "sections": [                     // the sub-problems, in reading order
    { "id": "persist", "title": "Sessions are lost on restart",
      "problem": "One or two sentences on this sub-problem." },
    { "id": "scale", "title": "Sessions don't work across pods", "problem": "…" }
  ],

  "priorities": [
    { "id": "backcompat", "label": "Backward compatibility", "weight": 3,
      "description": "Existing clients must keep working without changes." },
    { "id": "latency", "label": "p99 latency", "weight": 2 },
    { "id": "simplicity", "label": "Operational simplicity", "weight": 1 }
  ],

  "diagrams": [ /* see 5.3 */ ],
  "cards":    [ /* see 5.2, in reading order */ ]
}
```

Priorities can also live in `.walkthroughs/priorities.json` (repo-wide defaults). The file's own list overrides them. If no priorities exist, every card's fit is `unknown` with missing info "No priorities defined".

### 5.2 Cards

There are three kinds of card, in this order: one `intro`, one `strategy`, then the `change` cards.

**Introduction card** (exactly one, always first, no code refs):

```jsonc
{
  "id": "intro",
  "kind": "intro",
  "title": "Sessions now survive restarts and work across pods",   // the headline, in plain words
  "problem": "50–100 words: what is wrong today, who it hurts and why it needs fixing now.",
  "changes": [                        // 2–5 items, one per section, in tour order
    { "section": "persist", "what": "Sessions move from memory to Redis",
      "why": "So a restart or deploy no longer logs everyone out" },
    { "section": "scale", "what": "Every pod reads the same session store",
      "why": "So users can be routed to any pod" }
  ],
  "reviewFocus": [                    // 1–3 things worth the reviewer's attention
    "SessionStore.get becomes async, which breaks existing callers"
  ],
  "links": [{ "label": "Ticket", "url": "https://…" }],
  "diagram": { "id": "components", "focus": [] }   // optional: the overview diagram, every changed node highlighted
}
```

The intro is written to be read in under a minute. It names the problem, then the main changes and why each is needed, then what to look out for. It must not contain code refs, line numbers or trade-off tables. Those come in the following cards.

**Strategy and change cards:**

```jsonc
{
  "id": "strategy",
  "kind": "strategy",                 // "strategy" (exactly one, second) | "change"
  "section": null,                    // change cards: required, a section id
  "role": null,                       // change cards: "key" | "supporting" | "effect" | "cross-cutting" | "verification"
  "title": "Replace in-process session map with Redis-backed store",
  "description": "50–100 words, high level: what changed and why it is needed for the problem.",
  "tradeoffs": [
    { "pro": "Sessions survive restarts and scale across pods",
      "con": "Adds a network hop and a new dependency to operate" }
  ],
  "systemic": {
    "summary": "One or two sentences on the effect on the wider system.",
    "api": [{ "symbol": "SessionStore.get", "change": "now async", "breaking": true }],
    "backCompat": "breaking",         // "compatible" | "breaking" | "migration-required" | "unknown"
    "areas": ["data", "performance", "ops"]   // data | performance | security | ops | api | config | tests
  },
  "fit": {
    "rating": "mixed",                // "good" | "mixed" | "poor" | "unknown"
    "byPriority": [
      { "priority": "backcompat", "rating": "poor", "reason": "SessionStore.get became async." },
      { "priority": "latency", "rating": "good", "reason": "…" }
    ],
    "missingInfo": []                 // required and non-empty when rating is "unknown"
  },
  "refs": [
    { "file": "src/session/store.ts", "lines": [12, 48], "commit": "a4b5c6d",
      "label": "RedisSessionStore", "role": "added" }     // added | modified | removed | context
  ],
  "diagram": { "id": "components", "focus": ["session-store", "redis"] },
  "dependsOn": []                     // ids of cards that should be read first
}
```

Ordering rule: the `cards` array is the reading order, organised top-down around the problem:

1. The `intro` card.
2. The `strategy` card: the overall approach, with its trade-offs and fit.
3. For each section, in the order of `sections`: the `key` change card(s) that solve that sub-problem, then the `supporting` cards they need, then the `effect` cards (callers, APIs, data).
4. `cross-cutting` cards: back-compat, migrations, config, rollout. Their `section` is `"cross-cutting"`.
5. `verification` cards: tests and how the change was checked. Their `section` is `"verification"`.

`dependsOn` records which cards a card builds on. It does not control the reading order. The viewer uses it for its "dependency order" view, a topological sort that puts foundations first.

### 5.3 Diagram

Diagrams are shared. A card points at a diagram and names the nodes to highlight, so the reader keeps one mental map while stepping through cards.

```jsonc
{
  "id": "components",
  "kind": "component",                // component | class | sequence | dataflow | state
  "title": "Session handling after this change",
  "nodes": [
    { "id": "session-store", "label": "RedisSessionStore", "type": "class",
      "status": "added",              // added | modified | removed | unchanged
      "file": "src/session/store.ts", "lines": [12, 48],
      "commits": ["a4b5c6d"], "group": "session" },
    { "id": "redis", "label": "Redis", "type": "external", "status": "added" }
  ],
  "edges": [
    { "from": "session-store", "to": "redis", "kind": "calls", "status": "added", "label": "GET/SET" }
  ],
  "groups": [{ "id": "session", "label": "src/session" }]
}
```

- `type` drives the node shape: `module`, `class`, `interface`, `function`, `service`, `datastore`, `external`, `actor`.
- `status` drives colour: added, modified, removed (struck through), unchanged (grey context).
- Sequence diagrams use `kind: "sequence"` with an ordered `messages` array instead of `edges` (v1 can render them with a simple custom lane layout instead of ELK).

### 5.4 Validation rules (`awt validate`)

Errors (fail):
- Schema mismatch.
- `range.headSha` or any `commit` not found in the repo.
- A `ref.file` or `node.file` that doesn't exist at that ref's commit (or at `headSha` for nodes). A line range outside the file at that commit.
- Exactly one `intro` card, first, with no `refs`, 2–5 `changes` each naming a real section, and 1–3 `reviewFocus` items.
- Exactly one `strategy` card, second.
- Every `change` card has a `section` (a declared section id, `cross-cutting` or `verification`) and a `role`. Cards appear in section order, and within a section `key` cards come before `supporting` and `effect` cards. Every section has at least one `key` card.
- `dependsOn` has no cycles.
- `fit.rating: "unknown"` with empty `missingInfo`. A `byPriority` entry naming an unknown priority.
- A card's `diagram.focus` naming a node that isn't in that diagram. Edges naming missing nodes.

Warnings:
- A description or the intro's `problem` outside 50–100 words. An intro `what` or `why` longer than 15 words.
- A changed file in the range that no card references (coverage report).
- `headSha` no longer matches the branch tip (the walkthrough is stale).

## 6. Generation (works with any agent)

Generation must not depend on one agent. All the logic that matters (collecting git context, the schema, the rules, the validator) lives in the `awt` CLI and in one plain-Markdown instructions file. Any agent that can run a shell command and write a file can produce a walkthrough: Claude Code, Cursor's agent, GitHub Copilot agent mode in VS Code, Codex, Cline, Continue and others. Thin adapters make it smoother for agents that support them, but none is required.

### 6.1 `awt collect`

Deterministic and fast. No LLM. Writes `.walkthroughs/.cache/context.json` (git-ignored):

- merge-base with `main`, the commit list with messages, authors and per-commit file lists
- the full diff `base...head` plus per-commit diffs, with a size cap and a note listing what was cut
- changed files with stats and language
- optionally, changed top-level symbols (v1: a simple regex or tree-sitter pass for TS/JS/Python. Later: language servers).

Options: `--base main`, `--head HEAD`, `--worktree <path>`, `--max-diff-bytes`.

### 6.2 The instructions (single source of truth)

`packages/core/instructions/generate.md` is the one copy of the generation instructions. `awt prompt` prints it, filled in with the current range, file paths and priorities, so it can be pasted into any agent's chat. Every adapter in 6.3 is built from this file, so they never drift apart.

The instructions tell the agent to:

1. Run `awt collect`, then read the context, the commit messages, and any linked ticket or PR description the user gives.
2. Read the priorities. If there are none, ask the user for them once, or proceed with `unknown` ratings.
3. Split the problem into sub-problems (sections). Write the intro card: the problem, the main change for each section and why it's needed, and what the reviewer should watch for. Make it engaging and keep code out of it. Then write the strategy card, then the change cards, ordered by the rule in 5.2.
4. Build one component diagram for the whole change, plus a class or sequence diagram only where a card needs it.
5. Keep each description to 50–100 words. State trade-offs as pro/con pairs. Rate fit per priority and give a reason. Use `unknown` plus `missingInfo` instead of guessing.
6. Run `awt validate` and fix every error. Repeat until it passes.
7. Optionally run `awt export --markdown` for the PR description.

They must say that line numbers come from the commit named in each ref, not from the working tree.

### 6.3 Agent adapters

`awt init --agents` writes whichever of these the user picks. All are generated from 6.2.

| Adapter | Used by | What it is |
|---|---|---|
| `AGENTS.md` section | Cursor, Copilot, Codex and most others that read `AGENTS.md` | A short section pointing at `awt prompt` and the rules |
| Agent Skill (`.agents/skills/architectural-walkthrough/SKILL.md`, plus copies where a tool expects its own folder) | Agents that support the open Agent Skills format | The instructions packaged as a skill |
| Cursor rule (`.cursor/rules/walkthrough.mdc`) | Cursor | Same instructions as a rule the agent loads on request |
| Prompt file (`.github/prompts/walkthrough.prompt.md`) | GitHub Copilot in VS Code | Lets the user type `/walkthrough` in Copilot Chat |
| MCP server (`awt mcp`) | Any MCP client: Cursor, VS Code agent mode, Claude Code, Codex and others | Tools `collect_context`, `get_schema`, `validate_walkthrough`, `export_markdown`, and the instructions as an MCP prompt. Useful for agents that can't run shell commands. |

The `generator` field in the file records which agent and model wrote it, as free text.

### 6.4 Updating

`awt collect --since <old headSha>` lists only the new commits. The agent updates the affected cards and bumps `range.headSha`, so diffs of the walkthrough file stay small and reviewable.

## 7. VS Code / Cursor extension

### 7.1 Commands

- `Architectural Walkthrough: Open` (pick from `.walkthroughs/*.walkthrough.json`; also a CodeLens/"Open in viewer" button on the JSON file)
- `Architectural Walkthrough: Validate` (runs the core validator, shows results in the Problems panel)
- `Architectural Walkthrough: Export Markdown + Mermaid`
- `Architectural Walkthrough: Generate…` copies the `awt prompt` output to the clipboard and opens the editor's chat panel, so it works with whatever agent is in use. An optional setting, `awt.agentCommand` (for example a CLI agent's command), runs it in a terminal instead.

### 7.2 Webview layout

- The tour opens on the introduction card, shown full width with the overview diagram, and a "Start the tour" button.
- Left: the card list grouped by section (section title, then cards with fit and back-compat badges), plus priorities at the top. A toggle switches between "Problem order" (default) and "Dependency order".
- Centre: the active card in full (description, trade-off table, systemic effect, per-priority fit with reasons, refs as clickable chips).
- Right (or bottom, resizable): the diagram. The active card's `focus` nodes are highlighted and the rest dimmed. Clicking a node selects the first card that focuses on it.
- Keyboard: `j`/`k` or arrows to move between cards. Stale banner when `headSha` differs from the branch tip.
- Theme: use VS Code CSS variables so it matches light, dark and high-contrast themes.

### 7.3 Editor actions (webview → extension messages)

| Message | Extension action |
|---|---|
| `openRef {file, lines, commit}` | If the working-tree file matches the file at `commit`, open it with `vscode.window.showTextDocument` and select the range. Otherwise open a read-only `git:` URI of the file at `commit` (from the built-in Git extension's `toGitUri`) and select the range there. |
| `openCommitDiff {file, commit}` | `vscode.diff(toGitUri(file, commit + '^'), toGitUri(file, commit), title)` |
| `openCommit {commit}` | Run GitLens's commit details command if GitLens is installed; otherwise list the commit's files in a quick pick and open diffs. |
| `openRangeDiff {file}` | Diff of the file between `baseSha` and `headSha`. |

Use the built-in `vscode.git` extension API (`extensions.getExtension('vscode.git').exports.getAPI(1)`). Don't shell out to git in the extension where the API covers it.

### 7.4 Standalone viewer

The `viewer` package also builds to one self-contained HTML file (`awt export --html`). Outside VS Code, links fall back to GitHub/GitLab permalinks at the commit, or `vscode://file/…` / `cursor://file/…` deep links. This covers viewing in a plain browser.

### 7.5 Diagram rendering

- Cytoscape.js for rendering and interaction, wrapped in a `<awt-diagram>` FAST Element component. elkjs (`layered` algorithm, run in a web worker) for layout, through the `cytoscape-elk` layout extension or by computing positions with elkjs and passing them in as a `preset` layout.
- Node shape and colour come from Cytoscape styles keyed on `type` and `status`. Nodes show a label plus small badges (file name, commit count). If richer node content is needed later, overlay HTML labels with a plain-JS plugin such as `cytoscape-node-html-label`; don't add a UI framework.
- Cards, the card list and badges are FAST Element components (`<awt-card>`, `<awt-card-list>`, `<awt-fit-badge>`). Components talk through DOM events. Shared state is one small plain-TS store: no state library.
- Groups become ELK compound nodes. Layout direction comes from diagram kind (component: left to right, class: top to bottom).
- Cache layout positions in webview state so moving between cards doesn't re-layout.
- Large diagrams: collapse groups above about 40 nodes, with expand on click.

## 8. Export

`awt export --markdown` writes a Markdown file. It opens with the introduction card, then a table of contents grouped by section, each card's fields, refs as GitHub permalinks, and each diagram as Mermaid (`flowchart` for component/dataflow, `classDiagram`, `sequenceDiagram`). Node links in the Mermaid use `click` with permalinks (GitHub renders them). It's meant to be pasted into the PR description. Check the output with `mermaid.parse()` in tests.

## 9. Milestones

1. **Schema + validator + CLI skeleton.** Zod schema, JSON Schema export, `awt validate` with every rule in 5.4, unit tests with fixture repos made by a script.
2. **`awt collect`.** Git context collection with size caps; tests against fixture repos with known commit ranges.
3. **Instructions + adapters v1.** `generate.md`, `awt prompt`, `awt init --agents` and the MCP server. One hand-checked example walkthrough on a real repo in `examples/`, generated with at least two different agents (for example Cursor and Copilot). Both must reach a passing `awt validate`.
4. **Viewer (standalone).** FAST Element components plus Cytoscape.js rendering cards and diagrams from a file, with card ↔ node highlighting, built with Vite. Playwright screenshot tests on the example.
5. **VS Code extension.** Webview panel, file watcher (reload on save), editor actions from 7.3, Problems-panel validation. Test with `@vscode/test-electron`. Check by hand in Cursor.
6. **Export.** Markdown + Mermaid, and standalone HTML.
7. **Packaging.** `vsce` and `ovsx` publish scripts, README with screenshots, CI (lint, type check, tests) on GitHub Actions.

## 10. Testing

- Fixture repos built by a script (`examples/make-fixtures.ts`) so tests don't depend on network or real projects.
- Validator: one test per rule, both passing and failing cases.
- Collector: snapshot of `context.json` for each fixture.
- Viewer: component tests plus Playwright screenshots in light and dark themes.
- Extension: integration tests for `openRef` (working tree and `git:` fallback) and `openCommitDiff`.

## 11. Open questions for Michael

1. **Priorities:** set once per repo (`.walkthroughs/priorities.json`), per walkthrough, or both (current plan: both, with the file's list winning)?
2. **Intro and strategy:** keep them as two cards, intro (the story) then strategy (trade-offs and fit of the approach), as in the current plan, or merge them into one?
3. **Language support for symbol extraction in v1:** which languages matter most?
4. **Generation trigger:** only on demand from the user's agent (current plan), or also a CI job that refreshes the walkthrough on each push?
5. **Diagram count:** one shared component diagram plus extras where needed (current plan), or one diagram per card?
