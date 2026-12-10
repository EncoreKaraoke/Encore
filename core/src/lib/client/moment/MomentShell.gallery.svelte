<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'MomentShell', title: 'MomentShell', surfaces: ['app'] };
</script>

<script lang="ts">
	// MomentShell (02 C16) as its screens draw it: S-02 error, S-03 not found, S-09 waking (with its shelves), S-11 full,
	// G-01's finding (icon and spinner), S-07 Party's over (the glowing sign, EndFacts, Keep and See your night) and
	// S-08 Removed, each in a phone-tall box so the pinned actions show where they sit.
	import { t } from '$lib/copy';
	import Button from '$lib/components/ui/button/button.svelte';
	import SkeletonShelf from '$lib/components/enc/loading/SkeletonShelf.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import EndFacts from '$lib/client/states/EndFacts.svelte';
	import MomentShell from './MomentShell.svelte';

	// The demo night's recap, as the server sends it (D-17).
	const night = t.host.endNight.nightLine({ songs: 14, singers: 6, cheers: 41 });
	const facts = { sang: t.state.ended.youSang('Valerie', 6), night, loud: { title: 'Mr Brightside', people: 9 } };
</script>

{#snippet back()}<Button block>{t.state.backToRoom}</Button>{/snippet}
{#snippet full()}
	<Button block>{t.join.full.retry}</Button>
	<Button variant="quiet" block>{t.join.full.start}</Button>
{/snippet}
{#snippet ended()}
	<Button variant="primary" size="action" block><Heart />{t.state.ended.keep}</Button>
	<a class="endlnk" href="#night">{t.state.ended.seeNight}</a>
{/snippet}
{#snippet removed()}
	<Button variant="primary" size="action" block><Back />{t.state.removed.start}</Button>
	<Button variant="quiet" size="action" block>{t.state.removed.joinAgain}</Button>
{/snippet}

<div class="demos">
	<div class="demo" data-state="error">
		<MomentShell icon={Alert} tone="err" title={t.state.error.title} text={t.state.error.body} actions={back} />
	</div>
	<div class="demo" data-state="not-found">
		<MomentShell icon={Search} title={t.state.notFound.title} text={t.state.notFound.body} actions={back} />
	</div>
	<div class="demo" data-state="waking">
		<MomentShell spinner busyLabel={t.state.waking.sr} title={t.state.waking.title} text={t.state.waking.body}>
			<div class="shelves" data-region="moment-skeleton" aria-hidden="true">
				<SkeletonShelf count={3} sub={false} label={null} layout="rail" />
				<SkeletonShelf count={3} sub={false} label={null} layout="rail" />
			</div>
		</MomentShell>
	</div>
	<div class="demo" data-state="full">
		<MomentShell icon={People} tone="late" title={t.join.full.title} text={t.join.full.body(20)} actions={full} />
	</div>
	<div class="demo" data-state="finding">
		<MomentShell
			icon={Wifi}
			spinner
			busyLabel={t.join.finding.sr}
			title={t.join.finding.title}
			text={t.join.finding.body('PINE42')}
		/>
	</div>
	<div class="demo" data-state="sign">
		<MomentShell sign={t.state.ended.title} glow text={t.state.ended.by('Alex', 'Sam')} actions={ended}>
			<EndFacts facts={facts} />
		</MomentShell>
	</div>
	<div class="demo" data-state="removed">
		<MomentShell icon={People} title={t.state.removed.title('Alex')} text={t.state.removed.body} actions={removed} />
	</div>
</div>

<style>
	.demos {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.demo {
		height: calc(var(--enc-size-row) * 10);
		overflow: auto;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
	}
	.demo :global([data-region='moment']) {
		min-height: 100%;
	}
	.shelves {
		display: grid;
	}
	/* S-07's See your night, as /ended draws it: a centred underlined link with a 44 px target. */
	.endlnk {
		justify-self: center;
		display: inline-block;
		padding-block: calc((var(--enc-size-tap-min) - 1lh) / 2);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-accent-add);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
</style>
