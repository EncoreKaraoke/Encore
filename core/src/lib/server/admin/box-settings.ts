// D-46: the box settings the admin reads and writes (A-14 network, A-15 sources, A-16 rules), each as its own shape,
// and the hand-written guards for their bodies (API-02). Storage is `storage.ts`. See docs/SERVER.md#box-settings.
import {
	MAX_PHONES_CEILING,
	MAX_PROCESSES_PER_SINGER_CEILING,
	SEPARATOR_ENGINES,
	normalizeJoinOrigin,
	qualityRank,
	type ModelInfo,
	type NetworkInfo,
	type Rules,
	type SourcesInfo
} from '../../contract';
import type { EncoreApp } from '../app';
import { requiredCapability } from '../jobs/dispatch';
import { classifyError } from '../jobs/metrics';
import { isPrivateSource } from '../discovery';
import { isUnreachableJoinOrigin } from '../loopback';
import { configuredOrigin, joinCandidates, startupAddress } from '../public-origin';
import { maxPhonesFromEnv } from '../singers/join';
import { perApp } from '../per-app';

/** Re-arch D (#5430): what the box settings read of the app. */
type BoxApp = Pick<EncoreApp, 'activeRoomId' | 'attempts' | 'now' | 'savedWorkers' | 'settings' | 'workerHub'>;

// ── Rules (A-16) ──

/** The upgrade model as the rules row names it: its label, whether a connected worker has it, its rank. */
function upgradeModelOf(app: BoxApp): ModelInfo {
	const { upgradeEngine, upgradeModel } = app.settings.getProfile().stems;
	const label = SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === upgradeModel)?.label ?? upgradeModel;
	const downloaded = app.workerHub
		.workers()
		.some((w) => w.catalogue?.stems.some((m) => m.id === upgradeModel && m.downloaded));
	return { id: upgradeModel, label, downloaded, rank: qualityRank(upgradeEngine, upgradeModel) };
}

/** NG-071 (5): the least a non-zero Processing at once may be, the room's numeric Songs in queue (the box runs one
 *  room); null while it has No limit. */
export function queueFloorOf(app: BoxApp): number | null {
	return app.settings.getRoom(app.activeRoomId).songsPerGuest;
}

export function rulesOf(app: BoxApp): Rules {
	const g = app.settings.getGlobal();
	const env = maxPhonesFromEnv();
	return {
		perSinger: g.maxProcessesPerSinger,
		floor: queueFloorOf(app),
		maxPhones: env ?? g.maxPhones,
		maxPhonesFromEnv: env !== null,
		upgrade: app.settings.getProfile().stems.autoUpgrade,
		upgradeModel: upgradeModelOf(app)
	};
}

export type RulesPatch = Partial<Pick<Rules, 'perSinger' | 'maxPhones' | 'upgrade'>>;

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** `PUT /rules`'s body, or null when it is not one: only these keys, each in its range. */
export function parseRulesPatch(body: unknown): RulesPatch | null {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
	const b = body as Record<string, unknown>;
	const keys = Object.keys(b);
	if (!keys.length || keys.some((k) => k !== 'perSinger' && k !== 'maxPhones' && k !== 'upgrade')) return null;
	if ('perSinger' in b && !(isInt(b.perSinger) && b.perSinger >= 0 && b.perSinger <= MAX_PROCESSES_PER_SINGER_CEILING))
		return null;
	if (
		'maxPhones' in b &&
		!(isInt(b.maxPhones) && (b.maxPhones === 0 || (b.maxPhones >= 4 && b.maxPhones <= MAX_PHONES_CEILING)))
	)
		return null;
	if ('upgrade' in b && typeof b.upgrade !== 'boolean') return null;
	return b as RulesPatch;
}

// ── Network (A-14) ──

/** The box's last check of its own join address, per app. */
const lastCheckOf = perApp('box-settings.lastCheck', (): { check?: NonNullable<NetworkInfo['lastCheck']> } => ({}));

/** A saved address that is neither the box's own, ENCORE_PUBLIC_ORIGIN nor a browser's LAN address (`here`) is one
 *  typed for an https proxy. */
const isProxy = (origin: string) =>
	Boolean(origin) && origin !== configuredOrigin() && !joinCandidates().includes(origin) && !isHere(origin);

const isHere = (origin: string) => {
	try {
		return hereOrigin(new URL(origin)) !== null;
	} catch {
		return false;
	}
};

/** Saves the join address; a proxy one is also kept as the proxy, so it stays a choice once another is picked. */
export function setJoinOrigin(app: BoxApp, joinOrigin: string): void {
	app.settings.setGlobal({ joinOrigin });
	if (isProxy(joinOrigin)) app.settings.setProxyOrigin(joinOrigin);
}

/** Forgets the kept proxy address; false while it is the join address, which a pick of another has to change first. */
export function forgetProxyOrigin(app: BoxApp): boolean {
	if (isProxy(app.settings.getGlobal().joinOrigin)) return false;
	app.settings.setProxyOrigin('');
	return true;
}

/**
 * #5280: the address the admin's own browser reached the box at, as a join address phones on the same Wi-Fi can
 * open: a private IPv4 (not loopback or link-local) or a `<name>.local`. Anything else, a public or single-label
 * host included, is null. The Host header is the caller's word, which is why this is only ever offered, never saved.
 */
