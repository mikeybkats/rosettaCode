import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { walkthroughJsonSchema } from './schema.js';

const target = fileURLToPath(new URL('../walkthrough.schema.json', import.meta.url));
writeFileSync(target, JSON.stringify(walkthroughJsonSchema(), null, 2) + '\n');
console.log(`wrote ${target}`);
