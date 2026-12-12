// State a module keeps for one app, outside `getApp()` (#5459). Every slot lives in one WeakMap, keyed by the app or
// an object it owns, so a rebuilt app (or each test's own) starts fresh and the state goes with the app.
// On globalThis, by name, for player.ts's reason: server.ts and the SvelteKit bundle each load their own copy of a
// module, and an HTTP route and a socket must see one value. No imports: server.ts reaches the modules that use it.

const SLOTS_KEY = Symbol.for('encore.perApp');
const slots = ((globalThis as Record<symbol, unknown>)[SLOTS_KEY] ??= new WeakMap()) as WeakMap<
	object,
	Map<symbol, unknown>
>;

/** A slot for one owner's state. `slot(owner)` builds it with `init` on the first call for that owner, then returns
 *  the same value; `slot.drop(owner)` forgets it, so the next call builds it again. */
export interface PerApp<T> {
	(owner: object): T;
	drop(owner: object): void;
}

/** `key` names the slot across both bundles: one name, one slot. */
export function perApp<T>(key: string, init: () => T): PerApp<T> {
	const id = Symbol.for(`encore.perApp.${key}`);
	const slot = (owner: object): T => {
		let mine = slots.get(owner);
		if (!mine) slots.set(owner, (mine = new Map()));
		if (!mine.has(id)) mine.set(id, init());
		return mine.get(id) as T;
	};
	return Object.assign(slot, { drop: (owner: object) => void slots.get(owner)?.delete(id) });
}
