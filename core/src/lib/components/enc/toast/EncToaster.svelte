<!-- The new screens' Toaster (02 C9, C-TST-01): one at a time, 5 s, bottom-centre above the dock. A layout mounts it
  lazily through whenToastNeeded ($lib/ui/toast), as the phone layout does today. Never on /tv (AR-06). -->
<script lang="ts">
	import { Toaster } from 'svelte-sonner';
	import { durations } from '$lib/design/tokens';
</script>

<Toaster
	visibleToasts={1}
	duration={durations.toast}
	position="bottom-center"
	offset="calc(var(--dock-h, 0px) + var(--enc-space-xs))"
	toastOptions={{ unstyled: true }}
/>
