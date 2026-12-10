<!-- T-10 Featured crate (screens/tv/T-10): "Tonight's crate", for the server's 10 s between songs. The left column is
  the kicker (who picked it), the crate's name in neon with the screen's one hum, its ready songs (the server sends
  only ready ones not sung tonight, at most 3) and the footer, whose place a live room notice takes (TVS-17). The right
  column is the join QR. The column fits by height once per change on frame.ts: the footer goes first, then songs
  from the end, one always kept. Nothing here takes focus (section 6). -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv-screens';
	import TvQr from '../qr/TvQr.svelte';
	import JoinAt from '../qr/JoinAt.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import HostChip from '../notices/HostChip.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import IdeaCard from '../lobby/IdeaCard.svelte';
	import { tvViews } from '../views';
	import { watchFit } from '../fit';
	import { extraOn } from '../extras-guard.svelte';
	import { afterFirstPaint } from '../first-paint.svelte';

	let { tv }: { tv: TvSnapshot } = $props();
	const views = tvViews(() => tv);
	// D-48 `glow-flicker`: the crate name's halo flickers once as the screen arrives, over its hum.
	const flicker = $derived(extraOn(tv.extras, 'glow-flicker'));
	// #3067: the song rows mount a task after the first frame, in boxes held for them, so the arrival is two short tasks.
	const later = afterFirstPaint();

	const crate = $derived(tv.featuredCrate);
	const by = $derived(views.person(crate?.by?.singerId)?.firstName);
	const host = $derived(views.host);
	const notices = $derived(views.notices);

	const overflows = (col: HTMLElement) => col.scrollHeight > col.clientHeight + 0.5;
	/** The smallest the name steps down to, of its own size, to show whole in its 2 lines (as T-03's sign). */
	const SIGN_MIN = 0.8;
	/** The clamp hides a third line: the text runs a line past the box (half a line, so the glyphs' overhang never counts). */
	const clamped = (lines: HTMLElement) =>
		lines.scrollHeight > lines.clientHeight + parseFloat(getComputedStyle(lines).lineHeight) / 2;
	let left = $state<HTMLElement>();
	let refit: (() => void) | undefined;
	/** How many song rows the fit keeps, so a row that takes a folded held box's place mounts folded too. */
	let songsShown = $state(Infinity);
	$effect(() => {
		if (!left) return;
		const col = left;
		const fit = () => {
			const footer = col.querySelector<HTMLElement>('[data-footer]');
			const songs = [...col.querySelectorAll<HTMLElement>('[data-song-row], .hold')];
			if (footer) footer.hidden = false;
			for (const s of songs) s.hidden = false;
			// A 24-character name cut to "Songs for the whole…" at 1.3: the name steps down 5% at a time until its 2 lines
			// hold it. shortcut: at SIGN_MIN a name that still needs a third line keeps its "…".
			const name = col.querySelector<HTMLElement>('.name');
			const lines = name?.querySelector<HTMLElement>('.lines');
			name?.style.removeProperty('--sign-k');
			if (name && lines)
				for (let k = 95; k >= SIGN_MIN * 100 && clamped(lines); k -= 5)
					name.style.setProperty('--sign-k', String(k / 100));
			// A live notice in the footer's place outlasts the songs (TVS-17): songs fold first, the notice last.
			const notice = !!footer?.querySelector('[data-region="notice"]');
			if (footer && !notice && overflows(col)) footer.hidden = true;
			for (let k = songs.length - 1; k > 0 && overflows(col); k--) songs[k]!.hidden = true;
			if (footer && overflows(col)) footer.hidden = true;
			songsShown = songs.filter((s) => !s.hidden).length;
		};
		// #3084: the first fit runs in the mount's own task, so the frame's first layout is already folded. Fitted a frame
		// later (watchFit), or from a ResizeObserver's first report (measured: Chrome still counts that relayout), the
		// centred column paints overflowing and then re-centres as it folds (CLS 0). Later changes refit through watchFit.
		fit();
		const w = watchFit(col, fit);
		refit = w.refit;
		return w.stop;
	});
	// A crate edit, or a notice in the footer's place, changes the column's content but not its box: fit again.
	$effect(() => {
		void [crate?.name, crate?.songs.map((s) => s.id).join(), by, notices.length, later.done];
		refit?.();
	});
</script>

