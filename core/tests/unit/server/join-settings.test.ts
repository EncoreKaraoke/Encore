// #5430 (after #3906): public-origin.ts reads the saved join address only from the settings its caller hands it, never
// from the app singleton, and with no settings it gives the same URL, through the same fallbacks, as an empty setting.
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { APP_KEY } from '$lib/server/app-key';
import {
	declaredOrigins,
	joinOrigin,
	liveJoinOrigin,
	startupAddress,
	type JoinSettings,
	type Network
} from '$lib/server/public-origin';
import { saved } from './saved-join';

const g = globalThis as Record<PropertyKey, unknown>;
let before: unknown;
let env: string | undefined;
beforeEach(() => {
	before = g[APP_KEY];
	env = process.env.ENCORE_PUBLIC_ORIGIN;
	delete g[APP_KEY];
	delete process.env.ENCORE_PUBLIC_ORIGIN;
});
afterEach(() => {
	if (before === undefined) delete g[APP_KEY];
	else g[APP_KEY] = before;
	if (env === undefined) delete process.env.ENCORE_PUBLIC_ORIGIN;
	else process.env.ENCORE_PUBLIC_ORIGIN = env;
});

// The type requires settings; a partial harness app can still hand in none at runtime.
const MISSING = undefined as unknown as JoinSettings;
const unreadable = {
	getGlobal: () => {
		throw new Error('store closed');
	}
} as unknown as JoinSettings;
const net = {
	interfaces: { eth0: [{ address: '192.168.1.20', family: 'IPv4', internal: false }] },
	route: null
} as unknown as Network;
const at = (host: string) => {
	const url = new URL(`http://${host}/tv`);
	return [new Request(url, { headers: { host } }), url] as const;
};

/** Every reading of the join address, with these settings. */
function readings(settings: JoinSettings) {
	return {
		lan: joinOrigin(...at('192.168.1.20:3000'), settings),
		loopback: joinOrigin(...at('localhost:3000'), settings),
		live: liveJoinOrigin(settings, 'http://192.168.1.20:3000'),
		declared: declaredOrigins(settings),
		startup: startupAddress(settings, net)
	};
}

test('no settings, an empty setting and unreadable settings give the same URLs and the same fallbacks', () => {
	const none = readings(MISSING);
	expect(none.lan).toBe('http://192.168.1.20:3000');
	expect(none.live).toBe('http://192.168.1.20:3000');
	expect(none.declared).toEqual([]);
	expect(none.startup).toBe(`http://192.168.1.20:${process.env.PORT ?? 3000}`);
	expect(readings(saved(''))).toEqual(none);
	expect(readings(unreadable)).toEqual(none);
	// ENCORE_PUBLIC_ORIGIN is the next fallback, the same with or without settings.
	process.env.ENCORE_PUBLIC_ORIGIN = 'https://party.example';
	const declared = readings(MISSING);
	expect(declared).toEqual({
		lan: 'https://party.example',
		loopback: 'https://party.example',
		live: 'http://192.168.1.20:3000',
		declared: ['https://party.example'],
		startup: 'https://party.example'
	});
	expect(readings(saved(''))).toEqual(declared);
	expect(readings(unreadable)).toEqual(declared);
});

test('a saved join address wins everywhere it is read, ahead of ENCORE_PUBLIC_ORIGIN', () => {
	process.env.ENCORE_PUBLIC_ORIGIN = 'https://party.example';
	expect(readings(saved('http://karaoke.local:5173'))).toEqual({
		lan: 'http://karaoke.local:5173',
		loopback: 'http://karaoke.local:5173',
		live: 'http://karaoke.local:5173',
		declared: ['http://karaoke.local:5173', 'https://party.example'],
		startup: 'http://karaoke.local:5173'
	});
});

test('the app singleton is never read: a built app with a saved address changes nothing unless handed in', () => {
	const none = readings(MISSING);
	g[APP_KEY] = { settings: saved('http://karaoke.local:5173') };
	expect(readings(MISSING)).toEqual(none);
});

test('a malformed ENCORE_PUBLIC_ORIGIN is warned about once per value, not on every request', () => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		process.env.ENCORE_PUBLIC_ORIGIN = 'ftp://once.example';
		const read = () => declaredOrigins(saved(''));
		expect([read(), read(), read()]).toEqual([[], [], []]);
		expect(warn).toHaveBeenCalledTimes(1);
		process.env.ENCORE_PUBLIC_ORIGIN = 'ftp://twice.example';
		read();
		expect(warn).toHaveBeenCalledTimes(2);
	} finally {
		warn.mockRestore();
	}
});
// That public-origin.ts takes only types from app.ts is a lint rule (config/eslint-surfaces.mjs, surface-lint.test.ts).