export function hereOrigin(url: URL | undefined): string | null {
	// Plain http only: an https address at a LAN IP or .local can't carry a certificate a phone trusts.
	if (url?.protocol !== 'http:') return null;
	const host = url.hostname.toLowerCase();
	const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
	const lanIp = ip && isPrivateSource(host) && !host.startsWith('127.') && !host.startsWith('169.254.');
	const mdns = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.local$/.test(host);
	return (lanIp || mdns) && !isUnreachableJoinOrigin(url.origin) ? url.origin : null;
}

/** `requestUrl`: the admin's request, whose host is offered as a `here` option (`hereOrigin`). */
export function networkOf(app: BoxApp, requestUrl?: URL): NetworkInfo {
	const env = configuredOrigin();
	const stored = app.settings.getGlobal().joinOrigin;
	const lan = joinCandidates();
	const options: NetworkInfo['options'] = [];
	const add = (origin: string, kind: NetworkInfo['options'][number]['kind']) => {
		if (origin && !options.some((o) => o.origin === origin)) options.push({ origin, kind });
	};
	// The saved proxy address, else the last one (#4899): picking the Wi-Fi address doesn't lose it.
	const proxy = isProxy(stored) ? stored : app.settings.getProxyOrigin();
	if (isProxy(proxy)) add(proxy, 'proxy');
	if (env) add(env, 'env');
	for (const o of lan) add(o, 'lan');
	add(hereOrigin(requestUrl) ?? '', 'here');
	// A browser's address once saved stays a choice, whichever browser asks.
	if (isHere(stored)) add(stored, 'here');
	const joinOrigin = startupAddress(app.settings) ?? '';
	const { check } = lastCheckOf(app);
	return { joinOrigin, options, https: joinOrigin.startsWith('https:'), ...(check ? { lastCheck: check } : {}) };
}

/** `PUT /network`'s origin, normalized, or null when it is not one. `''` clears the saved address (the default). */
export function parseJoinOrigin(body: unknown): string | null {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
	const b = body as Record<string, unknown>;
	if (Object.keys(b).some((k) => k !== 'joinOrigin') || typeof b.joinOrigin !== 'string') return null;
	return normalizeJoinOrigin(b.joinOrigin);
}

const CHECK_TIMEOUT_MS = 5_000;

/** The box fetches its own join address (5 s, no redirects): can it reach what it puts on the QR? Kept for `lastCheck`. */
export async function checkNetwork(
	app: BoxApp,
	get: (url: string, init: RequestInit) => Promise<Response> = fetch
): Promise<{ ok: boolean; at: string; error?: string }> {
	const origin = networkOf(app).joinOrigin;
	let ok = false;
	let error: string | undefined;
	if (!origin) error = 'no join address';
	else
		try {
			const res = await get(`${origin}/health`, { redirect: 'manual', signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
			ok = res.ok;
			if (!ok) error = `answered ${res.status}`;
		} catch (err) {
			error = err instanceof Error && err.name === 'TimeoutError' ? 'no answer in 5 s' : 'could not connect';
		}
	const result = { ok, at: new Date(app.now()).toISOString(), ...(error ? { error } : {}) };
	lastCheckOf(app).check = { ...result, serverOk: ok };
	return result;
}

// ── Sources (A-15) ──

const ENV_KEYS = ['ENCORE_ANNOTATE', 'ENCORE_OFFLINE', 'ENCORE_LRCMUX_URL', 'ENCORE_LRCLIB_URL'] as const;
const REFUSAL_WINDOW_MS = 24 * 60 * 60 * 1000;

export function sourcesOf(app: BoxApp): SourcesInfo {
	const settings = app.settings.getJobSettings();
	const online = app.workerHub.workers();
	const nameOf = (id: string) => app.savedWorkers.get(id)?.name ?? id;
	const fetchCap = requiredCapability('fetch', settings);
	const fetchers = online.filter((w) => w.capabilities.includes(fetchCap));
	// The newest fetch YouTube refused (rate limited) in the last day.
	const refusals = app.attempts
		.finishedSince(app.now() - REFUSAL_WINDOW_MS)
		.filter((a) => a.jobType === 'fetch' && a.outcome === 'failed' && classifyError(a.error) === 'rate-limited');
	const lastRefusal = refusals.reduce((n, a) => Math.max(n, a.finishedAt ?? 0), 0);
	const warned = online.flatMap((w) =>
		(w.warnings ?? [])
			.filter((n) => /youtube|yt-dlp|ytdlp/i.test(`${n.code} ${n.text}`))
			.map((n) => ({ worker: nameOf(w.workerId), line: n.text }))
	)[0];
	const aligners = online.filter((w) => w.capabilities.includes(requiredCapability('align', settings)));
	const saved = app.savedWorkers.all();
	return {
		audio: [{ id: 'ytdlp', label: 'YouTube (yt-dlp)' }],
		checks: {
			youtube: {
				ok: fetchers.length > 0,
				by: fetchers.map((w) => nameOf(w.workerId)),
				...(lastRefusal ? { lastRefusalAt: new Date(lastRefusal).toISOString() } : {}),
				...(warned ? { warning: warned } : {})
			},
			// shortcut: synced lyrics come from LRCLIB through the aligner; a worker reports no provider list yet.
			lyrics: { ok: aligners.length > 0, providers: aligners.length ? ['LRCLIB'] : [] }
		},
		// shortcut: a worker reports none of these settings yet, so each reads null (unknown) until it does.
		env: ENV_KEYS.map((key) => ({ key, perWorker: Object.fromEntries(saved.map((w) => [w.id, null])) }))
	};
}
