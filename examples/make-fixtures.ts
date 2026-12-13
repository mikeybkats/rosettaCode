// Builds the fixture repos the tests run against. Everything is deterministic (fixed authors and
// dates), so commit shas are the same on every machine and the example walkthroughs can name them.
//
//   node examples/make-fixtures.ts [--out <dir>] [--with-walkthrough]
//                                             # default: examples/fixtures/redis-sessions
//
// Tests call makeRedisSessions(tmpDir) directly, so they need no network and no real project.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const EXAMPLE_WALKTHROUGH = join(HERE, 'redis-sessions', 'redis-sessions.walkthrough.json');
export const EXAMPLE_PRIORITIES = join(HERE, 'redis-sessions', 'priorities.json');

class Repo {
  private clock = Date.UTC(2026, 0, 5, 9, 0, 0);
  readonly root: string;

  constructor(root: string) {
    this.root = root;
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root, { recursive: true });
    this.git('init', '--quiet', '--initial-branch=main');
    this.git('config', 'commit.gpgsign', 'false');
    this.git('config', 'core.autocrlf', 'false');
  }

  git(...args: string[]): string {
    const date = new Date(this.clock).toISOString();
    return execFileSync('git', args, {
      cwd: this.root,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Ada Fixture',
        GIT_AUTHOR_EMAIL: 'ada@example.com',
        GIT_COMMITTER_NAME: 'Ada Fixture',
        GIT_COMMITTER_EMAIL: 'ada@example.com',
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
      },
    }).trim();
  }

  write(files: Record<string, string | null>) {
    for (const [path, content] of Object.entries(files)) {
      const target = join(this.root, path);
      if (content === null) {
        rmSync(target);
      } else {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content);
      }
    }
  }

  /** Writes (or, with null, deletes) files and commits them. Returns the commit sha. */
  commit(message: string, files: Record<string, string | null>): string {
    this.write(files);
    this.clock += 3_600_000;
    this.git('add', '--all');
    this.git('commit', '--quiet', '-m', message);
    return this.git('rev-parse', 'HEAD');
  }
}

// ---------------------------------------------------------------------------------------------
// redis-sessions: a small service moves its sessions from an in-process Map to Redis.
// ---------------------------------------------------------------------------------------------

const PACKAGE_JSON = `{
  "name": "session-service",
  "version": "1.4.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node dist/server.js",
    "test": "node --test"
  }
}
`;

const README_V1 = `# session-service

Signs users in and checks their session on every request.

## Running

    npm start

Sessions live in memory, so run a single instance behind the load balancer
and keep sticky cookies switched on.
`;

const README_MAIN_TIP = README_V1 + `
## Health

\`GET /healthz\` returns 200 when the service is up.
`;

const STORE_V1 = `export interface Session {
  id: string;
  userId: string;
  expiresAt: number;
}

/** Keeps sessions in a Map inside the process. Everything is lost on restart. */
export class SessionStore {
  private readonly sessions = new Map<string, Session>();

  get(id: string): Session | undefined {
    const session = this.sessions.get(id);
    if (session && session.expiresAt < Date.now()) {
      this.sessions.delete(id);
      return undefined;
    }
    return session;
  }

  set(session: Session): void {
    this.sessions.set(session.id, session);
  }

  delete(id: string): void {
    this.sessions.delete(id);
  }
}
`;

const STICKY = `/** Name of the cookie the load balancer uses to pin a user to one pod. */
export const STICKY_COOKIE = 'pod';

/**
 * Sessions live in one pod's memory, so every request from a user has to reach the pod
 * that signed them in. This cookie tells the load balancer which pod that is.
 */
export function stickyCookie(podId: string): string {
  return \`\${STICKY_COOKIE}=\${podId}; Path=/; HttpOnly\`;
}
`;

const AUTH_V1 = `import type { Session, SessionStore } from '../session/store.js';

export class Unauthorized extends Error {}

/** Returns the caller's session or throws if they aren't signed in. */
export function requireSession(store: SessionStore, sessionId: string | undefined): Session {
  if (!sessionId) throw new Unauthorized('no session cookie');
  const session = store.get(sessionId);
  if (!session) throw new Unauthorized('session expired');
  return session;
}
`;

