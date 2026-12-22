<!-- T-03 Singer intro (screens/tv/T-03): "Now singing: Jo", the room's big moment while the singer's phone shows You're
  up. One centred column: the singer's dot (two for a duet, none for a room song), the kicker, the sign, the song, the
  count to "Here we go", and the Then row, whose place a live room notice takes (TVS-17). The count steps on core's
  clock (`serverClock`, #2771's `tv:ping` offset) to the server's `introEndsAt`, by deadlines and never frames, so a
  socket stall doesn't freeze it. Nothing is focusable (TVS-33).
  With the box's `glow-flicker` extra on (D-48), the singer's dot ring (both for a duet, as one) flickers once as the
  screen arrives (`tv/glow-flicker.ts`).
  Behind it all, the singer's light on the wall: the glow atlas's spill cell for their slot, static (TV-54); a room
  song has none, so the phase's room glow shows. It also reads T-04's lyrics ahead (`readAhead`), which T-04 takes for
  the same turn and song. shortcut: `glow-flicker`'s spill flicker (T-03 §Extras, "the scene spill") isn't built yet. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import Avatar from '$lib/components/enc/avatar/Avatar.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import TvCorner from '../qr/TvCorner.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import SignPlate from '../signs/SignPlate.svelte';
	import HostChip from '../notices/HostChip.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import { besideHostChip } from '../notices/queue';
	import { tvViews } from '../views';
	import { afterReads, fitCol, fitCorner, fitRow, watchFit } from '../fit';
	import { tvClock } from '../rotation-clock';
	import { serverClock } from '../server-clock.svelte';
	import { extraOn } from '../extras-guard.svelte';
	import { glowFlicker } from '../glow-flicker';
	import { countText, introLeft, introView, nextStep } from './intro';
	import { onFrame } from '../frame';
	import { pageAudio, prepareStageAudio } from '../stage/page-audio';
	import type { TelemetryFrame } from '../telemetry';
	import { readAhead } from '../stage/lyrics-fetch';
	import { warmStage } from './t04-warm';
	import { untrack } from 'svelte';
	import TvSplash from '../splash/TvSplash.svelte';
	import { beatMsOf } from '$lib/beat';

	/** `quiet`: a copy, which never builds the graph (only the room's TV plays). `send`: the player's reports, on the
	 *  lead-in path. */
	let {
		tv,
		quiet = false,
		send = () => {}
	}: { tv: TvSnapshot; quiet?: boolean; send?: (f: TelemetryFrame) => void } = $props();
	const views = tvViews(() => tv);
	// §5 Lead-in (DL-OWN-22, 04 TV-78): the server started the song with the intro, so the music is the count. This
	// screen plays it on the page's player, on the clock T-04 takes over 2 s before the first sung line (`update` with
	// the same `now` moves nothing then).
	const leadIn = $derived(tv.now?.state === 'playing');
	$effect(() => {
		const n = tv.now;
		void (n && [n.turnId, n.state, n.positionAt, n.positionSec, n.audio.stemsUrl]);
		if (quiet || !leadIn || !n) return;
		const sink = { send: (f: TelemetryFrame) => send(f), onSlow: () => {}, onRun: () => {}, onSeek: () => {} };
		untrack(() => void pageAudio(sink).player.update({ ...n }));
	});
	// D-48 `glow-flicker`: the singer's dot ring flickers once as the screen arrives.
	const flicker = $derived(extraOn(tv.extras, 'glow-flicker'));
	// On the ring's own layer (`::before`), not the dot inside it (T-03 §Extras); a duet's two start together.
	const ringFlicker = $derived(glowFlicker(flicker, { pseudo: '::before' }));
	// #3077: the stage's audio graph is built during the intro, a task after its first frame, so T-04's arrival doesn't
	// build it. Nothing plays until T-04's `update`; with the intro off, T-04 builds it as before. #4067: a task after
	// that, the stage's templates are warmed (`warmStage`), on a copy too.
	$effect(() => {
		let t: ReturnType<typeof setTimeout> | undefined;
		let stop = () => {};
		const off = onFrame(
			() => {
				if (!quiet) t = setTimeout(prepareStageAudio);
				stop = untrack(() => warmStage(tv, views.nextUp));
			},
			{ once: true }
		);
		return () => (off(), clearTimeout(t), stop());
	});
	// T-04's lyrics read starts a task after the intro's first frame (`readAhead`), so the song's arrival doesn't make the
	// call and the doc is usually in by then. A turn change drops it at once; leaving drops it a task later unless T-04,
	// arriving in that task, took it (a skip to any other screen). Not on a copy.
	const aheadTurn = $derived(tv.now?.turnId ?? '');
	const aheadSong = $derived(tv.now?.songId ?? '');
	const aheadSrc = $derived(tv.now?.lyricsUrl ?? '');
	$effect(() => {
		const f = { turnId: aheadTurn, songId: aheadSong, src: aheadSrc };
		if (quiet || !f.turnId || !f.src) return;
		let t: ReturnType<typeof setTimeout> | undefined;
		let drop = () => {};
		const off = onFrame(() => (t = setTimeout(() => (drop = readAhead(f)))), { once: true });
		return () => {
			off();
			clearTimeout(t);
			setTimeout(drop);
		};
	});

	const view = $derived(introView(tv));
	const singer = $derived(views.person(tv.now?.singer.singerId));
	const partner = $derived(views.person(tv.now?.partner?.singerId));
	const host = $derived(views.host);
	// DL-BLD-89: the host chip is beside the notice, so the host's own notice of what it says is left out.
	const notices = $derived(besideHostChip(views.notices, host, tv.here.host?.locks ?? []));
	const glow = $derived(view.kind === 'room' ? 'phase' : (singer?.slot ?? 'phase'));
	const spill = $derived(view.kind === 'room' ? undefined : singer?.slot);

	// §7: the count from the server's end time on core's clock, stepped at each whole second by one deadline (the
	// TV's clock holds deadlines in its own time, so the step is taken back by the same offset).
	// Shown from T-07's press before the server's scene says so, it counts to the song's own `introUntil` (#5352).
	const endsAt = $derived(
		tv.scenePayload.scene === 'intro'
			? Date.parse(tv.scenePayload.introEndsAt)
			: tv.now?.introUntil
				? Date.parse(tv.now.introUntil)
				: 0
	);
	let now = $state(Date.now());
	// Read again whenever the offset moves (the first pong, a better sample).
	$effect.pre(() => {
		void serverClock.offsetMs;
		now = serverClock.now();
	});
	const left = $derived(introLeft(endsAt, now));
	$effect(() => {
		if (left <= 0) return;
		return tvClock.holdUntil(Date.now() + nextStep(endsAt, now) - now, () => (now = serverClock.now()));
	});

	// §3: the Then row shows the chips that fit, then "+ n more"; the host chip is last and never hidden.
	let row = $state<HTMLElement>();
	let more = $state<HTMLElement>();
	let rowFit: ReturnType<typeof watchFit> | undefined;
	$effect(() => {
		if (!row || !more) return;
		const [r, m] = [row, more];
		rowFit = watchFit(r, () =>
			fitRow(r, {
				items: [...r.querySelectorAll<HTMLElement>('[data-then-chip]')],
				more: m,
				total: view.then.length + view.thenMore
			})
		);
		return () => rowFit?.stop();
	});
	// The room song's people here, newest first, as many as fit, then "+ n more".
	let roomRow = $state<HTMLElement>();
	let roomMore = $state<HTMLElement>();
	let roomFit: ReturnType<typeof watchFit> | undefined;
	$effect(() => {
		if (!roomRow || !roomMore) return;
		const [r, m] = [roomRow, roomMore];
		roomFit = watchFit(r, () =>
			fitRow(r, { items: [...r.querySelectorAll<HTMLElement>('[data-room-chip]')], more: m, total: tv.here.count })
		);
		return () => roomFit?.stop();
	});

	// §3, short of room: the Then row folds first, then the dots, then the corner's label; the sign, kicker, song
	// and count never drop.
	/** The smallest the sign steps down to, of its own size, to clear the corner's plate. */
	const SIGN_MIN = 0.8;
	/** A sign line still under the corner once its label has folded (the plate stays). The column first moves its
	 *  content down past the plate (`padding-block-start`, twice the overlap, as it centres), where it still fits; else
	 *  the sign steps down 5% (`--sign-k`, to SIGN_MIN at most) and tries again. Each try runs the column's fit again
	 *  (`refit`), which drops its rows for the room the move takes and gives them back to a smaller sign. A long duet
	 *  can reach the plate.
	 *  shortcut: at SIGN_MIN with a line still under the plate, the sign stays at 80 % and the plate covers it (the fit
	 *  spec fails); a longer sign than the spec's cases needs the sign to wrap or the plate to move instead. */
	function clearCorner(scene: HTMLElement, c: HTMLElement, s: HTMLElement, refit: () => void): void {
		const corner = scene.querySelector('[data-corner-qr]');
		if (!corner) return;
		/** How far the sign's lines under the corner reach up into it, in px; 0 when none does. */
		const overlap = () => {
			const p = corner.getBoundingClientRect();
			const under = [...s.querySelectorAll('.line')]
				.map((l) => l.getBoundingClientRect())
				.filter((r) => r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top);
			return under.length ? Math.max(...under.map((r) => p.bottom - r.top)) : 0;
		};
		const fits = () => c.scrollHeight <= c.clientHeight + 0.5;
		for (let k = 100; k >= SIGN_MIN * 100; k -= 5) {
			if (k < 100) {
				c.style.removeProperty('padding-block-start');
				s.style.setProperty('--sign-k', String(k / 100));
				refit();
			}
			const d = overlap();
			if (!d) return;
			c.style.paddingBlockStart = `${Math.ceil(2 * d) + 2}px`;
			refit();
			if (!overlap() && fits()) return;
		}
		c.style.removeProperty('padding-block-start');
	}
	let col = $state<HTMLElement>();
	let dots = $state<HTMLElement>();
	let kicker = $state<HTMLElement>();
	let sign = $state<HTMLElement>();
	let songEl = $state<HTMLElement>();
	let count = $state<HTMLElement>();
	let thenEl = $state<HTMLElement>();
	let colFit: ReturnType<typeof watchFit> | undefined;
	$effect(() => {
		if (!col || !kicker || !sign) return;
		const [c, k, s] = [col, kicker, sign];
		const drop = [thenEl, dots].filter((e): e is HTMLElement => !!e);
		const keep = [k, s, songEl, leadIn ? undefined : count].filter((e): e is HTMLElement => !!e);
		// Then, where the sign's lines still run under the corner (a long duet), its "Join" folds and the room
		// code stays: guests without a camera join by it (#3721, as T-05's #4566).
		// The plate itself never folds, so a sign that still runs under the corner then steps down (`clearCorner`).
		const refit = () => fitCol(c, { items: keep, dropOrder: drop });
		colFit = watchFit(c, () => {
			s.style.removeProperty('--sign-k');
			c.style.removeProperty('padding-block-start');
			refit();
			// It reads the lines where the column's drops leave them, so after those writes.
			afterReads(() => {
				if (!c.parentElement) return;
				fitCorner(c.parentElement, s.querySelectorAll('.line'), { keepCode: true });
				clearCorner(c.parentElement, c, s, refit);
			});
		});
		return () => colFit?.stop();
	});
	$effect(() => {
		void [view.a, view.b, view.kind, view.then.map((x) => x.id).join(), view.thenMore, host?.id];
		void [view.room.map((x) => x.singerId).join(), tv.here.count];
		rowFit?.refit();
		roomFit?.refit();
		colFit?.refit();
	});
</script>

{#snippet dot(p: NonNullable<typeof singer>)}
	<span class="ring" class:away={view.calling} style:--c={slotColour(p.slot)} {@attach ringFlicker}
		><Avatar
			person={p}
			inherit
			class="dot"
			size={view.kind === 'duet' ? 'calc(var(--enc-space-4xl) * 0.85)' : 'min(calc(var(--enc-space-4xl) * 1.3), 19vh)'}
			text={view.kind === 'duet'
				? 'calc(var(--enc-font-size-tv960-sign) * 0.4167)'
				: 'calc(var(--enc-font-size-tv960-sign) * 0.625)'}
		/></span
	>
{/snippet}

<!-- ENC-NGTV-003: a singer's turn is the You're up splash (hero A). A room song, which has no singer to flood the
  screen with, keeps T-03's column, as does the night's last song, whose Last song plate the splash has no place for
  (tv.md section 4 names none). -->
{#if view.kind !== 'room' && !view.last && singer && view.song}
	<div class="flooded" data-tv-ng="splash">
		<TvSplash
			who={singer}
			partner={view.kind === 'duet' ? (partner ?? undefined) : undefined}
			song={view.song}
			left={leadIn ? 0 : left}
			beatMs={beatMsOf(tv.now?.beat?.bpm) ?? undefined}
		/>
	</div>
{:else}
	<div
		class="intro"
		data-kind={view.kind}
		data-spill={spill}
		style:--enc-tv-spill-pos={spill ? `var(--enc-tv-glow-spill-${spill}-pos)` : undefined}
		style:--enc-tv-spill-size={spill ? `var(--enc-tv-glow-spill-${spill}-size)` : undefined}
	>
		<TvCorner room={tv.room} />
		{#if view.last}<div class="last"><SignPlate word="last-song" lit /></div>{/if}
		<div class="col" bind:this={col}>
			{#if view.kind !== 'room' && singer}
				<div class="dots" data-region="dots" bind:this={dots}>
					{@render dot(singer)}
					{#if view.kind === 'duet' && partner}{@render dot(partner)}{/if}
				</div>
			{/if}
			<p class="kicker" bind:this={kicker}>{view.kicker}</p>
			<h1 class="sign" data-region="sign" bind:this={sign}>
				<!-- TVS-12: each name isolated as a <bdi> is (`name`); a room song's sign is our words, not a name. -->
				{#if view.b}
					<span class="line"><NeonWord text={t.tv.t03.whoFirst(view.a)} name size="sign" glow={glow} /></span>
					<span class="line"><NeonWord text={view.b} name size="sign" glow={glow} /></span>
				{:else}
					<span class="line"><NeonWord text={view.a} name={view.kind !== 'room'} size="sign" glow={glow} /></span>
				{/if}
			</h1>
			{#if view.song}
				<p class="song" dir="auto" data-song-meta bind:this={songEl}>
					{view.song.title}<span class="artist">{t.tv.t03.byArtist(view.song.artist)}</span>
				</p>
			{/if}
			{#if !leadIn}
				<p class="count" data-region="count" bind:this={count}><span class="pill">{countText(left)}</span></p>
			{/if}
			{#if view.kind === 'room'}
				<div class="chips" data-region="room-chips" bind:this={roomRow}>
					{#each view.room as ref (ref.singerId)}
						{@const p = views.person(ref.singerId)}
						{#if p}<span class="slot" data-room-chip><TvChip person={p} size="md" /></span>{/if}
					{/each}
					<span class="more" bind:this={roomMore} hidden></span>
				</div>
			{:else if !view.last}
				<!-- The Then row; with nobody after this turn, a notice or the host chip still has its row. -->
				<div class="then" bind:this={thenEl}>
					<RoomNotice notices={notices}>
						{#if view.then.length || host}
							<div class="row" data-region="then">
								{#if view.then.length}<span class="label">{t.tv.t03.then}</span>{/if}
								<!-- The chips that fit and "+ n more"; the label and the host chip beside it are never shrunk. -->
								<span class="fit" bind:this={row}>
									{#each view.then as turn (turn.id)}
										{@const p = views.person(turn.singer.singerId)}
										{#if p}
											<span class="slot" data-then-chip
												><TvChip
													person={p}
													partner={views.person(turn.partner?.singerId) ?? undefined}
													size="md"
												/></span
											>
										{/if}
									{/each}
									<span class="more" bind:this={more} hidden></span>
								</span>
								{#if host}
									<span class="host"><HostChip host={host} locks={tv.here.host?.locks ?? []} /></span>
								{/if}
							</div>
						{/if}
					</RoomNotice>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	/* The flood fills the whole screen, past the safe frame (tv.md §4 You're up); its type stays inside the frame. */
	.flooded {
		position: absolute;
		inset: calc(-1 * var(--enc-size-tv-safe-y)) calc(-1 * var(--enc-size-tv-safe-x));
	}
	/* The last-song plate's row (empty without it), then the column in what is left, so fitCol sees that height. */
	.intro {
		position: relative;
		isolation: isolate;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		block-size: 100%;
	}
	/* The spill in place of the room glow, over the whole screen past the safe frame: one stretched atlas cell on the
	   phase's colour, opaque and never animated (TV-17, TV-54, TV-71). */
	.intro[data-spill]::before {
		content: '';
		position: absolute;
		inset: calc(-1 * var(--enc-size-tv-safe-y)) calc(-1 * var(--enc-size-tv-safe-x));
		z-index: -1;
		background:
			url('/tv/glow/atlas.webp') no-repeat var(--enc-tv-spill-pos) / var(--enc-tv-spill-size),
			var(--enc-phase-bg);
		pointer-events: none;
	}
	/* §3: the last-song plate centred at the top of the safe frame, above the column. */
	.last {
		grid-row: 1;
		display: flex;
		justify-content: center;
	}
	/* §3: one centred column, 12.8 apart; nothing squeezes (fitCol folds the Then row, then the dots). */
	.col {
		grid-row: 2;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.8rem;
		block-size: 100%;
		min-block-size: 0;
		inline-size: 100%;
		min-inline-size: 0;
		text-align: center;
	}
	.col > :global(*) {
		flex-shrink: 0;
	}
	.dots {
		display: flex;
		gap: 1.4rem;
	}
	/* The ring: 3 in the singer colour, 8 of the room's colour inside it (two outlines aren't possible). The 3 is its
	   own layer, so `glow-flicker` flickers the ring and not the dot. */
	.ring {
		position: relative;
		display: block;
		padding: calc(0.5rem + 0.1875rem);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-bg);
	}
	.ring::before {
		content: '';
		position: absolute;
		inset: 0;
		border: 0.1875rem solid var(--c);
		border-radius: inherit;
		pointer-events: none;
	}
	/* §5 Calling (DL-BLD-315): the dot and its ring dim while the singer is called; static, so it returns at once. */
	.ring.away {
		opacity: var(--enc-opacity-away);
	}
	.kicker {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
	}
	/* §3: one line each; a duet breaks between its two lines only when one doesn't fit; "…" only past the frame. */
	/* The sign's own size and line height, so its line boxes are the words' and nothing taller. */
	.sign {
		margin: 0;
		max-inline-size: 100%;
		font-size: calc(var(--enc-font-size-tv960-sign) * var(--sign-k, 1));
		line-height: var(--enc-font-line-height-tight);
	}
	.line {
		display: inline-block;
		max-inline-size: 100%;
		vertical-align: top;
	}
	/* Stepped down to clear the corner's plate (`clearCorner`); 1 unless a long duet runs under it. */
	.sign .line :global([data-size='sign']) {
		font-size: calc(var(--enc-font-size-tv960-sign) * var(--sign-k, 1));
	}
	/* Each line its own box, one line-height tall, so the two never overlap; "…" past the frame. The clip reaches 0.2em
	   past the box (`overflow-clip-margin`, the box itself unchanged), so a descender ("Priya") isn't cut flat (#4888). */
	.line :global(.word) {
		display: inline-block;
		max-inline-size: 100%;
		white-space: nowrap;
		overflow: clip;
		overflow-clip-margin: 0.2em;
		text-overflow: ellipsis;
		vertical-align: top;
	}
	.song {
		margin: 0;
		max-inline-size: 100%;
		font-size: var(--enc-font-size-tv960-name);
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.artist {
		color: var(--enc-color-text-secondary);
	}
	.count {
		margin: 0;
	}
	/* §3: the count pill, the Ring in accent.primary and no lift shadow. */
	.pill {
		display: inline-block;
		padding: 0.5rem 1rem;
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-accent-primary);
		border: var(--enc-border-tv-tube) solid var(--enc-color-accent-primary);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-tv960-name);
		font-variant-numeric: tabular-nums;
		line-height: 1;
	}
	/* Padding, not margin, so fitCol's measure includes the row's 16 above it. */
	.then {
		align-self: stretch;
		padding-block-start: 1rem;
	}
	/* The frame's width, so fitRow sees what is there rather than what the chips would like. */
	.chips {
		align-self: stretch;
	}
	.row,
	.chips,
	.fit {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-md);
		min-inline-size: 0;
		white-space: nowrap;
	}
	/* The fitted strip takes what the label and the host chip leave. */
	.fit {
		flex: 0 1 auto;
		overflow: hidden;
	}
	.label,
	.host {
		flex: none;
	}
	/* fitCol and fitRow fold by `hidden`, which these boxes' own display would otherwise override. */
	.col > :global([hidden]),
	.fit > :global([hidden]),
	.chips > :global([hidden]) {
		display: none;
	}
	.label,
	.more {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	/* fitRow folds whole chips, so a slot never shrinks: a duet chip's grid has no min-content width (#4455), and a
	   shrunk slot ran it over the next chip. */
	.slot {
		display: inline-flex;
		flex: none;
	}
	.host {
		display: inline-flex;
	}
</style>
