// The redesign's error vocabulary, shared by HTTP and the socket (03 §1.3, API-02).

export type ErrorCode =
	| 'bad_request'
	| 'not_joined'
	| 'not_found'
	| 'forbidden'
	| 'admin_only'
	| 'locked'
	| 'not_yours'
	| 'undo_expired'
	| 'stale'
	| 'room_full'
	| 'code_expired'
	| 'room_ended'
	| 'rate_limited'
	| 'cooldown'
	| 'cant_make'
	| 'pick_limit'
	| 'duplicate'
	| 'host_taken'
	| 'invite_expired'
	| 'bad_login'
	| 'offline_worker'
	| 'model_missing'
	| 'starting'
	| 'internal';

/** @knipignore Contract surface; its first caller is the D-item that moves an endpoint onto it. */
export interface ApiError {
	ok: false;
	code: ErrorCode;
	detail?: Record<string, string>;
	retryable: boolean;
}

/** @knipignore Contract surface; its first caller is the D-item that moves an endpoint onto it. */
export interface ApiOk<T = unknown> {
	ok: true;
	rev?: number;
	data: T;
}