const LOGIN_V1 = `import { randomUUID } from 'node:crypto';
import type { Session, SessionStore } from '../session/store.js';
import { stickyCookie } from '../session/sticky.js';

const ONE_DAY = 24 * 60 * 60 * 1000;

export interface LoginResult {
  session: Session;
  cookies: string[];
}

/** Starts a session for a user who has already proved who they are. */
export function login(store: SessionStore, userId: string, podId: string): LoginResult {
  const session: Session = { id: randomUUID(), userId, expiresAt: Date.now() + ONE_DAY };
  store.set(session);
  return {
    session,
    cookies: [\`sid=\${session.id}; Path=/; HttpOnly\`, stickyCookie(podId)],
  };
}
`;

const SERVER_V1 = `import { createServer } from 'node:http';
import { requireSession, Unauthorized } from './middleware/auth.js';
import { login } from './routes/login.js';
import { SessionStore } from './session/store.js';

const store = new SessionStore();
const podId = process.env.POD_ID ?? 'pod-0';

function cookie(header: string | undefined, name: string): string | undefined {
  return header
    ?.split(';')
    .map((part) => part.trim().split('='))
    .find(([key]) => key === name)?.[1];
}

export const server = createServer((req, res) => {
  try {
    if (req.url === '/login' && req.method === 'POST') {
      const result = login(store, String(req.headers['x-user-id']), podId);
      res.setHeader('Set-Cookie', result.cookies);
      res.end('signed in');
      return;
    }
    const session = requireSession(store, cookie(req.headers.cookie, 'sid'));
    res.end(\`hello \${session.userId}\`);
  } catch (error) {
    res.statusCode = error instanceof Unauthorized ? 401 : 500;
    res.end(String(error));
  }
});

server.listen(Number(process.env.PORT ?? 3000));
`;

const CONFIG = `export interface Config {
  port: number;
  /** Where sessions are kept. Every pod must point at the same Redis. */
  redisUrl: string;
  /** How long a session lasts, in seconds. Redis expires the key for us. */
  sessionTtlSeconds: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const redisUrl = env.REDIS_URL;
  if (!redisUrl) {
    throw new Error('REDIS_URL is required: sessions are stored in Redis');
  }
  return {
    port: Number(env.PORT ?? 3000),
    redisUrl,
    sessionTtlSeconds: Number(env.SESSION_TTL_SECONDS ?? 24 * 60 * 60),
  };
}
`;

const REDIS_CLIENT = `/** The few Redis commands the session store needs. Small enough to fake in tests. */
export interface RedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

interface Connection {
  send(command: string[]): Promise<string | null>;
}

/** Wraps a raw connection so callers never build command arrays by hand. */
export function createRedisClient(connection: Connection): RedisClient {
  return {
    get: (key) => connection.send(['GET', key]),
    async set(key, value, ttlSeconds) {
      await connection.send(['SET', key, value, 'EX', String(ttlSeconds)]);
    },
    async del(key) {
      await connection.send(['DEL', key]);
    },
  };
}
`;

const STORE_V2 = `import type { RedisClient } from '../redis/client.js';

export interface Session {
  id: string;
  userId: string;
  expiresAt: number;
}

/** Where sessions are kept. Every method is async because the store may be remote. */
export interface SessionStore {
  get(id: string): Promise<Session | undefined>;
  set(session: Session): Promise<void>;
  delete(id: string): Promise<void>;
}

const key = (id: string) => \`session:\${id}\`;

/** Keeps sessions in Redis, so they survive a restart and every pod sees the same ones. */
export class RedisSessionStore implements SessionStore {
  constructor(
    private readonly redis: RedisClient,
    private readonly ttlSeconds: number,
  ) {}

  async get(id: string): Promise<Session | undefined> {
    const raw = await this.redis.get(key(id));
    if (raw === null) return undefined;
    const session = JSON.parse(raw) as Session;
    // Redis expires keys for us; this guards against clock skew between pods.
    return session.expiresAt < Date.now() ? undefined : session;
  }

  async set(session: Session): Promise<void> {
    await this.redis.set(key(session.id), JSON.stringify(session), this.ttlSeconds);
  }

  async delete(id: string): Promise<void> {
    await this.redis.del(key(id));
  }
}
`;

const MEMORY_STORE = `import type { Session, SessionStore } from './store.js';

/** The old in-process store, kept for tests and local development only. */
export class MemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, Session>();

  async get(id: string): Promise<Session | undefined> {
    const session = this.sessions.get(id);
    if (session && session.expiresAt < Date.now()) {
      this.sessions.delete(id);
      return undefined;
    }
    return session;
  }

  async set(session: Session): Promise<void> {
    this.sessions.set(session.id, session);
  }

  async delete(id: string): Promise<void> {
    this.sessions.delete(id);
  }
}
`;

