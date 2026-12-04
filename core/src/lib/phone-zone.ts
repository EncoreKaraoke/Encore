/** This phone's IANA time zone, as its socket reports it (`?tz=`): the room's clock for night phases when the box
 *  has no `TZ` (#2346, docs/SERVER.md#night-phases). */
export function phoneZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
