<!-- instructions-version: 0.1.0 -->
# Write an architectural walkthrough

You are writing an **architectural walkthrough**: a guided tour of the changes on a git branch, for the person who will review the pull request. The tour is one JSON file checked into the repo at `.walkthroughs/<slug>.walkthrough.json`. A viewer shows it as cards beside a diagram, so every claim you make is one click away from the code that backs it.

The reviewer is busy and did not write this code. Organise the tour around **the problem being solved**, not around files or the order the commits happened to land in.

<!-- range:start -->
## This run

- Repo: `{{repoRoot}}`
- Branch: `{{head}}` at `{{headSha}}`, compared with `{{base}}` (merge-base `{{baseSha}}`), {{commitCount}} commit(s)
- Git context: `{{contextPath}}` (written by `awt collect`)
- Write the walkthrough to: `{{outputPath}}`
- Set `generator.instructionsVersion` to `{{instructionsVersion}}`

Priorities to rate each card against:

{{priorities}}
<!-- range:end -->

## Steps

1. **Collect.** Run `awt collect` (add `--base <branch>` if the base isn't `main`). It writes `.walkthroughs/.cache/context.json` with the commit list, messages, changed files, changed symbols and diffs. Read it. Read `notes` first: it says whether any diff was cut for size, and how to read the missing parts with git. If the user gave you a ticket or PR description, read that too.
2. **Read the priorities.** They are in `context.json` under `priorities` (from `.walkthroughs/priorities.json`). If there are none, ask the user for them once. If they have none to give, carry on and rate every card `unknown` with `missingInfo: ["No priorities defined"]`.
3. **Understand before you write.** Open the changed files at the head commit. Work out what problem the branch solves, then split that problem into 2–5 **sub-problems**. Each sub-problem becomes a section.
4. **Write the cards** in the order given under "Card order" below: the intro, the strategy, then the change cards.
5. **Draw the diagrams.** One `component` diagram for the whole change. Add a `class` or `sequence` diagram only where a card needs one to be understood.
6. **Validate.** Run `awt validate <file>`. Fix every error and run it again until it passes. Read the warnings and fix the ones that are fair (word counts, changed files no card mentions).
7. **Optional:** run `awt export --markdown <file>` to produce a version for the PR description.

If you can't run shell commands, use the MCP tools instead: `collect_context`, `get_schema`, `validate_walkthrough`, `export_markdown`.

## The file

Run `awt schema` (or the `get_schema` MCP tool) for the full JSON Schema. The shape is:

```jsonc
{
  "$schema": "…/walkthrough.schema.json",
  "version": 1,
  "title": "Move session storage to Redis",
  "range": { "base": "main", "baseSha": "…", "head": "feature/redis-sessions", "headSha": "…", "commits": ["…"] },
  "generatedAt": "2026-12-12T15:00:00Z",
  "generator": { "agent": "your agent name", "model": "your model", "instructionsVersion": "0.1.0" },
  "sections":   [{ "id": "persist", "title": "Sessions are lost on restart", "problem": "One or two sentences." }],
  "priorities": [{ "id": "backcompat", "label": "Backward compatibility", "weight": 3, "description": "…" }],
  "diagrams":   [ /* below */ ],
  "cards":      [ /* below, in reading order */ ]
}
```

Copy `range` from `context.json` as it is. Copy `priorities` from there too, or leave the array empty to use the repo-wide ones.

### Card order

The `cards` array is the reading order. It goes top-down from the problem:

1. **The intro card** (exactly one, first).
2. **The strategy card** (exactly one, second): the overall approach, with its trade-offs and fit.
3. **For each section, in the order of `sections`:** the `key` card(s) that solve that sub-problem, then the `supporting` cards they need, then the `effect` cards (callers, APIs, data that are affected). Every section needs at least one `key` card.
4. **`cross-cutting` cards** (`"section": "cross-cutting"`, `"role": "cross-cutting"`): back-compat, migrations, config, rollout.
5. **`verification` cards** (`"section": "verification"`, `"role": "verification"`): tests, and how the change was checked.

`dependsOn` lists the cards a card builds on (for example, a caller depends on the function it calls). It does not change the reading order; the viewer uses it to offer a bottom-up "dependency order". It must not contain cycles.

### The intro card

```jsonc
{
  "id": "intro",
  "kind": "intro",
  "title": "Sessions now survive restarts and work across pods",
  "problem": "50–100 words: what is wrong today, who it hurts and why it needs fixing now.",
  "changes": [
    { "section": "persist", "what": "Sessions move from memory to Redis", "why": "So a restart or deploy no longer logs everyone out" }
  ],
  "reviewFocus": ["SessionStore.get becomes async, which breaks existing callers"],
  "links": [{ "label": "Ticket", "url": "https://…" }],
  "diagram": { "id": "components", "focus": [] }
}
```

The intro tells the story before any code. It should take under a minute to read and make the reviewer want to read on.

- `title`: the headline, in plain words. Say what is now true, not what you did.
- `problem`: 50–100 words.
- `changes`: 2–5 items, one per section, in section order. `what` and `why` are at most 15 words each.
- `reviewFocus`: 1–3 things that most deserve the reviewer's attention.
- **No code in the intro.** No `refs`, no file paths, no line numbers, no trade-off tables. Those come in the cards that follow.

### Strategy and change cards

```jsonc
{
  "id": "redis-store",
  "kind": "change",                    // "strategy" or "change"
  "section": "persist",                // change cards only: a section id, "cross-cutting" or "verification"
  "role": "key",                       // change cards only: key | supporting | effect | cross-cutting | verification
  "title": "Replace the in-process session map with a Redis-backed store",
  "description": "50–100 words, high level: what changed and why this sub-problem needs it.",
  "tradeoffs": [{ "pro": "Sessions survive restarts", "con": "Adds a network hop and a dependency to operate" }],
  "systemic": {
    "summary": "One or two sentences on the effect on the wider system.",
    "api": [{ "symbol": "SessionStore.get", "change": "now async", "breaking": true }],
    "backCompat": "breaking",          // compatible | breaking | migration-required | unknown
    "areas": ["data", "performance"]   // data | performance | security | ops | api | config | tests
  },
  "fit": {
    "rating": "mixed",                 // good | mixed | poor | unknown
    "byPriority": [{ "priority": "backcompat", "rating": "poor", "reason": "SessionStore.get became async." }],
    "missingInfo": []
  },
  "refs": [{ "file": "src/session/store.ts", "lines": [12, 48], "commit": "a4b5c6d", "label": "RedisSessionStore", "role": "added" }],
  "diagram": { "id": "components", "focus": ["session-store", "redis"] },
  "dependsOn": []
}
```

Rules for these cards:

- **Say why.** Each description says what changed and why the sub-problem needs it. Keep it to 50–100 words and stay high level; the code is one click away.
- **Trade-offs are pro/con pairs.** Give the real cost, not a token one. If a decision had an obvious alternative, the con is where it belongs.
- **Systemic effect.** Say how the change reaches beyond the files it touches: API changes, back-compat, data and migrations, performance, security, operations.
- **Fit.** Rate the card against each priority that it bears on, and give a one-sentence reason. Then give an overall `rating`. **Do not guess.** If you can't tell (no benchmark, no knowledge of the clients), use `unknown` and list what you would need to know in `missingInfo`. An `unknown` rating with an empty `missingInfo` is an error.
- **Refs are exact.** Every strategy and change card needs at least one ref. `role` is `added`, `modified`, `removed` or `context` (unchanged code the reader needs to see).
- **Line numbers come from the commit named in the ref, not from the working tree.** Check them with `git show <commit>:<file>`. Prefer the last commit in the range that touched those lines, so the link shows the final code. For a `removed` ref, name the commit that removed the code; the lines are read from that commit's parent.
- Every changed file should be referenced by at least one card. `awt validate` reports the ones you missed.

### Diagrams

```jsonc
{
  "id": "components",
  "kind": "component",                 // component | class | sequence | dataflow | state
  "title": "Session handling after this change",
  "nodes": [
    { "id": "session-store", "label": "RedisSessionStore", "type": "class", "status": "added",
      "file": "src/session/store.ts", "lines": [12, 48], "commits": ["a4b5c6d"], "group": "session" },
    { "id": "redis", "label": "Redis", "type": "external", "status": "added" }
  ],
  "edges": [{ "from": "session-store", "to": "redis", "kind": "calls", "status": "added", "label": "GET/SET" }],
  "groups": [{ "id": "session", "label": "src/session" }]
}
```

- Diagrams are shared between cards. A card points at one with `"diagram": { "id": …, "focus": [node ids] }` and the viewer highlights those nodes. This keeps one mental map in the reader's head.
- Node `type`: `module`, `class`, `interface`, `function`, `service`, `datastore`, `external`, `actor`.
- `status`: `added`, `modified`, `removed`, `unchanged`. Include the unchanged neighbours the reader needs for context, and no more. Aim for under 25 nodes.
- Give every node that lives in the repo a `file` (and `lines` where it helps). Node files and lines are read at `headSha` (`baseSha` for removed nodes).
- A `sequence` diagram lists its participants in `nodes` and uses an ordered `messages` array (`{ "from", "to", "label", "kind": "call" | "return" | "async" }`) instead of `edges`.

## Updating an existing walkthrough

When the branch has moved on, run `awt collect --since <the file's headSha>`. It lists only the new commits. Update the cards they affect, add cards for anything new, fix refs whose lines have moved, then set `range.headSha` and `range.commits` to the new values. Leave untouched cards alone so the diff of the walkthrough file stays small.

## Before you finish

- `awt validate` passes with no errors.
- The intro contains no code and reads in under a minute.
- Every section has a `key` card, and every card says why it is needed.
- No fit rating is a guess.
