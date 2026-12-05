import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: the WIRING of "Pick another, keep your spot" — the op itself is tested in
 * replace-media-keeps-the-spot.test.ts. Both breaks below look like a working app until the spot is lost or someone
 * else's song is swapped, and before this file only probe p21 caught them. Source scans, because the
 * component-mount harness is gone (bunfig.toml records why).
 */

// The old home's replace mode (the Sing that swapped the turn) went with G-05's switch; the new screens swap through
// G-21 (`songs/swap.svelte.ts`).
const queuePage = readFileSync(at('src/routes/(phone)/queue/+page.svelte'), 'utf8');

test('Pick another is offered on my own dead cards only', () => {
	expect(queuePage).toMatch(
		/pickAnotherHref=\{card !== 'processing' && e\.singerId === me\?\.id\s*\? pickAnotherHref\(resolve\('\/'\), e\.id\)\s*: undefined\}/
	);
});

const roomStore = readFileSync(at('src/lib/stores/room.ts'), 'utf8');
const layout = readFileSync(at('src/routes/(phone)/+layout.svelte'), 'utf8');

test("the dead song's notice carries an id, and /queue shows none of its own", () => {
	// The failure notice carries an id a swap can name...
	expect(roomStore).toMatch(/— try again\.`,\s*'error',\s*failureNoticeId\(mediaId\)\s*\);/);
	expect(layout).toContain('toast.error(message, { duration: 4000, id });');
	// ...and /queue, where the dead card says the same words over its own buttons, shows none and takes one down.
	expect(layout).toContain("if (page.url.pathname === '/queue') return;");
	expect(layout).toMatch(
		/if \(page\.url\.pathname !== '\/queue'\) return;\s*for \(const id of failureNotices\) toast\.dismiss\(id\);/
	);
});

const card = readFileSync(at('src/lib/components/ProcessingCard.svelte'), 'utf8');

test('Try again on a dead card answers at once, then follows the real status', () => {
	// The tap goes through `retry`, which swaps the line before the request, and holds the button while it shows.
	expect(card).toContain('onclick={retry}>Try again</Button');
	expect(card).toMatch(/function retry\(\) \{\s*retrying = true;/);
	expect(card).toContain('disabled={retrying}');
	expect(card).toMatch(/retrying\s*\?\s*RETRYING_LABEL/);
	// During the hold the card claims nothing measured: no bar, no sparkle — then it follows the server. A failed
	// card leaves its failed look for the hold too, or it reads "Couldn't make karaoke" under "Trying again…".
	expect(card).toContain('const failed = $derived(dead && !noMaker && !retrying);');
	expect(card).toContain('const stalled = $derived((dead && noMaker) || retrying);');
	expect(card).toContain("const inFlight = $derived(kind === 'processing' && !retrying);");
	expect(card).toContain('retryTimer = setTimeout(() => (retrying = false), RETRY_ACK_MS);');
	// …or sooner, on a verdict only: the decision is `retryHoldAfter` (retry-hold.test.ts), fed the status the tap was
	// made over.
	expect(card).toContain('heldOver = status;');
	expect(card).toContain('const next = retryHoldAfter(heldOver, status);');
	// The change of line pops in with the app's own keyframe at a motion token, never on mount.
	expect(card).toContain('{#key stageLabel}<div class="progress" class:stage-in={stageLabel !== bornStage}>');
});

test('a disabled LINK Button looks and acts disabled, as a disabled <button> does (Pick another in the hold)', () => {
	const button = readFileSync(at('src/lib/components/ui/button/button.svelte'), 'utf8');
	// `disabled:` matches a real <button> only; the link is disabled by `aria-disabled` and a dropped href.
	expect(button).toContain(
		'[&:is(a)[aria-disabled=true]]:pointer-events-none [&:is(a)[aria-disabled=true]]:opacity-50'
	);
	expect(button).toContain('aria-disabled={disabled}');
	// Never a bare `aria-disabled:`: the reorder grip is a <button> that sets it while staying live.
	expect(button).not.toMatch(/(^|\s)aria-disabled:opacity/);
});
