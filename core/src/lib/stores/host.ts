// Whether this phone holds the host session, asked once per page load so a tab switch costs no request.
// /host forgets the answer when it unlocks or signs out.
// shortcut: old-UI shim for D-03; goes with the old screens' switch PRs.
let asked: Promise<boolean> | null = null;

export function isHostPhone(): Promise<boolean> {
	asked ??= fetch('/api/admin/session')
		.then((r) => (r.ok ? (r.json() as Promise<{ data?: { signedIn?: boolean } }>) : null))
		.then((b) => b?.data?.signedIn === true)
		.catch(() => {
			asked = null;
			return false;
		});
	return asked;
}

export function forgetHost(): void {
	asked = null;
}
