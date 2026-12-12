// P16 — the singer's live controls, and their honest degradation. The controls are G-26's Key and guide sheet,
// opened from Singing on `/turn` (the old /queue card that carried them went with the old dock). Two arms: WITH a
// guide mix, a live guide; with NO isolated vocals, the guide stays on screen disabled, with its reason, dimmed on
// the control leaf rather than by an ancestor's opacity.
//
// Plus the gesture, the part no source scan can reach: a real tap on a Guide choice (Off / Low / Full) moves the
// guiding track, and a real tap on Key up moves the key.
//
// NOT TESTED HERE ANY MORE: the vocal range "in the key row's words". The /queue card printed it beside its key row;
// no phone screen prints `rangeLabel` now (src/lib/contract/process/song-profile.ts has no caller outside the
// contract), so the claim has no subject. The sheet's own layout, focus and motion are sound-sheet.spec's (G-26).
import { test, expect, type World } from '../../world/fixtures';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { serverPlayback, startStage } from './audio-probe-support';
import type { Page } from '@playwright/test';

/** The exact fragment of the sentence the deleted sheet derived for a song with no isolated vocals. Kept as a
 *  needle, not as a subject: it must appear on NEITHER arm now. */
const NOTE_FRAGMENT = 'no isolated vocals';
/** G-26's reason under a guide that cannot be used (`t.turn.sound.guideOff`). */
const GUIDE_OFF = 'This song has no guide voice.';
const SHEET = '[data-region="sound-sheet"]';

interface Media {
	id: string;
	title: string;
	source?: string;
	stemStatus?: string;
	instrumentalRef?: string | null;
	vocalsRef?: string | null;
	guideMixRef?: string | null;
}
interface SearchBody {
	ready: Media[];
	processing: Media[];
	results: Media[];
}

/**
 * The sheet's live-controls state, in ONE evaluate so every field describes the same paint — per-field round trips
 * can straddle a re-render and report a mix of two states.
 *
 * `guideDimmedByAncestor` is MEASURED rather than inferred from containment, which is the FRONTEND.md rule worth
 * measuring: dimming is a surface or ink change, never an opacity on a subtree holding text above the control.
 */
interface SheetReading {
	sheetOnScreen: boolean;
	guideCount: number;
	guidePainted: boolean;
	guideOnScreen: boolean;
	guideDisabled: boolean;
	guideChecked: string | null;
	guideDimmedByAncestor: string | null;
	guideReasonShown: boolean;
	keyCapCount: number;
	keyCapsLive: boolean;
	keyLabelText: string | null;
	pageTextHasFragment: boolean;
}

