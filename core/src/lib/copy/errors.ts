// AR-27: every error code to the sentence a guest reads. Components never show the server's own text.
import type { ApiError } from '$lib/contract';
import type { ClientErrorCode, NetworkError } from '$lib/party/api';
import { en } from './en';

type Detail = Record<string, string> | undefined;
/** Turns a PersonId from `detail` into a display name; undefined when the person is unknown. */
type NameOf = (personId: string) => string | undefined;

const ERROR_COPY: Record<ClientErrorCode, (d: Detail, nameOf: NameOf) => string> = {
	network: () => en.state.conn.chip,
	locked: (d, nameOf) => en.errors.locked((d?.host && nameOf(d.host)) || en.state.someone),
	undo_expired: () => en.errors.undo_expired,
	stale: () => en.errors.stale,
	pick_limit: () => en.errors.pick_limit,
	cant_make: () => en.errors.cant_make,
	rate_limited: () => en.errors.rate_limited,
	cooldown: () => en.errors.rate_limited,
	bad_login: () => en.errors.bad_login,
	duplicate: () => en.errors.duplicate,
	starting: () => en.errors.starting,
	not_found: () => en.state.notFound.title,
	room_full: () => en.join.full.title,
	code_expired: () => en.join.code.expiredTitle,
	room_ended: () => en.join.ended.title,
	offline_worker: () => en.box.maker.phone,
	internal: () => en.state.error.title,
	// shortcut: no screen shows outside lists yet (#6103); its design keys its own line.
	provider_down: () => en.state.error.title,
	// shortcut: no spec sentence for these yet; each screen that meets one may key its own in its group.
	bad_request: () => en.state.couldntSave,
	// Not retryable, so no "Try again".
	not_joined: () => en.state.couldntSaveShort,
	forbidden: () => en.state.couldntSaveShort,
	admin_only: () => en.state.couldntSaveShort,
	not_yours: () => en.state.couldntSave,
	host_taken: () => en.state.couldntSave,
	invite_expired: () => en.state.couldntSave,
	model_missing: () => en.state.couldntSave,
	// The steppers stop at the other limit, so only a race (the box cap moved) meets it.
	below_queue_limit: () => en.state.couldntSave,
	// D-49: the phone shows the shame popup, never this line. shortcut: until G-06 ships it, a refused Add reads as this.
	song_banned: () => en.state.couldntSaveShort
};

export function errorCopy(err: ApiError | NetworkError, nameOf: NameOf = () => undefined): string {
	// A code this build doesn't know (a newer server) or a missing one reads as `internal`, never a throw.
	const copy =
		(ERROR_COPY as Partial<Record<string, (typeof ERROR_COPY)['internal']>>)[err.code] ?? ERROR_COPY.internal;
	return copy(err.code === 'network' ? undefined : err.detail, nameOf);
}
