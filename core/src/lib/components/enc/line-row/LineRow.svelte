<!-- C6 LineRow (02 C6, G-20, G-21, H-06, H-07): place · who · title, then ⋯ and the ≡ grip at the right edge. Only the
  grip drags (pointer or Space), a touch swipe left reveals Remove, and ⋯ opens RowMenu inline under the row. -->
<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import type { Capability, ListItemView, LockView, TurnView } from '$lib/party/types';
	import type { LineRowWords } from './words';
	import Alert from '../icons/Alert.svelte';
	import Grip from '../icons/Grip.svelte';
	import KeyDown from '../icons/KeyDown.svelte';
	import KeyUp from '../icons/KeyUp.svelte';
	import Minus from '../icons/Minus.svelte';
	import More from '../icons/More.svelte';
	import People from '../icons/People.svelte';
	import Play from '../icons/Play.svelte';
	import SingerBubble from '../singer/SingerBubble.svelte';
	import SongArt from '../song-card/SongArt.svelte';
	import Tag from '../tag/Tag.svelte';
	import { TAG_ICONS } from '../song-card/SongCard.svelte';
	import RowMenu, { type RowMenuItem } from './RowMenu.svelte';
	import { Reorder } from './useReorder.svelte';
	import { Swipe } from './useSwipe.svelte';
	import { rowName } from './who';
	import { REMOVE_PX } from '../gesture';
	import { focusGrip } from '$lib/queue-drag';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { motion } from '$lib/design/motion';

	interface Props {
		turn: TurnView | ListItemView;
		words: LineRowWords;
		context: 'everyone' | 'mine' | 'playlist' | 'crate';
		can: { reorder: Capability; remove: Capability; playNext: Capability; removePerson: Capability };
		/** Mine: "Next round · about 25 min". */
		laterLabel?: string;
		index: number;
		count: number;
		/** The highest place the grip may drop it: one below an On deck row that keeps its place (proposal 14). A row
		 *  already there has no Play next either (#5311). */
		min?: number;
		/** The list's other rows have grips: a row without one (On deck, picking) keeps the grip's space, so its ⋯ lines
		 *  up with theirs (app.js `.ctl`). */
		grips?: boolean;
		/** `via` says whether ⋯'s Move up/down or the grip moved it (G-13: only a grip drop toasts). */
		onmove: (id: string, toIndex: number, via: 'menu' | 'grip') => void;
		onremove: (id: string) => void;
		onplaynext?: (id: string) => void;
		/** Context-specific items: Mine's go between Move down and Remove (G-21 Swap, Let others go first), others' after
		 *  the row's own (H-07 Remove the person). */
		onmenu?: (turn: TurnView) => RowMenuItem[];
		/** C-ROW-08: your failed or held row's Pick another. */
		onswap?: (id: string) => void;
		/** C-ROW-08: your failed row's Try again, which makes the song again (D-11). */
		onretry?: (id: string) => void;
		/** S-10 §1: your held row's "Held" line opens Can't make songs right now (#5089). */
		onheld?: () => void;
		/** C-ROW-04: the locked line's host, for the note above your own row's actions. */
		lock?: LockView | null;
		/** C-ROW-04: the list's name in "Remove from {list}" (playlists and crates). */
		listName?: string;
		/** Playlists and crates (C-ROW-10): art and words are one button, the song's sheet. */
		onopen?: (id: string) => void;
		/** ENC-NGNOW-005: your own row's title pushes Your song. */
		songLink?: { href: string; label: string };
		/** The song's own ⋯ items, before Move and Remove (G-13's Add to your songs). */
		lead?: RowMenuItem[];
		/** C-ROW-10: the song left the library; struck through, and ⋯ has only Remove. */
		gone?: boolean;
		/** Your own singer id: your name in the row reads You (R2-12). */
		me?: string;
		/** The list's one polite live region (G-20 §6): the grip's words go there, and the row has none of its own. */
		onsay?: (s: string) => void;
		/** Everyone (#5675): the round marker the row would sit under at a place, for the grip's words. */
		roundOf?: (at: number) => number | null;
		/** The wide Line (ENC-NGW-005, r6 `.line .row`): no card or hairline, the names as words, ⠿ before ⋯. */
		flat?: boolean;
		/** Host mode on the wide Line (AT-W-17): the grip shows without a hover. */
		gripShown?: boolean;
		/** The phone's Now (ENC-NGNOW-003): flat rows to the page's edges, yours filled, tagged You, with a › to Your song. */
		now?: boolean;
		/** Now, your own row in Everyone: how far off it is ("in 2 songs"), in place of your name. */
		away?: string;
	}
	let {
		turn,
		words: w,
		context,
		can,
		laterLabel,
		index,
		count,
		min = 0,
		roundOf,
		grips = false,
		onmove,
		onremove,
		onplaynext,
		onmenu,
		onswap,
		onretry,
		onheld,
		lock = null,
		listName,
		onopen,
		songLink,
		lead = [],
		gone = false,
		me,
		onsay,
		flat = false,
		gripShown = false,
		now = false,
		away
	}: Props = $props();

	const PEEK_KEY = 'enc-line-peek';
	const PEEK_DELAY_MS = 400;
	const songOnly = $derived(context === 'playlist' || context === 'crate');
	const tv = $derived('singer' in turn ? turn : null);
	const mine = $derived(tv?.mine ?? songOnly);
	// G-20 §5 (#5328): your own `picking` turn is the one whose song failed on stage, so it is the Failed row too.
	const failed = $derived(tv?.status === 'failed' || (tv?.status === 'picking' && mine));
	// D-12: nothing can make songs now; your own held row gets Pick another (ready songs still play).
	const held = $derived(tv?.status === 'held');
	// H-06 §5: someone else's turn that is picking another song yields its place: no grip and no Play next (D-11).
	const picking = $derived(tv?.status === 'picking' && !mine);
	const heldLink = $derived(held && mine && !!onheld);
	const link = $derived(songLink && !heldLink && !failed ? songLink : undefined);
	const names = $derived(tv ? [tv.singer, tv.partner].filter((p) => p !== null).map((p) => p.firstName) : []);
	const label = $derived(songOnly ? turn.song.title : w.rowLabel(turn.song.title, names.join(' + ')));
	const yes = (c: Capability) => c === 'yes';

	// R3-07: a row with nothing left to do has no ⋯; on others' rows the extras are the person actions, on your own
	// Everyone row the song's own (Everyone sings).
	const extrasOn = $derived(
		tv !== null &&
			onmenu !== undefined &&
			(context === 'mine' || yes(can.removePerson) || (context === 'everyone' && tv.mine))
	);
	const items = $derived.by((): RowMenuItem[] => {
		const id = turn.id;
		const out: RowMenuItem[] = [];
		const move = (d: -1 | 1): RowMenuItem => ({
			label: d < 0 ? w.menuMoveUp : w.menuMoveDown,
			icon: d < 0 ? KeyUp : KeyDown,
			disabled: d < 0 ? index === 0 : index === count - 1,
			onselect: () => {
				backToGrip = true;
				onmove(id, index + d, 'menu');
			}
		});
		// A failed row's actions are its own two buttons; ⋯ keeps only Remove.
		if (failed) {
			if (yes(can.remove)) out.push({ label: w.menuRemove, icon: Minus, danger: true, onselect: () => onremove(id) });
			return out;
		}
		if (!gone) out.push(...lead);
		if (context === 'everyone') {
			// A failed or picking turn yields its place, so it has no Play next (D-11), as in the row sheet.
			if (yes(can.playNext) && onplaynext && !picking && !failed)
				out.push({ label: w.menuPlayNext, icon: Play, disabled: index <= min, onselect: () => onplaynext(id) });
			if (yes(can.remove))
				out.push({ label: w.menuRemoveFromLine, icon: Minus, danger: true, onselect: () => onremove(id) });
			if (extrasOn && tv && onmenu) out.push(...onmenu(tv));
		} else {
			// G-21: offline, your own Move up and down stay in the menu, disabled; the card or the line says why.
			if (yes(can.reorder) && !gone) out.push(move(-1), move(1));
			else if (context === 'mine' && can.reorder === 'offline')
				out.push({ ...move(-1), disabled: true }, { ...move(1), disabled: true });
			if (extrasOn && tv && onmenu) out.push(...onmenu(tv));
			if (yes(can.remove))
				out.push({
					label: songOnly && listName ? w.menuRemoveFromList(listName) : w.menuRemove,
					icon: Minus,
					danger: true,
					apart: songOnly && out.length > 0,
					onselect: () => onremove(id)
				});
		}
		return out;
	});
	const hasMenu = $derived(items.length > 0);
	// Try again answers at once (UI-TENETS "Deliberate waits"): the button reads "Trying again…", disabled, for a
	// flat 1.5 s. The row moves on the server's deltas, and a song that fails again at once comes back still failed,
	// with nothing between, so without the hold the tap would show nothing.
	// shortcut: a fixed hold, not a server ack; upgrade if /api/process ever returns its verdict to the caller.
	const RETRY_ACK_MS = 1500;
	let retrying = $state(false);
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	function retry() {
		if (retrying || !onretry) return;
		retrying = true;
		retryTimer = setTimeout(() => (retrying = false), RETRY_ACK_MS);
		onretry(turn.id);
	}
	$effect(() => () => clearTimeout(retryTimer));
	const fixOn = $derived(mine && ((failed && (!!onretry || !!onswap)) || (held && !!onswap)));
	const gripOn = $derived(!failed && !picking && yes(can.reorder));
	const gripSlot = $derived(grips && !gripOn && !failed);
	const swipeOn = $derived(!failed && yes(can.remove));
	const lockNote = $derived(mine && can.reorder === 'locked' && lock ? w.menuLockedOwn(lock.by.firstName) : undefined);

	let menuOpen = $state(false);
	let moreBtn = $state<HTMLButtonElement>();
	// G-21 §11 (#5139): a row that goes with its menu open (the turn went on stage) leaves focus on the line's heading,
	// not the page.
	onMount(() => () => {
		if (!menuOpen) return;
		void tick().then(() => {
			const a = document.activeElement;
			if (!a || a === document.body) document.getElementById('ds-line')?.focus();
		});
	});
	// ⋯'s Move up and Move down hand focus to the row's grip, where the row now is (G-13 §6), not back to ⋯. Found again
	// by `data-grip` after the redraw, since a captured element may be detached by the move (as queue-drag's focusGrip).
	let backToGrip = false;
	const reorder = new Reorder(
		() => ({ index, count, title: turn.song.title, min, roundOf, sr: w.sr }),
		(to) => {
			// G-20-AT-07: a drop from the keyboard keeps focus on the grip; the keyed list's move of the row takes it off.
			const kept = (document.activeElement as HTMLElement | null)?.dataset?.grip === turn.id;
			onmove(turn.id, to, 'grip');
			if (kept) void tick().then(() => focusGrip(turn.id));
		},
		() => onsay
	);
	// H-06 §7 (#5310): the right to move the row went mid-gesture (a lock landed): it goes back and nothing is sent.
	// `pre`, so it runs before the grip unmounts and its blur would drop the row where it was.
	$effect.pre(() => {
		if (!gripOn) untrack(() => reorder.cancel());
	});
	const tag = $derived(songOnly ? turn.song.tags[0] : undefined);
	const swipe = new Swipe(() => onremove(turn.id));

	// G-20 §5 (R3-09): the first-open peek, once per device on a touch screen, 400 ms after the row shows; never with
	// reduced motion (the peek is motion, nothing else).
	onMount(() => {
		if (!mine || !swipeOn || motion.reduced || !matchMedia('(pointer: coarse)').matches) return;
		try {
			if (localStorage.getItem(PEEK_KEY)) return;
		} catch {
			return;
		}
		// Marked as seen only when it runs, so a row gone before the delay (the drawer shut at once) leaves it for next
		// time; read again here, so of several rows of yours only the first peeks.
		const id = setTimeout(() => {
			try {
				if (localStorage.getItem(PEEK_KEY)) return;
				localStorage.setItem(PEEK_KEY, '1');
			} catch {
				return;
			}
			swipe.peek();
		}, PEEK_DELAY_MS);
		return () => clearTimeout(id);
	});
