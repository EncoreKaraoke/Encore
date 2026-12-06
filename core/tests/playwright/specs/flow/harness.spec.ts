// ENC-QA-001 (05 §4.3, QA-10): the behaviour suites' harness on a real build. Two phones and a TV open at
// `?at=arrive`, each holds that moment's room, and each shows its screen. Flows 01–15 build on world/flow-room.ts.
import type { TvSnapshot } from '$lib/contract/state';
import { test, expect, expectScreen } from '../../world/flow-room';

test('QA-10: two phones and a TV at ?at=arrive each hold the arrive room and show their screen', async ({ room }) => {
	// Not /turn for the host: with no turn of theirs in the real room, AR-31's guard sends it home (route-guard.ts).
	const { guest, host, tv } = await room.open('arrive', { guest: '/search', host: '/search', tv: '/tv?ui=next' });

	await expectScreen(guest.page, 'G-06');
	await expectScreen(host.page, 'G-06');
	// Theo is on stage, so the TV is on T-04.
	await expectScreen(tv.page, 'T-04');
	// party.js `arrive`: Theo on stage, eight people, nobody "me" yet (the join screens are seen before joining).
	for (const s of [guest, host]) {
		expect(s.room()?.now?.singer.singerId, s.page.url()).toBe('theo');
		expect(s.room()?.people, s.page.url()).toHaveLength(8);
	}
	expect(guest.room()?.me).toBeNull();
	// The TV holds the same room as its own TvSnapshot (#2587).
	const screen = tv.room() as unknown as TvSnapshot | null;
	expect(screen?.now?.singer.singerId).toBe('theo');
	expect(screen?.here.count).toBe(guest.room()!.people.filter((p) => p.here).length);
});
