<!-- The split view's area list (C-01 §3-§4, C-04 §3.1): the left column of every Room settings page, Tonight's
  "Ready for tonight" first with its "N to fix" (R2-15), then the Host row (C-23 lights it), the current area marked;
  a locked area reads "Locked" and still opens; The box last. The hub's own list, with helpers and values, is
  HubAreas. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { toFixOf } from '$lib/client/nowbar/from-party';
	import { device } from '$lib/client/device.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import { hostStateOf } from '$lib/client/drawer/controls';
	import { page } from '$app/state';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import { ADMIN_DOOR } from '$lib/client/you/admin-door';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import { areaGroups, HOST_HREF } from './areas';
	import { AREA_ICONS } from './area-icons';
	import { areaValues, hostRowOf, locksOf } from './hub';
	import { crateCount, loadCrateCount, revOf } from './crate-count';
	import { liveHost } from './host-now.svelte';
	import { takeHostHere } from './take-alone';

	interface Props {
		/** The current area's href (a child page passes its parent's, C-13 → /room/crates). */
		current: string;
	}
	let { current }: Props = $props();
	/** Each group's label id: the groups are role=group, named by their labels. */
	const uid = $props.id();

	const groups = areaGroups(true);
	const toFix = $derived(toFixOf(party.room, device.hiddenOn(party.room?.nightId)));
	// Each row's value or check tag, as the hub's (C-01 §4 Area list); they come with the room.
	const values = $derived(party.room ? areaValues(party.room, [...party.people.values()], toFix, $crateCount) : {});
	// Crates' count is the one value the room doesn't carry: read once per crate revision (#3528).
	$effect(() => {
		if (party.room) void loadCrateCount(revOf(party.room));
	});
	const locked = (control: string | null) =>
		control !== null && party.me?.capabilities[control as keyof typeof party.me.capabilities] === 'locked';

	// The Host group (C-01 §4, C-23 §3), after Tonight: the same row as the hub's. Yours opens Host controls; Take host
	// and someone else's open C-22 over the page, as on the hub.
	const live = liveHost();
	const host = $derived(live.current);
	const hostName = $derived((host && party.people.get(host.by.singerId)?.firstName) || t.singer.host);
	const hostRow = $derived(
		hostRowOf(
			hostStateOf(host, party.me?.singerId, () => hostName),
			locksOf(host).length
		)
	);
	function onHostRow(e: MouseEvent): void {
		if (hostRow.mine) return;
		e.preventDefault();
		void takeHostHere();
	}
	function onDoorRow(e: MouseEvent): void {
		e.preventDefault();
		if (page.state.sheet !== ADMIN_DOOR) openSheet('', ADMIN_DOOR);
	}
</script>

