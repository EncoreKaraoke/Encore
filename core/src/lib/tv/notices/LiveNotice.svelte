<!-- TVS-17 in the next-gen header (EncoreUI ruling on #6054, option A): the newest live room notice in Song · Artist's
  place, gone at its `expiresAt`. Text only, no second chip: the actor's name bold in their singer colour, then the
  sentence in secondary ink. The name and the verb hold; only a named object (`{b}`) gives way. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { TvNoticeView } from '$lib/party/types';
	import { renderTvNotice } from '$lib/copy/en-tv';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import { fitText } from '$lib/night-picture';
	import { afterReads, fontOf, textWidth, watchFit } from '../fit';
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

	// #6142: an object that doesn't fit is cut to the glyph with "…", so the rest of the sentence follows it with no
	// gap (a CSS ellipsis leaves the shrunk box's unused end empty). Shown whole first, to read the room it gets.
	let row = $state<HTMLElement | null>(null);
	let obj = $state<HTMLElement | null>(null);
	let cut = $state<string | null>(null);
	const object = $derived(notice?.name ?? '');
	$effect(() => {
		const r = row;
		void object;
		cut = null;
		if (!r) return;
		const fit = watchFit(r, () => {
			const o = obj;
			if (!o) return;
			// Cut for an older room: whole again, then read on the next frame.
			if (cut !== null) return afterReads(() => ((cut = null), fit.refit()));
			if (o.scrollWidth <= o.clientWidth) return;
			const font = fontOf(o);
			// Floored: clientWidth rounds, and a cut a fraction too wide would ellipsize again.
			const s = fitText(object, Math.floor(o.getBoundingClientRect().width), (x) => textWidth(x, font));
			afterReads(() => (cut = s));
		});
		return fit.stop;
	});
</script>

{#if notice}
	<!-- shortcut: the ruling's "took a song out" fallback, when even one word of the object won't fit, isn't drawn;
	  add it if a real name ever cuts to under a word. -->
	<span class="notice" data-tv-notice={notice.id} bind:this={row}>
		{#each parts as p, i (i)}
			{#if 'actor' in p}
				{#if notice.by}<bdi class="by" style:color={slotColour(notice.by.slot)}>{notice.by.firstName}</bdi>{/if}
			{:else if 'object' in p}
				<bdi class="obj" bind:this={obj}>{cut ?? p.object}</bdi>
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
