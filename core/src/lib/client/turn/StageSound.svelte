<!-- G-26 for the song on stage, wired to the party store: Singing's Key and guide, and H-05's row for everyone else
  (DL-BLD-184). The singer and a joined partner set it as their own (DL-BLD-188); anyone else's change toasts "Key −1
  for Theo" with Undo back to the value before their run of taps, and the TV shows nothing (DL-OWN-25). Its module
  loads on open (AR-08). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { ops } from '$lib/client/shell/session';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import type { ErrorCode } from '$lib/contract/errors';
	import type { RunOptions } from '$lib/party/ops';
	import { KEY_TOAST_MS, extendRun, guideWord, keyLanding, setGuide, setKey, settledKey, type SoundRun } from './sound';
	import { sentOwnSound } from './sound-by.svelte';

	let { open, onclose }: { open: boolean; onclose: () => void } = $props();

	const now = $derived(party.now);
	const me = $derived(party.me?.singerId);
	const asPartner = $derived(!!me && now?.partner?.singerId === me);
	// Someone else's song: not its singer, not its joined partner.
	const guest = $derived(!!now && now.singer.singerId !== me && !asPartner);
	const song = $derived(now ? party.songView(now.songId) : null);
	const offline = $derived(connectionBanner.showFor === 'offline');
	const first = (id: string | undefined) => (id && party.people.get(id)?.firstName) || t.state.someone;
	const singerName = $derived(first(now?.singer.singerId));
	const who = $derived.by(() => {
		if (!now) return undefined;
		const lead = now.singer.singerId === me ? t.singer.you : singerName;
		const mate =
			now.partner && (now.partner.singerId === me ? t.singer.you.toLowerCase() : first(now.partner.singerId));
		return mate ? t.nowbar.duet(lead, mate) : lead;
	});
	// "Theo changed this." on your own song, until you set it yourself.
	const byOther = (by: string | undefined) => (!guest && by && by !== me ? first(by) : undefined);

	const sheet = lazySheet('sound', () => import('./SoundSheet.svelte'));
	$effect(() => {
		if (open) void sheet.load();
	});
	// A `stale` refusal (stems or guide track not ready, #5764) rolls back with no toast (#5774).
	const quietStale = (code: ErrorCode) => (code === 'stale' ? null : undefined);
	const runOp: Parameters<typeof setGuide>[2] = (op, o) => ops()?.run(op, { refusalCopy: quietStale, ...o });

	// Someone else's song: one toast per run, its Undo back to the value before the run (G-26 §6).
	const runs: Record<'key' | 'guide', SoundRun | null> = { key: null, guide: null };
	function guestToast(kind: 'key' | 'guide', before: number, word: string): RunOptions {
		const n = now;
		if (!n || !me) return {};
		const run = (runs[kind] = extendRun(runs[kind], n.turnId, me, before, Date.now()));
		return {
			message: kind === 'key' ? t.toast.sound.keyFor(word, singerName) : t.toast.sound.guideFor(word, singerName),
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
		// A guest's own toast says the key; the landing is the singer's to hear of.
		const is = now && made && !guest ? { turn: now.turnId, key: now.keyShift, heard, unmade: !!now.keyUnmade } : null;
		const said = is && was?.turn === is.turn ? keyLanding(was, is) : null;
		if (said) toast.info(said, { durationMs: KEY_TOAST_MS });
		was = is;
	});

	function sendKey(v: number, before: number, viaMade: boolean, settled?: () => void): void {
		if (!now) return;
		if (!guest) {
			sentOwnSound('key', now.keyShift, v);
			return setKey(now, v, runOp, keyToast, viaMade, settled);
		}
		setKey(
			now,
			v,
			(op, o) => runOp(op, { ...o, ...guestToast('key', before, t.turn.key.value(v)) }),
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
		if (!guest) {
			sentOwnSound('guide', now.guideLevel, v);
			return setGuide(now, v, runOp);
		}
		setGuide(now, v, runOp, guestToast('guide', now.guideLevel ?? 0, guideWord(v)));
	}
</script>

{#if sheet.component && now && song}
	<sheet.component
		open={open}
		song={song}
		who={who}
		keyShift={party.keyChange === 'live' ? now.keyShift : made && !unmade ? asked : heard}
		guideLevel={now.guideLevel}
		canKey={party.keyChange !== 'off'}
		keyMaking={made && !unmade && asked !== heard ? asked : undefined}
		keyUnmade={made && unmade ? now.keyShift : undefined}
		hasGuide={!!party.songs.get(now.songId)?.hasGuide}
		offline={offline}
		note={guest ? t.turn.sound.othersNote(singerName) : asPartner ? null : undefined}
		keyBy={byOther(now.keyBy?.singerId)}
		guideBy={byOther(now.guideBy?.singerId)}
		onkey={onkey}
		onguide={onguide}
		onclose={onclose}
	/>
{/if}
