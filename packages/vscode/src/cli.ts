#!/usr/bin/env node
/** Bundled `rosetta` entry: same CLI as packages/cli, shipped inside the extension. */
import { run } from '@awt/cli';

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`rosetta: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  },
);
