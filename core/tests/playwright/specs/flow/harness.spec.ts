// ENC-QA-001 (05 §4.3, QA-10): the behaviour suites' harness on a real build. Two phones and a TV open at
// `?at=arrive`, each holds that moment's room, and each shows its screen. Flows 01–15 build on world/flow-room.ts.
import { test, expect, expectScreen } from '../../world/flow-room';

test('QA-10: two phones and a TV at ?at=arrive each hold the arrive room and show their screen', async ({ room }) => {
	const { guest, host, tv } = await room.open('arrive', { guest: '/search', host: '/turn', tv: '/tv' });

	await expectScreen(guest.page, 'G-06');
	await expectScreen(host.page, 'G-22');
	await expectScreen(tv.page, 'T-01');
	// party.js `arrive`: Theo on stage, eight people, nobody "me" yet (the join screens are seen before joining).
	for (const s of [guest, host, tv]) {
		expect(s.room()?.now?.singer.singerId, s.page.url()).toBe('theo');
		expect(s.room()?.people, s.page.url()).toHaveLength(8);
	}
	expect(guest.room()?.me).toBeNull();
});
