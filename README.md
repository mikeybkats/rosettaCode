# Rosetta Code

Review a branch as an **architectural tour** instead of a file-by-file diff.

Any coding agent you already use (Cursor, Copilot, Claude Code, Codex, …) reads the commits on a branch and writes a **walkthrough file** that is checked into the repo. A **VS Code / Cursor extension** shows that file as cards beside an interactive diagram. Every card and every diagram node links to the exact file, line range or commit diff.

![The introduction card with the overview diagram](docs/images/intro.png)

The tour is organised around the problem, not around files:

1. **Introduction**: the problem, then the main changes and why each is needed. No code.
2. **Strategy**: the overall approach, with its trade-offs and how well it fits your priorities.
3. **One section per sub-problem**: the key change that solves it, the supporting changes it needs, then what it affects.
4. **Cross-cutting effects**, then **verification**.

Each card has the same fields: a 50–100 word description, trade-offs, systemic effect, a fit rating against priorities you define, and refs to real code.

![A card in the dark theme, with its focus nodes highlighted in the diagram](docs/images/card-dark.png)

## Quick start

```sh
pnpm install
pnpm build

# In the repo and branch you want a walkthrough of:
rosetta init --agents all      # creates .walkthroughs/ and writes adapters for your agents
rosetta prompt                 # optional filled-in instructions; after init, just ask the agent for a walkthrough
rosetta validate               # the agent runs this too; it checks every ref against the repo
rosetta export --html          # one self-contained HTML file, viewable in any browser
```

Until the CLI is published, `rosetta` is `node packages/cli/dist/bin.js` (or `pnpm rosetta` from this repo).

To see the viewer on the built-in example:

```sh
pnpm fixtures                                   # builds examples/fixtures/redis-sessions (a small git repo)
pnpm rosetta export --html --worktree examples/fixtures/redis-sessions
open examples/fixtures/redis-sessions/.walkthroughs/redis-sessions.walkthrough.html
```

## The `rosetta` CLI

| Command | What it does |
|---|---|
| `rosetta collect` | Gathers git context for the branch (commits, changed files, changed symbols, diffs with a size cap) into `.walkthroughs/.cache/context.json`. Deterministic, no LLM. `--since <sha>` collects only new commits, for updating a walkthrough. |
| `rosetta prompt` | Prints the generation instructions filled in with the branch, range, output path and priorities. |
| `rosetta validate [files]` | Checks the schema, that every commit, file and line range is real, card order, dependency cycles, fit ratings and diagram references. Warns on word counts, uncovered changed files and stale walkthroughs. Exits 1 on errors. |
| `rosetta export <file>` | `--markdown` (default) for a PR description with Mermaid diagrams and permalinks, `--mermaid` for just the diagrams, `--html` for the standalone viewer. |
| `rosetta schema` | Prints the JSON Schema. |
| `rosetta init --agents <list>` | Writes agent adapters: `agents-md`, `skill`, `claude`, `cursor`, `copilot`, `mcp`, or `all`. |
| `rosetta mcp` | Starts an MCP server (tools: `collect_context`, `get_schema`, `validate_walkthrough`, `export_markdown`; prompt: `generate_walkthrough`). |

All commands accept `--worktree <path>`.

### Works with any agent

Nothing depends on one vendor. The logic lives in the CLI and in one instructions file, [`packages/core/instructions/generate.md`](packages/core/instructions/generate.md). Every adapter that `rosetta init` writes is generated from that file, so they can't drift apart.

### Priorities

Fit ratings need priorities to rate against. Put repo-wide ones in `.walkthroughs/priorities.json`; a walkthrough's own `priorities` list overrides them. With none defined, cards are rated `unknown` with the missing information listed.

## The walkthrough file

`.walkthroughs/<name>.walkthrough.json`. See the [example](examples/redis-sessions/redis-sessions.walkthrough.json), the [JSON Schema](packages/schema/walkthrough.schema.json) and the [instructions](packages/core/instructions/generate.md), which describe every field.

Line numbers in a ref are read at the commit the ref names, never from the working tree. That is what lets the validator prove each ref is real, and lets the viewer open the right lines even after the branch has moved on.

## The extension

Commands, all under **Rosetta Code**:

- **Open**: shows a walkthrough. Also a CodeLens and a title-bar button on `*.walkthrough.json` files.
- **Validate**: runs the validator and puts each issue on the JSON value that caused it, in the Problems panel.
- **Export Markdown + Mermaid**
- **Generate…**: copies the `rosetta prompt` output to the clipboard and opens the chat panel. After `rosetta init --agents cursor`, you can skip this and just ask the agent for an architectural walkthrough of the branch; it writes the file, validates, and the viewer opens. Set `rosetta.agentCommand` (for example `claude`) to run a CLI agent in a terminal instead.

In the viewer: `j` / `k` or the arrow keys step through cards. A toggle switches between problem order and dependency order (foundations first). Clicking a diagram node selects the first card that focuses on it and shows links to its file and commits. The panel reloads when the file is saved and shows a banner when the branch has moved past the walkthrough.

Diagrams move like a canvas in a design tool. Drag anywhere to pan (the pointer is a hand). Pinch, or hold Ctrl/Cmd and scroll, to zoom at the pointer; a plain scroll pans. The toolbar has −, +, the zoom level (click for 100%) and **Fit**. With the pointer over the diagram, `+` and `-` zoom, `Shift+0` is 100% and `Shift+1` fits. A diagram too large to read whole opens at a readable size and moves to the active card's nodes as you step through the tour.

Clicking a ref opens the working-tree file if it is identical to the file at the ref's commit. Otherwise it opens a read-only view of the file at that commit, so the highlighted lines are always the right ones.

![A sequence diagram](docs/images/sequence.png)

## Repository layout

```
packages/
  schema/   Zod schema, generated JSON Schema, types, and pure helpers shared with the viewer
  core/     git helpers, validator, collector, Markdown/Mermaid/HTML export, instructions, adapters
  cli/      the rosetta command
  mcp/      MCP server wrapping core
  viewer/   FAST Element web components + Cytoscape.js + elkjs, built with Vite
  vscode/   the VS Code / Cursor extension
examples/   fixture repo builder and the example walkthrough the tests use
docs/       progress notes and images
```

## Development

```sh
pnpm build          # all packages
pnpm test           # unit tests (Vitest)
pnpm test:viewer    # viewer in Chromium (Playwright); first run: pnpm --filter @awt/viewer exec playwright install chromium
pnpm test:vscode    # extension inside a downloaded VS Code
pnpm lint
pnpm typecheck
```

Tests need no network and no real project: `examples/make-fixtures.ts` builds a small git repo with fixed authors and dates, so commit shas are identical on every machine.

To try the extension, open this repo in VS Code or Cursor, run `pnpm build`, then press F5 with `packages/vscode` as the extension development path, or install the packaged file:

```sh
pnpm package
code --install-extension packages/vscode/rosetta-code.vsix      # or: cursor --install-extension …
```

Installing the extension also ships the `rosetta` CLI: it is put on the integrated terminal PATH, and in Cursor it is registered as an MCP server. You do not need a separate npm install for the editor workflow.

## Publishing

The extension is published to both the VS Code Marketplace and Open VSX (which Cursor uses). Before the first release, set your own `publisher` in `packages/vscode/package.json` and choose a licence.

```sh
pnpm package
VSCE_PAT=…  pnpm publish:vsce
OVSX_PAT=…  pnpm publish:ovsx
```

See [docs/progress.md](docs/progress.md) for what each milestone delivered and what is still open.