<div class="featured" data-featured={crate?.id}>
	<div class="l" bind:this={left}>
		<p class="kicker">{t.tv.t10.kicker(by)}</p>
		{#if crate}
			<!-- Two lines, then "…" (names are at most 24 characters, D-09). -->
			<h1 class="name">
				<bdi><NeonWord text={crate.name} size="sign" glow="orange" halo="plate" hum lines={2} flicker={flicker} /></bdi>
			</h1>
			<div class="songs">
				{#each crate.songs as song, k (song.id)}
					{#if later.done}
						<div data-song-row hidden={k >= songsShown}>
							<IdeaCard song={song} sign={song.signColour} variant="row" ready />
						</div>
					{:else}
						<!-- The row's own box (art and padding), empty, so nothing moves when it fills (CLS 0). -->
						<div class="hold" hidden={k >= songsShown}></div>
					{/if}
				{/each}
			</div>
		{/if}
		<div data-footer>
			<RoomNotice notices={notices}>
				<p class="footer">{t.tv.t10.footer}</p>
			</RoomNotice>
		</div>
	</div>
	<div class="r">
		<TvQr svg={tv.room.qrSvg} code={tv.room.code} size="tv-mid" />
		<p class="join"><JoinAt address={tv.room.address} /></p>
		<p class="code" data-tv-code={tv.room.code}>{t.tv.code(tv.room.code)}</p>
		<!-- In the column's flow, at its foot, so a code that 1.3 brings down meets it rather than runs under it (#4691). -->
		{#if host}
			<div class="host"><HostChip host={host} locks={tv.here.host?.locks ?? []} /></div>
		{/if}
	</div>
</div>

<style>
	/* T-10 §3 at 960 × 540: the left column 616 wide, the QR column 200, 48 apart, both centred in the safe frame. */
	.featured {
		display: grid;
		/* The QR column is a frame box (sized by the viewport), so font scale 1.3 grows the text, not the column; only
		   a word wider than it (the join address at 1.3) widens it, into the gap's side, never past the safe frame (#4691). */
		grid-template-columns: minmax(0, 1fr) minmax(calc(100vw * 200 / 960), min-content);
		grid-template-rows: minmax(0, 1fr);
		column-gap: var(--enc-space-3xl);
		align-items: center;
		block-size: 100%;
	}
	.l {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-base);
		min-inline-size: 0;
		max-block-size: 100%;
		overflow: hidden;
	}
	p {
		margin: 0;
	}
	.kicker,
	.join {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
	}
	/* #4567: one line, a long name cut with "…" rather than clipped by the column. Its overflow lets the flex column
	   shrink it to nothing, so it keeps its line and a tall column overflows for the fit (§3 "Height"). */
	.kicker {
		flex-shrink: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* Painted over its neighbours, so the hum's one layer has nothing above it to promote (TV-71). */
	.name {
		position: relative;
		z-index: 1;
		margin: 0;
		font: inherit;
	}
	.name :global([data-size='sign']) {
		font-size: calc(var(--enc-font-size-tv960-sign) * var(--sign-k, 1));
	}
	.songs {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-md);
	}
	/* IdeaCard's row box: the 2.5rem art square plus its padding (T-10 §3: 56 tall, 8 + 40 + 8). */
	.hold {
		block-size: calc(2.5rem + 2 * var(--enc-space-xs));
	}
	.footer {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
	}
	/* The full row's height: the QR, the address and the code centred in what the host chip at its foot leaves. */
	.r {
		display: flex;
		flex-direction: column;
		align-items: center;
		align-self: stretch;
		gap: var(--enc-space-base);
		text-align: center;
	}
	/* Global: the first child is TvQr's root, scoped to its own component, so a scoped rule never reached it. */
	.r > :global(:first-child) {
		margin-block-start: auto;
	}
	/* §3: the plate is 160 here (02 C14: tv-mid is 120 to 160 by screen), sized by the viewport like every frame box. */
	.r :global([data-size='tv-mid']) {
		inline-size: min(10rem, calc(100vh * 160 / 540));
	}
	.code {
		margin-block-end: auto;
		font-size: var(--enc-font-size-tv960-heading);
	}
	.host {
		align-self: flex-end;
	}
	/* The fit pass hides what doesn't fit. */
	.l :global([hidden]) {
		display: none !important;
	}
</style>
