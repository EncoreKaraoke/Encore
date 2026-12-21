<!-- T-02 Lobby / between songs (TV-09 to TV-12, TV-16): who's here, who's next, a song idea and the night's facts,
  laid out at 960 x 540 in rem (section 3), every state read from the TvSnapshot by `lobby.ts`. Two columns over Who's
  here; each column fits by height once per change on frame.ts, a rotator's turn included (left drops "Nice one", right
  folds line rows into "+ n more" and drops Up for grabs songs from the bottom, then groups them in as many as showed).
  Nothing here takes focus (section 6).
  The ideas are the room's Up for grabs (`tvIdeasOf`); with none there is no Up for grabs heading at all
  (owner ruling: less text, so no "Ideas empty" row). The ideas and the ticker facts (#3855) take turns in one Rotator
  in the right column (DL-OWN-23); the "Then" card lists the turns after the hero (DL-BLD-168). -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv';
	import SignPlate from '../signs/SignPlate.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import TvQr from '../qr/TvQr.svelte';
	import JoinAt from '../qr/JoinAt.svelte';
	import TvCorner from '../qr/TvCorner.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import { tvViews } from '../views';
	import { afterReads, cutsToFit, foldRows, overflowOf, setHidden, shortening, showRows, watchFit } from '../fit';
	import LineCard from './LineCard.svelte';
	import HeldTag from './HeldTag.svelte';
	import IdeaCard from './IdeaCard.svelte';
	import Rotator from './Rotator.svelte';
	import Ticker from './Ticker.svelte';
	import WhosHere from './WhosHere.svelte';
	import { extraOn } from '../extras-guard.svelte';
	import {
		boxLineOf,
		groupsOf,
		ideaWhyOf,
		lineOrderingOf,
		lineTotal,
		lookOf,
		namesOf,
		niceOneOf,
		openDuetOf,
		phaseCardOf,
		rotationOf,
		signOf,
		thenTotal
	} from './lobby';
	import { onFrame } from '../frame';
	import { warmOnward } from './onward-warm';
	import { untrack } from 'svelte';

	let { tv }: { tv: TvSnapshot } = $props();
	const views = tvViews(() => tv);
	// #3067: a task after the first frame, the screens T-02 hands over to are warmed (`warmOnward`).
	$effect(() => {
		let stop = () => {};
		const off = onFrame(() => (stop = untrack(() => warmOnward(tv))), { once: true });
		return () => (off(), stop());
	});

	const look = $derived(lookOf(tv.room.phase, tv.room.lastCall));
	const next = $derived(tv.nextUp);
	const empty = $derived(!next && tv.line.turns.length === 0);
	const sign = $derived(signOf(look, next));
	const last = $derived(tv.scenePayload.scene === 'lobby' ? tv.scenePayload.last : undefined);
	const niceOne = $derived(niceOneOf(last, tv.people));
	const total = $derived(lineTotal(tv.line));
	const then = $derived(thenTotal(tv.line, next?.id));
	const lineIds = $derived(tv.line.turns.map((turn) => turn.id).join(' '));
	const card = $derived(phaseCardOf(look, total));
	const box = $derived(boxLineOf(tv.boxWarnings));
	const duet = $derived(openDuetOf(tv.line.turns));
	const duetBody = $derived(duet ? t.tv.t02.openDuet.body(namesOf(duet, tv.people), duet.song?.title ?? '') : null);
	const nextSlot = $derived(next ? (tv.people[next.singer.singerId]?.slot ?? 1) : 1);
	const notices = $derived(views.notices);
	// No Add idea at last call (section 3 "Phase looks"); Up for grabs shows them in threes, or in as many as the column
	// fits (`per`, the right column's fit): where a group of three shows one, the rotation would never reach the other
	// two (#4689).
	const ideas = $derived(look === 'last-call' ? [] : tv.ideas);
	const ideaIds = $derived(ideas.map((s) => s.id).join(' '));
	const UP_FOR_GRABS = 3;
	let per = $state(UP_FOR_GRABS);
	const groups = $derived(groupsOf(ideas, per));
	const turnsUp = $derived(rotationOf(empty ? groups : ideas.map((idea) => [idea]), tv.ticker));

	let left = $state<HTMLElement>();
	let right = $state<HTMLElement>();
	let leftFit: ReturnType<typeof watchFit> | undefined;
	let rightFit: ReturnType<typeof watchFit> | undefined;
	// What the left column shows: a change mid-night (the box line coming, a new turn up next) refits it, as its size,
	// a frame box, doesn't change with it (#4689).
	const leftKey = $derived([next?.id, next?.status, next?.song?.title, niceOne, card?.join(), box?.key].join('|'));
	// TVS-14: the left column drops "Nice one", then "Next up", then folds the song line to one line, then drops the
	// phase card, until it fits, so `overflow: hidden` never cuts a box (#2734); the right folds line rows from the bottom
	// into "+ n more", then drops the hint under the line, and Up for grabs drops songs from the bottom, at least one kept. Both read
	// the column's own overflow, so a card's title, padding and the idea under it count, once per change on frame.ts
	// (TVS-15). Each pass shows everything, reads the overflow and what each hide takes off it in one batch, then
	// writes the hides once, after every pass due that frame has read (#3798); only the fold, whose height isn't
	// known until it's laid out, reads again.
	$effect(() => {
		if (!left) return;
		const col = left;
		const w = (leftFit = watchFit(col, () => {
			// In `data-drop`'s order, not the column's (the T-02 spec's left column, `fitCol`).
			const drop = [...col.querySelectorAll<HTMLElement>('[data-drop]')].sort(
				(a, b) => Number(a.dataset.drop) - Number(b.dataset.drop)
			);
			const song = col.querySelector<HTMLElement>('[data-song-line]');
			const card = col.querySelector<HTMLElement>('[data-phase-card]');
			for (const el of drop) setHidden(el, false);
			song?.removeAttribute('data-folded');
			if (card) setHidden(card, false);
			const fit = cutsToFit(
				overflowOf(col),
				drop.map((el) => shortening(el))
			);
			afterReads(() => {
				drop.forEach((el, i) => setHidden(el, i < fit.k));
				let { over } = fit;
				if (song && over > 0.5) {
					song.setAttribute('data-folded', '');
					over = overflowOf(col);
				}
				if (card && over > 0.5) card.hidden = true;
			});
		}));
		return w.stop;
	});
	$effect(() => {
		void leftKey;
		leftFit?.refit();
	});
	$effect(() => {
		if (!right) return;
		const col = right;
		const n = then;
		// A new turn in the line at the same total (a failed turn back in its place, a move) brings a row the last
		// pass never folded, so the column refits on which turns it holds too (#4305).
		void lineIds;
		const open = !!duet;
		const w = (rightFit = watchFit(col, () => {
			// One row is always kept (TVS-14), except under a T-06 band, which takes 60 px, or over an open duet, which
			// always stays: the card may fold to "+ n more" alone rather than be cut (#2761, #4446).
			const keep = open || col.closest('.scene[data-band]') ? 0 : 1;
			// Up for grabs drops its songs from the bottom the same way, so the list is never cut.
			// Not the Rotator's leaving child, which is out of the flow and fading.
			const ideas = [...col.querySelectorAll<HTMLElement>('[data-up-for-grabs]:not([data-leaving] *) [data-idea]')];
			const rows = [...col.querySelectorAll<HTMLElement>('[data-line-row]')];
			const more = col.querySelector<HTMLElement>('[data-line-more]');
			// The card under the line (the Rotator's idea or fact, #3855): the line folds first (T-02 section 3), and
			// the card goes only when the kept row and it still don't fit; then the line unfolds into its room. An open
			// duet is no hint, so it always stays.
			const extra = col.querySelector<HTMLElement>('[data-right-extra]');
			const line = rows.length && more ? { rows, more, total: n, keep } : null;
			const lineCard = col.querySelector<HTMLElement>('[data-line-card]');
			if (lineCard) setHidden(lineCard, false);
			const duetSong = col.querySelector<HTMLElement>('[data-duet-song]');
			if (duetSong) delete duetSong.dataset.folded;
			const duetCard = col.querySelector<HTMLElement>('[data-open-duet]');
			if (duetCard) delete duetCard.dataset.tight;
			for (const el of ideas) setHidden(el, false);
			if (extra) setHidden(extra, false);
			if (line) showRows(rows, line.more, n, rows.length);
			const fromEnd = (els: HTMLElement[]) => els.map((el) => shortening(el, true));
			const dropped = cutsToFit(overflowOf(col), fromEnd(ideas).reverse(), Math.max(0, ideas.length - keep));
			const cuts = fromEnd(rows);
			const next = groupSize(col, ideas, dropped.k);
			afterReads(() => {
				ideas.forEach((el, i) => setHidden(el, i >= ideas.length - dropped.k));
				per = next;
				const k = line ? foldRows(col, { ...line, over: dropped.over, cuts }) : 0;
				// #4446: an open duet that still doesn't fit under the folded card takes the card's place.
				if (open && lineCard && k === 0 && overflowOf(col) > 0.5) setHidden(lineCard, true);
				// #5040: still short, the song title folds to 1 line; "Say yes on your phone." never does.
				if (duetSong && overflowOf(col) > 0.5) duetSong.dataset.folded = '';
				// #4887: under a band it may still not fit: it drops its head (icon and "Open: anyone?", which the sentence
				// already says), so the card is never cut.
				if (duetCard && overflowOf(col) > 0.5) duetCard.dataset.tight = '';
				// Only past the fold: one more read, never in a column that fits.
				if (!extra?.childElementCount || k > keep || overflowOf(col) <= 0.5) return;
				setHidden(extra, true);
				if (!line) return;
				showRows(rows, line.more, n, rows.length);
				foldRows(col, { ...line, over: overflowOf(col), cuts });
			});
		}));
		return w.stop;
	});
	// New ideas or facts, a new group size, or the empty room's Up for grabs coming or going change what the column holds.
	$effect(() => {
		void [ideaIds, tv.ticker.length, per, empty];
		rightFit?.refit();
	});
	/** The column's height when Up for grabs last took a smaller group. */
	let shrunkIn = 0;
	/** Up for grabs' next group size: what showed of this group once `dropped` go; back to three, to be fitted again,
	 *  only once the column is taller than when it last shrank (a T-06 band gone, a bigger window), so two sizes never take turns. */
	function groupSize(col: HTMLElement, shown: HTMLElement[], dropped: number): number {
		if (!shown.length) return per;
		if (dropped) {
			shrunkIn = col.clientHeight;
			return Math.max(1, shown.length - dropped);
		}
		return per < UP_FOR_GRABS && col.clientHeight > shrunkIn + 0.5 ? UP_FOR_GRABS : per;
	}
</script>

<div class="lobby" data-t02 data-look={look} data-empty={empty ? '' : undefined}>
	<div class="sign-slot" data-sign-slot>
		{#if sign}<SignPlate word={sign} lit />{/if}
	</div>

	{#if look !== 'warmup'}<TvCorner room={tv.room} />{/if}

	<div class="col left" bind:this={left} data-col="left">
		<!-- Always a hero (T-02 section 5, #3859): with nobody ready (the line all held or picking) the mic is free. -->
		{#if !next}
			<NeonWord text={t.tv.t02.micFree} size="lyric" glow="phase" halo="pill" hum />
			<!-- #4657: the warm-up card says to pick one, so the hero's line doesn't say it too; last call takes no new
			     songs, so it has no line either (DL-BLD-177). -->
			{#if look !== 'warmup' && look !== 'last-call'}<p class="name sub">{t.tv.t02.micFreeSub}</p>{/if}
		{:else}
			{#if niceOne}<p class="name dim" data-drop="2" data-nice-one>{niceOne}</p>{/if}
			<!-- R5-94: only with no lit UP NEXT sign (late, last call), which would say it too. Dropped after "Nice one"
			     when the column still can't fit. -->
			<!-- DL-BLD-86 (#3863): a T-06 band hides the lit plate, so the label shows under one too (`.under-band`). -->
			<p class="name dim" class:under-band={sign === 'up-next'} data-drop="3" data-next-up>{t.tv.t02.nextUp}</p>
			<p class="hero" data-hero><NeonWord text={namesOf(next, tv.people)} size="lyric" glow={nextSlot} /></p>
			<!-- The title alone, clamped at 2 lines (DL-BLD-175: T-03 names the artist seconds later). A held hero's On
			     hold tag follows it on its last line, whole (DL-BLD-173). -->
			<p class="name song" data-song-line>
				{#if next.status === 'picking'}
					<em>{t.tv.line.picking}</em>
				{:else if next.song}
					<bdi class="clamp" data-song-meta>{next.song.title}</bdi>
					{#if next.status === 'held'}<HeldTag />{/if}
				{/if}
			</p>
		{/if}
		{#if card}
			<div class="card ring" data-phase-card data-look={look}>
				{#if look === 'warmup'}<People class="big-icon" aria-hidden="true" />{:else}<Moon
						class="big-icon"
						aria-hidden="true"
					/>{/if}
				<p><strong>{card[0]}</strong>{card[1]}</p>
			</div>
		{/if}
		{#if box}
			<p class="box" data-box-line={box.key}>
				{#if box.key === 'maker'}<Clock class="icon" aria-hidden="true" />{:else}<Info
						class="icon"
						aria-hidden="true"
					/>{/if}{box.text}
			</p>
		{/if}
	</div>

	<div class="col right" bind:this={right} data-col="right">
		{#if look === 'warmup'}
			<div class="join-card" data-join-card>
				<TvQr svg={tv.room.qrSvg} code={tv.room.code} size="tv-mid" />
				<span class="join-text">
					<span class="name dim" style:--chars={tv.room.address?.length ?? 0}><JoinAt address={tv.room.address} /></span
					>
					<span class="lyric-dim" data-tv-code={tv.room.code}>{t.tv.code(tv.room.code)}</span>
				</span>
			</div>
		{/if}
		{#snippet turn(item: (typeof turnsUp)[number])}
			{#if 'fact' in item}
				<Ticker fact={item.fact} people={tv.people} />
			{:else if empty}
				<div class="group" data-up-for-grabs>
					{#each item.idea as song (song.id)}
						<IdeaCard song={song} why={ideaWhyOf(song, ideas)} sign={song.signColour} />
					{/each}
				</div>
			{:else}
				{@const idea = item.idea[0]!}
				<IdeaCard song={idea} why={ideaWhyOf(idea, ideas)} sign={idea.signColour} add />
			{/if}
		{/snippet}
		{#if empty}
			<!-- Nothing to offer is no heading at all, not a heading over nothing (less text). -->
			{#if ideas.length}<h2 class="heading">{t.tv.t02.upForGrabs}</h2>{/if}
			<Rotator items={turnsUp} slot="a" onturn={() => rightFit?.refit()} child={turn} />
		{:else}
			{#if look !== 'warmup' && then > 0}
				<LineCard
					turns={tv.line.turns}
					more={tv.line.more}
					title={t.tv.t03.then}
					noTitle
					maxRows={3}
					people={tv.people}
					skip={next?.id}
					titles={false}
					ordering={lineOrderingOf(tv)}
				/>
			{/if}
			{#if duet && duetBody}
				<!-- The open call is asked of the room, so it stays and the line folds under it. -->
				<div class="card ring duet" data-open-duet>
					<span class="duet-head">
						<Duet class="big-icon" aria-hidden="true" />
						<strong class="name">{t.tv.t02.openDuet.title}</strong>
					</span>
					<p><strong class="who" data-duet-who>{duetBody.who}</strong>{duetBody.ask}</p>
					{#if duetBody.song}<p class="song-title" data-duet-song data-song-meta>{duetBody.song}</p>{/if}
					<p data-duet-say>{duetBody.say}</p>
				</div>
			{:else}
				<div class="extra" data-right-extra>
					<Rotator items={turnsUp} slot="a" onturn={() => rightFit?.refit()} child={turn} />
				</div>
			{/if}
		{/if}
	</div>

	<div class="here-row">
		<WhosHere here={tv.here} people={tv.people} notices={notices} flicker={extraOn(tv.extras, 'glow-flicker')} />
	</div>
</div>

<style>
	/* Section 3 at 960 x 540: the scene box is the safe frame (48 / 27), so every length here is rem from its corner. */
	.lobby {
		position: absolute;
		inset: 0;
		display: grid;
		grid-template-columns: 1fr 1fr;
		/* minmax: the middle row never grows past what is left, so the columns fit inside it instead of pushing Who's
		   here out of the safe frame. */
		grid-template-rows: 1.875rem minmax(0, 1fr) auto;
		column-gap: var(--enc-space-xl);
		row-gap: var(--enc-space-lg);
	}
	.sign-slot {
		grid-column: 1;
		grid-row: 1;
	}
	.col {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}
	/* `safe`: centred while it fits; past that it overflows at the end only, where the fit pass can see it. */
	.left {
		grid-column: 1;
		grid-row: 2;
		justify-content: safe center;
	}
	/* T-06 §3: under a band the sign plate goes, and the left column takes its row. */
	:global(.scene[data-band]) .sign-slot {
		display: none;
	}
	:global(.scene[data-band]) .left {
		grid-row: 1 / 3;
	}
	/* With the plate lit it says "next" itself (R5-94); under a band it is gone, so the label is back. */
	.under-band {
		display: none;
	}
	:global(.scene[data-band]) .under-band {
		display: block;
	}
	/* Under the corner QR (y 120); warm-up has no corner, so it starts at the top. */
	.right {
		grid-column: 2;
		grid-row: 1 / 3;
		justify-content: flex-start;
		padding-top: 5.8125rem;
	}
	.lobby[data-look='warmup'] .right {
		padding-top: 2.875rem;
	}
	/* No box of its own: the column's gap and the fit pass see its card. */
	.extra {
		display: contents;
	}
	.here-row {
		grid-column: 1 / -1;
		grid-row: 3;
	}
	p {
		margin: 0;
	}
	.name {
		font-size: var(--enc-font-size-tv960-name);
	}
	.duet .name {
		display: block;
		text-wrap: balance;
	}
	.dim {
		color: var(--enc-color-text-secondary);
	}
	.sub {
		color: var(--enc-color-text-secondary);
	}
	/* Two lines, then "..." (section 3), on the text's own box. */
	.hero :global(> *),
	.song .clamp {
		display: -webkit-box;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	/* The fit pass's third step (#2734); `:global`, as only the fit pass sets the attribute. */
	.song:global([data-folded]) .clamp {
		-webkit-line-clamp: 1;
		line-clamp: 1;
	}
	/* DL-BLD-173: the text box shrink-wraps, so the tag sits after the title, and on the last line when it wraps. */
	.song:has(> :global([data-held])) {
		display: flex;
		align-items: last baseline;
		gap: var(--enc-space-xs);
	}
	.song > .clamp {
		min-width: 0;
	}
	.card {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-sm) var(--enc-space-lg);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		box-shadow: inset 0 0 0 var(--enc-border-tv-hairline) var(--enc-color-border-subtle);
		font-size: var(--enc-font-size-tv960-body);
	}
	.card strong {
		font-weight: var(--enc-font-weight-bold);
	}
	.card p {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.ring[data-look='warmup'] {
		box-shadow: inset 0 0 0 var(--enc-border-tv-tube) var(--enc-color-accent-cheer);
	}
	.ring[data-look='late'],
	.ring[data-look='last-call'],
	.duet {
		box-shadow: inset 0 0 0 var(--enc-border-tv-tube) var(--enc-color-accent-late);
	}
	/* The owner's words (#5006 ruling 3), never cut where it matters (#5040): only the song title clamps, at 2 lines;
	   the name's line and "Say yes on your phone." are whole. The icon sits on the title's row, so the words take the
	   card's width. The card grows inside its column and the line card folds its rows under it (the right column's
	   fit), which folds the song to 1 line if the column is still short. */
	.duet {
		display: block;
		min-width: 0;
		max-width: 100%;
	}
	.duet-head {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
	}
	.duet p {
		display: block;
		overflow-wrap: anywhere;
	}
	/* The name is one line, then "..." (#5040 review): " needs a partner for" wraps after it, so a wide name is never
	   the line that pushes "Say yes" out of the column. */
	.duet .who {
		display: inline-block;
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		vertical-align: bottom;
	}
	/* The title is the clamped box itself, no inline box inside it (#5142): a line clamped away lays out no box past
	   the card, so the quality check reads no overlap or cut that isn't drawn. */
	.duet .song-title {
		display: -webkit-box;
		font-weight: var(--enc-font-weight-bold);
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.duet .song-title:global([data-folded]) {
		-webkit-line-clamp: 1;
		line-clamp: 1;
	}
	/* The fit pass's last step under a band (#4887); `:global`, as only the fit pass sets the attribute. */
	.duet:global([data-tight]) .duet-head {
		display: none;
	}
	.card :global(.big-icon) {
		flex: none;
		width: 2.125rem;
		height: 2.125rem;
	}
	/* Wraps rather than cuts: either sentence is wider than the column. */
	.box {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		font-size: var(--enc-font-size-tv960-body);
		color: var(--enc-color-text-secondary);
	}
	.box :global(.icon) {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		color: var(--enc-color-status-info-fg);
	}
	.heading {
		margin: 0;
		font-size: var(--enc-font-size-tv960-heading);
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
	}
	.join-card {
		display: flex;
		align-items: center;
		gap: var(--enc-space-lg);
	}
	/* §3 warm-up: the plate is 120 here (02 C14: tv-mid is 120 to 160 by screen), capped by the frame's width. */
	.join-card :global([data-size='tv-mid']) {
		flex: none;
		inline-size: min(7.5rem, 12.5vw);
	}
	/* "Join at …" takes 2 lines (§3): the line wraps before the address, never inside it (DL-BLD-87). */
	.join-text {
		display: flex;
		flex: 1 1 0;
		flex-direction: column;
		min-inline-size: 0;
		container-type: inline-size;
	}
	/* #5346: a long address (192.168.100.200:65535) shrinks to its line; 0.6em is wider than any of its characters. */
	.join-text :global([data-join-address]) {
		font-size: min(1em, 100cqi / var(--chars) / 0.6);
	}
	.lyric-dim {
		font-size: var(--enc-font-size-tv960-lyric-dim);
	}
	/* `fitCol` hides what doesn't fit. */
	.col :global([hidden]) {
		display: none !important;
	}
</style>
