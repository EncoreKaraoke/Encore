<!-- ENC-NGW-009 (AT-W-26, r6 `spot-room`): Room in the centre column. The code, "<room> · N here", the join QR and
  Share link, who's here (People merges in: a row opens the person), then the Room settings door. The centre page
  around it, its head and back, is ENC-NGW-002's. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { PersonView } from '$lib/party/types';
	import { groupPeople } from '$lib/client/room/people';
	import { QUIET_ZONE, qrShape, showCode } from '$lib/components/enc/qr/qr';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import { toFixOf } from '$lib/client/nowbar/from-party';
	import { device } from '$lib/client/device.svelte';

	interface Props {
		/** For the tests: a browser's share sheet, else the clipboard. */
		share?: (url: string) => Promise<void>;
	}
	let { share = shareOrCopy }: Props = $props();

	const code = $derived(party.room?.code ?? '');
	// The (client) layout's: as the TV's QR, or none when only the box itself could open it.
	const origin = $derived((page.data.joinOrigin as string | null | undefined) ?? null);
	const url = $derived(code && origin ? `${origin}/join/${encodeURIComponent(code)}` : null);
	const shape = $derived(url ? qrShape(url) : null);
	const box = $derived(
		shape ? `${-QUIET_ZONE} ${-QUIET_ZONE} ${shape.size + 2 * QUIET_ZONE} ${shape.size + 2 * QUIET_ZONE}` : ''
	);

	const toFix = $derived(toFixOf(party.room, device.hiddenOn(party.room?.nightId)));
	const meId = $derived(party.me?.singerId ?? null);
	const groups = $derived(
		groupPeople(
			[...party.people.keys()].map((id) => party.personView(id)).filter((p): p is PersonView => p !== null),
			meId
		)
	);
	const people = $derived([...groups.here, ...groups.away]);

	async function shareOrCopy(link: string): Promise<void> {
		if (navigator.share) {
			try {
				await navigator.share({ url: link });
			} catch (e) {
				// Closing the share sheet is no failure.
				if ((e as Error).name !== 'AbortError') throw e;
			}
			return;
		}
		await navigator.clipboard.writeText(link);
		toast.info(t.qr.copied);
	}
	async function onShare(): Promise<void> {
		if (!url) return;
		try {
			await share(url);
		} catch {
			// As Add a screen's: the code on the page still works.
			toast.fail(t.room.addScreen.copyFailed);
		}
	}
</script>

<div class="roomv" data-region="room-view">
	<div class="roomid">
		{#if code}<p class="code" data-room-code>{showCode(code)}</p>{/if}
		<p class="here">{t.wide.room.here(party.room?.name || t.room.sheet.title, groups.here.length)}</p>
		{#if shape}
			<div class="plate" role="img" aria-label={t.qr.alt(showCode(code))}>
				<svg viewBox={box} aria-hidden="true"><path d={shape.d} /></svg>
			</div>
			<Button variant="secondary" onclick={() => void onShare()}>{t.wide.room.share}</Button>
		{/if}
	</div>

	<div data-region="room-people">
		<SettingsGroup>
			{#each people as p (p.id)}
				{@const chip = { ...p, name: p.id === meId ? t.room.people.you(p.name) : p.name }}
				<div class="row" data-person={p.id}>
					<SettingsRow
						label=""
						control={{ kind: 'navigate', href: resolve('/(client)/room/people/[personId]', { personId: p.id }) }}
					>
						{#snippet leading()}<SingerChip person={chip} size="md" showHost />{/snippet}
					</SettingsRow>
				</div>
			{/each}
		</SettingsGroup>
	</div>

	<SettingsGroup>
		<!-- As the phone's Room sheet: "N to fix" while Ready for tonight has checks to fix. -->
		<SettingsRow
			label={t.room.hub.title}
			icon={toFix ? Alert : Settings}
			control={{ kind: 'navigate', href: resolve('/room'), badge: toFix ? t.room.sheet.toFix(toFix) : undefined }}
		/>
	</SettingsGroup>
</div>

<style>
	.roomv {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	.roomid {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--enc-space-sm);
		text-align: center;
	}
	.code {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-display);
		letter-spacing: var(--enc-font-tracking-caps);
		white-space: nowrap;
	}
	.here {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	/* The squares stay ink on paper (C14). */
	.plate {
		width: var(--enc-size-tile);
		padding: var(--enc-space-sm);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-text-primary);
	}
	.plate svg {
		display: block;
		width: 100%;
		fill: var(--enc-color-text-on-paper);
	}
	.row {
		display: contents;
	}
</style>
