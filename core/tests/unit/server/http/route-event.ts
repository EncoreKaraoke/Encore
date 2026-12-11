// A hand-built route event as the server hook hands it on: `locals.caller` is attached the same lazy way
// hooks.server.ts does it (#5427), so a test that calls a `+server.ts` handler directly reads the caller from
// the event's own cookies, as production does.
import { attachCaller } from '$lib/server/http/caller';

// NoInfer: a call site's `as never` must not make E `never`; E comes from the event passed in.
export function routeEvent<E extends object>(ev: E): NoInfer<E> & { locals: App.Locals } {
	const e = ev as E & { locals: App.Locals };
	e.locals ??= {} as App.Locals;
	attachCaller(e as never);
	return e;
}

/** `fn` as the hook runs it: each call's event gets its `locals.caller` first. */
export const hooked =
	<E, R>(fn: (e: E) => R) =>
	(e: E): R =>
		fn(routeEvent(e as object) as E);
