<!-- The host chip (SHARED §7, TVS-19): nothing when there is no host. With one: the house icon, their avatar and
  first name, "is host", and a padlock when any control is locked; `sayLocks` (T-02, between songs) also says the
  locks in words. Placement is the screen's (TVS-20). -->
<script lang="ts">
	import type { RoomControl } from '$lib/party/tv-view';
	import { chipLocks, lockWords } from './queue';
	import type { PersonView } from '$lib/party/types';
	import { t } from '$lib/copy/en-tv';
	import Avatar from '$lib/components/enc/avatar/Avatar.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Chip from '$lib/components/enc/chip/Chip.svelte';

	interface HostChipProps {
		host: PersonView | null;
		locks: RoomControl[];
		sayLocks?: boolean;
		/** T-04's lock chip (DL-BLD-314): the padlock alone, only while a control is locked, the lock line its name. */
		lockOnly?: boolean;
	}

	let { host, locks, sayLocks = false, lockOnly = false }: HostChipProps = $props();
	const lockLine = $derived(lockWords(locks));
	// The sentence comes back in parts around the name, which is a node here.
	const isHost = $derived(host ? t.tv.host.is(host.firstName)[1] : '');
</script>

{#if host && lockOnly}
	{#if chipLocks(locks).length}
		<Chip surface="tv" bare class="host" data-host="" data-lock-only="" role="img" aria-label={lockLine}
			><Lock class="icon" aria-hidden="true" /></Chip
		>
	{/if}
{:else if host}
	<Chip surface="tv" bare class="host" data-host="">
		<Host class="icon" aria-hidden="true" />
		<!-- #5956: the initial sets its own size and line height (1) now; it took the chip's before, the same box. -->
		<Avatar aria-hidden="true" person={host} size="1.75rem" text="var(--enc-font-size-tv960-secondary)" />
		<span class="who"><b><bdi class="nm">{host.firstName}</bdi></b>{isHost}</span>
		{#if chipLocks(locks).length}
			<Lock class="icon" aria-hidden="true" />
			{#if sayLocks}<span class="locks">{lockLine}</span>{/if}
		{/if}
	</Chip>
{/if}

<style>
	:global(.chip.host .icon) {
		inline-size: 1.25rem;
		block-size: 1.25rem;
		flex: none;
	}
	.who b {
		color: var(--enc-color-text-primary);
	}
	.nm {
		display: inline-block;
		max-width: 7.5em;
		overflow: hidden;
		text-overflow: ellipsis;
		vertical-align: bottom;
	}
</style>
