<!-- TVS-17 in the next-gen header (EncoreUI ruling on #6054, option A): the newest live room notice in Song · Artist's
  place, gone at its `expiresAt`. Text only, no second chip: the actor's name bold in their singer colour, then the
  sentence in secondary ink. The name and the verb hold; only a named object (`{b}`) gives way. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { TvNoticeView } from '$lib/party/types';
	import { renderTvNotice } from '$lib/copy/en-tv';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import { tvClock } from '../rotation-clock';
	import { serverClock } from '../server-clock.svelte';
	import { nextExpiryIn } from '../stage/notices';
	import { noticeAt } from './queue';
	import { tellShown } from './said.svelte';

	let {
		notices,
		children,
		onnotice
	}: {
		notices: readonly TvNoticeView[];
		children?: Snippet;
		/** Whether a notice holds the children's place (T-04's no-lyrics middle then names the song, #4788). */
		onnotice?: (up: boolean) => void;
	} = $props();

	// A wake at the next `expiresAt`, on the TV's one clock and core's time (TopBand, #2411, #5262).
	let clock = $state(0);
	$effect(() => {
		void clock;
		const ms = nextExpiryIn(notices, serverClock.now());
		if (ms === null) return;
		return tvClock.hold(ms, () => (clock = Date.now()));
	});
	const notice = $derived.by(() => {
		void clock;
		return noticeAt([...notices], serverClock.now())?.notice ?? null;
	});
	$effect(() => tellShown(notice));
	$effect(() => {
		onnotice?.(!!notice);
		return () => onnotice?.(false);
	});

	// Stand-ins for the actor and the named object, as NoticeSentence splits them.
	const A = String.fromCharCode(1);
	const B = String.fromCharCode(2);
	type Part = { text: string } | { actor: true } | { object: string };
	const parts = $derived.by((): Part[] => {
		if (!notice) return [];
		const s = renderTvNotice(notice.key, { by: A, what: notice.what, name: B }) ?? '';
		return s
			.split(new RegExp(`(${A}|${B})`))
			.filter(Boolean)
			.map((p) => (p === A ? { actor: true } : p === B ? { object: notice.name ?? '' } : { text: p }));
	});
</script>

{#if notice}
	<!-- shortcut: an object too long to fit ellipsizes; the ruling's "took a song out" fallback needs a measure, add it if
	  a real name ever clips past one word. -->
	<span class="notice" data-tv-notice={notice.id}>
		{#each parts as p, i (i)}
			{#if 'actor' in p}
				{#if notice.by}<bdi class="by" style:color={slotColour(notice.by.slot)}>{notice.by.firstName}</bdi>{/if}
			{:else if 'object' in p}
				<bdi class="obj">{p.object}</bdi>
			{:else}
				<span class="txt">{p.text}</span>
			{/if}
		{/each}
	</span>
{:else}
	{@render children?.()}
{/if}

<style>
	.notice {
		display: flex;
		flex: 0 1 auto;
		min-inline-size: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
		line-height: var(--enc-font-line-height-tv-name);
		white-space: pre;
	}
	.by,
	.txt {
		flex: none;
	}
	.by {
		font-weight: var(--enc-font-weight-bold);
	}
	.obj {
		flex: 0 1 auto;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
