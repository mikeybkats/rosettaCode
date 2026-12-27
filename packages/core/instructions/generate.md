<!-- instructions-version: 0.1.10 -->
# Write an architectural walkthrough

You are writing an **architectural walkthrough**: a guided tour of the changes on a git branch, for the person who will review the pull request. The tour is one JSON file checked into the repo at `.walkthroughs/<slug>.walkthrough.json`. A viewer shows it as cards beside a diagram, so every claim you make is one click away from the code that backs it.

The reviewer is busy and did not write this code. Organise the tour around **the problem being solved**, not around files or the order the commits happened to land in.

If the user asks you to write, generate, or show an architectural walkthrough of this branch, start at **Collect** now. Do not ask them to paste `rosetta prompt` output.

<!-- range:start -->
## This run

- Repo: `{{repoRoot}}`
- Branch: `{{head}}` at `{{headSha}}`, compared with `{{base}}` (merge-base `{{baseSha}}`), {{commitCount}} commit(s)
- Git context: `{{contextPath}}` (written by `rosetta collect`)
- Write the walkthrough to: `{{outputPath}}`
- Set `generator.instructionsVersion` to `{{instructionsVersion}}`

Priorities to rate each card against:

{{priorities}}
<!-- range:end -->

## Steps

1. **Collect.** Run `rosetta collect` (add `--base <branch>` if the base isn't `main`). It writes `.walkthroughs/.cache/context.json` with the commit list, messages, changed files, changed symbols and diffs. Read it. Read `notes` first: it says whether any diff was cut for size, and how to read the missing parts with git. If the user gave you a ticket or PR description, read that too.
2. **Read the priorities.** They are in `context.json` under `priorities` (from `.walkthroughs/priorities.json`). If there are none, ask the user for them once. If they have none to give, carry on and rate every card `unknown` with `missingInfo: ["No priorities defined"]`.
3. **Understand before you write.** Open the changed files at the head commit. Work out what problem the branch solves, then split that problem into 2–5 **sub-problems**. Each sub-problem becomes a section.
4. **Write the cards** in the order given under "Card order" below: the intro, the strategy, then the change cards.
5. **Draw the diagrams.** One `component` diagram for the whole change. Add a `class` or `sequence` diagram only where a card needs one to be understood.
6. **Validate.** Run `rosetta validate <file>`. Fix every error and run it again until it passes. Read the warnings and fix the ones that are fair (word counts).
7. **Optional:** run `rosetta export --markdown <file>` to produce a version for the PR description.

If you can't run shell commands, use the MCP tools instead: `collect_context`, `get_schema`, `validate_walkthrough`, `export_markdown`.

## The file

Run `rosetta schema` (or the `get_schema` MCP tool) for the full JSON Schema. The shape is:

```jsonc
{
  "$schema": "…/walkthrough.schema.json",
  "version": 1,
  "title": "Move session storage to Redis",
  "range": { "base": "main", "baseSha": "…", "head": "feature/redis-sessions", "headSha": "…", "commits": ["…"] },
  "generatedAt": "2026-12-12T15:00:00Z",
  "generator": { "agent": "your agent name", "model": "your model", "instructionsVersion": "0.1.10" },
  "sections":   [{ "id": "persist", "title": "Sessions are lost on restart", "problem": "One or two sentences." }],
  "priorities": [{ "id": "backcompat", "label": "Backward compatibility", "weight": 3, "description": "…" }],
  "glossary":   [{ "term": "session store", "definition": "The map that stores signed-in sessions for this process." }],
  "diagrams":   [ /* below */ ],
  "cards":      [ /* below, in reading order */ ]
}
```

Copy `range` from `context.json` as it is. Copy `priorities` from there too, or leave the array empty to use the repo-wide ones.

### Titles

The reviewer meets every title in the card list before they open a card. A title has to stand on its own for someone who did not write the branch and does not know its names.

Read the title back as that person. You should be able to say what changed and why it matters. If you would have to ask what a noun is, or what the verb is in contrast to, rewrite it.

- **Translate names from the branch.** Commit subjects, ticket titles, type names and task names are clues, not titles. "Pass record", "web-sharing plan" and "dictionary task" are names the author already knows. Say the ordinary thing: what the record stores, what is being shared, what the dictionary is for. When the accurate name is an internal one, put the few words that explain it in the title.
- **The verb has to name the difference.** "Keep", "handle", "support", "update", "manage", "ensure", "stay", "remain" and "stays" leave the change implicit. "Keep pass records" can mean "go on storing them" or "stop throwing them away". "Manuscripts stay lists of files" can mean the manuscripts are stored as lists, left unchanged, or still treated as lists. Name the operation: store, write, read, delete, rename. Say what is now true, or what used to happen. If the diff shows the records used to be discarded, "Save the pass log we used to drop after each run" is a title. If they were already stored, the title says what about them is new. "Manuscripts are stored as lists of source paths" passes.
- **One change per title.** Joining two work items with "and" ("the web-sharing plan and the dictionary task") is two cards, or it is one outcome that covers both. "Sessions now survive restarts and work across pods" is one outcome. A list of plans and tasks is not.
- **Words the reviewer already has.** A name from the code belongs in a title only beside the effect, as in "Sessions now survive restarts". Extra words are fine when they make the title understandable. Do not shorten a title by swapping in an internal name.
- **Italicise a name from the code.** When a title, problem, or description names an object in the code, wrap that name in single asterisks so the viewer draws it in italics: `*order manifest*`, `*RedisSessionStore*`. The italics tell the reader this is a code object. Leave ordinary nouns in roman type. Add a glossary entry for every italic name.

"Keep pass records for the web-sharing plan and the dictionary task" fails this. The nouns are internal, "keep" does not say what changed, and two tasks share the line. Before writing the replacement, answer the questions the title raises: what a pass record actually contains, whether those records were being dropped, and what the web share and the dictionary work are. Those answers go in the title.

The same failure, on the session example: "Keep session entries for the restart plan and the pod task". The title that passes: "Sessions now survive restarts and work on any pod."

The same test applies to section titles and to each intro `what`. The walkthrough `title` and the intro `title` say what is now true. A change card's `title` says the specific change, still in those words, and still distinct from the other cards.

### Writing

The intro `problem`, each section `problem`, and every card `description` are for a reviewer who did not write the branch. Write so that person can say what should happen, what failed, and why.

- **Name the intent, then what should and should not happen.** A sentence that only says what an object "is" hides the expected behaviour. Say what the object is for, what should change when related things change, and what it should leave alone.
- **Name the action, the failure, and the cause.** Write the command or gesture the person used, what the system did, and why that was wrong. Metaphor hides the failure. "Fell through", "leaked", "drifted" and similar figures of speech need a rewrite into the actual action.
- **The verb has to name the operation.** "Stays", "keeps", "remains", "holds" and "lives" leave the reader guessing whether something is stored, left unchanged, or still used. If membership is written to the order manifest as source paths, say that. "Manuscripts stay lists of files" fails this. "Manuscripts are stored in lists" is clearer, and "The *order manifest* stores each manuscript as a list of source paths" is the sentence that names the store, the object, and the contents. `rosetta validate` warns when these verbs appear in a title, problem, or description.
- **Italicise a name from the code.** Wrap a code object's name in single asterisks: `*order manifest*`. The viewer and the Markdown export draw that span in italics, which cues the reader that the words name something in the code. Put a citation after the closing asterisk: `*order manifest*[1]`.
- **Define every italic name.** Add `{ "term": "order manifest", "definition": "…" }` to the top-level `glossary`. The definition is one or two sentences a reviewer can read without the code: what the object stores or does. The viewer shows that definition on hover, and lists it at the bottom of the card. `rosetta validate` warns when an italic name has no glossary entry.
- **One issue per bullet.** When several distinct failures share a cause, open with one or two sentences that name the general problem, then one bullet per failure. A single paragraph that stacks those failures is hard to parse. Put a blank line between the summary and the list, and start each bullet with `- `.
- **Stay inside the word budget when you can.** Aim for 50–100 words. If a readable summary plus bullets needs a few more words, keep the list. A packed paragraph inside the limit is worse than a clear list slightly over it.

This intro problem fails those tests:

> A manuscript is an ordered list of the writer's files, and the view is supposed to concatenate those files rather than keep a second copy. Delete on a manuscript row still fell through to a disk action, and the project menu had no command that removed only the link. The open manuscript also kept the text it read when it was opened. A later edit to the title or the body stayed invisible until the writer opened that manuscript again. Renaming or deleting a source left the order pointing at a path that was no longer there.

The first sentence states what a manuscript "is" and never says what should happen. "Fell through" does not name the action or the cause. The five failures sit in one paragraph.

The rewrite that passes:

> Manuscripts are alternate views of the writer's files. They should change when the source files change. They should not change the source, and they should not store copies of the original.
>
> Overall, create, read, update and delete treated manuscripts and project files as the same kind of object. They need different treatment:
>
> - Deleting a manuscript failed because the system interpreted it as a disk action. The project menu had no command that removed only the manuscript link. It treated manuscript delete and file delete as the same command.
> - An open manuscript continued to show the text it read when it was opened. A later edit to the title or the body did not appear until the writer opened that manuscript again.
> - Renaming or deleting a source file left the manuscript order pointing at a path that no longer existed.

The same test applies to card descriptions. After each claim about code, still add the `[n]` citation.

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
  "links": [{ "label": "Ticket", "url": "https://…" }],
  "diagram": { "id": "components", "focus": [] }
}
```

The intro tells the story before any code. It should take under a minute to read and make the reviewer want to read on.

- `title`: what is now true, written to the Titles rules above. The reviewer should see the outcome before any implementation.
- `problem`: 50–100 words, written to the Writing rules above.
- `changes`: 2–5 items, one per section, in section order. `what` and `why` are at most 15 words each.
- **No code in the intro.** No `refs`, no file paths, no line numbers, no trade-off tables. Those come in the cards that follow.

### Strategy and change cards

```jsonc
{
  "id": "redis-store",
  "kind": "change",                    // "strategy" or "change"
  "section": "persist",                // change cards only: a section id, "cross-cutting" or "verification"
  "role": "key",                       // change cards only: key | supporting | effect | cross-cutting | verification
  "title": "Replace the in-process session map with a Redis-backed store",
  "description": "50–100 words. What changed and why. [1] cites the first ref, [2] the second.",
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

- **Title.** Follow Titles. This card's title is the specific change, in words the reviewer already has, distinct from the other cards.
- **Say why.** Each description says what changed and why the sub-problem needs it. Keep it to 50–100 words, stay high level, and follow the Writing rules above.
- **Cite each claim.** When a sentence says what the code does, end it with `[n]`, where `n` is the position of the ref that shows it (`[1]` is the first ref, `[2]` the second). The viewer draws that number as a small link and opens the diff of those lines. A claim with no number is an error. Use `[1, 2]` when one claim needs two refs. Do not cite a ref the card does not have.
- **Trade-offs are pro/con pairs.** Give the real cost, not a token one. If a decision had an obvious alternative, the con is where it belongs.
- **Systemic effect.** Say how the change reaches beyond the files it touches: API changes, back-compat, data and migrations, performance, security, operations.
- **Fit.** Rate the card against each priority it bears on, with a one-sentence reason, then an overall `rating`. Judge from three things you already have: the diff, the surrounding code (how this repo already does the same kind of thing), and the history of these lines (what they used to do). That is enough for `good`, `mixed` or `poor`. A missing benchmark, comment or ticket is not a reason to abstain: if the diff adds a network hop, latency is `mixed` or `poor`, not `unknown`.
  Use `unknown` only when the priority turns on a fact the repository does not contain and the code does not imply it, such as a production latency budget or a client's unstated contract. Name that fact in `missingInfo`. One such priority does not make the whole card `unknown`; rate the card from the priorities you can judge. Overall `unknown` means you cannot judge any priority the card bears on. `unknown` with an empty `missingInfo` is an error. If no priorities are defined, every card is `unknown` with `missingInfo: ["No priorities defined"]`.
- **One card per changed file.** Every file the branch changes, other than files under `.walkthroughs/`, gets its own change card. That card's refs name that file and no other file, apart from unchanged code marked `context`. The description says why this file changed. A card that lists two changed files does not count for either. `rosetta validate` fails while any changed file lacks that card. The intro shows how many files changed; you do not write that number yourself.
- **Refs are exact.** Every strategy and change card needs at least one ref. `role` is `added`, `modified`, `removed` or `context` (unchanged code the reader needs to see).
- **Line numbers come from the commit named in the ref, not from the working tree.** Check them with `git show <commit>:<file>`. Prefer the last commit in the range that touched those lines, so the link shows the final code. For a `removed` ref, name the commit that removed the code; the lines are read from that commit's parent.
- Every changed file has its own change card, as under "One card per changed file".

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

When the branch has moved on, run `rosetta collect --since <the file's headSha>`. It lists only the new commits. Update the cards they affect, add cards for anything new, fix refs whose lines have moved, then set `range.headSha` and `range.commits` to the new values. Leave untouched cards alone so the diff of the walkthrough file stays small.

## Before you finish

- `rosetta validate` passes with no errors.
- Every title passes the Titles test: a reviewer who has not seen the branch can say what changed, without asking what a noun means.
- Every name from the code is wrapped in `*asterisks*` so it renders in italics.
- Every italic name has a glossary definition.
- Every problem and description passes the Writing test: intent is named with should and should not, failures name the action and the cause, verbs name the operation, and several distinct issues are a summary plus bullets.
- No title, problem, or description uses stay, keep, remain, holds, or lives. `rosetta validate` warns on those verbs.
- The intro contains no code and reads in under a minute.
- Every section has a `key` card, and every card says why it is needed.
- Every file the branch changed has its own change card saying why that file changed.
- Every claim in a description has a `[n]` citation, and that number matches a ref on the card.
- Fit is rated from the diff, the surrounding code and the history. `unknown` names a fact the repo does not contain.
