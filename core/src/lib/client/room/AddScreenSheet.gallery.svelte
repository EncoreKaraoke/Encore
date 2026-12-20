<!-- C-09 Add a screen in the A-03 gallery (DS-25): waiting, a screen that joins a moment later, joined (named and not),
  the box problem, making a code, a failed invite and offline. `?c09=<state>` opens one on load. Nothing here reaches a
  box: the clipboard and the ask are held. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'AddScreenSheet', title: 'Add a screen (C-09)', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { Screen } from '$lib/party/phone-view';
	import { Button } from '$lib/components/ui/button';
	import EncToaster from '$lib/components/enc/toast/EncToaster.svelte';
	import { TOAST_WORDS } from '$lib/copy/kit';
	import AddScreenSheet from './AddScreenSheet.svelte';

	// Fixture data, not copy: the demo night's box (C-09 AT-05), in the URL shape the invite route mints, and the
	// screen that joins (AT-06).
	const invite = { code: 'TV-2', url: 'http://encore.local/tv?room=PINE42', expiresAt: '2099-01-01T00:00:00Z' };
	const kitchen: Screen = {
		id: 's-kitchen',
		name: 'Kitchen tablet',
		main: false,
		shows: 'board' as Screen['shows'],
		sync: 'ok',
		status: 'ok',
		joinedAt: '2026-12-05T22:40:00Z'
	};
	type View = {
		invite?: boolean;
		joined?: Screen;
		later?: Screen;
		joinBad?: boolean;
		failed?: boolean;
		offline?: boolean;
		/** No admin known: "Ask the box's admin". */
		noAdmin?: boolean;
	};
	const STATES: Record<string, View> = {
		waiting: { invite: true },
		joins: { invite: true, later: kitchen },
		joined: { invite: true, joined: kitchen },
		unnamed: { invite: true, joined: { ...kitchen, name: null } },
		'join-bad': { invite: true, joinBad: true },
		'join-bad-anon': { invite: true, joinBad: true, noAdmin: true },
		loading: {},
		failed: { failed: true },
		offline: { invite: true, offline: true }
	};

	let open = $state<string | null>(null);
	let late = $state<Screen | null>(null);
	let asked = $state(0);
	let copiedText = $state('');
	onMount(() => {
		const want = page.url.searchParams.get('c09');
		if (want && STATES[want]) show(want);
	});
	function show(id: string): void {
		open = id;
		late = null;
		const later = STATES[id]!.later;
		if (later) setTimeout(() => open === id && (late = later), 1500);
	}
</script>

<div class="open" data-c09>
	{#each Object.keys(STATES) as id (id)}
		<Button variant="secondary" size="tap" onclick={() => show(id)} data-open={id}>{id}</Button>
	{/each}
	<!-- What the held writes saw, for the component test. -->
	<span data-copied-text={copiedText} data-asked={asked} hidden></span>
</div>

{#each Object.entries(STATES) as [id, s] (id)}
	{#if open === id}
		<AddScreenSheet
			open={true}
			invite={s.invite ? invite : null}
			failed={!!s.failed}
			joined={s.joined ?? late}
			joinBad={!!s.joinBad}
			admin={s.noAdmin ? undefined : 'Ruth'}
			offline={!!s.offline}
			onclose={() => (open = null)}
			onretry={() => {}}
			onask={() => asked++}
			copy={async (text) => void (copiedText = text)}
		/>
	{/if}
{/each}
<EncToaster words={TOAST_WORDS} />

<style>
	.open {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
</style>
