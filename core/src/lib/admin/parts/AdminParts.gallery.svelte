<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'AdminParts', title: 'Admin parts', surfaces: ['admin'] };
</script>

<script lang="ts">
	// 00-shell §6 (ENC-ADMA-004): the shared admin parts, each in every state a screen asks of it. Data follows
	// prototypes/app/shared/admin-data.js, as the admin fixtures do.
	import type { Worker } from '$lib/contract/state';
	import { t } from '$lib/copy/en-admin';
	import { Button } from '$lib/components/ui/button';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import Server from '$lib/components/enc/icons/Server.svelte';
	import AdminPage from './AdminPage.svelte';
	import StatusChip, { STATUS_KINDS } from './StatusChip.svelte';
	import DeviceBadge from './DeviceBadge.svelte';
	import ErrorLine from './ErrorLine.svelte';
	import NeedsYouRow from './NeedsYouRow.svelte';
	import WorkerRow from './WorkerRow.svelte';
	import FilterBar from './FilterBar.svelte';
	import { NativeSelect } from '$lib/components/ui/native-select';

	const NOW = Date.parse('2026-12-04T21:00:00Z');
	const iso = (minsAgo: number) => new Date(NOW - minsAgo * 60_000).toISOString();
	const all = { fetch: true, stems: true, align: true };
	const base = {
		machine: { host: 'Linux x86_64', platform: 'linux', cpus: 8, memGb: 16 },
		device: { kind: 'cpu' as const },
		lastSeen: iso(0),
		does: all,
		differs: 0,
		version: '0.1.0'
	};
	const WORKERS: { state: string; worker: Worker; differs: number; modelMissing: boolean }[] = [
		{
			state: 'working',
			differs: 2,
			modelMissing: false,
			worker: {
				...base,
				id: 'stage-gpu',
				name: 'Stage GPU',
				machine: { host: 'Linux x86_64', platform: 'linux', cpus: 16, memGb: 32 },
				device: { kind: 'gpu', gpu: 'NVIDIA RTX 3060', gpuMemGb: 12 },
				status: 'working',
				now: {
					jobId: 'j1',
					mediaId: 'm1',
					title: 'Valerie',
					signColour: 'pink',
					kind: 'stems',
					status: 'running',
					workerId: 'stage-gpu',
					stage: 'separating',
					pct: 42,
					since: iso(1),
					for: null
				}
			}
		},
		{
			state: 'idle',
			differs: 0,
			modelMissing: false,
			worker: { ...base, id: 'kitchen-laptop', name: 'Kitchen laptop', status: 'idle' }
		},
		{
			state: 'job-off',
			differs: 0,
			modelMissing: false,
			worker: { ...base, id: 'old-mini', name: 'Old mini', status: 'idle', does: { ...all, stems: false } }
		},
		{
			state: 'offline',
			differs: 0,
			modelMissing: false,
			worker: { ...base, id: 'attic-pc', name: 'Attic PC', status: 'offline', lastSeen: iso(135) }
		},
		{
			state: 'missing',
			differs: 1,
			modelMissing: true,
			worker: { ...base, id: 'study-mac', name: 'Study Mac', status: 'idle' }
		},
		{
			state: 'problem',
			differs: 0,
			modelMissing: false,
			worker: { ...base, id: 'den-box', name: 'Den box', status: 'problem', problem: 'out of disk' }
		}
	];
	const LONG =
		'RuntimeError: CUDA out of memory. Tried to allocate 1.20 GiB (GPU 0; 11.76 GiB total capacity; 9.81 GiB already allocated; 412.50 MiB free; 10.02 GiB reserved in total by PyTorch) while separating with htdemucs_ft at segment 7 of 12';
	const NEEDS = [
		{ level: 'no', title: 'No worker can make songs', line: 'New songs wait in the queue. Ready songs still play.' },
		{ level: 'warn', title: 'Storage is getting low', line: '4.1 GB free of 120 GB.' },
		{ level: 'info', title: 'A guest asked for help', line: 'Maya: "The TV has no sound."' },
		{ level: 'ok', title: 'Workers', line: '2 of 3 up.' },
		{ level: 'off', title: 'No worker has checked yet', line: '' }
	] as const;
	// Demo text, as the rows above: a gallery shows the parts, not the screens' copy.
	const DEMO = {
		offline: '1 offline',
		open: 'Open',
		emptyTitle: 'No workers connected',
		emptyBody: 'Songs that are already ready still play.'
	};
	const fl = t.admin.metrics.filter;
	const FILTER_BARS = [
		{ id: 'fb-none', count: fl.attempts(138), on: 0, open: false, more: true },
		{ id: 'fb-on', count: fl.attempts(74), on: 2, open: true, more: true },
		{ id: 'fb-alone', count: undefined, on: 0, open: false, more: false }
	];
