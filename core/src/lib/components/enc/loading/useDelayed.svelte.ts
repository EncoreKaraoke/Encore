// S-04 (gate claim 12): a skeleton never flashes. It shows only once loading has lasted `ms` (300 by default).
export function useDelayed(pending: () => boolean, ms = 300): { readonly current: boolean } {
	let shown = $state(false);
	$effect(() => {
		if (!pending()) {
			shown = false;
			return;
		}
		const timer = setTimeout(() => (shown = true), ms);
		return () => clearTimeout(timer);
	});
	return {
		get current() {
			return shown;
		}
	};
}
