# Rosetta Code

Inspired by CodeTour. Review git diffs as a **rosseta code tour**. I wanted to create a visual way to read large code changes from agents to more quickly and better understand the changes.

How it works: Use your coding agent (Cursor, Copilot, Claude Code, Codex, …) to make a tour. Rosetta Code reads the commits on a branch and writes a **walkthrough file** that is checked into the repo.

The Rosetta Code Extension provides the UI for the code tour inside vs code or cursor. Here it is inside cursor:

![The introduction card with the overview diagram in cursor](docs/images/intro.png)

Tours are organised into slides/cards with short high level desciptions descriptions. Tours focus on the problem that the diff addresses and references specific code examples as it goes.

Each card has the same fields: a 50–100 word description, trade-offs, systemic effect, a fit rating against priorities you define, and refs to real code. 

![Screen inside cursor. A card in the dark theme, with its focus nodes highlighted in the diagram](docs/images/card-dark.png)

## The walkthrough file

Walkthroughs are stored locally in json files.

`.walkthroughs/<name>.walkthrough.json`. See the [example](examples/redis-sessions/redis-sessions.walkthrough.json), the [JSON Schema](packages/schema/walkthrough.schema.json) and the [instructions](packages/core/instructions/generate.md), which describe every field.

Code changes are diagramed visually to show file changes as a sequence of nodes:

![A sequence diagram](docs/images/sequence.png)

## Development

```sh
pnpm build          # all packages
pnpm test           # unit tests (Vitest)
pnpm test:viewer    # viewer in Chromium (Playwright); first run: pnpm --filter @awt/viewer exec playwright install chromium
pnpm test:vscode    # extension inside a downloaded VS Code
pnpm lint
pnpm typecheck
```

### To build and install locally:

```shell
pnpm build
pnpm package
cursor --install-extension packages/vscode/rosetta-code.vsix
```

Tests need no network and no real project: `examples/make-fixtures.ts` builds a small git repo with fixed authors and dates, so commit shas are identical on every machine.

To try the extension, open this repo in VS Code or Cursor, run `pnpm build`, then press F5 with `packages/vscode` as the extension development path, or install the packaged file:

```sh
pnpm package
code --install-extension packages/vscode/rosetta-code.vsix      # or: cursor --install-extension …
```

Installing the extension also ships the `rosetta` CLI: it is put on the integrated terminal PATH, and in Cursor it is registered as an MCP server. You do not need a separate npm install for the editor workflow.

## Publishing

The extension is published to both the VS Code Marketplace and Open VSX (which Cursor uses). A push to `main` runs CI and then publishes the version in `packages/vscode/package.json`, unless that version is already on the registry. Bump the version before a new release.

Repository secrets:
- `VSCE_PAT`: a Visual Studio Marketplace personal access token with Marketplace Manage scope
- `OVSX_PAT`: an Open VSX access token

```sh
pnpm package
VSCE_PAT=…  pnpm publish:vsce
OVSX_PAT=…  pnpm publish:ovsx
```

See [docs/progress.md](docs/progress.md) for what each milestone delivered and what is still open.

## The `rosetta` CLI

| Command                        | What it does                                                                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rosetta collect`              | Gathers git context for the branch (commits, changed files, changed symbols, diffs with a size cap) into `.walkthroughs/.cache/context.json`. Deterministic, no LLM. `--since <sha>` collects only new commits, for updating a walkthrough. |
| `rosetta prompt`               | Prints the generation instructions filled in with the branch, range, output path and priorities.                                                                                                                                            |
| `rosetta validate [files]`     | Checks the schema, that every commit, file and line range is real, card order, dependency cycles, fit ratings and diagram references. Warns on word counts, uncovered changed files and stale walkthroughs. Exits 1 on errors.              |
| `rosetta export <file>`        | `--markdown` (default) for a PR description with Mermaid diagrams and permalinks, `--mermaid` for just the diagrams, `--html` for the standalone viewer.                                                                                    |
| `rosetta schema`               | Prints the JSON Schema.                                                                                                                                                                                                                     |
| `rosetta init --agents <list>` | Writes agent adapters: `agents-md`, `skill`, `claude`, `cursor`, `copilot`, `mcp`, or `all`.                                                                                                                                                |
| `rosetta mcp`                  | Starts an MCP server (tools: `collect_context`, `get_schema`, `validate_walkthrough`, `export_markdown`; prompt: `generate_walkthrough`).                                                                                                   |

All commands accept `--worktree <path>`.
