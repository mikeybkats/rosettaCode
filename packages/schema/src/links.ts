/** Turns a git remote URL into the https URL of the repo page, or null if it isn't recognisable. */
export function normalizeRepoUrl(remote: string): string | null {
  const value = remote.trim();
  if (!value) return null;
  const scp = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)(?:\.git)?\/?$/.exec(value);
  if (scp) return `https://${scp[1]}/${scp[2]}`;
  const http = /^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(value);
  if (http) return `https://${http[1]}/${http[2]}`;
  return null;
}

const encodePath = (file: string) => file.split('/').map(encodeURIComponent).join('/');

/** A permalink to a file (and optional line range) at a commit. GitHub and GitLab styles. */
export function permalink(repoUrl: string, sha: string, file: string, lines?: readonly [number, number]): string {
  const gitlab = /gitlab/i.test(repoUrl);
  const base = `${repoUrl}${gitlab ? '/-' : ''}/blob/${sha}/${encodePath(file)}`;
  if (!lines) return base;
  const [start, end] = lines;
  if (start === end) return `${base}#L${start}`;
  return gitlab ? `${base}#L${start}-${end}` : `${base}#L${start}-L${end}`;
}

export function commitUrl(repoUrl: string, sha: string): string {
  return `${repoUrl}${/gitlab/i.test(repoUrl) ? '/-' : ''}/commit/${sha}`;
}

/** `vscode://file/...` or `cursor://file/...` deep link for viewing outside the editor. */
export function editorDeepLink(scheme: 'vscode' | 'cursor', absolutePath: string, line?: number): string {
  const path = absolutePath.startsWith('/') ? absolutePath : `/${absolutePath}`;
  return `${scheme}://file${encodeURI(path)}${line ? `:${line}` : ''}`;
}

export function formatRef(file: string, lines?: readonly [number, number]): string {
  if (!lines) return file;
  return lines[0] === lines[1] ? `${file}:${lines[0]}` : `${file}:${lines[0]}-${lines[1]}`;
}
