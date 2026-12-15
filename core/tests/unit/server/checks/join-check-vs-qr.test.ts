// #3893: D-13 "Phones can join" reads `startupAddress()` (saved address, env, else the first LAN IP), and the TV's QR
// encodes `liveJoinOrigin(fallbackJoinOrigin(request))`: with nothing saved, the Host the TV was opened at. A TV opened
// at a single-label name (`http://karaoke:3000/tv`) now gets the LAN address, as a loopback one does. Before, its QR
// named `http://karaoke:3000`, which `joinFact` itself calls unreachable, while the check said ready. The QR now
// asks `isUnreachableJoinOrigin` itself, so `[::]` is swapped too (#3971 review).
import { expect, test } from 'bun:test';
import { buildChecks, type CheckFacts } from '$lib/server/checks/build';
import { joinFact } from '$lib/server/checks/facts';
import { isUnreachableJoinOrigin } from '$lib/server/loopback';
import { fallbackJoinOrigin, liveJoinOrigin, startupAddress, type Network } from '$lib/server/public-origin';
import { saved } from '../saved-join';

const HOME: Network = {
	interfaces: { en0: [{ address: '192.168.1.20', family: 'IPv4', internal: false } as never] },
	route: { iface: 'en0' }
};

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
	space: { freeBytes: 1e12, songs: 100 },
	lastPlayed: null,
	adminName: null
});

function bare<T>(fn: () => T): T {
	const keep = { o: process.env.ENCORE_PUBLIC_ORIGIN, p: process.env.PORT };
	delete process.env.ENCORE_PUBLIC_ORIGIN;
	process.env.PORT = '3000';
	try {
		return fn();
	} finally {
		if (keep.o === undefined) delete process.env.ENCORE_PUBLIC_ORIGIN;
		else process.env.ENCORE_PUBLIC_ORIGIN = keep.o;
		if (keep.p === undefined) delete process.env.PORT;
		else process.env.PORT = keep.p;
	}
}

for (const host of ['karaoke:3000', '0.0.0.0:3000', '[::]:3000'])
	test(`"Phones can join" is not ready when the QR the TV shows names a host no phone can open (${host})`, () =>
		bare(() => {
			const tvUrl = new URL(`http://${host}/tv`);
			const request = new Request(tvUrl, { headers: { host } });
			// What the TV's socket keeps at upgrade and its snapshot's QR encodes (ws/room.ts `liveJoinOrigin`).
			const qr = liveJoinOrigin(saved(''), fallbackJoinOrigin(request, tvUrl, HOME));
			const qrUnreachable = isUnreachableJoinOrigin(qr);
			// The check's own reading of the same box (checks/facts.ts `gatherFacts`).
			const check = buildChecks(facts(joinFact(startupAddress(saved(''), HOME))), new Map()).find(
				(c) => c.id === 'join'
			)!;
			// The check and the QR must agree: an unreachable QR is never "Phones can join: ready".
			expect({ qr, check: check.state }).toEqual({ qr, check: qrUnreachable ? 'not-ready' : 'ready' });
		}));
