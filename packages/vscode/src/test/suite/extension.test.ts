import { execFileSync } from 'node:child_process';
import * as assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { ExtensionApi } from '../../extension.js';

const BASE = '985f146dbdfdffe263fe8ff021c2e6368238b4af';
const HEAD = '9b3808b9d4d86818a6f44592809eb69c8f3f96a0';
const root = vscode.Uri.file(process.env.AWT_TEST_WORKSPACE!);
const walkthrough = vscode.Uri.joinPath(root, '.walkthroughs/redis-sessions.walkthrough.json');

/** `git:` URIs carry the path and ref as JSON in the query. */
const gitRef = (uri: vscode.Uri) => (JSON.parse(uri.query) as { path: string; ref: string }).ref;
const lines = (editor: vscode.TextEditor) => [editor.selection.start.line + 1, editor.selection.end.line + 1];

async function until<T>(read: () => T | undefined | null | false | Promise<T | undefined | null | false>, what: string, timeout = 15_000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

function activeDiff(): vscode.TabInputTextDiff | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputTextDiff ? input : undefined;
}

describe('Rosetta Code extension', () => {
  let api: ExtensionApi;

  before(async () => {
    const extension = vscode.extensions.getExtension<ExtensionApi>('gnome-instruments.rosetta-code');
    assert.ok(extension, 'extension is installed');
    await vscode.workspace.getConfiguration('rosetta').update('autoOpen', false, vscode.ConfigurationTarget.Global);
    api = await extension.activate();
    // The Git extension discovers the repository asynchronously.
    await until(() => {
      try {
        return api.actions.repository(root);
      } catch {
        return undefined;
      }
    }, 'the git repository to open');
  });

  afterEach(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  it('installs the bundled rosetta CLI', () => {
    assert.ok(api.cliPath, 'cli shim is installed');
    const out = execFileSync(api.cliPath, ['--help'], { encoding: 'utf8' });
    assert.match(out, /collect/);
    assert.match(out, /validate/);
    assert.match(out, /init/);
  });

  describe('openRef', () => {
    it('opens the working-tree file when it matches the file at the commit', async () => {
      const editor = await api.actions.openRef(root, { file: 'src/session/store.ts', lines: [18, 40], commit: 'e11d4c0' });
      assert.equal(editor.document.uri.scheme, 'file');
      assert.equal(editor.document.uri.fsPath, join(root.fsPath, 'src/session/store.ts'));
      assert.deepEqual(lines(editor), [18, 40]);
      assert.match(editor.document.getText(editor.selection), /^\/\*\* Keeps sessions in Redis[\s\S]*\}$/);
    });

    it('falls back to a read-only git: document when the commit differs from the working tree', async () => {
      // server.ts at the base commit is the old, synchronous version.
      const editor = await api.actions.openRef(root, { file: 'src/server.ts', lines: [6, 7], commit: BASE });
      assert.equal(editor.document.uri.scheme, 'git');
      assert.equal(gitRef(editor.document.uri), BASE);
      assert.deepEqual(lines(editor), [6, 7]);
      assert.match(editor.document.getText(editor.selection), /const store = new SessionStore\(\);/);
    });

    it('falls back to git: when the working-tree file has been edited since', async () => {
      const path = join(root.fsPath, 'src/config.ts');
      const original = readFileSync(path, 'utf8');
      writeFileSync(path, `// a local edit that shifts every line\n${original}`);
      try {
        const editor = await api.actions.openRef(root, { file: 'src/config.ts', lines: [9, 19], commit: '8f0e67e' });
        assert.equal(editor.document.uri.scheme, 'git');
        assert.match(editor.document.getText(editor.selection), /^export function loadConfig/);
      } finally {
        writeFileSync(path, original);
      }
    });

    it('shows a removed file as it was before the commit that removed it', async () => {
      const editor = await api.actions.openRef(root, { file: 'src/session/sticky.ts', lines: [1, 10], commit: 'f34b9d8', removed: true });
      assert.equal(editor.document.uri.scheme, 'git');
      assert.equal(gitRef(editor.document.uri), 'f34b9d8^');
      assert.match(editor.document.getText(), /export function stickyCookie/);
    });

    it('clamps a line range that runs past the end of the file', async () => {
      const editor = await api.actions.openRef(root, { file: 'src/config.ts', lines: [18, 500], commit: '8f0e67e' });
      assert.deepEqual(lines(editor), [18, editor.document.lineCount]);
    });
  });

  describe('citations', () => {
    it('shows the sentence that cites a range above those lines', async () => {
      const uri = vscode.Uri.joinPath(root, 'src/session/store.ts');
      await vscode.window.showTextDocument(uri, { preview: false });
      const cited = await until(async () => {
        const lenses = (await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', uri)) ?? [];
        return lenses.find((lens) => lens.command?.title.includes('Each session is stored as JSON'));
      }, 'the citing sentence above the RedisSessionStore range');
      assert.equal(cited.range.start.line, 17);
    });
  });

  describe('diffs', () => {
    it('openCommitDiff diffs the file between the commit and its parent and selects the cited lines', async () => {
      await api.actions.openCommitDiff(root, { file: 'src/middleware/auth.ts', commit: 'f34b9d8', lines: [5, 14] });
      const diff = await until(activeDiff, 'a diff editor');
      assert.equal(gitRef(diff.original), 'f34b9d8^');
      assert.equal(gitRef(diff.modified), 'f34b9d8');
      assert.ok(diff.modified.path.endsWith('src/middleware/auth.ts'));
      const [before, after] = await Promise.all([vscode.workspace.openTextDocument(diff.original), vscode.workspace.openTextDocument(diff.modified)]);
      assert.match(before.getText(), /export function requireSession/);
      assert.match(after.getText(), /export async function requireSession/);
      const editor = await until(() => vscode.window.visibleTextEditors.find((item) => item.document.uri.toString() === diff.modified.toString()), 'the new side of the diff');
      assert.deepEqual(lines(editor), [5, 14]);
    });

    it('openRangeDiff diffs the file between baseSha and headSha', async () => {
      await api.actions.openRangeDiff(root, 'src/session/store.ts', { baseSha: BASE, headSha: HEAD });
      const diff = await until(activeDiff, 'a diff editor');
      assert.equal(gitRef(diff.original), BASE);
      assert.equal(gitRef(diff.modified), HEAD);
    });
  });

  describe('viewer panel', () => {
    it('opens a webview, loads the walkthrough and routes clicks to the editor', async () => {
      await vscode.commands.executeCommand('rosetta.open', walkthrough);
      const panel = await until(() => api.panelFor(walkthrough), 'the panel');
      const tab = await until(() => vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputWebview), 'a webview tab');
      assert.match((tab.input as vscode.TabInputWebview).viewType, /rosetta\.walkthrough/);

      // The webview announces itself with "ready"; the panel answers with the data.
      await until(() => panel.data, 'the webview to load the walkthrough');
      assert.equal(panel.data!.walkthrough.title, 'Move session storage to Redis');
      assert.equal(panel.data!.stale, false);
      assert.equal(panel.data!.repoRoot, root.fsPath);
      assert.equal(panel.data!.defaultPriorities?.length, 3);
      assert.equal(panel.panel.title, 'Move session storage to Redis');

      // A click on a ref opens the commit diff with the cited lines selected.
      await panel.onMessage({ type: 'openCommitDiff', file: 'src/redis/client.ts', lines: [12, 23], commit: '8f0e67e' });
      const refDiff = await until(activeDiff, 'the ref diff');
      assert.equal(gitRef(refDiff.modified), '8f0e67e');
      assert.ok(refDiff.modified.path.endsWith('src/redis/client.ts'));

      await panel.onMessage({ type: 'openRangeDiff', file: 'src/server.ts' });
      const diff = await until(activeDiff, 'a diff editor');
      assert.equal(gitRef(diff.original), BASE);
    });

    it('opens the viewer when an agent writes a walkthrough file', async () => {
      await vscode.workspace.getConfiguration('rosetta').update('autoOpen', true, vscode.ConfigurationTarget.Global);
      const dest = vscode.Uri.joinPath(root, '.walkthroughs/auto-open.walkthrough.json');
      try {
        writeFileSync(dest.fsPath, readFileSync(walkthrough.fsPath));
        const panel = await until(() => api.panelFor(dest), 'the viewer to open on write');
        await until(() => panel.data, 'the webview to load');
        assert.equal(panel.data!.walkthrough.title, 'Move session storage to Redis');
      } finally {
        await vscode.workspace.getConfiguration('rosetta').update('autoOpen', false, vscode.ConfigurationTarget.Global);
        rmSync(dest.fsPath, { force: true });
      }
    });

    it('reloads when the file is saved', async () => {
      await vscode.commands.executeCommand('rosetta.open', walkthrough);
      const panel = await until(() => api.panelFor(walkthrough), 'the panel');
      await until(() => panel.data, 'first load');
      const original = readFileSync(walkthrough.fsPath, 'utf8');
      try {
        writeFileSync(walkthrough.fsPath, original.replace('"title": "Move session storage to Redis"', '"title": "Sessions in Redis"'));
        await until(() => panel.data?.walkthrough.title === 'Sessions in Redis', 'the panel to reload');
        assert.equal(panel.panel.title, 'Sessions in Redis');
      } finally {
        writeFileSync(walkthrough.fsPath, original);
        await until(() => panel.data?.walkthrough.title === 'Move session storage to Redis', 'the panel to reload again');
      }
    });
  });

  describe('validation', () => {
    it('reports nothing for the valid example', async () => {
      await vscode.commands.executeCommand('rosetta.validate', walkthrough);
      assert.deepEqual(vscode.languages.getDiagnostics(walkthrough), []);
    });

    it('puts each issue on the JSON value that caused it', async () => {
      const broken = JSON.parse(readFileSync(walkthrough.fsPath, 'utf8'));
      broken.cards[2].refs[0].lines = [18, 400];
      broken.cards[8].description = 'Too short.';
      const file = vscode.Uri.joinPath(root, '.walkthroughs/broken.walkthrough.json');
      writeFileSync(file.fsPath, JSON.stringify(broken, null, 2));

      await vscode.commands.executeCommand('rosetta.validate', file);
      const diagnostics = vscode.languages.getDiagnostics(file).filter((d) => d.source === 'rosetta');
      const document = await vscode.workspace.openTextDocument(file);

      const error = diagnostics.find((d) => d.code === 'ref-lines');
      assert.ok(error, 'ref-lines is reported');
      assert.equal(error.severity, vscode.DiagnosticSeverity.Error);
      assert.match(document.getText(error.range), /^\[\s*18,\s*400\s*\]$/);

      const warning = diagnostics.find((d) => d.code === 'word-count');
      assert.ok(warning, 'word-count is reported');
      assert.equal(warning.severity, vscode.DiagnosticSeverity.Warning);
      assert.equal(document.getText(warning.range), '"Too short."');
    });
  });

  describe('export', () => {
    it('writes Markdown with Mermaid next to the walkthrough', async () => {
      const target = (await vscode.commands.executeCommand('rosetta.export', walkthrough)) as vscode.Uri;
      const markdown = readFileSync(target.fsPath, 'utf8');
      assert.ok(target.fsPath.endsWith('redis-sessions.walkthrough.md'));
      assert.match(markdown, /^# Move session storage to Redis/);
      assert.match(markdown, /```mermaid\nflowchart LR/);
    });
  });
});