async function readSheet(page: Page): Promise<SheetReading> {
	return page.evaluate(
		({ SHEET, FRAGMENT, REASON }) => {
			const painted = (el: Element | null) => !!el && el.getClientRects().length > 0;
			const onScreen = (el: Element | null) => {
				if (!el) return false;
				const r = el.getBoundingClientRect();
				return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
			};
			const sheet = document.querySelector(SHEET);
			const segs = [...(sheet?.querySelectorAll('[role="radio"]') ?? [])] as HTMLButtonElement[];
			const guide = segs[0]?.parentElement ?? null;
			const keyCaps = [
				...(sheet?.querySelectorAll('[role="group"][aria-label="Key"] button') ?? [])
			] as HTMLButtonElement[];

			let dimAncestor: string | null = null;
			for (let el = guide; el && el !== document.body; el = el.parentElement) {
				const op = parseFloat(getComputedStyle(el).opacity || '1');
				if (op < 1) {
					dimAncestor = `${el.tagName.toLowerCase()}.${String(el.className || '')} @ opacity ${op}`;
					break;
				}
			}

			return {
				sheetOnScreen: onScreen(sheet),
				guideCount: segs.length,
				guidePainted: painted(guide),
				guideOnScreen: onScreen(guide),
				guideDisabled: segs.length > 0 && segs.every((b) => b.disabled),
				guideChecked: segs.find((b) => b.getAttribute('aria-checked') === 'true')?.textContent?.trim() ?? null,
				guideDimmedByAncestor: dimAncestor,
				guideReasonShown: (sheet?.textContent ?? '').includes(REASON),
				keyCapCount: keyCaps.length,
				keyCapsLive:
					keyCaps.length > 0 && keyCaps.every((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true'),
				keyLabelText: sheet?.querySelector('[role="group"][aria-label="Key"] b')?.textContent?.trim() ?? null,
				pageTextHasFragment: (document.body.textContent ?? '').toLowerCase().includes(FRAGMENT)
			};
		},
		{ SHEET, FRAGMENT: NOTE_FRAGMENT, REASON: GUIDE_OFF }
	);
}

type ArmKind = 'withGuideMix' | 'noVocals';
/** One query per arm, so the two arms are two different songs even when both run against one core. */
const ARM_QUERY: Record<ArmKind, string> = { withGuideMix: 'caroline', noVocals: 'bohemian' };

interface Arm {
	phone: Page;
	song: Media;
	worker: FakeWorker;
}

/**
 * One arm's whole fixture: a worker configured for it, one song processed through the real job path, and a
 * joined phone with that song on stage.
 *
 * Every fixture invariant THROWS rather than failing a claim: the arms are meaningless if the two songs are not
 * actually in different states, and a fixture that silently drifted into one state would read as a clean pass.
 * `hasGuidingTrack` is `isPlayable(m) && !!m.guideMixRef` — the MIX, not the vocals stem — so the two are
 * checked separately: a song with vocals and no mix looks healthy while the enabled arm has no subject.
 */
async function setupArm(world: World, kind: ArmKind): Promise<Arm> {
	const query = ARM_QUERY[kind];
	const worker = await startFakeWorker(world, kind === 'withGuideMix' ? { guideMix: true } : { noVocals: true });
	const phone = await world.openPhone('Probe');

	const search = async (): Promise<SearchBody> =>
		(await phone.request.get(`/api/search?q=${encodeURIComponent(query)}`).then((r) => r.json())) as SearchBody;
	const found = await search();
	const row = [...found.ready, ...found.processing, ...found.results].find((x) => x.source === 'local');
	if (!row) throw new Error(`no local library song matching "${query}" — the demo fixture did not index`);
	const res = await phone.request.post('/api/process', { data: { mediaId: row.id } });
	if (!res.ok()) throw new Error(`/api/process refused "${query}": ${res.status()} ${await res.text()}`);
	await expect
		.poll(async () => (await search()).ready.some((r) => r.id === row.id && !!r.instrumentalRef), {
			timeout: 60_000,
			message: `"${row.title}" never reached ready with an instrumental ref`
		})
		.toBe(true);

	const library = (await phone.request.get('/api/library').then((r) => r.json())) as { library: Media[] };
	const song = library.library.find((m) => m.id === row.id);
	if (!song) throw new Error(`"${row.title}" processed but is not in /api/library`);
	if (!song.vocalsRef && kind === 'withGuideMix') {
		throw new Error(`"${song.title}" processed with NO vocals ref; the with-stem arm has no subject`);
	}
	if (song.vocalsRef && kind === 'noVocals') {
		throw new Error(
			`noVocals did not withhold the vocals ref (got ${song.vocalsRef}); the degraded arm has no subject`
		);
	}
	if (!song.guideMixRef && kind === 'withGuideMix') {
		throw new Error(`"${song.title}" processed with NO guide mix ref; the ENABLED arm has no subject`);
	}
	if (song.guideMixRef && kind === 'noVocals') {
		throw new Error(`the degraded fixture got a guide mix (${song.guideMixRef}); its arm has no subject`);
	}

	// Queued through the real card Add, and the room's playback naming its turn is the acknowledgement that it is on
	// stage: a ready song added to an idle room is promoted to `playing` by reconcileOnReady.
	await queueReady(phone, query);
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).toBeTruthy();
	// No TV here, so the song holds at its start (#5513) and Singing waits for the singer's Start.
	await startStage(phone);

	return { phone, song, worker };
}

/**
 * Reach the controls: the singer's song has taken the phone to `/turn`, whose Singing screen opens the sheet from
 * Key and guide. Both waits are CONDITIONS, then the sheet's entrance settles so a reading is not of a control mid-fade.
 */
async function openControls(phone: Page): Promise<SheetReading> {
	if (new URL(phone.url()).pathname !== '/turn') await phone.goto('/turn');
	await phone
		.locator('[data-turn-screen="singing"]')
		.getByRole('button', { name: 'Key and guide' })
		.click({ timeout: 30_000 });
	const sheet = phone.locator(SHEET);
	await expect(sheet).toBeVisible();
	await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
	return readSheet(phone);
}

test.describe('a song WITH a guide mix', () => {
	/** Readings off ONE snapshot of the sheet, deliberately not split: they describe one paint. */
	test('the sheet carries a live guide and a live key', async ({ world }) => {
		const arm = await setupArm(world, 'withGuideMix');
		try {
			const m = await openControls(arm.phone);
			const detail = JSON.stringify(m);
			expect(m.sheetOnScreen, `the sheet did not open for a playing song\n${detail}`).toBe(true);
			expect(m.guideCount, `the guide is not Off / Low / Full\n${detail}`).toBe(3);
			expect(
				m.guidePainted && m.guideOnScreen && !m.guideDisabled && !m.guideReasonShown,
				`a song WITH a guide mix did not get a live guide\n${detail}`
			).toBe(true);
			// Still asserted, though the sentence it needles exists on neither arm now: if an explanation were ever
			// re-added it must not be to the arm whose control works.
			expect(!m.pageTextHasFragment, `a working control came with an explanation it does not need\n${detail}`).toBe(
				true
			);
			expect(
				m.keyCapCount === 2 && m.keyCapsLive && m.keyLabelText === '0',
				`the key stepper is not present and live for a playable song: ${detail}`
			).toBe(true);
		} finally {
			await arm.worker.stop();
		}
	});

	test('Key up moves the key: the room takes it and the stepper shows it', async ({ world }) => {
		const arm = await setupArm(world, 'withGuideMix');
		try {
			await openControls(arm.phone);
			// Real input on the BUTTON: p3-key-shift owns the pitch semantics, this arm claims only the wiring.
			await arm.phone.locator(SHEET).getByRole('button', { name: 'Key up' }).click();
			await expect
				.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift, {
					message: 'the room never took the key after Key up'
				})
				.toBe(1);
			await expect(arm.phone.locator(`${SHEET} [role="group"][aria-label="Key"] b`)).toHaveText('+1');
		} finally {
			await arm.worker.stop();
		}
	});

	/**
	 * A TAP ON A CHOICE MOVES THE GUIDING TRACK: the room's level becomes the choice's, and the choice is the checked
	 * one. It taps the choice that is NOT checked, so it cannot pass on a level that never moved.
	 */
	test('a tap on a Guide choice moves the guiding track', async ({ world }) => {
		const arm = await setupArm(world, 'withGuideMix');
		try {
			const before = (await openControls(arm.phone)).guideChecked;
			const target = before === 'Full' ? { name: 'Off', level: 0 } : { name: 'Full', level: 1 };
			const sheet = arm.phone.locator(SHEET);
			await sheet.getByRole('radio', { name: target.name }).click();
			await expect
				.poll(async () => (await serverPlayback(world.baseURL)).state.guideLevel ?? null, {
					message: `the room's guide never became ${target.name} after the tap (was ${before})`
				})
				.toBe(target.level);
			await expect(sheet.getByRole('radio', { name: target.name })).toHaveAttribute('aria-checked', 'true');
		} finally {
			await arm.worker.stop();
		}
	});
});

test.describe('a song with NO isolated vocals', () => {
	/**
	 * Readings off ONE snapshot, for the same reason as the enabled arm. The control's own degradation is the
	 * FRONTEND.md rule worth measuring: disabled, with its reason beside it, dimmed on the control LEAF by ink, never
	 * by an ancestor's opacity over text.
	 */
	test('the guide stays on screen disabled with its reason, dimmed on the leaf and not by an ancestor opacity', async ({
		world
	}) => {
		const arm = await setupArm(world, 'noVocals');
		try {
			const m = await openControls(arm.phone);
			const detail = JSON.stringify(m);
			expect(
				m.guidePainted && m.guideOnScreen && m.guideDisabled && m.guideReasonShown,
				`the guide did not stay on screen, disabled with its reason, for a song with no stem\n${detail}`
			).toBe(true);
			// MEASURED: no ancestor of the control dims it, and the text around it, with opacity.
			expect(
				m.guideDimmedByAncestor === null,
				`an ancestor dims the control with opacity (measured): firstDimmedAncestor=${JSON.stringify(
					m.guideDimmedByAncestor
				)}`
			).toBe(true);
		} finally {
			await arm.worker.stop();
		}
	});
});
