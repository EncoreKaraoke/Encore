<!-- T-02 Lobby / between songs (TV-09 to TV-12, TV-16): who's here, who's next, a song idea and the night's facts,
  laid out at 960 x 540 in rem (section 3), every state read from the TvSnapshot by `lobby.ts`. Two columns over Who's
  here; each column fits by height once per change on frame.ts (left drops "Nice one", right folds line rows into
  "+ n more" and drops Up for grabs songs from the bottom). Nothing here takes focus (section 6).
  The ideas are the room's Up for grabs (`tvIdeasOf`); with none there is no Up for grabs section at all
  (owner ruling: less text, so no "Ideas empty" row).
  shortcut: the ticker (Rotator b) waits for its feed (the server sends none yet: D-17's recap). -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import SignPlate from '../signs/SignPlate.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import TvQr from '../qr/TvQr.svelte';
	import { joinShow } from '../on-screen';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import { noticeViews } from '../notices/queue';
	import { watchFit } from '../fit';
	import LineCard from './LineCard.svelte';
	import IdeaCard from './IdeaCard.svelte';
	import Rotator from './Rotator.svelte';
	import WhosHere from './WhosHere.svelte';
	import { extraOn } from '../extras-guard.svelte';
	import {
		boxLineOf,
		groupsOf,
		lineTitle,
		lineTotal,
		lookOf,
		namesOf,
		niceOneOf,
		openDuetOf,
		phaseCardOf,
		signOf
	} from './lobby';

	let { tv }: { tv: TvSnapshot } = $props();

	const overflows = (col: HTMLElement) => col.scrollHeight > col.clientHeight + 0.5;

	const SIGNS = ['pink', 'cyan', 'orange', 'lilac'] as const;
	const look = $derived(lookOf(tv.room.phase, tv.room.lastCall));
	// D-44's Join QR and Room code: the corner's code always rides with its QR, and stands alone with `qr: off`.
	const corner = $derived(joinShow(tv.room.settings.tvOnScreen, false));
	const next = $derived(tv.nextUp);
	const empty = $derived(!next && tv.line.turns.length === 0);
	const sign = $derived(signOf(look, next));
	const last = $derived(tv.scenePayload.scene === 'lobby' ? tv.scenePayload.last : undefined);
	const niceOne = $derived(niceOneOf(last, tv.people));
	const total = $derived(lineTotal(tv.line));
	const card = $derived(phaseCardOf(look, total));
	const box = $derived(boxLineOf(tv.boxWarnings));
	const duet = $derived(openDuetOf(tv.line.turns, look));
	const duetBody = $derived(
		duet ? t.tv.t02.openDuet.body(namesOf(duet, tv.people), duet.song?.title ?? '') : ['', '', '', '']
	);
	const nextSlot = $derived(next ? (tv.people[next.singer.singerId]?.slot ?? 1) : 1);
	const notices = $derived(noticeViews(tv.notices, tv.people));
	// No Add idea at last call (section 3 "Phase looks"); Up for grabs shows them in threes.
	const ideas = $derived(look === 'last-call' ? [] : tv.ideas);
	const groups = $derived(groupsOf(ideas, 3));

	let left = $state<HTMLElement>();
	let right = $state<HTMLElement>();
	// TVS-14: the left column drops "Nice one", then "Next up", then folds the song line to one line, then drops the
	// phase card, until it fits, so `overflow: hidden` never cuts a box (#2734); the right folds line rows from the
	// bottom into "+ n more", and Up for grabs drops songs from the bottom, at least one kept. Both read
	// the column's own overflow, so a card's title, padding and the idea under it count, once per change on frame.ts
	// (TVS-15).
	$effect(() => {
		if (!left) return;
		const col = left;
		const w = watchFit(col, () => {
			const drop = [...col.querySelectorAll<HTMLElement>('[data-drop]')];
			const song = col.querySelector<HTMLElement>('[data-song-line]');
			const card = col.querySelector<HTMLElement>('[data-phase-card]');
			for (const el of drop) el.hidden = false;
			song?.removeAttribute('data-folded');
			if (card) card.hidden = false;
			for (const el of drop) if (overflows(col)) el.hidden = true;
			if (song && overflows(col)) song.setAttribute('data-folded', '');
			if (card && overflows(col)) card.hidden = true;
		});
		return w.stop;
	});
	$effect(() => {
		if (!right) return;
		const col = right;
		const n = total;
		const w = watchFit(col, () => {
			// One row is always kept (TVS-14), except under a T-06 band, which takes 60 px: at 1.3 the card may fold to
			// its title and "+ n more" rather than be cut (#2761).
			const keep = col.closest('.scene[data-band]') ? 0 : 1;
			// Up for grabs drops its songs from the bottom the same way, so the list is never cut.
			const ideas = [...col.querySelectorAll<HTMLElement>('[data-up-for-grabs] [data-idea]')];
			for (const el of ideas) el.hidden = false;
			for (let k = ideas.length; k > keep && overflows(col);) ideas[--k]!.hidden = true;
			const rows = [...col.querySelectorAll<HTMLElement>('[data-line-row]')];
			const more = col.querySelector<HTMLElement>('[data-line-more]');
			if (!rows.length || !more) return;
			const show = (k: number) => {
				rows.forEach((r, i) => (r.hidden = i >= k));
				more.textContent = n > k ? t.tv.t02.more(n - k) : '';
				more.hidden = n <= k;
			};
			let k = rows.length;
			show(k);
			while (k > keep && overflows(col)) show(--k);
		});
		return w.stop;
	});
</script>

<div class="lobby" data-t02 data-look={look} data-empty={empty ? '' : undefined}>
	<div class="sign-slot" data-sign-slot>
		{#if sign}<SignPlate word={sign} lit />{/if}
	</div>

	{#if look !== 'warmup' && corner !== 'none'}
		<div class="corner" data-corner-qr>
			<!-- `data-tv-code` carries the code as it is; the text is spaced for reading ("PINE 42"). -->
			<span class="join"
				>{t.tv.join.label}<span class="code" data-tv-code={tv.room.code}>{t.tv.code(tv.room.code)}</span></span
			>
			{#if corner === 'qr'}<TvQr svg={tv.room.qrSvg} code={tv.room.code} size="tv-corner" />{/if}
		</div>
	{/if}

	<div class="col left" bind:this={left} data-col="left">
		{#if empty}
			<NeonWord text={t.tv.t02.micFree} size="lyric" glow="phase" halo="pill" hum />
			<p class="name sub">{t.tv.t02.micFreeSub}</p>
		{:else if next}
			{#if niceOne}<p class="name dim" data-drop data-nice-one>{niceOne}</p>{/if}
			<!-- R5-94: only with no lit UP NEXT sign (late, last call), which would say it too. Dropped after "Nice one"
			     when the column still can't fit (1.3). -->
			{#if sign !== 'up-next'}<p class="name dim" data-drop>{t.tv.t02.nextUp}</p>{/if}
			<p class="hero" data-hero><NeonWord text={namesOf(next, tv.people)} size="lyric" glow={nextSlot} /></p>
			<!-- One text box clamped at 2 lines: the artist is the title's `::after`, in the secondary colour, so a wrapped
			     line is one box and the clamp is that box's own (no line hidden past it reads as cut or overlapping). -->
			<p class="name song" data-song-line>
				{#if next.status === 'picking'}
					<em>{t.tv.line.picking}</em>
				{:else if next.song}
					<bdi class="clamp" data-artist={` - ${next.song.artist}`}>{next.song.title}</bdi>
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
					<span class="name dim">{t.tv.t02.joinAt(tv.room.address)}</span>
					<span class="lyric-dim" data-tv-code={tv.room.code}>{t.tv.code(tv.room.code)}</span>
				</span>
			</div>
		{/if}
		{#if empty}
			<!-- Nothing to offer is no section at all, not a heading over nothing (less text). -->
			{#if ideas.length}
				<h2 class="heading">{t.tv.t02.upForGrabs}</h2>
				<Rotator count={groups.length} slot="a">
					{#snippet child(g)}
						<div class="group" data-up-for-grabs>
							{#each groups[g] ?? [] as song, k (song.id)}
								<IdeaCard song={song} sign={SIGNS[k % SIGNS.length]!} />
							{/each}
						</div>
					{/snippet}
				</Rotator>
			{/if}
		{:else}
			{#if look !== 'warmup'}
				<LineCard
					turns={tv.line.turns}
					more={tv.line.more}
					title={lineTitle(look, total)}
					maxRows={3}
					people={tv.people}
				/>
			{/if}
			{#if duet}
				<div class="card ring duet" data-open-duet>
					<Duet class="big-icon" aria-hidden="true" />
					<span>
						<strong class="name">{t.tv.t02.openDuet.title}</strong>
						<p><strong>{duetBody[0]}</strong>{duetBody[1]}<strong>{duetBody[2]}</strong>{duetBody[3]}</p>
					</span>
				</div>
			{:else}
				<Rotator count={ideas.length} slot="a">
					{#snippet child(k)}
						<IdeaCard song={ideas[k]!} sign={SIGNS[k % SIGNS.length]!} add />
					{/snippet}
				</Rotator>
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
	.corner {
		position: absolute;
		top: 0;
		right: 0;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.join {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		color: var(--enc-color-text-secondary);
	}
	.code {
		font-size: var(--enc-font-size-tv960-name);
		color: var(--enc-color-text-primary);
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
	.song .clamp::after {
		content: attr(data-artist);
		color: var(--enc-color-text-secondary);
	}
	.card {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-sm) var(--enc-space-lg);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		box-shadow: inset 0 0 0 0.0625rem var(--enc-color-border-subtle);
		font-size: var(--enc-font-size-tv960-body);
	}
	.card strong {
		font-weight: 700;
	}
	.card p {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.ring[data-look='warmup'] {
		box-shadow: inset 0 0 0 0.125rem var(--enc-color-accent-cheer);
	}
	.ring[data-look='late'],
	.ring[data-look='last-call'],
	.duet {
		box-shadow: inset 0 0 0 0.125rem var(--enc-color-accent-late);
	}
	.duet p {
		-webkit-line-clamp: 3;
		line-clamp: 3;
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
	/* §3 warm-up: the plate is 120 here (02 C14: tv-mid is 120 to 160 by screen), a frame box that 1.3 doesn't grow. */
	.join-card :global([data-size='tv-mid']) {
		flex: none;
		inline-size: min(7.5rem, 12.5vw);
	}
	/* "Join at …" takes 2 lines (§3), wrapping anywhere in a long address, so at 1.3 it never runs out of the column. */
	.join-text {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}
	.lyric-dim {
		font-size: var(--enc-font-size-tv960-lyric-dim);
	}
	/* `fitCol` hides what doesn't fit. */
	.col :global([hidden]) {
		display: none !important;
	}
</style>
