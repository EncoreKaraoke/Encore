// TV screens with no flow of their own (05 §4.6, #4469): T-05, T-06, T-07 and T-11, each reached on the TV the way
// the room meets it and asserted with `expectScreen`, so screen coverage counts its behaviour path. The fixture
// `state`s are the parity pairs' own (generate-pairs.ts STATE_ROUTES); T-07's is the TV page's own query.
import { test, expect, expectScreen, screenOf, type FlowRoom } from '../../world/flow-room';
import { t as tvEn } from '$lib/copy/en-tv';
import { t as tvScreens } from '$lib/copy/en-tv-screens';

const QUICK = { timeout: 5_000 };

const tvAt = async (room: FlowRoom, tv = '/tv') => (await room.open('theo', { guest: '/', host: '/search', tv })).tv;

test('T-05: the song on stage is still being made, then it is ready and the stage takes over', async ({ room }) => {
	const tv = await tvAt(room);
	await room.load('theo', 'T-05');
	await expectScreen(tv.page, 'T-05');
	const making = screenOf(tv.page, 'T-05');
	await expect(making).toContainText(tvScreens.tv.t05.hero, QUICK);
	await expect(making).toContainText(tvScreens.tv.t05.step.stems, QUICK);
	await expect(making).toContainText(tvScreens.tv.t05.pill.working, QUICK);
	// Made: the moment as it is, its song on stage.
	await room.load('theo');
	await expectScreen(tv.page, 'T-04');
	await expect(making).toBeHidden(QUICK);
});

test('T-06: a skip puts its band over the lobby, naming who skipped', async ({ room }) => {
	const tv = await tvAt(room);
	await room.load('theo', 'T-06/skipped');
	await expectScreen(tv.page, 'T-06');
	await expectScreen(tv.page, 'T-02');
	const band = screenOf(tv.page, 'T-06');
	await expect(band).toHaveAttribute('data-band', 'skipped');
	await expect(band).toContainText(`Sam${tvEn.tv.band.skipped('')[1]}`, QUICK);
	// The band has no role: TvApp's status line, mounted all along, says it (#4756).
	await expect(band).not.toHaveAttribute('role');
	await expect(tv.page.locator('[data-region="band-status"]')).toHaveText(tvEn.tv.band.skipped('Sam').join(''), QUICK);
});

test("T-06: a song that couldn't play puts its band up, naming whose it was", async ({ room }) => {
	const tv = await tvAt(room);
	await room.load('theo', 'T-06/failed');
	await expectScreen(tv.page, 'T-06');
	const band = screenOf(tv.page, 'T-06');
	await expect(band).toHaveAttribute('data-band', 'failed');
	await expect(band).toContainText(tvEn.tv.band.failed('Kai'), QUICK);
});

test('T-07: a TV whose sound is blocked asks for a press, and the press brings the stage back', async ({ room }) => {
	const tv = await tvAt(room, '/tv?state=T-07');
	await expectScreen(tv.page, 'T-07');
	const tap = screenOf(tv.page, 'T-07');
	await expect(tap).toContainText(tvEn.tv.t07.hero, QUICK);
	const button = tap.getByRole('button', { name: tvEn.tv.t07.button });
	await expect(button).toBeFocused(QUICK);
	await button.click();
	await expect(tap).toBeHidden(QUICK);
	await expectScreen(tv.page, 'T-04');
});

test('T-11: between songs, the night so far takes the TV with its recap', async ({ room }) => {
	const tv = await tvAt(room);
	await room.load('theo', 'T-11');
	await expectScreen(tv.page, 'T-11');
	await expect(screenOf(tv.page, 'T-11')).toContainText(tvScreens.tv.t11.title, QUICK);
});
