// Backend hot-path bench (#4241, #4242): core on the fixture build, N guests and a TV on real sockets on loopback, each
// guest action measured as core's own SQL statements, CPU, and frames and bytes sent (counted by preload.ts).
//
// Usage, from core/, with a fixture build in build/ (the SvelteKit routes are served from it; the ws channels are not):
//   NODE_ENV=production ENCORE_FIXTURES=1 bun run build
//   bun scripts/hot-paths/bench.ts <out.json> [guests=30]
// Env: SONGS (library size, 60), IDLE_MS (the idle leg, 60000), SONG_MS (the song leg, 30000), REACT_EVERY_MS (each
// phone's reaction interval in the song leg, 5000), STACK_SQL (see preload.ts), CPU_PROF=1 (a
// --cpu-prof-md profile beside <out.json>). Prints one JSON row per step and writes them all, with core's per-statement
// and per-timer detail, to <out.json>. Medians of several runs: compare.ts. Remove build/ afterwards: a local build
// breaks a unit test.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { seedMadeLibrary } from '../../tests/playwright/world/seed';

const out = resolve(process.argv[2] ?? 'hot-paths.json');
const GUESTS = Number(process.argv[3] ?? 30);
const SONGS = Number(process.env.SONGS ?? 60);
const IDLE_MS = Number(process.env.IDLE_MS ?? 60_000);
const SONG_MS = Number(process.env.SONG_MS ?? 30_000);
const REACT_EVERY_MS = Number(process.env.REACT_EVERY_MS ?? 5_000);
const REACTIONS = ['clap', 'love', 'fire', 'star', 'again'];
const HOST_KEY = 'bench-host-key-0123456789abcdef';
const port = 20000 + Math.floor(Math.random() * 20000);
const statsPort = port + 1;
const base = `http://127.0.0.1:${port}`;
const wsBase = base.replace('http', 'ws');
const scratch = mkdtempSync(join(tmpdir(), 'enc-hot-paths-'));
const mediaDir = join(scratch, 'media');
const dataDir = join(scratch, 'data');
mkdirSync(dataDir, { recursive: true });
mkdirSync(join(mediaDir, 'library'), { recursive: true });
mkdirSync(dirname(out), { recursive: true });
// Tagged like a real library, so the library's tag map has rows to read.
seedMadeLibrary(mediaDir, SONGS, { tags: (i) => (i % 2 ? ['80s', 'rock'] : ['ballad']) });

const prof = process.env.CPU_PROF ? ['--cpu-prof', '--cpu-prof-md', `--cpu-prof-dir=${out}.prof`] : [];
const core = spawn('bun', [...prof, '--preload', join(import.meta.dir, 'preload.ts'), './server.ts'], {
	stdio: ['ignore', 'pipe', 'pipe'],
	env: {
		...process.env,
		PORT: String(port),
		STATS_PORT: String(statsPort),
		HOST: '127.0.0.1',
		MEDIA_DIR: mediaDir,
		DATA_DIR: dataDir,
		ENCORE_EPHEMERAL: '1',
		ENCORE_FIXTURES: '1',
		ENCORE_LYRICS_BACKFILL: '0',
		ENCORE_VOCALS_BACKFILL: '0',
		ENCORE_DISCOVERY: '0',
		// The default cap is 20 phones; a 30-guest room needs it raised, as a host with a big party does.
		ENCORE_MAX_PHONES: String(Math.max(20, GUESTS + 10)),
		ENCORE_MDNS: '0',
		ENCORE_ADMIN_TOKEN: HOST_KEY,
		ENCORE_WORKER_TOKEN_FILE: join(dataDir, 'worker-token'),
		// Offline: nothing leaves the machine.
		HTTPS_PROXY: 'http://127.0.0.1:9',
		HTTP_PROXY: 'http://127.0.0.1:9',
		NO_PROXY: '127.0.0.1,localhost'
	}
});
let log = '';
core.stdout.on('data', (b) => (log += b));
core.stderr.on('data', (b) => (log += b));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function up() {
	for (let i = 0; i < 300; i++) {
		try {
			if ((await fetch(`${base}/health`)).ok) return;
		} catch {
			// not listening yet
		}
		await sleep(100);
	}
	throw new Error(`core did not come up\n${log}`);
}

