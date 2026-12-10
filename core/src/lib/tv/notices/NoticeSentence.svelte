<!-- One room-action notice as its sentence (SHARED TVS-18): the actor's chip inside it, `{b}` as a plain first name in
  <bdi>, `{w}` the thing. A sentence that doesn't start with the actor (`release`, `open`) leads with the host icon
  and names them on a second line. The words are en-tv's; the chip and the name are nodes, so the sentence is split
  where they go. No Undo on the TV (R2-23). -->
<script module lang="ts">
	import { t, renderTvNotice } from '$lib/copy/en-tv';
	import type { TvNoticeView } from '$lib/party/types';

	const sub = (key: string) => {
		const k = key.replace(/^notice\./, '');
		return k === 'release' || k === 'open' ? t.tv.noticeSub[k] : null;
	};

	/** The sentence as plain text, the chip as its first name, the second line after it: what TvApp's notice status line says (#4835). */
	export function noticeText(notice: TvNoticeView): string {
		const args = { by: notice.by?.firstName ?? '', what: notice.what, name: notice.name ?? '' };
		const line = renderTvNotice(notice.key, args) ?? '';
		const then = sub(notice.key)?.(args);
		return then ? `${line}. ${then}` : line;
	}
</script>

<script lang="ts">
	import Host from '$lib/components/enc/icons/Host.svelte';
	import TvChip from '../chips/TvChip.svelte';

	let { notice, size }: { notice: TvNoticeView; size: 'sm' | 'md' } = $props();

	// Stand-ins for the two nodes; neither can be in a name or in the catalogue's words.
	const A = String.fromCharCode(1);
	const B = String.fromCharCode(2);
	type Part = { text: string } | { actor: true } | { name: string };
	function parts(s: string | null): Part[] {
		if (!s) return [];
		return s
			.split(new RegExp(`(${A}|${B})`))
			.filter(Boolean)
			.map((p) => (p === A ? { actor: true } : p === B ? { name: notice.name ?? '' } : { text: p }));
	}
	const args = $derived({ by: A, what: notice.what, name: B });
	const line = $derived(parts(renderTvNotice(notice.key, args)));
	const second = $derived(parts(sub(notice.key)?.(args) ?? null));
</script>

{#snippet sentence(ps: Part[])}
	{#each ps as p, i (i)}
		{#if 'actor' in p}
			{#if notice.by}<TvChip person={notice.by} size={size} />{/if}
		{:else if 'name' in p}
			<bdi>{p.name}</bdi>
		{:else}
			{p.text}
		{/if}
	{/each}
{/snippet}

<span class="notice-sentence" data-notice={notice.id} data-size={size}>
	{#if second.length}<Host class="lead" aria-hidden="true" />{/if}
	<span class="words">
		<span class="line">{@render sentence(line)}</span>
		{#if second.length}<span class="sub">{@render sentence(second)}</span>{/if}
	</span>
</span>

<style>
	.notice-sentence {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	.notice-sentence :global(.lead) {
		inline-size: 1.25em;
		block-size: 1.25em;
		flex: none;
	}
	.words {
		display: grid;
		min-width: 0;
	}
	.line,
	.sub {
		display: inline-flex;
		align-items: center;
		min-width: 0;
		/* The catalogue's own spaces sit beside the chip, so they are kept as written. */
		white-space: pre;
	}
	.sub {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
</style>
