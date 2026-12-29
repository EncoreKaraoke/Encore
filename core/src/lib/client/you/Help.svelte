<!-- G-36 Help and about (/you/help): How it works, Privacy and Credits as disclosure rows, then the version, the
  room code (live, D-19) and one quiet The box's admin row, which opens the admin door (AdminDoor). Static: no
  fetch. -->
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
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { showCode } from '$lib/components/enc/qr/qr';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { pushSplit } from '$lib/client/shell/push/push-split';
	import { openSheet, openSheetCold } from '$lib/client/shell/history.svelte';
	import AdminDoor from './AdminDoor.svelte';
	import { ADMIN_DOOR as DOOR } from './admin-door';
	import DisclosureRow from './DisclosureRow.svelte';

	const h = t.you.help;
	// ENC-NGSET-011: Help's door is Profile's row.
	const PROFILE = '/profile';
	const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

	const code = $derived(party.room?.code ?? '');
	const doorOpen = $derived(page.state.sheet === DOOR);

	/** The admin door over this page: a shallow entry with no URL, one at a time (§11). */
	function openDoor(e: MouseEvent): void {
		e.preventDefault();
		if (!doorOpen) openSheet('', DOOR);
	}

	// Back (AR-42): the /profile entry it came from, else /profile in this one's place.
	let fromProfile = false;
	afterNavigate((nav) => {
		fromProfile = nav.type !== 'enter' && nav.from?.url.pathname === PROFILE;
	});
	function back(): void {
		if (fromProfile && hasAppEntryBefore()) history.back();
		else void goto(resolve(PROFILE), { replaceState: true });
	}
	// In Profile's right pane (ENC-NGSET-015) the split brings the heading, Back and focus.
	const split = pushSplit();
	$effect(() => {
		if (split) split.title = h.title;
	});
	onMount(() => {
		if (!split) focusPageHeading();
	});
	// D-32's `?state=admin-door`: in a fixture build, the door open on load, as it has no URL of its own.
	afterNavigate(({ type }) => {
		if (typeof __ENCORE_FIXTURES__ === 'undefined' || !__ENCORE_FIXTURES__) return;
		if (type === 'enter' && page.url.searchParams.getAll('state').some((s) => s.split(',').includes(DOOR)))
			openSheetCold(DOOR);
	});
</script>

<svelte:element this={split ? 'div' : 'main'} data-screen="G-36" class="g36" class:in-split={split}>
	{#if !split}
		<div class="top" data-region="page-head">
			<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button
			>
			<h1 tabindex="-1">{h.title}</h1>
		</div>
		<ScreenBanner />
	{/if}

	<div class="body" data-region="page-body">
		<div data-region="help-sections">
			<SettingsGroup title={h.groupHelp} level={2}>
				<DisclosureRow icon={Info} label={h.howLabel}>
					<ol>
						{#each [h.how1, h.how2, h.how3] as [lead, rest] (lead)}<li><b>{lead}</b>{rest}</li>{/each}
					</ol>
				</DisclosureRow>
				<DisclosureRow icon={User} label={h.privLabel}>
					<p>{h.privBody}</p>
				</DisclosureRow>
				<DisclosureRow icon={Heart} label={h.credLabel}>
					<ul>
						{#each h.credits as item (item)}<li>{item}</li>{/each}
					</ul>
				</DisclosureRow>
			</SettingsGroup>
		</div>

		<div data-region="about">
			<SettingsGroup title={t.room.person.about} level={2}>
				<div data-row="version">
					<SettingsRow label={h.version} icon={Settings} control={{ kind: 'info', value: version }} />
				</div>
				{#if code}
					<div class="code" data-row="room-code">
						<SettingsRow label={t.join.code.label} icon={Qr} control={{ kind: 'info', value: showCode(code) }} />
					</div>
				{/if}
				<div data-row="admin">
					<SettingsRow
						label={h.adminLabel}
						icon={Info}
						control={{
							kind: 'navigate',
							href: '/admin',
							// R5-49: the admin's first name as the value, none when the box doesn't know it.
							value: party.room?.boxAdmin?.firstName ?? '',
							onnavigate: openDoor
						}}
					/>
				</div>
			</SettingsGroup>
		</div>
	</div>
</svelte:element>

<AdminDoor open={doorOpen} />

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
	@media (width >= 37.5em) {
		.g36 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.g36 {
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-xl) * 2);
			margin-inline: 0;
			padding-inline: var(--enc-space-xl);
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
	}
	/* In Profile's right pane: the pane brings the gutters and width. */
	.g36.in-split {
		max-width: none;
		margin-inline: 0;
		padding: 0;
	}
</style>