type Stats = { cpuMs: number; queries: number; sends: { frames: number; bytes: number; publish: number } };
const stats = async (): Promise<Stats> =>
	(await fetch(`http://127.0.0.1:${statsPort}/stats?reset=1`)).json() as Promise<Stats>;

type Frame = { t?: string; opId?: string };
type Client = {
	id: string;
	cookie: string;
	ws: WebSocket;
	rx: number;
	rxFrames: number;
	acks: Map<string, (f: Frame) => void>;
};
const clients: Client[] = [];
const tvRx = { bytes: 0, frames: 0 };
const phoneRx = () => clients.reduce((s, c) => s + c.rx, 0);
const phoneFrames = () => clients.reduce((s, c) => s + c.rxFrames, 0);

// While `tally` is on, what every phone was sent, by frame kind and by delta row type: frames and bytes.
let tally = false;
const kinds = new Map<string, { n: number; bytes: number }>();
// The last row of each delta type a phone was sent while tallying, for reading what a row carries.
const samples: Record<string, string> = {};
function count(k: string, bytes: number) {
	const c = kinds.get(k) ?? { n: 0, bytes: 0 };
	c.n++;
	c.bytes += bytes;
	kinds.set(k, c);
}
function tallyFrame(s: string) {
	const f = JSON.parse(s) as { t?: string; type?: string; d?: { type?: string }[] };
	const kind = f.t ?? f.type ?? '?';
	count(`frame ${kind}`, Buffer.byteLength(s));
	for (const row of Array.isArray(f.d) ? f.d : []) {
		const json = JSON.stringify(row);
		count(`  ${kind} row ${row.type ?? '?'}`, Buffer.byteLength(json));
		samples[row.type ?? '?'] = json;
	}
}

// The TV's last-seen `now` (the turn on stage): any object in its frames with a turnId, a state and a positionAt.
type Now = { turnId: string; state: string; headRev?: number; durationSec?: number };
let tvNow: Now | null = null;
function findNow(v: unknown): void {
	if (!v || typeof v !== 'object') return;
	const o = v as Record<string, unknown>;
	if (typeof o.turnId === 'string' && typeof o.state === 'string' && 'positionAt' in o) tvNow = o as unknown as Now;
	for (const x of Object.values(o)) findNow(x);
}

function open(url: string, cookie: string, c: Client | null): Promise<WebSocket> {
	// Bun's WebSocket takes headers; the DOM type does not know them.
	const ws = new WebSocket(url, { headers: { cookie, origin: base } } as unknown as string[]);
	ws.onmessage = (m) => {
		const s = String(m.data);
		if (!c) {
			tvRx.bytes += Buffer.byteLength(s);
			tvRx.frames++;
			findNow(JSON.parse(s));
			return;
		}
		c.rx += Buffer.byteLength(s);
		c.rxFrames++;
		if (tally) tallyFrame(s);
		if (s.startsWith('{"t":"ack"') || s.startsWith('{"t":"reject"')) {
			const f = JSON.parse(s) as Frame;
			if (f.opId) c.acks.get(f.opId)?.(f);
		}
	};
	return new Promise((res, rej) => {
		ws.onopen = () => {
			ws.send(JSON.stringify({ t: 'hello' }));
			res(ws);
		};
		ws.onerror = () => rej(new Error(`socket refused ${url}\n${log.slice(-2000)}`));
	});
}

async function roomCode(): Promise<string> {
	const s = await fetch(`${base}/api/admin/session`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: base },
		body: JSON.stringify({ key: HOST_KEY })
	});
	const cookie = (s.headers.get('set-cookie') ?? '').split(';')[0]!;
	const snap = (await (await fetch(`${base}/api/admin/snapshot`, { headers: { cookie } })).json()) as {
		data: { room: { code: string } };
	};
	return snap.data.room.code;
}

async function joinGuest(code: string, i: number): Promise<void> {
	const r = await fetch(`${base}/api/join`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: base },
		body: JSON.stringify({ code, opId: randomUUID(), name: `Guest${i}`, slot: (i % 8) + 1 })
	});
	if (!r.ok) throw new Error(`join ${i}: ${r.status} ${await r.text()}`);
	const body = (await r.json()) as { data: { me: { singerId: string } } };
	const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
	const c: Client = {
		id: body.data.me.singerId,
		cookie,
		ws: undefined as unknown as WebSocket,
		rx: 0,
		rxFrames: 0,
		acks: new Map()
	};
	c.ws = await open(`${wsBase}/ws?role=phone`, cookie, c);
	clients.push(c);
}

