// The lists service's process (#6104): `bun src/server.ts`. Listens on 127.0.0.1:3100 unless ENCORE_LISTS_HOST and
// ENCORE_LISTS_PORT say otherwise (compose sets the host inside its own network and publishes no port). Core calls it
// when ENCORE_LISTS_URL is set (compose and dev.sh set it). See docs/arch/06-lists.md.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Catalog, type OnStore } from './catalog';
import { jsonFile } from './files';
import { MATCH_BODY_MAX, api } from './http';
import { Lookups, fileStore as matchStore } from './lookups';
import { providersFrom } from './registry';
import { resolveToken } from './token';
import type { ListProvider } from './types';
import { innerTubeMusicSearch } from './ytmusic';

/** Every module in `providers/`, as core's Vite glob finds them. */
async function providers(): Promise<ListProvider[]> {
	const dir = join(import.meta.dir, 'providers');
	const modules: Record<string, { provider?: ListProvider }> = {};
	for (const file of new Bun.Glob('*.ts').scanSync(dir)) modules[file] = await import(join(dir, file));
	return providersFrom(modules);
}

/** Which providers are on, in `providers-on.json` in the data directory, written whole or not at all. */
function fileStore(dir: string): OnStore {
	const file = join(dir, 'providers-on.json');
	return {
		read: () => {
			try {
				return readFileSync(file, 'utf8');
			} catch {
				return null;
			}
		},
		write: (body) => {
			const tmp = `${file}.tmp-${process.pid}`;
			writeFileSync(tmp, body, { mode: 0o600 });
			renameSync(tmp, file);
		}
	};
}

const env = process.env;
const data = resolve(env.ENCORE_LISTS_DATA ?? './data');
mkdirSync(data, { recursive: true, mode: 0o700 });
const { token, note } = resolveToken(env);
// Only a provider whose terms say `persist` ever reaches lists-cache.json (host.ts); the month counts go in budget.json.
const files = { cache: jsonFile(join(data, 'lists-cache.json')), budget: jsonFile(join(data, 'budget.json')) };
const catalog = new Catalog(await providers(), {
	host: { fetch: (url, init) => fetch(url, init), now: Date.now, env, sleep: (ms) => Bun.sleep(ms) },
	now: Date.now,
	on: fileStore(data),
	files
});
const matches = matchStore(data);
const lookups = new Lookups({
	// A lookup that gets no answer (an error status, a timeout, a redirect) throws, so it is not kept as a miss.
	search: innerTubeMusicSearch(async (url, init) => {
		const r = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
		if (!r.ok) throw new Error(`YouTube Music answered ${r.status}`);
		return r;
	}),
	now: Date.now,
	store: matches
});
const hostname = env.ENCORE_LISTS_HOST?.trim() || '127.0.0.1';
const port = Number(env.ENCORE_LISTS_PORT) || 3100;
const server = Bun.serve({
	hostname,
	port,
	// The largest body any route takes is a 64 KiB match ask (http.ts); nothing bigger is read into memory.
	maxRequestBodySize: MATCH_BODY_MAX,
	fetch: api({ catalog, lookups, token, allowedHosts: env.ENCORE_ALLOWED_HOSTS, version: env.ENCORE_VERSION ?? 'dev' })
});
// The last second's writes land before the process goes.
for (const signal of ['SIGTERM', 'SIGINT'] as const)
	process.on(signal, () => {
		for (const f of [matches, files.cache, files.budget])
			try {
				f.flush();
			} catch {
				// One file that cannot be written costs only itself: the others still land, and the process still goes.
				console.warn('[lists] a file could not be written on exit');
			}
		process.exit(0);
	});
if (note) console.log(`[lists] ${note}`);
console.log(`[lists] listening on ${server.hostname}:${server.port}`);
