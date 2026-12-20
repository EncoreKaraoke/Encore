<!-- ENC-DS-008's three patched primitives on a dev-only story, for its probe and screenshots. DS-009's gallery
  (/components/enc) is the long-term home. -->
<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import * as InputOTP from '$lib/components/ui/input-otp';
	import { t } from '$lib/copy';

	let open = $state(false);
	let guide = $state('half');
	let code = $state('');
</script>

<main class="story">
	<h1>Primitives</h1>

	<section data-testid="story-dialog">
		<Dialog.Root bind:open={open}>
			<Dialog.Trigger data-testid="dialog-open">Open dialog</Dialog.Trigger>
			<!-- A caller's own style, with a duration of its own: the motion duration must still win (#2295 review). -->
			<Dialog.Content style="--story-probe: 1; transition-duration: 5s" closeLabel={t.state.close}>
				<Dialog.Header>
					<Dialog.Title>Leave the room?</Dialog.Title>
					<Dialog.Description>Your place in line is kept.</Dialog.Description>
				</Dialog.Header>
				<Dialog.Footer closeLabel={t.state.close} />
			</Dialog.Content>
		</Dialog.Root>
	</section>

	<section data-testid="story-toggle-group">
		<ToggleGroup.Root type="single" variant="outline" bind:value={guide}>
			<ToggleGroup.Item value="off">Off</ToggleGroup.Item>
			<ToggleGroup.Item value="half">Half</ToggleGroup.Item>
			<ToggleGroup.Item value="full">Full</ToggleGroup.Item>
		</ToggleGroup.Root>
		<ToggleGroup.Root type="multiple" spacing="sm">
			<ToggleGroup.Item value="a">Key</ToggleGroup.Item>
			<ToggleGroup.Item value="b">Guide</ToggleGroup.Item>
		</ToggleGroup.Root>
	</section>

	<section data-testid="story-input-otp">
		<InputOTP.Root maxlength={4} bind:value={code}>
			{#snippet children({ cells })}
				<InputOTP.Group>
					{#each cells as cell (cell)}
						<InputOTP.Slot cell={cell} />
					{/each}
				</InputOTP.Group>
			{/snippet}
		</InputOTP.Root>
	</section>
</main>

<style>
	.story {
		display: grid;
		gap: var(--enc-space-xl);
		padding: var(--enc-space-base);
		min-height: 100dvh;
		background: var(--enc-color-bg);
		color: var(--enc-color-text-primary);
	}
	section {
		display: grid;
		gap: var(--enc-space-base);
		justify-items: start;
	}
</style>