function cmd(c: Client, op: Record<string, unknown>): Promise<Frame> {
	const opId = randomUUID();
	return new Promise((res) => {
		const t = setTimeout(() => res({ t: 'timeout' }), 5000);
		c.acks.set(opId, (f) => (clearTimeout(t), res(f)));
		c.ws.send(JSON.stringify({ t: 'cmd', opId, op }));
	});
}

// One measured step: zero core's counters, run it n times, let the 250 ms frame windows close, read them.
const rows: Record<string, number | string>[] = [];
const detail: Record<string, Stats> = {};
async function step(name: string, n: number, run: (k: number) => Promise<unknown>, settle = 600) {
	await sleep(settle);
	await stats();
	const phone0 = phoneRx();
	const tv0 = tvRx.bytes;
	for (let k = 0; k < n; k++) await run(k);
	await sleep(settle);
	const s = await stats();
	const row = {
		step: name,
		n,
		'sql/op': +(s.queries / n).toFixed(1),
		'cpuMs/op': +(s.cpuMs / n).toFixed(2),
		'framesOut/op': +(s.sends.frames / n).toFixed(1),
		'kBOut/op': +(s.sends.bytes / n / 1024).toFixed(1),
		'phoneKB/op': +((phoneRx() - phone0) / n / 1024).toFixed(1),
		'tvKB/op': +((tvRx.bytes - tv0) / n / 1024).toFixed(1)
	};
	rows.push(row);
	detail[name] = s;
	console.log(JSON.stringify(row));
}

// A song on stage for SONG_MS: the TV reports the playhead as a browser's `timeupdate` does (every 250 ms), each phone
// reacts once every REACT_EVERY_MS (staggered) and sends its 15 s hb. Per phone per second: frames and bytes it was sent.
async function song(tv: WebSocket) {
	for (let i = 0; i < 50 && !tvNow; i++) await sleep(200);
	const now = tvNow as Now | null;
	if (!now) throw new Error('no turn on stage for the song leg');
	const telemetry = (status: string, positionSec: number) =>
		tv.send(
			JSON.stringify({
				type: 'tv:telemetry',
				status,
				positionSec,
				entryId: now.turnId,
				headRev: tvNow?.headRev ?? now.headRev
			})
		);
	telemetry('started', 0);
	await sleep(600);
	await stats();
	kinds.clear();
	tally = true;
	const rx0 = { bytes: phoneRx(), frames: phoneFrames(), tv: tvRx.frames };
	const tick = 250;
	const reactEvery = Math.max(1, Math.round(REACT_EVERY_MS / tick));
	const hbEvery = Math.round(15_000 / tick);
	const ticks = Math.round(SONG_MS / tick);
	const t0 = performance.now();
	for (let i = 0; i < ticks; i++) {
		telemetry('playing', (i * tick) / 1000);
		for (let k = 0; k < clients.length; k++) {
			const c = clients[k]!;
			if ((i + k) % reactEvery === 0) void cmd(c, { op: 'react', turnId: now.turnId, kind: REACTIONS[(i + k) % 5] });
			if ((i + k * 7) % hbEvery === 0) c.ws.send(JSON.stringify({ t: 'hb', t0: Date.now() }));
		}
		await sleep(t0 + (i + 1) * tick - performance.now());
	}
	await sleep(600);
	tally = false;
	const s = await stats();
	const secs = (performance.now() - t0) / 1000;
	const per = (x: number) => +(x / clients.length / secs).toFixed(2);
	const row = {
		step: `song ${SONG_MS / 1000}s (state ${tvNow?.state})`,
		'phoneFrames/phone/s': per(phoneFrames() - rx0.frames),
		'phoneKB/phone/s': per((phoneRx() - rx0.bytes) / 1024),
		'tvFrames/s': +((tvRx.frames - rx0.tv) / secs).toFixed(1),
		'cpuMs/s': +(s.cpuMs / secs).toFixed(1),
		'sql/s': +(s.queries / secs).toFixed(1),
		'framesOut/s': +(s.sends.frames / secs).toFixed(1),
		'publish/s': +(s.sends.publish / secs).toFixed(1)
	};
	rows.push(row);
	detail.song = s;
	console.log(JSON.stringify(row));
	const byBytes = [...kinds].sort((a, b) => b[1].bytes - a[1].bytes);
	songKinds = Object.fromEntries(
		byBytes.map(([k, v]) => [k, { ...v, perPhonePerSec: per(v.n), kBPerPhonePerSec: per(v.bytes / 1024) }])
	);
	for (const [k, v] of byBytes.slice(0, 12))
		console.log(`  ${k}: ${per(v.n)}/phone/s, ${per(v.bytes / 1024)} kB/phone/s`);
}
let songKinds: Record<string, unknown> = {};

