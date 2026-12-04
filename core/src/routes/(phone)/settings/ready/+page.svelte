<!-- READY FOR TONIGHT (proposal 39): six rows the host checks before guests arrive. Each is green, or red with one
	line saying what to do. Host only; its door is the first row of the room scope. docs/FRONTEND.md#ready-for-tonight -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import SettingsScope from '$lib/ui/SettingsScope.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import Icon from '$lib/ui/Icon.svelte';
	import { SETTINGS_SCOPES, type SettingsScope as SettingsScopeInfo } from '$lib/settings-scopes';
	import {
		LEGACY_READY_TIMEOUT_MS,
		legacyChime,
		legacyHeard,
		legacyReadyRead,
		legacyRecheck,
		type LegacyReadyRow as ReadyRow
	} from '$lib/ws/legacy-adapter';

	let { data }: { data: { rows: ReadyRow[]; tvAddress: string } } = $props();

	const scope: SettingsScopeInfo = {
		label: 'Ready for tonight',
		blastRadius: 'This box and its TV',
		chip: { icon: 'server', text: 'This box' },
		href: '/settings/ready'
	};
	// Seeded from the load, so the first paint already has every row and nothing below it moves.
	let rows = $state<ReadyRow[]>(untrack(() => data.rows));
	let checking = $state(false);
	let note = $state('');
	let showTvLink = $state(false);

	const POLL_MS = 400;
	async function read(): Promise<boolean> {
		const next = await legacyReadyRead();
		if (!next) return false;
		rows = next;
		return true;
	}
	/** Reads until no row is waiting, or a little past the checks' own timeout, so the page never hangs. */
	async function settle() {
		const until = Date.now() + LEGACY_READY_TIMEOUT_MS + 1_000;
		while (Date.now() < until) {
			await new Promise((r) => setTimeout(r, POLL_MS));
			if ((await read()) && !rows.some((row) => row.state === 'wait')) return;
		}
	}
	async function checkAgain() {
		if (checking) return;
		checking = true;
		note = '';
		// A 429 means a check ran a moment ago: its answers are still worth reading.
		await legacyRecheck();
		await settle();
		checking = false;
	}
	async function heard() {
		await legacyHeard();
		await read();
	}
	async function testSound() {
		note = '';
		const reason = await legacyChime();
		if (reason !== 'ok') {
			note =
				reason === 'mid-song'
					? 'A song is on. Play the test sound between songs.'
					: reason === 'no-tv'
						? 'No TV is open to play it.'
						: "That didn't reach the TV. Try again.";
			return;
		}
		note = 'Playing a chime on the TV.';
		await settle();
		// The Sound row now says how it went, so the note has nothing left to say.
		note = '';
	}
	onMount(() => void checkAgain());
</script>

<SettingsScope scope={scope} back={{ href: SETTINGS_SCOPES.room.href, label: 'Back' }}>
	<ul class="rows" aria-busy={checking}>
		{#each rows as row (row.id)}
			<li class="row" data-row={row.id} data-state={row.state}>
				<span class="dot" aria-hidden="true"></span>
				<div class="body">
					<h2 class="label">{row.label}</h2>
					<p class="status">
						{#if row.state === 'green'}<Icon name="check" />{/if}{row.status}
					</p>
					<!-- Advice, not a step: the badge, with the fix one tap away and in its name. The TV link, once
						shown, IS the fix, so the general line steps aside. -->
					{#if row.fix && row.badge && row.state !== 'green'}
						<details class="advice">
							<summary aria-label={`${row.badge}: ${row.fix}`}><Badge variant="warn">{row.badge}</Badge></summary>
							<p class="fix">{row.fix}</p>
						</details>
					{:else if row.fix && row.state !== 'green' && !(row.id === 'tv' && showTvLink)}
						<p class="fix">{row.fix}</p>
					{/if}
					{#if row.action === 'test-sound'}
						<Button variant="outline" size="tap" onclick={testSound}>Play a test sound on the TV</Button>
					{:else if row.action === 'heard'}
						<!-- shim: legacy-adapter. D-13's "Did you hear it?" answer; H-04's switch PR deletes this. -->
						<Button variant="outline" size="tap" onclick={heard}>Yes, I heard it</Button>
					{:else if row.action === 'tv-link' && row.id === 'tv'}
						{#if showTvLink}
							<p class="fix">Open <b>{data.tvAddress}</b> on the big screen.</p>
						{:else}
							<Button variant="outline" size="tap" onclick={() => (showTvLink = true)}>Show the TV link</Button>
						{/if}
					{:else if row.action === 'library'}
						<Button variant="outline" size="tap" href="/">Open Songs</Button>
					{/if}
					{#if row.detail && row.state === 'red'}
						<details class="detail">
							<summary>Details</summary>
							<code>{row.detail}</code>
						</details>
					{/if}
				</div>
			</li>
		{/each}
	</ul>
	<p class="note" role="status">{note}</p>
	<Button size="block" disabled={checking} onclick={checkAgain}>{checking ? 'Checking…' : 'Check again'}</Button>
</SettingsScope>

<style>
	.rows {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		gap: var(--step-12);
		padding: var(--step-12) 0;
		border-top: 1px solid var(--role-rule);
	}
	.dot {
		flex: none;
		width: 12px;
		height: 12px;
		margin-top: 0.4em;
		border-radius: 50%;
		border: 2px solid var(--role-ink-dim);
	}
	[data-state='green'] .dot {
		background: var(--ok);
		border-color: var(--ok);
	}
	[data-state='amber'] .dot {
		background: var(--warn);
		border-color: var(--warn);
	}
	[data-state='red'] .dot {
		background: var(--danger);
		border-color: var(--danger);
	}
	.body {
		min-width: 0;
		display: grid;
		gap: var(--step-4);
		justify-items: start;
	}
	.body p,
	.label {
		margin: 0;
	}
	.label {
		font-size: var(--type-title);
		font-weight: 700;
	}
	.status {
		display: flex;
		align-items: center;
		gap: var(--step-4);
		font-size: var(--type-body);
		overflow-wrap: anywhere;
	}
	.status :global(svg) {
		flex: none;
		color: var(--ok);
	}
	.advice summary {
		display: flex;
		align-items: center;
		min-height: var(--tap);
		cursor: pointer;
		list-style: none;
	}
	.advice summary::-webkit-details-marker {
		display: none;
	}
	.fix {
		color: var(--role-ink-dim);
		font-size: var(--type-body);
		overflow-wrap: anywhere;
	}
	.fix b {
		color: var(--role-ink);
	}
	[data-state='red'] .fix {
		color: var(--danger-ink);
	}
	.detail {
		font-size: var(--type-meta);
		color: var(--role-ink-dim);
	}
	.detail code {
		overflow-wrap: anywhere;
	}
	.note:empty {
		margin: 0;
	}
</style>
