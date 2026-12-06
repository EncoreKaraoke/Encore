// The phone's time zone, for the dates Your nights shows. See docs/SERVER.md#your-night.

/** The phone's zone, remembered from its last `?tz=` so a night's date is in it on first render. A zone name only,
 *  read back through `knownZone`. */
export const ZONE_COOKIE = 'encore_tz';

/** The IANA zone `tz` if `Intl` knows it, else null. */
export function knownZone(tz: string | null | undefined): string | null {
	if (tz && tz.length <= 64) {
		try {
			return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone;
		} catch {
			// An unknown zone.
		}
	}
	return null;
}

/** The IANA zone `tz` if `Intl` knows it, else the core's own. Anything else from the query string is ignored. */
export function zoneOrServer(tz: string | null | undefined): string {
	return knownZone(tz) ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
