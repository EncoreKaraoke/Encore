// G-37 Leave the room's answer (§5, §7): what the phone does next. See docs/FRONTEND.md#leave-log-out-delete-history-g-37.

/** `left`: the session is over (`not_joined` counts, it already was); `ended`: End the night closed this guest's night
 *  first (`410 room_ended`), so the phone goes to S-07's `/ended` (#4976). Any other refusal throws, for the confirm's
 *  Couldn't save. */
export function leaveOutcome(res: { ok: true } | { ok: false; code: string }): 'left' | 'ended' {
	if (res.ok || res.code === 'not_joined') return 'left';
	if (res.code === 'room_ended') return 'ended';
	throw res;
}
