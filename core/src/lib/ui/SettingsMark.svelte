<script lang="ts">
	/* The marks only the settings scopes draw (#1468), kept out of `Icon`'s shared map so /tv ships none of them.
	   Same box and stroke as `Icon`, and always decorative: the chip or row it sits in carries the name. */
	let { name }: { name: 'user' | 'users' | 'server' | 'lock' | 'checks' } = $props();
</script>

<svg
	viewBox="0 0 24 24"
	width="1em"
	height="1em"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
	>{#if name === 'server'}<rect width="20" height="8" x="2" y="2" rx="2" /><rect
			width="20"
			height="8"
			x="2"
			y="14"
			rx="2"
		/><path d="M6 6h.01M6 18h.01" />{:else if name === 'users'}<path
			d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"
		/><circle cx="9" cy="7" r="4" /><path
			d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
		/>{:else if name === 'lock'}<rect width="18" height="11" x="3" y="11" rx="2" /><path
			d="M7 11V7a5 5 0 0 1 10 0v4"
		/>{:else if name === 'checks'}<path d="m3 17 2 2 4-4M3 7l2 2 4-4M13 6h8M13 12h8M13 18h8" />{:else}<path
			d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"
		/><circle cx="12" cy="7" r="4" />{/if}</svg
>
