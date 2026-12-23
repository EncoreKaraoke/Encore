# Red main: AT-CH-02/03 fails when the suite runs after 22:00 (Dec 23)

Blameless. #6108 added a server test that rested on the wall clock. It passed in its own CI run because that ran before 22:00 UTC.

## What was red

The core unit job on `acfb7b01f` (CI run 51447550277) failed one test: "AT-CH-02/03: 30 guests cheering: one cheers delta a second with the counts, and the total at the song end". #6108 merged at 19:24 UTC and its own run was green. This job ran at 22:14 UTC.

## Cause

The phase clock in `realtime/phases.ts` turns the night by local time, with the peak at 22:00 (`PEAK_AT`) and the day turning at 06:00. Between those hours the end of the test's song showed the night's phase card instead of Between. The phase card's payload has no `last`, so the check on the song's cheer total failed. Pinning the hour shows it: at 22:08 UTC the test fails under `TZ=UTC` and passes under `America/Los_Angeles` and `Asia/Tokyo`.

## Fix

#6150 sets the test's room to manual phases (`app.phases.setMode('manual', …)`), so the clock never turns the night. The test now passes under UTC, Los Angeles and Kolkata at the same hour. Each test file owns its app, so the mode doesn't leak. The check on the song's end also waited a fixed 300 ms for the TV's frame; it now waits on that frame itself, up to 2 s, so a loaded runner can't outrun it.

## What would have caught it

A server test that plays a song to its end should own the phase mode rather than take the clock's. A CI run under a time zone where it is past 22:00 local would catch the rest: for example, one unit job with `TZ` set 12 hours from UTC.
