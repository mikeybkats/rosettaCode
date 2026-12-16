# Rosetta Code

Review a branch as an architectural walkthrough: problem-first cards beside an interactive diagram, with every claim linked to the code.

A walkthrough is a JSON file checked into your repo at `.walkthroughs/<name>.walkthrough.json`. Any coding agent can write one with the `rosetta` CLI. This extension shows it.

## Commands

- **Rosetta Code: Open**: pick a walkthrough and view it. Also available as a CodeLens and a title-bar button on `*.walkthrough.json` files.
- **Rosetta Code: Validate**: check the file against the schema and the repo. Issues appear in the Problems panel, on the JSON value that caused them.
- **Rosetta Code: Export Markdown + Mermaid**: write a version for a PR description.
- **Rosetta Code: Generate…**: copy the generation prompt for the current branch to the clipboard and open the chat panel.

## In the viewer

- The tour opens on an introduction: the problem, then the main changes and why each is needed.
- `j` / `k` or the arrow keys step through the cards.
- Each card lists its trade-offs, its effect on the wider system, and how well it fits your priorities.
- Click a code reference to open the file at the right lines. Click **diff** to see what that commit changed.
- Click a diagram node to jump to the card about it.
- Drag the diagram to move it. Pinch, or hold Ctrl/Cmd and scroll, to zoom. **Fit** shows it whole again.
- Switch between problem order and dependency order.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `rosetta.agentCommand` | empty | A CLI agent to run for **Generate…**, for example `claude`. Empty copies the prompt to the clipboard instead. |
| `rosetta.baseBranch` | `main` | The branch walkthroughs compare against. |
| `rosetta.validateOnSave` | `true` | Validate walkthrough files when they are opened or saved. |

Requires the built-in Git extension.
