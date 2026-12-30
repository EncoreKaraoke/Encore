// ENC-NGYOU-001 AT-YOU-02 on a real room: Jo's song is on stage, held; Priya adds hers asking Sam to sing it with her;
// Sam's You tab shows the invite as a row over Tonight, and Accept (a real `duet.accept`) puts the duet in his slice.
import { test, expect } from '../../world/fixtures';
import { firstSnapshot } from '../../world/flow-room';
import { lineOp, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { holdStage } from '../../world/playback';
import { en } from '$lib/copy/en';

const PAGE = '[data-screen="G-29"]';
const tn = en.you.tonight;

test('AT-YOU-02: Accept on the invite row puts the duet in your Tonight slice', async ({ world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	const jo = await world.openPhone('Jo');
	await readySong(world, jo, 'bohemian');
	const title = await readySong(world, jo, 'caroline');
	const [onStage, duet] = [await world.awaitDemoTrack('bohemian'), await world.awaitDemoTrack('caroline')];
	await jo.goto('/you');
	// An add in an empty room goes straight on stage; held there, so Priya's waits in the line.
	await lineOp(jo, { op: 'line.add', turnId: crypto.randomUUID(), songId: onStage.id });
	await holdStage(jo);

	const sam = await world.openPhone('Sam');
	await sam.setViewportSize({ width: 390, height: 844 });
	const snap = firstSnapshot(sam);
	await sam.goto('/you');
	const { me } = await snap;
	// Nothing of Sam's in the line yet: Find a song, no slice.
	await expect(sam.locator(PAGE).getByRole('link', { name: en.line.findSong })).toBeVisible();

	const priya = await world.openPhone('Priya');
	await priya.goto('/you');
	const turnId = crypto.randomUUID();
	await lineOp(priya, {
		op: 'line.add',
		turnId,
		songId: duet.id,
		partner: { kind: 'invite', to: me!.singerId }
	});

	const row = sam.locator(`${PAGE} [data-region="you-invite"]`);
	await expect(row).toContainText(en.line.invite('Priya'), { timeout: 10_000 });
	await expect(row).toContainText(`${title} · Priya is 1st`);
	await row.getByRole('button', { name: en.host.invite.accept }).click();
	await expect(row).toHaveCount(0, { timeout: 10_000 });
	const block = sam.getByRole('link', { name: tn.block(title, 1) });
	await expect(block).toHaveAttribute('data-turn', turnId);
	await expect(sam.locator(`${PAGE} [data-region="slice"] .pl`)).toHaveCount(1);
	await worker.stop();
});
