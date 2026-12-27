# Rosetta Code

Read a branch as a guided tour. Each card explains one change and links to the code.

![Introduction card with the overview diagram](https://raw.githubusercontent.com/mikeybkats/rosettaCode/main/packages/vscode/images/intro.png)

## Create a tour

1. Check out the branch.
2. Run **Rosetta Code: Generate…**.
3. Paste the prompt into your coding agent. To run a CLI agent instead, set `rosetta.agentCommand` to a command such as `claude`.
4. The agent writes `.walkthroughs/<name>.walkthrough.json`.

## Use a tour

1. Run **Rosetta Code: Open**, or open the walkthrough file and click **Open in viewer**.
2. Press `j` or `k` to step through the cards.
3. Click a code reference to open the file. Click a diagram node to jump to that card.

![A card with trade-offs, fit ratings, and the matching diagram nodes](https://raw.githubusercontent.com/mikeybkats/rosettaCode/main/packages/vscode/images/card-dark.png)

![A sequence diagram beside the card that cites it](https://raw.githubusercontent.com/mikeybkats/rosettaCode/main/packages/vscode/images/sequence.png)

**Rosetta Code: Validate** checks the file against the repo. **Rosetta Code: Export Markdown + Mermaid** writes a pull request description.