const AUTH_V2 = `import type { Session, SessionStore } from '../session/store.js';

export class Unauthorized extends Error {}

/** Returns the caller's session or throws if they aren't signed in. */
export async function requireSession(
  store: SessionStore,
  sessionId: string | undefined,
): Promise<Session> {
  if (!sessionId) throw new Unauthorized('no session cookie');
  const session = await store.get(sessionId);
  if (!session) throw new Unauthorized('session expired');
  return session;
}
`;

const LOGIN_V2 = `import { randomUUID } from 'node:crypto';
import type { Session, SessionStore } from '../session/store.js';

export interface LoginResult {
  session: Session;
  cookies: string[];
}

/** Starts a session for a user who has already proved who they are. */
export async function login(
  store: SessionStore,
  userId: string,
  ttlSeconds: number,
): Promise<LoginResult> {
  const session: Session = {
    id: randomUUID(),
    userId,
    expiresAt: Date.now() + ttlSeconds * 1000,
  };
  await store.set(session);
  return {
    session,
    cookies: [\`sid=\${session.id}; Path=/; HttpOnly\`],
  };
}
`;

const SERVER_V2 = `import { createServer } from 'node:http';
import { loadConfig } from './config.js';
import { requireSession, Unauthorized } from './middleware/auth.js';
import { createRedisClient } from './redis/client.js';
import { connect } from './redis/connect.js';
import { login } from './routes/login.js';
import { RedisSessionStore } from './session/store.js';

const config = loadConfig();
// Every pod builds its store from the same REDIS_URL, so any pod can serve any user.
const store = new RedisSessionStore(
  createRedisClient(connect(config.redisUrl)),
  config.sessionTtlSeconds,
);

function cookie(header: string | undefined, name: string): string | undefined {
  return header
    ?.split(';')
    .map((part) => part.trim().split('='))
    .find(([key]) => key === name)?.[1];
}

export const server = createServer(async (req, res) => {
  try {
    if (req.url === '/login' && req.method === 'POST') {
      const userId = String(req.headers['x-user-id']);
      const result = await login(store, userId, config.sessionTtlSeconds);
      res.setHeader('Set-Cookie', result.cookies);
      res.end('signed in');
      return;
    }
    const session = await requireSession(store, cookie(req.headers.cookie, 'sid'));
    res.end(\`hello \${session.userId}\`);
  } catch (error) {
    res.statusCode = error instanceof Unauthorized ? 401 : 500;
    res.end(String(error));
  }
});

server.listen(config.port);
`;

const REDIS_CONNECT = `import { connect as tcpConnect } from 'node:net';

/** Opens a connection to Redis. Kept tiny on purpose: one request at a time, no pooling. */
export function connect(url: string) {
  const { hostname, port } = new URL(url);
  const socket = tcpConnect(Number(port || 6379), hostname);
  return {
    send(command: string[]): Promise<string | null> {
      return new Promise((resolve, reject) => {
        socket.once('error', reject);
        socket.once('data', (data) => resolve(parseReply(data.toString())));
        socket.write(encode(command));
      });
    },
  };
}

function encode(command: string[]): string {
  return \`*\${command.length}\\r\\n\` + command.map((part) => \`$\${part.length}\\r\\n\${part}\\r\\n\`).join('');
}

function parseReply(reply: string): string | null {
  if (reply.startsWith('$-1')) return null;
  if (reply.startsWith('$')) return reply.split('\\r\\n')[1] ?? null;
  return reply.slice(1).trim();
}
`;

const SESSION_TEST = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RedisClient } from '../src/redis/client.js';
import { login } from '../src/routes/login.js';
import { requireSession, Unauthorized } from '../src/middleware/auth.js';
import { RedisSessionStore } from '../src/session/store.js';

/** One fake Redis shared by several stores stands in for several pods. */
function fakeRedis(): RedisClient {
  const data = new Map<string, string>();
  return {
    get: async (key) => data.get(key) ?? null,
    set: async (key, value) => void data.set(key, value),
    del: async (key) => void data.delete(key),
  };
}

test('a session written by one pod is readable from another', async () => {
  const redis = fakeRedis();
  const podA = new RedisSessionStore(redis, 60);
  const podB = new RedisSessionStore(redis, 60);

  const { session } = await login(podA, 'user-1', 60);

  assert.equal((await requireSession(podB, session.id)).userId, 'user-1');
});

