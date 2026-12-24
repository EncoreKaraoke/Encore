<!-- ENC-NGNOW-002 (now.md, NG-034; #5674): Now's Key and Guide row for the song on stage, one tap from Now for anyone
  in the room (KR k0bb03292). Key − value +; Guide Off / Low / Full, and ⋯ opens the exact level inline (0-100 %, 1 %
  steps; the presets snap to 0, 50 and 100). Your own song is yours; on someone else's, the host's `sound` lock holds
  it (C-24), and a change toasts "Key −1 for Theo" with Undo back to the value before your run of taps (DL-BLD-184).
  A TV that plays made keys waits until a run of taps settles (#5645), as Singing's sheet does. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { Capability, LockView } from '$lib/party/types';
	import type { ErrorCode } from '$lib/party/phone-view';
	import type { RunOptions } from '$lib/party/ops';
	import { ops } from '$lib/client/shell/session';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import KeyStepper from '$lib/client/turn/KeyStepper.svelte';
	import GuideSwitch from '$lib/client/turn/GuideSwitch.svelte';
	import { guideName } from '$lib/client/turn/turnState';
	import { GUIDE_LEVEL } from '$lib/client/turn/deck';
	import {
		KEY_TOAST_MS,
		extendRun,
		guideWord,
		keyLanding,
		setGuide,
		setKey,
		settledKey,
		type SoundRun
	} from '$lib/client/turn/sound';

	/** `cap`: the room's `sound` capability for this phone (its own song always `yes`). `band`: the canvas band's one
	 *  row (ENC-NGW-003), where `onpill` makes Guide one pill that opens Now (under 64em). */
	let {
		cap,
		lock,
		band = false,
		onpill
	}: { cap: Capability; lock: LockView | null; band?: boolean; onpill?: () => void } = $props();

	const s = t.turn.sound;
	const now = $derived(party.now);
	const me = $derived(party.me?.singerId);
	// Someone else's song: not its singer, not its joined partner.
	const guest = $derived(!!now && now.singer.singerId !== me && now.partner?.singerId !== me);
	const singerName = $derived((now && party.people.get(now.singer.singerId)?.firstName) || t.state.someone);
	const offline = $derived(cap === 'offline');
	const keyWhy = $derived(party.keyChange === 'off' ? s.keyOff : undefined);
	const guideWhy = $derived(now && !party.songs.get(now.songId)?.hasGuide ? s.guideOff : undefined);

	// A `stale` refusal (stems or guide track not ready, #5764) rolls back with no toast (#5774).
	const quietStale = (code: ErrorCode) => (code === 'stale' ? null : undefined);
	const runOp: Parameters<typeof setGuide>[2] = (op, o) => ops()?.run(op, { refusalCopy: quietStale, ...o });

	// Someone else's song: one toast per run of taps, its Undo back to the value before the run.
	const runs: Record<'key' | 'guide', SoundRun | null> = { key: null, guide: null };
	function guestToast(kind: 'key' | 'guide', before: number, word: string): RunOptions {
		const n = now;
		if (!n) return {};
		const run = (runs[kind] = extendRun(runs[kind], n.turnId, before, Date.now()));
		return {
			message: kind === 'key' ? t.toast.soundFor.key(word, singerName) : t.toast.soundFor.guide(word, singerName),
			inverse:
				kind === 'key'
					? { op: 'play.key', turnId: n.turnId, keyShift: run.before }
					: { op: 'play.guide', turnId: n.turnId, level: run.before },
			inverseWhile: () => party.now?.turnId === run.turnId
		};
	}

	// #5645: a TV that can't change the key plays a key set mid-song once the box has made it.
	const made = $derived(party.keyChange === 'made');
	const heard = $derived(now?.bakedKey ?? 0);
	const keyToast = (m: string, ms: number) => toast.info(m, { durationMs: ms });
	let pending = $state<{ turn: string; key: number; before: number } | null>(null);
	const keyTaps = settledKey(() => {
		const p = pending;
		if (!p || now?.turnId !== p.turn) return void (pending = null);
		sendKey(p.key, p.before, true, () => pending === p && (pending = null));
	});
	$effect(() => () => keyTaps.stop());
	const asked = $derived(pending && pending.turn === now?.turnId ? pending.key : (now?.keyShift ?? 0));
	const unmade = $derived(!pending && !!now?.keyUnmade);
	let was: { turn: string; key: number; heard: number } | null = null;
	$effect(() => {
		// A guest's own toast says the key; the landing is for the singer's phones.
		const is = now && made && !guest ? { turn: now.turnId, key: now.keyShift, heard, unmade: !!now.keyUnmade } : null;
		const said = is && was?.turn === is.turn ? keyLanding(was, is) : null;
		if (said) toast.info(said, { durationMs: KEY_TOAST_MS });
		was = is;
	});
	const shown = $derived(!now ? 0 : party.keyChange === 'live' ? now.keyShift : made && !unmade ? asked : heard);

	function sendKey(v: number, before: number, viaMade: boolean, settled?: () => void): void {
		if (!now) return;
		if (!guest) return setKey(now, v, runOp, keyToast, viaMade, settled);
		const word = t.turn.key.value(v);
		setKey(
			now,
			v,
			(op, o) => runOp(op, { ...o, ...guestToast('key', before, word) }),
			() => {},
			viaMade,
			settled
		);
	}
	function onkey(v: number): void {
		if (!now) return;
		if (!made) return sendKey(v, now.keyShift, false);
		pending = { turn: now.turnId, key: v, before: pending?.turn === now.turnId ? pending.before : now.keyShift };
		keyTaps.tap();
	}
	function onguide(v: number): void {
		if (!now) return;
		if (!guest) return setGuide(now, v, runOp);
		setGuide(now, v, runOp, guestToast('guide', now.guideLevel ?? 0, guideWord(v)));
	}
	const keyId = $props.id();
	const guideId = `${keyId}-guide`;
</script>

{#if now && cap !== 'none'}
	<div class="sound" class:band={band} data-region="now-sound">
		{#if cap === 'locked'}
			<!-- now-locked: one row naming whose controls they are; a tap opens C-24's sheet. -->
			<button
				type="button"
				class="lk"
				aria-label={lock
					? t.room.playback.lockedAria(s.title, lock.by.firstName)
					: t.room.playback.lockedAriaNoHost(s.title)}
				onclick={() => openLocked('sound')}
			>
				<Lock aria-hidden="true" /><span>{lock ? s.lockedBy(lock.by.firstName) : s.title}</span>
			</button>
		{:else}
			<div class="kg">
				<span class="k" id={keyId}>{s.key}</span>
				<KeyStepper
					bare
					value={shown}
					min={-4}
					max={4}
					onchange={onkey}
					disabled={!!keyWhy}
					disabledReason={keyWhy}
					offline={offline && !keyWhy}
				/>
			</div>
			<!-- The band has no room for the key's making tag: Now says it. -->
			{#if !band && made && unmade}
				<span class="tag" role="status"
					><Tag variant="warn" icon={Alert} label={t.turn.deck.keyUnmade(now.keyShift)} /></span
				>
			{:else if !band && made && asked !== heard}
				<span class="tag" role="status"><Tag variant="neutral" label={t.turn.deck.keyMaking(asked)} /></span>
			{/if}
			{#if onpill}
				{@const word = t.turn.guide[guideName(now.guideLevel)]}
				<button type="button" class="gpill" aria-label={t.wide.guideChange(word)} onclick={onpill}
					>{t.wide.guidePill(word)}</button
				>
			{:else}
				<div class="kg">
					<span class="k" id={guideId}>{s.guideShort}</span>
					<GuideSwitch
						aria-labelledby={guideId}
						value={guideName(now.guideLevel)}
						onchange={(g) => onguide(GUIDE_LEVEL[g])}
						level={now.guideLevel}
						{...band ? {} : { onlevel: onguide }}
						disabled={!!guideWhy}
						disabledReason={guideWhy}
						offline={offline && !guideWhy}
					/>
				</div>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.sound {
		display: grid;
		gap: var(--enc-space-sm);
	}
	/* The prototype's `.kgrow`: the word in a fixed column, the control beside it. */
	.kg {
		display: grid;
		grid-template-columns: 4.5rem minmax(0, 1fr);
		align-items: center;
		gap: var(--enc-space-sm);
	}
	.k {
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
	}
	/* The band's one row: each word beside its control, no fixed column (r6 `.bctl .kgrow`). */
	.band {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
	}
	.band .kg {
		grid-template-columns: auto auto;
	}
	/* The stepper sizes to its container, so the band gives it − value + across. */
	.band .kg :global(.stepper) {
		width: calc(2 * var(--enc-size-tap) + 4.5rem);
	}
	/* r6 canvas.css `.gpill`: the lilac pill, so it reads as a control on the band, not as text. */
	.gpill {
		appearance: none;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-md);
		border: 0;
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-neon-lilac-dim);
		color: var(--enc-color-neon-lilac-tube);
		font: inherit;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-small);
		white-space: nowrap;
		cursor: pointer;
	}
	.tag {
		justify-self: start;
		margin-inline-start: calc(4.5rem + var(--enc-space-sm));
	}
	.lk {
		appearance: none;
		justify-self: start;
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-md);
		border: var(--enc-border-hairline) dashed var(--enc-color-border-strong);
		border-radius: var(--enc-radius-pill);
		background: transparent;
		color: var(--enc-color-text-secondary);
		font: inherit;
		cursor: pointer;
	}
	.lk :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
</style>
