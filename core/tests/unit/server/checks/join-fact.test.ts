// D-13 "Phones can join" (#3306 review): an address no phone can open (loopback, a single-label name) reads not
// ready rather than ready over a QR nobody can use.
import { test, expect } from 'bun:test';
import { buildChecks, type CheckFacts } from '$lib/server/checks/build';
import { joinFact } from '$lib/server/checks/facts';
import { startupAddress } from '$lib/server/public-origin';
import { saved } from '../saved-join';

const facts = (joinAddress: string | null): CheckFacts => ({
	now: 0,
	tvName: 'TV',
	tvAudio: 'ok',
	sound: 'heard',
	joinAddress,
	joinHttps: false,
	workers: [],
	canMake: true,
	typicalMinutes: null,
	recheckAt: null,
	space: { freeBytes: 1e12, songs: 0 },
	lastPlayed: null,
	adminName: null
});
const join = (address: string | null) => buildChecks(facts(address), new Map()).find((c) => c.id === 'join')!;

test('a loopback ENCORE_PUBLIC_ORIGIN reads not ready; a home-network one stays ready', () => {
	const prior = process.env.ENCORE_PUBLIC_ORIGIN;
	try {
		process.env.ENCORE_PUBLIC_ORIGIN = 'http://localhost:3000';
		const loop = join(joinFact(startupAddress(saved(''), null)));
		expect(loop.state).toBe('not-ready');
		// Lean: the Not ready pill says it; the phone's details hold the ask.
		expect(loop.line).toBe('');
		process.env.ENCORE_PUBLIC_ORIGIN = 'http://192.168.1.20:3000';
		expect(join(joinFact(startupAddress(saved(''), null))).state).toBe('ready');
	} finally {
		if (prior === undefined) delete process.env.ENCORE_PUBLIC_ORIGIN;
		else process.env.ENCORE_PUBLIC_ORIGIN = prior;
	}
	for (const origin of ['http://127.0.0.1:3000', 'http://[::1]:3000', 'http://karaoke:3000'])
		expect(joinFact(origin), origin).toBeNull();
});