</script>

<div class="demos">
	<section data-demo="page">
		<AdminPage
			title={t.admin.shell.rows.workers}
			sub="2 of 3 up · 1 offline"
			songsSwitch="library"
			back={{ href: '/admin', label: 'Admin home' }}
		>
			{#snippet headExtra()}<Tag variant="warn" label={DEMO.offline} />{/snippet}
			<span data-page-body></span>
		</AdminPage>
	</section>

	<section data-demo="status-chip" class="row">
		{#each STATUS_KINDS as kind (kind)}<StatusChip kind={kind} text={kind} />{/each}
		<StatusChip kind="info" text="Checking" spinner />
	</section>

	<section data-demo="device" class="row">
		<DeviceBadge kind="gpu" />
		<DeviceBadge kind="cpu" />
	</section>

	<section data-demo="error-line" class="col">
		<ErrorLine id="err-short" text="worker-lost: no heartbeat for 60 s" />
		<ErrorLine id="err-long" text={LONG} />
	</section>

	<section data-demo="needs-you">
		<ul class="col">
			{#each NEEDS as n (n.level)}
				<NeedsYouRow level={n.level} title={n.title} line={n.line}>
					{#snippet actions()}{#if n.level !== 'ok'}<Button variant="secondary" size="tap">{DEMO.open}</Button
							>{/if}{/snippet}
				</NeedsYouRow>
			{/each}
		</ul>
	</section>

	<section data-demo="workers">
		<ul class="col">
			{#each WORKERS as w (w.state)}
				<WorkerRow worker={w.worker} differs={w.differs} modelMissing={w.modelMissing} href="#workers" now={NOW} />
			{/each}
			<WorkerRow worker={WORKERS[0]!.worker} differs={2} modelMissing={false} href="#workers" now={NOW} compact />
		</ul>
	</section>

	<!-- FilterBar: nothing on (folded on the phone), two on and opened, and a primary filter alone. -->
	<section data-demo="filter-bar" class="col">
		{#each FILTER_BARS as f (f.id)}
			<FilterBar
				id={f.id}
				title={fl.title}
				count={f.count}
				moreLabel={fl.more(f.on)}
				moreOpen={f.open}
				primary={primary}
				more={f.more ? more : undefined}
			/>
		{/each}
		{#snippet primary()}
			<label class="field"><span>{fl.range}</span><NativeSelect><option>{fl.d7}</option></NativeSelect></label>
		{/snippet}
		{#snippet more()}
			<label class="field"><span>{fl.worker}</span><NativeSelect><option>{fl.allWorkers}</option></NativeSelect></label>
			<label class="field"><span>{fl.model}</span><NativeSelect><option>{fl.allModels}</option></NativeSelect></label>
		{/snippet}
	</section>

	<section data-demo="empty">
		<EmptyCard icon={Server} title={DEMO.emptyTitle} body={DEMO.emptyBody} />
	</section>
</div>

<style>
	.demos {
		display: grid;
		gap: var(--enc-space-2xl);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.col {
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
	}
	.field {
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
	}
</style>
