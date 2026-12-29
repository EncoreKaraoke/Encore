// #6103: an outside track carries a song to add only once it is matched to one the box can make. The fixture build's
// list provider (`dev/fixture-list-provider.ts`) answers with no network: its first track is the seeded made song,
// its second one no box has. Offline, that one's lookup never answers, so it stays unmatched and never has a song.
import { test, expect } from '../../world/fixtures';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' }, madeSongs: 1 });

type Track = { title: string; state: string; song?: { id: string } };

test('a track the box has no song for is never addable; the one it has carries that song', async ({ world }) => {
	const phone = await world.openPhone('Maya');
	await world.becomeHost(phone);
	expect((await phone.request.put('/api/admin/lists', { data: { id: 'fixture', on: true } })).status()).toBe(200);

	const read = async (): Promise<Track[]> => {
		const res = await phone.request.get('/api/lists/fixture:mix:1');
		expect(res.status()).toBe(200);
		return (await res.json()).data.tracks;
	};
	await expect.poll(async () => (await read())[0]?.state, { timeout: 15_000 }).toBe('matched');
	// Read again after the lookup had its chance: the unmatched one still has nothing to add.
	for (let i = 0; i < 3; i++) {
		const [hit, other] = await read();
		expect(hit).toMatchObject({ title: 'Song 0', state: 'matched', song: { id: '01MADE00000000' } });
		expect(other!.state).not.toBe('matched');
		expect(other).not.toHaveProperty('song');
		await phone.waitForTimeout(500);
	}
});
