<!-- ENC-NGW-005 (wide.md §4 Host, AT-W-17): the host's one-row header over the Line, "Last call ◯ Lock ◯". Last call
  is the room's (`PUT /api/room/phase`, as Night phases' row); Lock is the host's `line` lock (C-23's switch). Each
  switch applies at once; a refusal puts it back and says Couldn't save. The Line's label is the change's answer. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import { toast } from '$lib/components/enc/toast/toast';
	import EncSwitch from '$lib/components/enc/switch/EncSwitch.svelte';
	import { putLocks, withLock } from '$lib/client/host/host-controls';

	const host = $derived(party.room?.host ?? null);
	const lastCall = $derived(!!party.room?.lastCall);
	const locked = $derived(!!host && (host.all || host.locks.includes('line')));
	const online = $derived(party.connection === 'online');

	// The switch shows the tap at once; the room's delta settles it, and a refusal hands it back to the room's value.
	let call = $derived(lastCall);
	let lock = $derived(locked);

	async function setLastCall(on: boolean): Promise<void> {
		const res = await api.put('/api/room/phase', { lastCall: on });
		if (res.ok) return;
		call = lastCall;
		toast.fail(t.state.couldntSave);
	}
	async function setLock(on: boolean): Promise<void> {
		if (!host) return;
		try {
			// Lock everything locks the line too, so turning Lock off here turns it off; the single locks stay (D-40).
			await putLocks(withLock(host.locks, 'line', on), host.all && on);
		} catch {
			lock = locked;
			toast.fail(t.state.couldntSave);
		}
	}
</script>

<div class="hostrow" data-region="line-host">
	<span class="sw"
		>{t.room.phases.lastCall}<EncSwitch
			bind:checked={call}
			label={t.room.phases.lastCall}
			disabled={!online}
			onchange={(on) => void setLastCall(on)}
		/></span
	>
	<span class="sw"
		>{t.wide.lock}<EncSwitch
			bind:checked={lock}
			label={t.wide.lock}
			disabled={!online}
			onchange={(on) => void setLock(on)}
		/></span
	>
</div>

<style>
	.hostrow {
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: var(--enc-space-base);
		white-space: nowrap;
	}
	.sw {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
