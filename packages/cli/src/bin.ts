#!/usr/bin/env node
import { run } from './cli.js';

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`awt: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  },
);
