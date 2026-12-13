// Long-night soak (#5291, #5572): a local tool, never a CI job, so it skips unless SOAK_MIN is set. One fixture room:
// TV + 3 long-lived phones (Alex host, Sam, Jo) and a guest who joins, sings and leaves every 5 min, on 8 s songs.
// Logs SOAK {json} lines: per-page heap/nodes/listeners/timers/sockets, core RSS/fds/conns, and an end drift check.
// Run: SOAK_MIN=180 bunx playwright test --project=probe --workers=1 --retries=0 tests/playwright/specs/probe/zz-soak.spec.ts
import { readFileSync, readdirSync, readlinkSync } from 'node:fs';
import type { CDPSession, Page } from '@playwright/test';
import { test } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { serverRoom } from '../../world/frames';

test.skip(!process.env.SOAK_MIN, 'local soak: set SOAK_MIN (minutes) to run it');
const MIN = Number(process.env.SOAK_MIN ?? 60);
const SAMPLE_MS = 3 * 60_000;
const CHURN_MS = 5 * 60_000;
const SONGS = ['dont-stop', 'caroline', 'bohemian', 'livin'];
const t0 = Date.now();
const log = (what: string, data: unknown = {}) =>
	console.log(`SOAK ${JSON.stringify({ m: Math.round((Date.now() - t0) / 6000) / 10, what, ...(data as object) })}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Counts live timeouts, intervals, rAFs and open sockets in the page. Self-contained: serialized into the page. */
function counters() {
	const w = window as unknown as Record<string, unknown>;
	const live = new Set<unknown>();
	const ivs = new Set<unknown>();
	const st = window.setTimeout,
		ct = window.clearTimeout,
		si = window.setInterval,
		ci = window.clearInterval;
	let made = 0;
	w.setTimeout = (fn: unknown, ms?: number, ...a: unknown[]) => {
		const id: unknown = st(
			(...x: unknown[]) => {
				live.delete(id);
				if (typeof fn === 'function') (fn as (...y: unknown[]) => void)(...x);
			},
			ms,
			...a
		);
		live.add(id);
		return id;
	};
	w.clearTimeout = (id: number) => (live.delete(id), ct(id));
	w.setInterval = (fn: TimerHandler, ms?: number, ...a: unknown[]) => {
		const id = si(fn, ms, ...a);
		ivs.add(id);
		return id;
	};
	w.clearInterval = (id: number) => (ivs.delete(id), ci(id));
	const socks = new Set<WebSocket>();
	const WS = window.WebSocket;
	class Counted extends WS {
		constructor(url: string | URL, p?: string | string[]) {
			super(url, p);
			made++;
			socks.add(this);
			this.addEventListener('close', () => socks.delete(this));
		}
	}
	w.WebSocket = Counted;
	w.__soak = () => ({
		timeouts: live.size,
		intervals: ivs.size,
		sockets: [...socks].filter((s) => s.readyState < 2).length,
		socketsMade: made
	});
}

const cdps = new Map<Page, CDPSession>();
async function pageStats(p: Page) {
	try {
		let c = cdps.get(p);
		if (!c) {
			c = await p.context().newCDPSession(p);
			await c.send('Performance.enable');
			cdps.set(p, c);
		}
		await c.send('HeapProfiler.collectGarbage');
		const { metrics } = await c.send('Performance.getMetrics');
		const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
		const own = await p.evaluate(() => {
			const s = (window as unknown as { __soak?: () => object }).__soak;
			return {
				...(s ? s() : { noCounters: true }),
				dom: document.querySelectorAll('*').length,
				path: location.pathname
			};
		});
		return {
			heapMB: Math.round((m.JSHeapUsedSize ?? 0) / 1e5) / 10,
			nodes: m.Nodes,
			listeners: m.JSEventListeners,
			docs: m.Documents,
			...own
		};
	} catch (e) {
		return { error: String(e).slice(0, 100) };
	}
}

/** core's processes (env PORT=<port>): RSS and socket fds, plus established conns on the port. */
function coreStats(port: number) {
	const out: { pid: string; rssMB: number; sockFds: number }[] = [];
	for (const pid of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
		try {
			const env = readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
			// Core binds port 0 now (#2411): match the one test core in this container by env and command line.
			const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
			if (!env.includes('ENCORE_EPHEMERAL=1') || !cmd.includes('server.ts')) continue;
			const rss = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1];
			let sockFds = 0;
			for (const fd of readdirSync(`/proc/${pid}/fd`))
				if (readlinkSync(`/proc/${pid}/fd/${fd}`).startsWith('socket:')) sockFds++;
			out.push({ pid, rssMB: Math.round(Number(rss ?? 0) / 102.4) / 10, sockFds });
		} catch {
			// gone or not ours
		}
	}
	const hex = port.toString(16).toUpperCase().padStart(4, '0');
	const conns = readFileSync('/proc/net/tcp', 'utf8')
		.split('\n')
		.filter((l) => l.includes(`:${hex} `) && / 01 /.test(l.slice(0, 40).padEnd(40)) === false)
		.filter((l) => l.trim().split(/\s+/)[1]?.endsWith(`:${hex}`) && l.trim().split(/\s+/)[3] === '01').length;
	return { procs: out, estab: conns };
}

test('long night soak', async ({ world }) => {
	test.setTimeout((MIN + 20) * 60_000);
	const port = Number(new URL(world.baseURL).port);
	await startFakeWorker(world);
	const tv = await world.openTv({ init: counters });
	const errors: string[] = [];
	const watch = (n: string, p: Page) => {
		p.on('pageerror', (e) => errors.push(`${n}: ${e.message.slice(0, 160)}`));
		p.on('console', (m) => m.type() === 'error' && errors.push(`${n} console: ${m.text().slice(0, 160)}`));
	};
	watch('tv', tv);
	const join = async (name: string) => {
		const p = await world.openPhone(name);
		await p.context().addInitScript(counters);
		await p.reload();
		watch(name, p);
		return p;
	};
	const alex = await join('Alex');
	await world.becomeHost(alex);
	const core = { Alex: alex, Sam: await join('Sam'), Jo: await join('Jo') };
	for (const s of SONGS) await readySong(world, alex, s);
	const phones = new Map<string, Page>(Object.entries(core));
	const nextSong = new Map<string, number>();
	let guest = 0;

	const sample = async (what: string) => {
		const row: Record<string, unknown> = { server: coreStats(port), tv: await pageStats(tv) };
		for (const [n, p] of Object.entries(core)) row[n] = await pageStats(p);
		const r = await serverRoom(world.baseURL).catch(() => null);
		row.room = r && { people: r.people.length, turns: r.turns.length, now: !!r.now };
		log(what, row);
	};
	await sleep(5_000);
	await sample('baseline');

	let turnsSeen = 0;
	let lastNow = '';
	let fails = 0;
	let lastSample = Date.now();
	let lastChurn = Date.now();
	const end = t0 + MIN * 60_000;
	while (Date.now() < end) {
		const r = await serverRoom(world.baseURL).catch(() => null);
		if (r) {
			if (r.now && r.now.turnId !== lastNow) {
				lastNow = r.now.turnId;
				turnsSeen++;
			}
			const busy = new Set([r.now?.singer.singerId, ...r.turns.map((t) => t.singer.singerId)]);
			for (const [n, p] of phones) {
				const id = r.people.find((x) => x.name === n)?.singerId;
				if (!id || busy.has(id)) continue;
				const i = nextSong.get(n) ?? Math.floor(Math.random() * SONGS.length);
				nextSong.set(n, i + 1);
				await queueReady(p, SONGS[i % SONGS.length]!).catch((e) => {
					fails++;
					log('queue failed', { who: n, e: String(e).slice(0, 120) });
				});
			}
		}
		if (Date.now() - lastChurn > CHURN_MS) {
			lastChurn = Date.now();
			const guests = [...phones.keys()].filter((n) => n.startsWith('Guest'));
			if (guests.length >= 2) {
				const n = guests[0]!;
				const p = phones.get(n)!;
				const res = await p.request.post('/api/room/leave').catch(() => null);
				log('leave', { who: n, status: res?.status() });
				phones.delete(n);
				await p.context().close();
			}
			const n = `Guest${++guest}`;
			phones.set(n, await join(n).catch((e) => (log('join failed', { e: String(e).slice(0, 120) }), null as never)));
			if (!phones.get(n)) phones.delete(n);
			else log('join', { who: n });
		}
		if (Date.now() - lastSample > SAMPLE_MS) {
			lastSample = Date.now();
			await sample('sample');
			log('progress', { turnsSeen, fails, phones: [...phones.keys()], errors: errors.length });
		}
		await sleep(2_000);
	}

	// Drain: no more adds; wait for the line and stage to empty, then the idle sample against the baseline.
	for (let i = 0; i < 90; i++) {
		const r = await serverRoom(world.baseURL).catch(() => null);
		if (r && !r.now && r.turns.length === 0) break;
		await sleep(2_000);
	}
	await sleep(15_000);
	await sample('idle-end');

	// Drift: one more turn each for Sam and Jo, then every screen against core, read three times.
	log('summary', { turnsSeen, fails, guests: guest, errorCount: errors.length });
	const capped = <T>(p: Promise<T>, ms = 45_000) =>
		Promise.race([p, sleep(ms).then(() => Promise.reject(new Error(`capped ${ms} ms`)))]);
	for (const [who, p, s] of [
		['Sam', core.Sam, 'caroline'],
		['Jo', core.Jo, 'bohemian']
	] as const)
		await capped(queueReady(p, s)).catch((e) => log('drift queue failed', { who, e: String(e).slice(0, 120) }));
	await sleep(4_000);
	const T = { timeout: 3_000 };
	for (let k = 0; k < 3; k++) {
		const r = await serverRoom(world.baseURL);
		const name = (id?: string) => r.people.find((p) => p.singerId === id)?.name ?? null;
		const tvText = await tv
			.locator('[data-screen]')
			.first()
			.innerText(T)
			.catch(() => '');
		const bars: Record<string, string> = {};
		for (const [n, p] of Object.entries(core))
			bars[n] = await p
				.locator('[data-region="nowbar"]')
				.first()
				.innerText(T)
				.catch(() => '');
		log('drift', {
			server: {
				now: name(r.now?.singer.singerId),
				state: r.now?.state,
				line: r.turns.map((t) => name(t.singer.singerId))
			},
			tv: tvText.replace(/\s+/g, ' ').slice(0, 160),
			tvScreen: await tv
				.locator('[data-screen]')
				.first()
				.getAttribute('data-screen', T)
				.catch(() => null),
			bars: Object.fromEntries(Object.entries(bars).map(([n, b]) => [n, b.replace(/\s+/g, ' ').slice(0, 90)]))
		});
		await sleep(1_500);
	}
	log('end', { turnsSeen, fails, guests: guest, errors: errors.slice(0, 40), errorCount: errors.length });
});
