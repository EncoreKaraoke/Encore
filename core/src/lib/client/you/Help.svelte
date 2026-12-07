<!-- G-36 Help and about (/you/help): How it works, Privacy and Credits as disclosure rows, then the version, the
  room code (live, D-19) and one quiet The box's admin row, which opens the admin door as a shallow sheet with no URL of
  its own (AR-32). Open the admin area is a full load of `/admin`, a separate bundle (AR-03). Static: no fetch. -->
<script module lang="ts">
	// vite.config.ts `define`: package.json's version; absent outside a Vite build (the unit tests).
	declare const __APP_VERSION__: string | undefined;
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { showCode } from '$lib/components/enc/qr/qr';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import { focusPageHeading } from '$lib/client/shell/focus';
	import { closeOverlay, openSheet, openSheetCold } from '$lib/client/shell/history.svelte';
	import DisclosureRow from './DisclosureRow.svelte';

	const h = t.you.help;
	const YOU = '/you';
	const DOOR = 'admin-door';
	const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

	const who = $derived(t.box.adminWho(party.room?.boxAdmin?.firstName));
	const code = $derived(party.room?.code ?? '');
	const doorOpen = $derived(page.state.sheet === DOOR);

	/** The admin door over this page: a shallow entry with no URL, one at a time (§11). */
	function openDoor(e: MouseEvent): void {
		e.preventDefault();
		if (!doorOpen) openSheet('', DOOR);
	}

	// Back (AR-42): the /you entry it came from, else /you in this one's place.
	let fromYou = false;
	afterNavigate((nav) => {
		fromYou = nav.type !== 'enter' && nav.from?.url.pathname === YOU;
	});
	function back(): void {
		if (fromYou) history.back();
		else void goto(resolve(YOU), { replaceState: true });
	}
	onMount(() => focusPageHeading());
	// D-32's `?state=admin-door`: in a fixture build, the door open on load, as it has no URL of its own.
	afterNavigate(({ type }) => {
		if (typeof __ENCORE_FIXTURES__ === 'undefined' || !__ENCORE_FIXTURES__) return;
		if (type === 'enter' && page.url.searchParams.getAll('state').some((s) => s.split(',').includes(DOOR)))
			openSheetCold(DOOR);
	});
</script>

<main data-screen="G-36" class="g36">
	<div class="top" data-region="page-head">
		<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button>
		<h1 tabindex="-1">{h.title}</h1>
	</div>

	<div class="body" data-region="page-body">
		<div data-region="help-sections">
			<SettingsGroup title={h.groupHelp}>
				<DisclosureRow icon={Info} label={h.howLabel} helper={h.howHint}>
					<ol>
						{#each [h.how1, h.how2, h.how3] as [lead, rest] (lead)}<li><b>{lead}</b>{rest}</li>{/each}
					</ol>
				</DisclosureRow>
				<DisclosureRow icon={User} label={h.privLabel} helper={h.privHint}>
					<p>{h.privBody}</p>
				</DisclosureRow>
				<DisclosureRow icon={Heart} label={h.credLabel} helper={h.credHint}>
					<ul>
						{#each h.credits as item (item)}<li>{item}</li>{/each}
					</ul>
				</DisclosureRow>
			</SettingsGroup>
		</div>

		<div data-region="about">
			<SettingsGroup title={h.groupAbout}>
				<div data-row="version">
					<SettingsRow label={h.version} icon={Settings} control={{ kind: 'info', value: version }} />
				</div>
				{#if code}
					<div class="code" data-row="room-code">
						<SettingsRow label={h.roomCode} icon={Qr} control={{ kind: 'info', value: showCode(code) }} />
					</div>
				{/if}
				<div data-row="admin">
					<SettingsRow
						label={h.adminLabel}
						helper={h.adminHint(who)}
						icon={Info}
						control={{ kind: 'navigate', href: '/admin', onnavigate: openDoor }}
					/>
				</div>
			</SettingsGroup>
		</div>
	</div>
</main>

<ResponsiveSheet
	open={doorOpen}
	title={h.adminLabel}
	size="auto"
	data-ui="enc"
	data-region="admin-door"
	onclose={closeOverlay}
	footer={doorFoot}
>
	<div class="door">
		<Host aria-hidden="true" />
		<h3>{h.adminFor(who)}</h3>
		<p>{h.adminBody}</p>
	</div>
	<details class="key">
		<summary>{h.keyQ}</summary>
		<ol>
			<li>{h.key1[0]}<b>{h.key1[1]}</b>{h.key1[2]}</li>
			<li>{h.key2[0]}<code>{h.key2[1]}</code>{h.key2[2]}</li>
			<li>{h.key3}</li>
		</ol>
	</details>
</ResponsiveSheet>

{#snippet doorFoot()}
	<!-- `/admin` is its own bundle (AR-03): a full load, never a client-side navigation. -->
	<Button variant="primary" size="action" block href="/admin" data-sveltekit-reload
		><Host aria-hidden="true" />{h.openAdmin}</Button
	>
	<Button variant="quiet" size="action" block onclick={closeOverlay}>{h.backToParty}</Button>
{/snippet}

<style>
	.g36,
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	.g36 {
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	/* The About rows' hooks take no box, so each row is the card's own child and drawn as every C13 row is (no
	   divider of the card's on a wrapper). */
	[data-row] {
		display: contents;
	}
	/* §3: the room code in the sign face, never wrapping. */
	.code :global(.val) {
		font-family: var(--enc-font-family-sign);
		letter-spacing: var(--enc-font-tracking-caps);
		color: var(--enc-color-text-primary);
		white-space: nowrap;
	}
	/* §3's door block: dashed in the cheer colour, the host icon large. */
	.door {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border: var(--enc-border-line) dashed var(--enc-color-accent-cheer);
		border-radius: var(--enc-radius-lg);
		background: var(--enc-color-surface-base);
	}
	.door :global(svg) {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		color: var(--enc-color-accent-cheer);
	}
	.door h3,
	.door p {
		margin: 0;
	}
	.door h3 {
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	.door p,
	.key ol {
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.how`: the summary's own padding makes the row, a sheet body's gap above it. */
	.key {
		margin-top: var(--enc-space-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-row);
		padding: 0 var(--enc-space-md);
	}
	/* A tap target at least `size.tap-min` tall (DS-05). */
	.key summary {
		box-sizing: border-box;
		min-height: var(--enc-size-tap-min);
		padding-block: var(--enc-space-sm);
		cursor: pointer;
		font-weight: var(--enc-font-weight-semibold);
	}
	.key summary::marker {
		color: var(--enc-color-accent-add);
	}
	.key ol {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: var(--enc-space-sm) 0 0;
		padding-left: var(--enc-space-lg);
	}
	.key code {
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
	}
	@media (width > 37.5em) {
		.g36 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.g36 {
			margin-inline: 0;
			padding-inline: var(--enc-space-xl);
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
	}
</style>