{#snippet hostGroup()}
	{@const here = current === HOST_HREF}
	<section class="group" data-region="areas-host" role="group" aria-labelledby="{uid}-host">
		<p class="gl" id="{uid}-host">{t.singer.host}</p>
		<ul>
			<li>
				{#if party.room}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a fixed Room settings path, HOST_HREF -->
					<a class="row" class:cur={here} href={HOST_HREF} aria-current={here ? 'page' : undefined} onclick={onHostRow}>
						{#if hostRow.icon === 'lock'}<Lock aria-hidden="true" class="ic" />{:else}<Host
								aria-hidden="true"
								class="ic"
							/>{/if}
						<span class="label">{hostRow.label}</span>
						<!-- R5-59: on Host controls itself the row carries no HOST tag; the page's status plate says it. -->
						<span class="end"
							>{#if hostRow.mine && !here}<Tag variant="host" label={t.host.badge} />{/if}<Back
								aria-hidden="true"
								class="chev"
							/></span
						>
					</a>
				{:else}
					<!-- Who the host is comes with the room, so the server draws a blank row of the same height: it never
						claims "Take host", and nothing under it moves when the row fills in (#2728). -->
					<span class="row" aria-hidden="true"><Host class="ic" /><span class="label">&nbsp;</span></span>
				{/if}
			</li>
		</ul>
	</section>
{/snippet}

<nav class="areas" aria-label={t.room.shell.areasNav} data-region="room-areas">
	<!-- Labels, not headings: this nav comes before the page's h1, so an h2 and h3s here put the outline out of
	  order. The nav keeps its name (areasNav). -->
	<p class="tt">{t.room.hub.title}</p>
	<!-- The values come with the room, which the server doesn't have, and one can wrap its row (People's "7 here, 1
	  away"). The groups take their place from the first paint but stay hidden until the room is here, so nothing seen
	  moves when they fill in (#2728). -->
	<div class="groups" class:wait={!party.room}>
		{#each groups as g (g.id)}
			<section class="group" role="group" aria-labelledby="{uid}-{g.id}">
				<p class="gl" id="{uid}-{g.id}">{g.title}</p>
				<ul>
					{#each g.areas as area (area.href)}
						{@const Icon = AREA_ICONS[area.icon]}
						{@const here = area.href === current}
						{@const v = values[area.href]}
						<li>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- shortcut: the area pages are C-02 to C-14's routes, not built yet, so resolve() cannot type them. -->
							<a class="row" class:cur={here} href={area.href} aria-current={here ? 'page' : undefined}>
								<Icon aria-hidden="true" class="ic" />
								<span class="label">{area.label}</span>
								<span class="end">
									{#if area.href === '/room'}
										<!-- Only the client has the checks and this phone's hidden ones, so the server claims nothing; the
									tag lands in a slot the server draws empty, so the label keeps its width and nothing moves (#2728). -->
										<span class="slot"
											>{#if party.room}<Tag
													variant={toFix ? 'warn' : 'ok'}
													icon={toFix ? undefined : Check}
													label={toFix ? t.room.sheet.toFix(toFix) : t.room.check.pill.ready}
												/>{/if}</span
										>
									{:else if locked(area.control)}
										<Tag icon={Lock} label={t.host.locked.tag} />
									{:else if v?.tag}
										<Tag variant={v.tag.variant} label={v.tag.label} />
									{:else if area.href === '/room/crates'}
										<!-- Its count is read after the room (#4103): a slot drawn from the first paint, so it lands in
										  place and nothing moves (#2728). -->
										<span class="val count">{v?.value ?? ''}</span>
									{:else if v?.value}
										<span class="val">{v.value}</span>
									{/if}<Back aria-hidden="true" class="chev" /></span
								>
							</a>
						</li>
					{/each}
				</ul>
			</section>
			{#if g.id === 'tonight'}{@render hostGroup()}{/if}
		{/each}
		<!-- The box (G-36 §8): The box's admin opens the admin door over the page (RoomShell mounts it). -->
		<section class="group" data-region="areas-box" role="group" aria-labelledby="{uid}-box">
			<p class="gl" id="{uid}-box">{t.room.areas.group.box}</p>
			<ul>
				<li>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- `/admin` is its own bundle (AR-03), never a client route -->
					<a class="row" href="/admin" data-sveltekit-reload onclick={onDoorRow}>
						<Info aria-hidden="true" class="ic" />
						<span class="label">{t.you.help.adminLabel}</span>
						<span class="end"><Back aria-hidden="true" class="chev" /></span>
					</a>
				</li>
			</ul>
		</section>
	</div>
</nav>

<style>
	/* The prototype's `.crnav`: the page title's row, then the groups one after another, each heading `xs` below the
	   card above it. */
	.areas {
		display: grid;
		align-content: start;
		min-width: 0;
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
	}
	/* Both set in base.css's heading face, as the h2 and h3s they were; the title keeps the phone's h2 tracking
	   (phone.css), the group labels the h3's own. */
	.tt,
	.gl {
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
	}
	.tt {
		display: flex;
		align-items: center;
		min-height: var(--enc-size-tap);
		margin: 0 0 var(--enc-space-lg);
		font-size: var(--enc-font-size-page-title);
		letter-spacing: var(--enc-font-tracking-display);
	}
	@media (width <= 22.5em) {
		.tt {
			letter-spacing: normal;
		}
	}
	.groups {
		display: contents;
	}
	.groups.wait {
		visibility: hidden;
	}
	.group {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.gl {
		margin: var(--enc-space-xs) 0 0;
		padding-inline: var(--enc-space-base);
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-text-secondary);
	}
	ul {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		overflow: hidden;
	}
	/* The divider is the row's own, inside its height (the prototype's `.setcard>*+*`). */
	li + li > .row {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* The prototype's `.setr`: a value too long to sit beside its label wraps under it, at the row's end. */
	.row {
		box-sizing: border-box;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs) var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-xs) var(--enc-space-base);
		color: var(--enc-color-text-primary);
		text-decoration: none;
	}
	/* The status tag, then the chevron, at the row's end (the prototype's `.setr .end`). It spans the row's height, so a
	   tag landing in it after load moves nothing (#2728). */
	.end {
		display: flex;
		flex: none;
		align-self: stretch;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-left: auto;
	}
	.end > :global(.tag) {
		flex: none;
	}
	/* Room for "N to fix" or "Ready" before either arrives. */
	.slot {
		display: flex;
		flex: none;
		justify-content: flex-end;
		min-inline-size: 5rem;
	}
	.row :global(.chev) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-text-secondary);
		transform: scaleX(-1);
	}
	.row :global(.ic) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-text-secondary);
	}
	.label {
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.3);
		min-width: 0;
		font-weight: var(--enc-font-weight-semibold);
	}
	.val {
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
	/* Room for the count before it arrives: three digits, as a room holds at most 200 crates (D-09). */
	.count {
		min-inline-size: 3ch;
		text-align: end;
	}
	/* The current area (C-04 §3.1): pressed fill, the add accent on its icon, black-weight label. */
	.row.cur {
		background: var(--enc-color-surface-pressed);
	}
	.row.cur :global(.ic) {
		color: var(--enc-color-accent-add);
	}
	.row.cur .label {
		font-weight: var(--enc-font-weight-black);
	}
</style>
