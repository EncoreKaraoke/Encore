<!-- ENC-NGW-001 (wide.md §2 Top band): the canvas's one top band, over the centre column. Search, Surprise me, Room
  with who's here, and your avatar for You. Under 64em Surprise me is its icon alone.
  ENC-NGW-007 (§4): the field searches in place. A press or a key in it takes the centre column to Search (Recent and
  Searched tonight in place of the shelves), and what is typed runs there, under this row (band-search.svelte.ts). -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import { Q_MAX } from '$lib/client/search/query.svelte';
	import { bandSearch } from './band-search.svelte';
	import SearchField from '$lib/components/enc/search/SearchField.svelte';
	import Avatar from '$lib/components/enc/avatar/Avatar.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import People from '$lib/components/enc/icons/People.svelte';

	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const here = $derived(party.here.length);

	// A press in the field, or typing in it, opens Search under the band, the caret staying here. Focus alone (a Tab
	// through the band) changes nothing (WCAG 3.2.1): what was typed is in `bandSearch.value`, Search's first query.
	function open() {
		if (!bandSearch.page && page.url.pathname !== '/search') void goto(resolve('/search'), { keepFocus: true });
	}

	function surprise(e: MouseEvent): void {
		if (page.route.id !== '/(client)' || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		if (page.state.sheet !== 'surprise') openSheet(resolve('/surprise'), 'surprise');
	}
</script>

<div class="top" data-region="top-band">
	<!-- `search-bar`, as Search's own row is on the phone: on the canvas this is the one field. -->
	<div
		class="field"
		data-region="search-bar"
		role="presentation"
		onpointerdown={open}
		onkeydown={(e) => bandSearch.page?.keydown(e)}
	>
		<SearchField
			bind:value={bandSearch.value}
			mode="field"
			type="search"
			placeholder={me ? t.wide.search(me.firstName) : t.browse.search}
			clearLabel={t.search.clear}
			clearWord
			maxlength={Q_MAX}
			oninput={(q) => (bandSearch.page ? bandSearch.page.input(q) : open())}
			onclear={() => bandSearch.page?.input('')}
		/>
	</div>
	<!-- AT-W-21: on Discover the pick opens in place on a shallow `/surprise`; elsewhere the link loads Discover with it. -->
	<a class="surp" href={resolve('/surprise')} aria-label={t.surprise.label} onclick={surprise}>
		<Star aria-hidden="true" /><span class="lbl">{t.surprise.label}</span>
	</a>
	<!-- ENC-NGW-009 (AT-W-26): Room opens in the centre, the code, QR and who's here, not the phone's Room sheet. -->
	<a class="room" href={resolve('/room/here')} aria-label={t.wide.roomLabel(here)}>
		<People aria-hidden="true" /><span class="word">{t.room.sheet.title}</span><b>{here}</b>
	</a>
	<!-- Its place is held until you are known, so the band shifts nothing as the room comes in (#2728). -->
	{#if me}
		<a class="you" href={resolve('/you')} aria-label={t.discover.youChip(me.firstName)}>
			<Avatar person={me} size="var(--enc-size-avatar)" text="var(--enc-font-size-phone-min)" aria-hidden="true" />
		</a>
	{:else}
		<span class="you" aria-hidden="true"></span>
	{/if}
</div>

<style>
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-lg) 0 var(--enc-space-md);
	}
	.field {
		flex: 1;
		min-width: 0;
	}
	.surp,
	.room,
	.you {
		display: inline-flex;
		align-items: center;
		flex: none;
		min-height: var(--enc-size-tap);
		color: var(--enc-color-text-secondary);
		text-decoration: none;
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		white-space: nowrap;
	}
	.you {
		justify-content: center;
		width: var(--enc-size-tap);
	}
	.surp {
		gap: var(--enc-space-xs);
		color: var(--enc-color-accent-primary-tube);
		font-size: var(--enc-font-size-phone-label);
		text-shadow: 0 0 var(--enc-glow-blur-text) var(--enc-color-accent-primary);
	}
	.room {
		gap: var(--enc-space-2xs);
		padding: 0 var(--enc-space-sm);
		border: 0;
		border-radius: var(--enc-radius-pill);
		background: none;
		cursor: pointer;
	}
	.room b {
		margin-left: var(--enc-space-3xs);
		font-weight: var(--enc-font-weight-regular);
		color: var(--enc-color-text-dim);
		font-variant-numeric: tabular-nums;
	}
	.top :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		flex: none;
	}
	@media (hover: hover) {
		.room:hover {
			color: var(--enc-color-text-primary);
			background: var(--enc-color-surface-raised);
		}
	}
	@media (width < 80em) {
		.top {
			gap: var(--enc-space-md);
		}
	}
	@media (width < 64em) {
		.top {
			gap: var(--enc-space-sm);
		}
		.surp {
			width: var(--enc-size-tap);
			justify-content: center;
		}
		.surp .lbl {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		.room {
			padding: 0 var(--enc-space-xs);
		}
	}
	/* 46em to 51em (e.g. 744): Room keeps its glyph and count; its word stays in the label. */
	@media (46em <= width < 51em) {
		.room .word {
			display: none;
		}
	}
</style>
