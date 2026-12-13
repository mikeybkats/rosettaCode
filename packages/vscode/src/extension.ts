import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import * as vscode from 'vscode';
import { Walkthrough, normalizeRepoUrl } from '@awt/schema';
import { CACHE_DIR, collectContext, loadDefaultPriorities, renderPrompt, walkthroughToMarkdown } from '@awt/core';
import { EditorActions } from './actions.js';
import { isWalkthrough, validateDocument } from './diagnostics.js';
import type { GitExtension } from './git-api.js';
import { WalkthroughPanel } from './panel.js';

/** What `activate` returns. The integration tests use it; other extensions may too. */
export interface ExtensionApi {
  actions: EditorActions;
  panelFor(file: vscode.Uri): WalkthroughPanel | undefined;
}

const GLOB = '**/.walkthroughs/*.walkthrough.json';

/** The walkthrough to act on: the one passed in, the one in the active editor, or one the user picks. */
async function pickWalkthrough(arg?: vscode.Uri): Promise<vscode.Uri | undefined> {
  if (arg instanceof vscode.Uri) return arg;
  const active = vscode.window.activeTextEditor?.document.uri;
  if (active && isWalkthrough(active)) return active;
  const files = await vscode.workspace.findFiles(GLOB, '**/node_modules/**');
  if (files.length === 0) {
    void vscode.window.showInformationMessage('No walkthroughs found. They live in .walkthroughs/<name>.walkthrough.json. Run "Architectural Walkthrough: Generate…" to make one.');
    return undefined;
  }
  if (files.length === 1) return files[0];
  const picked = await vscode.window.showQuickPick(
    files.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })),
    { title: 'Open walkthrough' },
  );
  return picked?.uri;
}

async function generate(): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    void vscode.window.showErrorMessage('Open the repository folder first.');
    return;
  }
  const config = vscode.workspace.getConfiguration('awt');
  const context = await collectContext({ cwd: folder.uri.fsPath, base: config.get<string>('baseBranch') || 'main', symbols: false });
  const prompt = renderPrompt({ repoRoot: context.repoRoot, ...context.range, commitCount: context.range.commits.length, priorities: context.priorities });

  const agentCommand = (config.get<string>('agentCommand') ?? '').trim();
  if (agentCommand) {
    // A CLI agent: run it in a terminal with the prompt. The prompt goes through a file so
    // quoting can't break it.
    const promptFile = join(context.repoRoot, CACHE_DIR, 'prompt.md');
    await mkdir(dirname(promptFile), { recursive: true });
    await writeFile(promptFile, prompt);
    const terminal = vscode.window.createTerminal({ name: 'Architectural Walkthrough', cwd: context.repoRoot });
    terminal.show();
    const quoted = `'${promptFile.replace(/'/g, `'\\''`)}'`;
    terminal.sendText(agentCommand.includes('{promptFile}') ? agentCommand.replaceAll('{promptFile}', quoted) : `${agentCommand} "$(cat ${quoted})"`);
    return;
  }

  // Any other agent: put the prompt on the clipboard and open whatever chat panel this editor has.
  await vscode.env.clipboard.writeText(prompt);
  const available = new Set(await vscode.commands.getCommands(true));
  const chat = ['workbench.action.chat.open', 'composer.newAgentChat', 'aichat.newchataction', 'workbench.panel.chat.view.copilot.focus'].find((id) => available.has(id));
  if (chat) await vscode.commands.executeCommand(chat).then(undefined, () => undefined);
  void vscode.window.showInformationMessage(
    `Walkthrough prompt for ${context.range.head} copied to the clipboard (${context.range.commits.length} commits). Paste it into your agent's chat.`,
  );
}

export async function activate(context: vscode.ExtensionContext): Promise<ExtensionApi> {
  const gitExtension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!gitExtension) throw new Error('The built-in Git extension is disabled; Architectural Walkthrough needs it.');
  const git = (gitExtension.isActive ? gitExtension.exports : await gitExtension.activate()).getAPI(1);
  const actions = new EditorActions(git);
  const diagnostics = vscode.languages.createDiagnosticCollection('awt');
  const validateOnSave = () => vscode.workspace.getConfiguration('awt').get<boolean>('validateOnSave', true);

  context.subscriptions.push(
    diagnostics,

    vscode.commands.registerCommand('awt.open', async (arg?: vscode.Uri) => {
      const file = await pickWalkthrough(arg);
      if (file) WalkthroughPanel.show(context, file, actions);
    }),

    vscode.commands.registerCommand('awt.validate', async (arg?: vscode.Uri) => {
      const file = await pickWalkthrough(arg);
      if (!file) return;
      const result = await validateDocument(await vscode.workspace.openTextDocument(file), diagnostics);
      if (!result) return;
      if (result.issues.length === 0) {
        void vscode.window.showInformationMessage('Walkthrough is valid: no errors, no warnings.');
      } else {
        void vscode.window.showWarningMessage(`Walkthrough has ${result.errors.length} error(s) and ${result.warnings.length} warning(s). See the Problems panel.`);
        await vscode.commands.executeCommand('workbench.actions.view.problems');
      }
    }),

    vscode.commands.registerCommand('awt.export', async (arg?: vscode.Uri) => {
      const file = await pickWalkthrough(arg);
      if (!file) return;
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(file));
      const parsed = Walkthrough.safeParse(JSON.parse(text));
      if (!parsed.success) {
        void vscode.window.showErrorMessage('This walkthrough does not match the schema. Run "Architectural Walkthrough: Validate" first.');
        return;
      }
      let repoUrl: string | null = null;
      let defaultPriorities = undefined;
      try {
        const repo = actions.repository(file);
        const origin = repo.state.remotes.find((r) => r.name === 'origin')?.fetchUrl;
        repoUrl = origin ? normalizeRepoUrl(origin) : null;
        defaultPriorities = await loadDefaultPriorities(repo.rootUri.fsPath);
      } catch {
        // No repository: export without permalinks.
      }
      const target = file.with({ path: file.path.replace(/\.json$/, '.md') });
      await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(walkthroughToMarkdown(parsed.data, { repoUrl, ...(defaultPriorities ? { defaultPriorities } : {}) })));
      await vscode.window.showTextDocument(target, { preview: false });
      return target;
    }),

    vscode.commands.registerCommand('awt.generate', () =>
      generate().catch((error: Error) => void vscode.window.showErrorMessage(`Architectural Walkthrough: ${error.message}`)),
    ),

    vscode.languages.registerCodeLensProvider(
      { language: 'json', pattern: '**/*.walkthrough.json' },
      {
        provideCodeLenses: (document) => {
          const top = new vscode.Range(0, 0, 0, 0);
          return [
            new vscode.CodeLens(top, { title: '$(open-preview) Open in viewer', command: 'awt.open', arguments: [document.uri] }),
            new vscode.CodeLens(top, { title: '$(check) Validate', command: 'awt.validate', arguments: [document.uri] }),
          ];
        },
      },
    ),

    vscode.workspace.onDidSaveTextDocument((document) => {
      if (isWalkthrough(document.uri) && validateOnSave()) void validateDocument(document, diagnostics);
    }),
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (isWalkthrough(document.uri) && document.uri.scheme === 'file' && validateOnSave()) void validateDocument(document, diagnostics);
    }),
    vscode.workspace.onDidCloseTextDocument((document) => diagnostics.delete(document.uri)),
  );

  return { actions, panelFor: (file) => WalkthroughPanel.get(file) };
}

export function deactivate() {}