const turns: { c: Client; turnId: string }[] = [];
const songs = Array.from({ length: SONGS }, (_, i) => `01MADE${String(i).padStart(8, '0')}`);
const add = async (c: Client, songId: string) => {
	const turnId = randomUUID();
	const f = await cmd(c, { op: 'line.add', turnId, songId });
	if (f.t === 'ack') turns.push({ c, turnId });
	return f;
};
try {
	await up();
	const code = await roomCode();
	// The TV first, so every phone's room has one.
	const tv = await open(`${wsBase}/ws?role=tv&fresh=1`, '', null);
	await step('join (HTTP + socket + hello)', GUESTS, (k) => joinGuest(code, k), 300);
	await fetch(`${base}/api/room/start`, { method: 'POST', headers: { cookie: clients[0]!.cookie, origin: base } });
	await step('line.add', GUESTS, async (k) => {
		const f = await add(clients[k]!, songs[k % SONGS]!);
		if (f.t !== 'ack') throw new Error(`line.add refused: ${JSON.stringify(f)}`);
	});
	await step('line.add (2nd turn each)', GUESTS, (k) => add(clients[k]!, songs[(k + GUESTS) % SONGS]!));
	const N = Math.min(10, GUESTS);
	// From turn 1: turn 0 may be on stage.
	await step('turn.prefs (key +1)', N, (k) => {
		const t = turns[1 + (k % (turns.length - 1))]!;
		return cmd(t.c, { op: 'turn.prefs', turnId: t.turnId, keyShift: 1, guideLevel: null });
	});
	await step('line.move-mine', N, (k) => {
		const c = clients[(k + 1) % GUESTS]!;
		const mine = turns.filter((t) => t.c === c);
		return cmd(c, { op: 'line.move-mine', turnId: mine[mine.length - 1]!.turnId, toMineIndex: 0 });
	});
	const send = (frame: Record<string, unknown>) => async (k: number) => clients[k]!.ws.send(JSON.stringify(frame));
	await step('hb (every phone, once)', GUESTS, send({ t: 'hb', t0: Date.now() }), 300);
	const get = (path: string) => (k: number) =>
		fetch(`${base}${path}`, { headers: { cookie: clients[k]!.cookie } }).then((r) => r.text());
	await step('GET /api/me', N, get('/api/me'));
	await step('GET /api/library', N, get('/api/library'));
	await step('GET /api/search?q=song', Math.min(5, N), get('/api/search?q=song'));
	await step('line.remove (own)', N, (k) => {
		const t = turns[turns.length - 1 - k]!;
		return cmd(t.c, { op: 'line.remove', turnId: t.turnId });
	});
	await step('resync (one phone)', Math.min(5, N), send({ t: 'resync' }), 300);
	await song(tv);
	// Idle: no phone sends anything, not even hb, so every wake counted here is core's own.
	await stats();
	const phone0 = phoneRx();
	await sleep(IDLE_MS);
	const idle = await stats();
	detail.idle = idle;
	const row = {
		step: `idle ${IDLE_MS / 1000}s`,
		sql: idle.queries,
		cpuMs: +idle.cpuMs.toFixed(1),
		framesOut: idle.sends.frames,
		kBOut: +(idle.sends.bytes / 1024).toFixed(1),
		phoneKB: +((phoneRx() - phone0) / 1024).toFixed(1)
	};
	rows.push(row);
	console.log(JSON.stringify(row));
} catch (e) {
	console.error(e);
	console.error(log.slice(-3000));
	process.exitCode = 1;
} finally {
	for (const c of clients) c.ws.close();
	core.kill('SIGTERM');
	writeFileSync(out, JSON.stringify({ guests: GUESTS, songs: SONGS, rows, songKinds, samples, detail }, null, 1));
	await sleep(500);
	rmSync(scratch, { recursive: true, force: true });
}
