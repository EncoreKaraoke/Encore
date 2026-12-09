// Loaded into core by bench.ts with `bun --preload`: counts core's SQL statements, timer wakes and socket sends, and
// serves them on 127.0.0.1:STATS_PORT (GET /stats; ?reset=1 zeroes them after reading). Never loaded in production.
// STACK_SQL=<regex>: for the statements it matches, also counts which of core's own frames called them.
import { Database } from 'bun:sqlite';

type Count = { n: number; ms: number };
type Fn = (...args: unknown[]) => unknown;
type Patchable = Record<string, unknown>;

const sql = new Map<string, Count>();
const stacks = new Map<string, Count>();
const timers = new Map<string, Count & { work: number }>();
const sends = { frames: 0, bytes: 0, publish: 0, publishBytes: 0 };
let cpu0 = process.cpuUsage();
let t0 = performance.now();

const stackRe = process.env.STACK_SQL ? new RegExp(process.env.STACK_SQL) : null;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 160);
const total = () => [...sql.values()].reduce((s, c) => s + c.n, 0);
const sizeOf = (data: unknown) =>
	typeof data === 'string' ? Buffer.byteLength(data) : ((data as { byteLength?: number } | null)?.byteLength ?? 0);
function bump(m: Map<string, Count>, k: string, ms: number) {
	const c = m.get(k) ?? { n: 0, ms: 0 };
	c.n++;
	c.ms += ms;
	m.set(k, c);
}
function callers(): string {
	return (new Error().stack ?? '')
		.split('\n')
		.filter((l) => /\/core\/src\//.test(l))
		.slice(0, 4)
		.map((l) =>
			l
				.replace(/.*\/core\/src\/lib\/server\//, '')
				.replace(/^\s*at /, '')
				.replace(/\)$/, '')
				.trim()
		)
		.join(' < ');
}

// Drizzle prepares every query afresh. Bun puts get/all/run/... on each statement, not on Statement.prototype.
const seen = new WeakSet<object>();
const dbProto = Database.prototype as unknown as Patchable;
for (const name of ['prepare', 'query']) {
	const orig = dbProto[name] as Fn;
	dbProto[name] = function (this: unknown, q: string, ...rest: unknown[]) {
		const st = orig.call(this, q, ...rest) as Patchable;
		if (seen.has(st)) return st;
		seen.add(st);
		const key = norm(q);
		for (const m of ['all', 'get', 'run', 'values', 'iterate', 'raw']) {
			const fn = st[m];
			if (typeof fn !== 'function') continue;
			st[m] = (...args: unknown[]) => {
				const a = performance.now();
				try {
					return (fn as Fn).apply(st, args);
				} finally {
					bump(sql, key, performance.now() - a);
					if (stackRe?.test(key)) bump(stacks, `${key.slice(0, 50)} <= ${callers()}`, 0);
				}
			};
		}
		return st;
	};
}
for (const name of ['run', 'exec']) {
	const orig = dbProto[name] as Fn;
	dbProto[name] = function (this: unknown, q: string, ...rest: unknown[]) {
		const a = performance.now();
		try {
			return orig.call(this, q, ...rest);
		} finally {
			bump(sql, `db.${name}: ${norm(String(q))}`, performance.now() - a);
		}
	};
}

// A timer's site is its first frame in core's src/ or server.ts; a wake that ran no SQL and sent nothing did no work.
function siteOf(): string {
	const lines = (new Error().stack ?? '').split('\n').slice(2);
	const hit = lines.find((l) => /\/core\/(src|server\.ts)/.test(l) && !l.includes('node_modules'));
	return (hit ?? lines[0] ?? '?')
		.replace(/.*\/core\//, '')
		.replace(/\)$/, '')
		.trim();
}
const g = globalThis as unknown as Patchable;
for (const kind of ['setInterval', 'setTimeout']) {
	const orig = g[kind] as Fn;
	g[kind] = function (fn: unknown, ms?: number, ...rest: unknown[]) {
		if (typeof fn !== 'function') return orig(fn, ms, ...rest);
		const site = `${kind}(${ms ?? 0}) ${siteOf()}`;
		const wake = function (this: unknown, ...a: unknown[]) {
			const before = total() + sends.frames + sends.publish;
			const s = performance.now();
			try {
				return (fn as Fn).apply(this, a);
			} finally {
				const c = timers.get(site) ?? { n: 0, ms: 0, work: 0 };
				c.n++;
				c.ms += performance.now() - s;
				if (total() + sends.frames + sends.publish !== before) c.work++;
				timers.set(site, c);
			}
		};
		return orig(wake, ms, ...rest);
	};
}

// Sends: Bun's ServerWebSocket prototype is only reachable from a socket, so it is patched at the first open.
const publishOf = (orig: Fn, self: unknown) =>
	function (this: unknown, topic: unknown, data: unknown, ...r: unknown[]) {
		sends.publish++;
		sends.publishBytes += sizeOf(data);
		return orig.call(self ?? this, topic, data, ...r);
	};
const serve = Bun.serve.bind(Bun);
(Bun as unknown as Patchable).serve = (opts: { websocket?: { open?: Fn } }) => {
	const ws = opts.websocket;
	const open = ws?.open;
	if (ws && open) {
		let patched = false;
		ws.open = function (this: unknown, sock: unknown) {
			if (!patched) {
				patched = true;
				const proto = Object.getPrototypeOf(sock) as Patchable;
				const send = proto.send as Fn;
				proto.send = function (this: unknown, data: unknown, ...r: unknown[]) {
					sends.frames++;
					sends.bytes += sizeOf(data);
					return send.call(this, data, ...r);
				};
				if (typeof proto.publish === 'function') proto.publish = publishOf(proto.publish as Fn, undefined);
			}
			return open.call(this, sock);
		};
	}
	const server = serve(opts as Parameters<typeof Bun.serve>[0]) as unknown as Patchable;
	if (typeof server.publish === 'function') server.publish = publishOf(server.publish as Fn, server);
	return server;
};

const sorted = (m: Map<string, Count>) => Object.fromEntries([...m].sort((a, b) => b[1].n - a[1].n));
serve({
	hostname: '127.0.0.1',
	port: Number(process.env.STATS_PORT),
	fetch(req: Request) {
		const c = process.cpuUsage(cpu0);
		const body = {
			wallMs: performance.now() - t0,
			cpuMs: (c.user + c.system) / 1000,
			queries: total(),
			sql: sorted(sql),
			timers: sorted(timers),
			sends: { ...sends },
			stacks: sorted(stacks)
		};
		if (new URL(req.url).searchParams.get('reset')) {
			for (const m of [sql, stacks, timers]) m.clear();
			Object.assign(sends, { frames: 0, bytes: 0, publish: 0, publishBytes: 0 });
			cpu0 = process.cpuUsage();
			t0 = performance.now();
		}
		return Response.json(body);
	}
});
