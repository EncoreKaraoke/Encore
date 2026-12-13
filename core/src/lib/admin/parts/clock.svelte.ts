/** A page's "now" that moves while it is open, for its "{n} min ago" lines: `$derived(Date.now())` reads once (#5202).
 *  Call it while a component starts, as its timer stops with the component. */
export function ticking(everyMs = 30_000): { readonly now: number } {
	let now = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => (now = Date.now()), everyMs);
		return () => clearInterval(id);
	});
	return {
		get now() {
			return now;
		}
	};
}
