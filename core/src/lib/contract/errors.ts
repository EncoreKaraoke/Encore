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
	/** D-49: a banned song can't be queued; `detail.shame` is `'builtin' | 'custom'`. 403, not retryable. */
	| 'song_banned'
	/** NG-071 (5): Processing at once would sit below Songs in queue. `detail.floor` (box) or `detail.cap` (room). 409. */
	| 'below_queue_limit'
	/** #6103: an outside list's provider didn't answer, and nothing of it is cached; or (#6104) the lists service
	 *  itself didn't. 503, retryable. */
	| 'provider_down'
	| 'internal';

export interface ApiError {
	ok: false;
	code: ErrorCode;
	detail?: Record<string, string>;
	retryable: boolean;
}

export interface ApiOk<T = unknown> {
	ok: true;
	rev?: number;
	data: T;
}
