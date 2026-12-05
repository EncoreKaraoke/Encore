// shortcut: old-UI shim for D-03. The old home's host check (`isHostPhone`) went with G-05's switch; `/host` still
// calls this when it unlocks or signs out, and it goes with that page's switch.
export function forgetHost(): void {}