</script>

<div class="wrap">
	<div
		class="row"
		class:flat={flat}
		class:shown={gripShown}
		role="group"
		class:mine={mine && !songOnly && context !== 'mine'}
		class:now={now}
		class:yours={now && mine && !songOnly}
		class:plr={context === 'playlist'}
		class:crate={context === 'crate'}
		data-mine={mine && !songOnly ? '' : undefined}
		class:drag={reorder.lifted}
		class:err={failed}
		class:fixing={fixOn}
		class:swiping={swipe.swiping}
		class:far={swipe.pulled > REMOVE_PX}
		data-line-row={turn.id}
		style:transform={reorder.dy || reorder.dx
			? `translate(${reorder.dx}px, ${reorder.dy}px)`
			: swipe.pulled
				? `translateX(${-swipe.pulled}px)`
				: undefined}
		onpointerdown={swipeOn ? swipe.down : undefined}
		onpointermove={swipeOn ? swipe.move : undefined}
		onpointerup={swipeOn ? swipe.up : undefined}
		onpointercancel={swipeOn ? swipe.up : undefined}
	>
		{#snippet song()}
			<SongArt song={turn.song} size="row" lit={!gone} />
			<span class="tx" class:gone={gone}>
				<b data-song-meta>{turn.song.title}</b>
				<span class="line2" data-song-meta={gone ? undefined : ''}>{gone ? w.gone : turn.song.artist}</span>
				{#if tag}<span class="tag"
						><Tag
							label={tag.label}
							variant={tag.variant}
							icon={context === 'playlist' && tag.icon ? TAG_ICONS[tag.icon] : undefined}
						/></span
					>{/if}
			</span>
		{/snippet}
		{#if songOnly && onopen}
			<button
				type="button"
				class="open"
				data-open
				aria-label={[w.songLabel(turn.song.title, gone ? w.gone : turn.song.artist), tag?.label]
					.filter(Boolean)
					.join(', ')}
				onclick={() => onopen(turn.id)}>{@render song()}</button
			>
		{:else if songOnly}
			<span class="open">{@render song()}</span>
		{:else if failed}
			<span class="pl"><Alert role="img" aria-label={w.problemAria} class="bad" /></span>
		{:else}
			<span class="pl">{turn.place ?? ''}</span>
		{/if}
		{#if !songOnly}
			<!-- ENC-NGNOW-005: your own row's words are one link to Your song, a full tap high; never round a button. -->
			<svelte:element
				this={link ? 'a' : 'div'}
				class="tx"
				class:link={link}
				data-push={link ? '' : undefined}
				href={link?.href}
				aria-label={link?.label}
			>
				<b
					>{turn.song.title}{#if tv?.forRoom}
						<People role="img" aria-label={w.menuForRoom} class="room" data-for-room />{/if}</b
				>
				{#if failed}
					<span class="bad">{mine ? w.cantMake : w.othersFailed}</span>
				{:else if context === 'mine' && laterLabel}
					{#if heldLink}
						<button type="button" class="line2 later held" onclick={onheld}><DotLine text={laterLabel} /></button>
					{:else}
						<span class="line2 later"><DotLine text={laterLabel} /></span>
					{/if}
				{:else if tv}
					<!-- #4141: each singer's bubble and name are one unit, so a duet wraps after its "+" (the prototype's
					  `.lrow .who`), never between a bubble and its name. Flat, the names alone. -->
					{#if away && !picking && !held}<span class="line2">{away}</span>{:else if flat}<span
							class="who"
							class:duet={tv.partner}
							><span class="n">{rowName(tv.singer, me, w.you)}</span>{#if tv.partner}<span aria-hidden="true">+</span
								><span class="n">{rowName(tv.partner, me, w.you)}</span>{/if}</span
						>{:else}<span class="who" class:duet={tv.partner}>
							<span class="one">
								<SingerBubble person={tv.singer} size="sm" />
								<!-- R2-12: your own name says "You" beside your bubble, with no chip after it. -->
								<span class="n" aria-hidden="true">{rowName(tv.singer, me, w.you)}</span>
								{#if tv.partner}<span aria-hidden="true">+</span>{/if}
							</span>
							{#if tv.partner}
								<span class="one">
									<SingerBubble person={tv.partner} size="sm" />
									<span class="n" aria-hidden="true">{rowName(tv.partner, me, w.you)}</span>
								</span>
							{/if}
						</span>{/if}
					{#if picking}<span class="line2">{w.picking}</span>{:else if heldLink}<button
							type="button"
							class="line2 held"
							onclick={onheld}>{w.heldLine}</button
						>{:else if held}<span class="line2">{w.heldLine}</span>{/if}
				{/if}
			</svelte:element>
			<!-- Now: your row in Everyone says You in a tag, since its second line is how far off it is. -->
			{#if away}<span class="you" aria-hidden="true">{w.you}</span>{/if}
		{/if}
		{#if hasMenu || gripOn || gripSlot}
			<!-- Flat rows show ⠿ before ⋯; the DOM keeps that order too, so Tab follows what is drawn (QA-08). -->
			<div class="ctl">
				{#if hasMenu && !flat}{@render moreButton()}{/if}
				{#if gripOn}
					<button
						type="button"
						class="grip"
						data-grip={turn.id}
						aria-pressed={reorder.held !== null}
						aria-label={w.gripAria(label)}
						onkeydown={reorder.key}
						onblur={reorder.blur}
						onpointerdown={reorder.down}
						onpointermove={reorder.move}
						onpointerup={reorder.up}
						onpointercancel={reorder.up}><Grip aria-hidden="true" /></button
					>
				{:else if gripSlot}
					<span class="slot" aria-hidden="true"></span>
				{/if}
				{#if hasMenu && flat}{@render moreButton()}{/if}
			</div>
		{/if}
		{#snippet moreButton()}
			<button
				type="button"
				class="more"
				bind:this={moreBtn}
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				aria-label={w.moreAria(label)}
				onclick={() => (menuOpen = !menuOpen)}><More aria-hidden="true" /></button
			>
		{/snippet}
		{#if now && link}<span class="chev" aria-hidden="true"></span>{/if}
		{#if fixOn}
			<div class="fix" data-region="row-fix">
				<!-- The other word sits hidden in the same cell (`data-alt`, drawn by ::after), so the button keeps its width
				  and Pick another stays put, and only the shown word is the button's text and name. -->
				{#if failed && onretry}<button
						type="button"
						class="fixbtn retry"
						disabled={retrying}
						data-alt={retrying ? w.tryAgain : w.mineRetrying}
						onclick={retry}><span>{retrying ? w.mineRetrying : w.tryAgain}</span></button
					>{/if}
				{#if onswap}<button
						type="button"
						class="fixbtn"
						class:quiet={failed && !!onretry}
						onclick={() => onswap(turn.id)}>{w.minePick}</button
					>{/if}
			</div>
		{/if}
		{#if swipeOn}
			<!-- The same action is in ⋯, so the swipe's own button is not a second tab stop. -->
			<button
				type="button"
				class="swx"
				aria-hidden="true"
				tabindex="-1"
				style:width="{swipe.pulled}px"
				onclick={() => onremove(turn.id)}><Minus />{w.menuRemove}</button
			>
		{/if}
		{#if !onsay}<span class="vh" aria-live="polite">{reorder.said}</span>{/if}
	</div>
	{#if menuOpen && hasMenu}
		<RowMenu
			label={label}
			items={items}
			note={lockNote}
			opener={moreBtn}
			onclose={(away) => {
				menuOpen = false;
				// Closed by a tap elsewhere, Tab, or another row's ⋯: focus stays where it went (G-21 §6).
				if (away) return void (backToGrip = false);
				if (!backToGrip) return moreBtn?.focus();
				backToGrip = false;
				// After the list has redrawn, so the row's move doesn't take the focus with it.
				void tick().then(() => focusGrip(turn.id, moreBtn));
			}}
		/>
	{/if}
</div>

<style>
	.wrap {
		display: grid;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	.row {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
		/* As the prototype's line rows (`.qi.lrow`): 3xs above and below the two lines. */
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-3xs) var(--enc-space-3xs) var(--enc-space-3xs) var(--enc-space-sm);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-hairline) solid transparent;
		background: var(--enc-color-surface-base);
		touch-action: pan-y;
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
		/* Its ⋯ and grip read its width at the largest text (below). */
		container-type: inline-size;
	}
	/* A playlist's row (app.css `.qi.plr`): the art closer to the edge, a smaller gap before ⋯. */
	.row.plr {
		gap: var(--enc-space-xs);
		padding-left: var(--enc-space-2xs);
	}
	/* Its tag sits right under the artist (`.qi.plr .tags`). */
	.row.plr .tag {
		margin-top: 0;
	}
	.row.swiping,
	.row.drag {
		transition: none;
	}
	.row.mine {
		border-color: var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
	}
	/* The wide Line (r6 `.line .row`): rows on the pane, only yours lit; ⠿ before ⋯, always shown. */
	.row.flat {
		border: 0;
		background: transparent;
	}
	.row.flat.mine {
		background: var(--enc-color-surface-pressed);
	}
	/* Now (ENC-NGNOW-003, the prototype's `.row` and `.row.me`): to the page's edges, square, yours in the mine fill
	   with a quiet left edge; the You tag in small caps; your rows end in a › to Your song. */
	.row.now {
		min-height: var(--enc-size-row);
		padding-inline: var(--enc-space-base) var(--enc-space-xs);
		border-radius: 0;
	}
	.row.now.yours {
		background: var(--enc-color-surface-mine);
		box-shadow: inset var(--enc-border-tube-pressed) 0 0 var(--enc-color-border-strong);
	}
	.row.now .pl {
		width: auto;
		min-width: var(--enc-space-lg);
		font-weight: var(--enc-font-weight-regular);
		color: var(--enc-color-text-dim);
	}
	/* Dim on the mine fill is 4.48 : 1, under AA's 4.5 (QA-08). */
	.row.now.yours .pl {
		color: var(--enc-color-text-secondary);
	}
	.you {
		flex: none;
		padding: 0.05em 0.5em;
		border: var(--enc-border-line) solid var(--enc-color-accent-primary);
		border-radius: var(--enc-radius-pill);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-caps);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-accent-primary-tube);
		--enc-glow-color: var(--enc-color-accent-primary);
		box-shadow: var(--enc-glow-sm);
	}
	.chev {
		flex: none;
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		margin-inline: var(--enc-space-2xs) var(--enc-space-xs);
		border-top: var(--enc-border-tube) solid var(--enc-color-text-dim);
		border-right: var(--enc-border-tube) solid var(--enc-color-text-dim);
		transform: rotate(45deg);
	}
	.row.drag {
		z-index: 3;
		background: var(--enc-color-surface-pressed);
		box-shadow:
			var(--enc-depth-drag),
			0 0 0 var(--enc-border-line) var(--enc-color-accent-add);
	}
	/* A row with its own buttons (failed, or your held one) puts them on a line of their own under it. */
	.row.err,
	.row.fixing {
		flex-wrap: wrap;
	}
	.pl {
		flex: none;
		width: var(--enc-size-avatar);
		text-align: center;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-phone-label);
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
	}
	.pl :global(.bad) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-status-error-fg);
	}
	.tx {
		flex: 1 1 0;
		min-width: 0;
	}
	/* C-ROW-08, R4A-19 (app.css `.qi .tx b`): every row's title wraps in full at its spaces. RoT §3.9.8: a word is
	   never split, so one wider than the line is cut there with "…". */
	.tx b {
		display: block;
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	/* ENC-NGNOW-005: your own row's words are the way to Your song, laid out exactly as the plain row's. The hit area
	   is a centred pseudo-element at least a tap high, so the text never moves. */
	.link {
		position: relative;
		color: inherit;
		text-decoration: none;
	}
	.link::before {
		content: '';
		position: absolute;
		inset-inline: 0;
		top: 50%;
		height: max(100%, var(--enc-size-tap));
		transform: translateY(-50%);
	}
	/* A room song (D-12 `forRoom`): People after the title, in its line, so inline (Preflight makes an svg a block). */
	.tx b :global(.room) {
		display: inline;
		width: 1em;
		height: 1em;
		margin-left: var(--enc-space-2xs);
		vertical-align: -0.125em;
		color: var(--enc-color-text-secondary);
	}
	/* C-ROW-10: a playlist or crate row is art + title + artist + ≤ 1 tag, one button. */
	.open {
		appearance: none;
		display: flex;
		flex: 1 1 0;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
		min-height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
	}
	button.open {
		cursor: pointer;
	}
	.open :global(.art) {
		flex: none;
		width: var(--enc-size-art-row);
		height: var(--enc-size-art-row);
		border-radius: var(--enc-radius-sm);
	}
	.tx.gone b {
		text-decoration: line-through;
		color: var(--enc-color-text-secondary);
	}
	/* The tag is the row's reason ("Can't make tonight"), so it wraps inside the row, not off the screen (#5188). */
	.tag {
		display: flex;
		min-width: 0;
		max-width: 100%;
		margin-top: var(--enc-space-3xs);
	}
	/* Half a one-line tag's height, so one line is the same pill and a wrapped tag a rounded box, not a blob. */
	.tag > :global(.tag) {
		max-width: 100%;
		white-space: normal;
		border-radius: calc(max(0.5lh, var(--enc-size-icon-xs) / 2) + var(--enc-space-3xs));
	}
	/* 320 (R4A-09): the art drops so the title keeps its width. */
	@media (width <= 22.5em) {
		.open :global(.art) {
			display: none;
		}
	}
	/* S-10's way in: the held line as a link, its words and size unchanged (#5089). */
	.held {
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		text-align: start;
		text-decoration: underline;
		text-underline-offset: 0.15em;
		cursor: pointer;
	}
	.line2,
	.bad {
		display: block;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.bad {
		color: var(--enc-color-status-error-text);
	}
	/* Mine's when line is the prototype's inline `.small`: its line keeps the row's line height, not the small one's. */
	.later {
		display: inline;
	}
	/* Its DotLine (#4219) is a clipped block; inline-block, full width, it keeps the clip (no line starts on a dot).
	   Each of its lines is the row's line height, as each line of the prototype's inline `.small` is, so a later
	   line that wraps (320) is as tall as the prototype's, not the small text's. */
	.later :global(.dl) {
		display: inline-block;
		inline-size: 100%;
		line-height: var(--enc-line-box-phone-body);
		vertical-align: top;
	}
	.who {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		min-width: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.who.duet {
		flex-wrap: wrap;
	}
	.one {
		display: flex;
		align-items: center;
		gap: inherit;
		min-width: 0;
	}
	.n {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-primary);
	}
	.flat .n {
		font-weight: inherit;
		color: inherit;
	}
	.ctl {
		display: flex;
		flex: none;
		margin-left: auto;
	}
	.ctl button {
		appearance: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: transparent;
		color: var(--enc-color-text-secondary);
		cursor: pointer;
	}
	.slot {
		width: var(--enc-size-tap-min);
	}
	.ctl button :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.more[aria-expanded='true'] {
		background: var(--enc-color-surface-pressed);
		color: var(--enc-color-text-primary);
	}
	/* R3-09: the grip is quieter than ⋯; only it drags. */
	.grip {
		touch-action: none;
		cursor: grab;
	}
	.ctl .grip {
		color: var(--enc-color-text-dim);
	}
	.drag .ctl .grip {
		color: var(--enc-color-accent-add);
		cursor: grabbing;
	}
	.fix {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
		width: 100%;
		padding: 0 0 var(--enc-space-3xs) calc(var(--enc-size-avatar) + var(--enc-space-sm));
	}
	/* A label never breaks: where the pair is wider than the row (320), Pick another drops whole under Try again
	   (#4178). */
	.fixbtn {
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		white-space: nowrap;
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-small);
		cursor: pointer;
	}
	.fixbtn.quiet {
		border-color: var(--enc-color-border-subtle);
		background: transparent;
	}
	.retry {
		display: inline-grid;
		align-items: center;
	}
	.retry > span,
	.retry::after {
		grid-area: 1 / 1;
	}
	.retry::after {
		content: attr(data-alt);
		visibility: hidden;
	}
	.retry:disabled {
		color: var(--enc-color-text-secondary);
		cursor: default;
	}
	.swx {
		position: absolute;
		top: 0;
		bottom: 0;
		left: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-2xs);
		overflow: hidden;
		padding: 0;
		border: 0;
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-error-fg);
		color: var(--enc-color-text-on-neon);
		font: inherit;
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-small);
		white-space: nowrap;
		cursor: pointer;
	}
	.swx :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.far .swx {
		--enc-glow-color: var(--enc-color-status-error-fg);
		box-shadow: var(--enc-glow-sm);
	}
	/* C-ROW-05: wide with a mouse, the grip shows on hover and focus, still 44 px. A crate's rows keep it, as the
	   prototype's crate editor (its handle has no hover rule), and so does the wide Line in host mode. */
	@media (min-width: 64em) and (hover: hover) and (pointer: fine) and (not (any-pointer: coarse)) {
		.row:not(.crate, .shown) .grip {
			opacity: 0;
			transition: opacity var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
		}
		.row:hover .grip,
		.row:focus-within .grip,
		.drag .grip {
			opacity: 1;
		}
	}
</style>
