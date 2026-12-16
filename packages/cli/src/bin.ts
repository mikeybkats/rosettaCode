#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { run } from './cli.js';

const bin = fileURLToPath(import.meta.url);

run(process.argv.slice(2), { mcp: { command: process.execPath, args: [bin, 'mcp'] } }).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`rosetta: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  },
);
