export interface SymbolInfo {
  file: string;
  name: string;
  kind: string;
  /** 1-based, at the head commit. */
  lines: [number, number];
}

const LANGUAGES: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  py: 'python', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', rb: 'ruby', php: 'php',
  cs: 'csharp', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp', swift: 'swift',
  json: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml', md: 'markdown', sql: 'sql',
  sh: 'shell', css: 'css', scss: 'scss', html: 'html', vue: 'vue', svelte: 'svelte',
};

export function languageOf(file: string): string {
  const ext = /\.([^./]+)$/.exec(file)?.[1]?.toLowerCase() ?? '';
  return LANGUAGES[ext] ?? 'other';
}

const JS_DECL =
  /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function\*?|class|interface|type|enum|const|let|var)\s+([A-Za-z_$][\w$]*)/;
const PY_DECL = /^(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)/;

/** Top-level declarations of a TS/JS/Python file. A simple regex pass: good enough to name what changed. */
export function topLevelSymbols(file: string, content: string): SymbolInfo[] {
  const language = languageOf(file);
  const pattern = language === 'typescript' || language === 'javascript' ? JS_DECL : language === 'python' ? PY_DECL : null;
  if (!pattern) return [];
  const lines = content.split('\n');
  const found: { name: string; kind: string; line: number }[] = [];
  lines.forEach((line, index) => {
    const match = pattern.exec(line);
    if (match) found.push({ kind: match[1]!.replace('*', ''), name: match[2]!, line: index + 1 });
  });
  const total = content.endsWith('\n') ? lines.length - 1 : lines.length;
  return found.map((symbol, index) => {
    let end = (found[index + 1]?.line ?? total + 1) - 1;
    while (end > symbol.line && (lines[end - 1] ?? '').trim() === '') end--;
    return { file, name: symbol.name, kind: symbol.kind, lines: [symbol.line, end] };
  });
}

/** New-side line ranges of each hunk in a unified diff of one file. */
export function changedLineRanges(diff: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const match of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    // A pure deletion has count 0; it touches the line it sits after.
    ranges.push(count === 0 ? [Math.max(start, 1), Math.max(start, 1)] : [start, start + count - 1]);
  }
  return ranges;
}

export function symbolsTouching(symbols: SymbolInfo[], ranges: [number, number][]): SymbolInfo[] {
  return symbols.filter((s) => ranges.some(([a, b]) => a <= s.lines[1] && b >= s.lines[0]));
}