test('a session survives the store being rebuilt', async () => {
  const redis = fakeRedis();
  const { session } = await login(new RedisSessionStore(redis, 60), 'user-2', 60);

  const afterRestart = new RedisSessionStore(redis, 60);

  assert.equal((await afterRestart.get(session.id))?.userId, 'user-2');
});

test('an expired session is rejected', async () => {
  const store = new RedisSessionStore(fakeRedis(), 60);
  await store.set({ id: 'old', userId: 'user-3', expiresAt: Date.now() - 1 });

  await assert.rejects(requireSession(store, 'old'), Unauthorized);
});
`;

const README_V2 = `# session-service

Signs users in and checks their session on every request.

## Running

    REDIS_URL=redis://localhost:6379 npm start

Sessions live in Redis. Run as many instances as you like; no sticky
cookies are needed. \`SESSION_TTL_SECONDS\` sets how long a session lasts
(default: one day).

Deploying this version signs everyone out once, because sessions held in
memory by the old version are not copied to Redis.
`;

export interface RedisSessionsFixture {
  root: string;
  base: string;
  /** Tip of main, one commit past the merge-base. */
  mainTip: string;
  commits: { redisClient: string; redisStore: string; callers: string; tests: string };
  head: string;
}

/** Builds the redis-sessions repo at `root`, checked out on `feature/redis-sessions`. */
export function makeRedisSessions(root: string, options: { withWalkthrough?: boolean } = {}): RedisSessionsFixture {
  const repo = new Repo(root);
  repo.commit('Initial session service', {
    'package.json': PACKAGE_JSON,
    'README.md': README_V1,
    'src/session/store.ts': STORE_V1,
    'src/session/sticky.ts': STICKY,
    'src/middleware/auth.ts': AUTH_V1,
    'src/routes/login.ts': LOGIN_V1,
  });
  const base = repo.commit('Serve login and session checks over HTTP', { 'src/server.ts': SERVER_V1 });

  repo.git('checkout', '--quiet', '-b', 'feature/redis-sessions');
  const redisClient = repo.commit('Add Redis client wrapper and config\n\nThe session store will need GET, SET with a TTL and DEL. Nothing else.', {
    'src/config.ts': CONFIG,
    'src/redis/client.ts': REDIS_CLIENT,
    'src/redis/connect.ts': REDIS_CONNECT,
  });
  const redisStore = repo.commit('Make SessionStore async and back it with Redis\n\nSessionStore becomes an interface. RedisSessionStore is the real one;\nMemorySessionStore keeps the old behaviour for tests and local runs.', {
    'src/session/store.ts': STORE_V2,
    'src/session/memory-store.ts': MEMORY_STORE,
  });
  const callers = repo.commit('Await session lookups; drop the sticky cookie\n\nBreaking: requireSession and login now return promises.', {
    'src/middleware/auth.ts': AUTH_V2,
    'src/routes/login.ts': LOGIN_V2,
    'src/server.ts': SERVER_V2,
    'src/session/sticky.ts': null,
  });
  const tests = repo.commit('Test cross-pod reads, restarts and expiry; document REDIS_URL', {
    'test/session.test.ts': SESSION_TEST,
    'README.md': README_V2,
  });

  // main moves on after the branch point, so the merge-base is not the tip of main.
  repo.git('checkout', '--quiet', 'main');
  const mainTip = repo.commit('Document the health route', { 'README.md': README_MAIN_TIP });
  repo.git('checkout', '--quiet', 'feature/redis-sessions');

  if (options.withWalkthrough) {
    mkdirSync(join(root, '.walkthroughs'), { recursive: true });
    copyFileSync(EXAMPLE_WALKTHROUGH, join(root, '.walkthroughs', 'redis-sessions.walkthrough.json'));
    copyFileSync(EXAMPLE_PRIORITIES, join(root, '.walkthroughs', 'priorities.json'));
    writeFileSync(join(root, '.walkthroughs', '.gitignore'), '.cache/\n');
  }
  return { root, base, mainTip, commits: { redisClient, redisStore, callers, tests }, head: tests };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = process.argv.indexOf('--out');
  const target = out > 0 && process.argv[out + 1] ? process.argv[out + 1]! : join(HERE, 'fixtures', 'redis-sessions');
  const fixture = makeRedisSessions(target, { withWalkthrough: process.argv.includes('--with-walkthrough') });
  console.log(JSON.stringify(fixture, null, 2));
}
