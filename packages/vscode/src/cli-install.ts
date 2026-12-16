import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as vscode from 'vscode';

export interface BundledCli {
  /** Shell/cmd shim named `rosetta`, on PATH in integrated terminals. */
  shim: string;
  /** Bundled Node entry (`dist/cli.js`). */
  script: string;
}

/** Writes a persistent `rosetta` shim and prepends it to PATH for terminals in this window. */
export async function installBundledCli(context: vscode.ExtensionContext): Promise<BundledCli> {
  const script = join(context.extensionPath, 'dist', 'cli.js');
  const binDir = join(context.globalStorageUri.fsPath, 'bin');
  await mkdir(binDir, { recursive: true });

  const node = process.execPath;
  const shim = join(binDir, process.platform === 'win32' ? 'rosetta.cmd' : 'rosetta');
  if (process.platform === 'win32') {
    await writeFile(shim, `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${node}" "${script}" %*\r\n`);
    await writeFile(
      join(binDir, 'rosetta'),
      `#!/usr/bin/env sh\nexport ELECTRON_RUN_AS_NODE=1\nexec "${node}" "${script}" "$@"\n`,
    );
  } else {
    await writeFile(shim, `#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec "${node}" "${script}" "$@"\n`);
    await chmod(shim, 0o755);
  }

  const env = context.environmentVariableCollection;
  env.persistent = true;
  env.description = 'Rosetta Code CLI (rosetta)';
  env.prepend('PATH', binDir);
  return { shim, script };
}

/** Cursor-only: register the bundled MCP server so agents can collect/validate without a pasted prompt. */
export function registerCursorMcp(script: string): vscode.Disposable {
  const cursor = (vscode as typeof vscode & { cursor?: { mcp?: { registerServer(config: unknown): void; unregisterServer(name: string): void } } }).cursor;
  const name = 'rosetta';
  try {
    cursor?.mcp?.registerServer({
      name,
      server: {
        command: process.execPath,
        args: [script, 'mcp'],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      },
    });
  } catch {
    return new vscode.Disposable(() => undefined);
  }
  return new vscode.Disposable(() => {
    try {
      cursor?.mcp?.unregisterServer(name);
    } catch {
      // Host is VS Code, or the API changed.
    }
  });
}
