<!-- S-07 Party's over (D-23, D-39): who ended the night, thanks, your night inline, and Keep my songs. The person who
  ended it sees Night saved, with the minute's Undo. The live room while End the night's window is open; a cold load's
  night record (`data.ended`) after it. -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { isRoomRoute } from '$lib/room-routes';
	import { t } from '$lib/copy';
	import { errorCopy } from '$lib/copy/errors';
	import type { EndedView } from '$lib/party/phone-view';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import MomentShell from '$lib/client/moment/MomentShell.svelte';
	import EndFacts from '$lib/client/states/EndFacts.svelte';
	import { endedCopy, liveSource, settledAs, viewSource } from '$lib/client/moment/ended';
	import { finishMoment } from '$lib/client/shell/history.svelte';

	let { data } = $props();

	const NIGHT = resolve('/(client)/you/nights/[id]', { id: 'tonight' });

	/** The night record once the live room's window closed; starts as the cold load's. */
	let record = $state<EndedView | null>(untrack(() => data.ended));
	let keptHere = $state(false);
	let keeping = $state(false);
	let undoing = $state(false);
	let now = $state(Date.now());

	const source = $derived(liveSource(party) ?? (record ? viewSource(record, data.meName) : null));
	const copy = $derived(source && endedCopy(source));
	const kept = $derived(keptHere || !!source?.kept);
	const canUndo = $derived(!!copy?.saved && source?.undoUntil != null && now < source.undoUntil);
	// S-01: while the banner says changes wait, Keep and Undo wait too: from its own 3 s, not the socket's first blip
	// (#4990).
	const offline = $derived(connectionBanner.showFor === 'offline');

	onMount(() => {
		document.querySelector<HTMLElement>('[data-screen="S-07"] h1')?.focus();
	});

	// QA-11: while the window is open, Back to a room page stays here (the guard would send it back, but a redirect
	// on Back leaves the room page's URL in the bar). `/you` and the rest stay reachable.
	beforeNavigate((nav) => {
		const until = source?.undoUntil;
		if (nav.type === 'popstate' && nav.to && isRoomRoute(nav.to.url.pathname) && until != null && Date.now() < until)
			nav.cancel();
	});

	// Night saved's Undo goes when its minute does.
	$effect(() => {
		const until = source?.undoUntil;
		if (!copy?.saved || until == null || until <= Date.now()) return;
		const timer = setTimeout(() => (now = Date.now()), until - Date.now() + 1);
		return () => clearTimeout(timer);
	});

	// The live end went away: the window closed (the night record answers) or someone undid it (it doesn't).
	// #4984: the end's instant, kept while live, tells the night it closed from an earlier one an Undo leaves behind.
	let liveAt: string | null = null;
	let wasLive = false;
	$effect(() => {
		const ended = party.room?.ended;
		const lost = wasLive && !ended && !!party.room;
		wasLive = !!ended;
		if (ended) liveAt = ended.at;
		if (lost && !undoing) void untrack(() => settle(liveAt));
	});

	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(settleTimer));

	async function settle(at: string | null, tries = 0) {
		const res = await api.get<EndedView>('/api/room/ended');
		const as = settledAs(res, at);
		if (as === 'closed' && res.ok) {
			record = res.data;
			return;
		}
		// A failure asks again, backing off from 2 s to at most 30 s, so a long outage doesn't keep polling hard.
		if (as === 'retry') {
			settleTimer = setTimeout(() => void settle(at, tries + 1), Math.min(2000 * 2 ** tries, 30_000));
			return;
		}
		toast.info(t.toast.partyBack);
		await finishMoment(resolve('/'));
	}

	async function keep() {
		if (keeping || offline) return;
		keeping = true;
		const res = await api.post('/api/me/keep');
		keeping = false;
		if (!res.ok) return toast.fail(t.state.couldntSave, { onretry: keep });
		keptHere = true;
		toast.info(t.toast.kept);
	}

	async function undo() {
		if (undoing || offline) return;
		undoing = true;
		const res = await api.delete('/api/room/night/end', {});
		if (res.ok) {
			toast.info(t.toast.partyBack);
			return finishMoment(resolve('/'));
		}
		undoing = false;
		if (res.code === 'undo_expired' || res.code === 'room_ended') {
			now = Infinity;
			return toast.info(t.state.ended.undoGone);
		}
		toast.fail(errorCopy(res, (id) => party.people.get(id)?.firstName));
	}
</script>

<MomentShell screen="S-07" sign={copy?.sign ?? t.state.ended.title} glow text={copy?.lead}>
	<Loading pending={!copy} label={t.state.loading.generic} shape="rows" count={3} sub={false}>
		{#if copy?.facts}<div class="facts"><EndFacts facts={copy.facts} /></div>{/if}
	</Loading>
	{#snippet actions()}
		{#if copy?.saved || kept}
			<Button variant="primary" size="action" block href={NIGHT}><Moon />{t.state.ended.seeNight}</Button>
			{#if canUndo}
				<Button variant="quiet" size="action" block loading={undoing} offline={offline} onclick={undo}
					>{t.state.ended.undo}</Button
				>
			{/if}
		{:else}
			<Button variant="primary" size="action" block loading={keeping} offline={offline} onclick={keep}
				><Heart />{t.state.ended.keep}</Button
			>
			<a class="endlnk" href={NIGHT}>{t.state.ended.seeNight}</a>
		{/if}
	{/snippet}
</MomentShell>

<style>
	/* The prototype's `.lnk.endlnk`: a centred underlined link. Its 44 px target reaches past its line by padding,
	   and the negative margin takes that back, so in the layout it is one line tall. */
	.endlnk {
		justify-self: center;
		display: inline-block;
		padding-block: calc((var(--enc-size-tap-min) - 1lh) / 2);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-accent-add);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	/* The prototype's `endFacts` is `full()`'s extra, inside `.fullmo`: the head's `md` under the line, not the body's
	   `lg`. */
	/* `min-width: 0`: a grid item, so a title word wider than the line is cut in its row (#5827), not the box widened. */
	.facts {
		min-width: 0;
		margin-top: calc(var(--enc-space-md) - var(--enc-space-lg));
	}
</style>
