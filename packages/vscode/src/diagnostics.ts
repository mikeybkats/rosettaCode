import { findNodeAtLocation, parseTree, type Node } from 'jsonc-parser';
import * as vscode from 'vscode';
import { loadDefaultPriorities, repoRoot, validateWalkthrough, type Issue, type ValidationResult } from '@awt/core';
import { dirname } from 'node:path';

export const isWalkthrough = (uri: vscode.Uri) => uri.path.endsWith('.walkthrough.json');

/** The source range of the JSON value an issue points at, or of its nearest existing ancestor. */
function rangeOf(document: vscode.TextDocument, tree: Node | undefined, issue: Issue): vscode.Range {
  if (tree) {
    for (let length = issue.path.length; length >= 0; length--) {
      const node = findNodeAtLocation(tree, issue.path.slice(0, length));
      if (!node) continue;
      const start = document.positionAt(node.offset);
      const end = document.positionAt(node.offset + node.length);
      // For a big object or array, underline its first line only instead of the whole block.
      const block = (node.type === 'object' || node.type === 'array') && node.length > 80;
      return block ? new vscode.Range(start, document.lineAt(start.line).range.end) : new vscode.Range(start, end);
    }
  }
  return new vscode.Range(0, 0, 0, 1);
}

/** Runs the core validator on a walkthrough document and shows the result in the Problems panel. */
export async function validateDocument(document: vscode.TextDocument, collection: vscode.DiagnosticCollection): Promise<ValidationResult | null> {
  const text = document.getText();
  const tree = parseTree(text);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    collection.set(document.uri, [new vscode.Diagnostic(new vscode.Range(0, 0, 0, 1), `Not valid JSON: ${(error as Error).message}`, vscode.DiagnosticSeverity.Error)]);
    return null;
  }

  let root: string | undefined;
  try {
    root = await repoRoot(dirname(document.uri.fsPath));
  } catch {
    // Not in a git repo: schema and structure checks still run.
  }
  const result = await validateWalkthrough(raw, {
    ...(root ? { repoRoot: root, defaultPriorities: await loadDefaultPriorities(root).catch(() => []) } : {}),
  });

  collection.set(
    document.uri,
    result.issues.map((issue) => {
      const diagnostic = new vscode.Diagnostic(
        rangeOf(document, tree, issue),
        issue.message,
        issue.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning,
      );
      diagnostic.source = 'rosetta';
      diagnostic.code = issue.rule;
      return diagnostic;
    }),
  );
  return result;
}
