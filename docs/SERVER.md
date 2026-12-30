# Server, jobs and contract

Constraints that hold across the server, the job pipeline, the shared contract and the Python
worker. The narrative model is in [`docs/ARCHITECTURE.md`](ARCHITECTURE.md); this file holds the
rules a change has to respect and what goes wrong when it does not.

Paths such as `src/lib/…`, `src/routes/…` and `tests/…` are relative to `core/`; the worker's are under `worker/`.
A spec named `probe/…` or `flow/…` is under `core/tests/playwright/specs/`.

## The shared contract

### Contract boundary

`src/lib/contract` is the code the Bun server, the SvelteKit client and the Python worker all agree on.
Membership is decided by one test: **would two copies of this have to be kept equal?** If yes it belongs
here, whatever else it is — `src/lib/contract/process/readiness.ts` is a derived view concern and still lives
here, because a second copy would drift.

- **Pure.** No I/O, no DB, no clock, no DOM, no `$app/*`, no `$env/*`. Every module must be importable from
  a Bun process and a browser bundle alike, which is why colour tokens and surface hexes are pinned
  literals with parity assertions rather than reads of `src/app.css`.
- **The barrel is the only public surface**, and every re-export in `src/lib/contract/index.ts` must be
  RELATIVE. A `$lib/contract/…` spelling routes the barrel back through the alias that resolves to it; a
  `$lib/…` spelling inverts the dependency and makes the contract depend on its consumers.
- **Dependencies run one way, downward.** A module the base layer references cannot live in the config
  layer: that is why `TvBackgroundStyle` sits in its own leaf, since `PlaybackState` and `RoomSettings`
  both reference it and holding it in the settings module closes a cycle.
- **Names are the wire.** Type names, field names, event and command names, capability tokens and registry
  ids are matched as literal strings by guards and parsed as JSON keys by the worker. Renaming one is a
  cross-language change, never a refactor.
- **The queue's rules run on the server only, and stay pure.** `applyAndReseq` and `insertIndexFor` read only
  their arguments, never a clock or a random source, so one op on one room always lands in one place. State
  beyond the queue reaches a rule only through `Ordering`, whose fields are server-owned and broadcast.
- **Registries, not bare unions.** A flat id-keyed set goes through `makeRegistry`, so a stored value can
  be validated, one source renders every picker, and a new entry cannot ship without its accessor.
- **Untrusted input degrades per field; it is never rejected wholesale.** A normalizer takes the CURRENT
  value as its fallback base, so refusing one bad field cannot wipe an unrelated valid choice.

### Settings scopes

Three persistent layers plus one ephemeral lifetime. Every persistent layer is authoritative server state,
broadcast whole on `settings:changed` and included in `queue:sync` (`EffectiveSettings { global, room, profile }`);
a client never merges two events to learn the effective state. The scope narrative is in `docs/ARCHITECTURE.md` §7.

| Scope       | Belongs to       | The test for membership                                                                        |
| ----------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| **global**  | the deployment   | a box-wide limit or address: the join origin, the per-singer and phone caps                    |
| **profile** | the worker fleet | costs model weights, binaries or hardware capability ([the model profile](#the-model-profile)) |
| **room**    | one party        | two rooms on one core could genuinely want different values                                    |

All are read whole from `GET /api/settings`. A room's D-43 `RoomSettings` (`contract/settings.ts`) is also read on
its own with `GET /api/room/settings` (joined) and is `RoomSnapshot.room.settings`; `toRoomSettings` is the one
mapping from the stored row. A room is written with `PUT /api/room/settings { patch }` (D-31, D-43), one row per
change, answering `ApiOk<RoomSettings>`:

- **Who.** The phase times (`phasePeakAt`, `phaseLateAt`) need `canRoom('phases')` (C-07); every other key
  `canRoom('settings')`. Not joined is `401 not_joined`, a lock `403 locked` with `detail.host`.
- **How often.** Each phone gets 60 writes at once and one back a second (an `AddressBucket` per singer, D-44), far
  above anyone moving sliders, so one phone can't flood the room and the TV with deltas. Past it is `429
rate_limited` with `Retry-After`, and nothing is written.
- **What.** `patchError` checks each key against D-43's table (`WRITABLE`): an unknown top-level key, the read-only
  `queueOrder` (OD-07), `maxQualityRank` (the profile's) or a value out of range is `400 bad_request` with
  `detail.field`, and nothing is written. Inside a group (`tvLyrics`, `tvOnScreen`) a known field out of range is
  refused the same way (`tvLyrics.size`); an unknown field is ignored. `phaseLateAt` must be after `phasePeakAt`, the stored one counting.
  `upForGrabs`, `lyricsRomanization` and `lyricsTranslation` are their own columns (#3542). The Now singing card's
  `handoffMs` is gone (#5260): T-03 is D-37's Start wait, so a patch naming it is `400 bad_request`.
- **Side effects.** One broadcast, `settings:changed`, whose rebuild is the D-01 `room.patch` for everything the
  write moved (#5460): a patch carrying `upForGrabs` picks the lobby's songs afresh first, and a new `audioOutput`
  sends the sound check back to untested (D-13) and rebuilds the checks first, so both ride it. The rules are
  `saveRoomSettings` (`rooms/settings-service.ts`); the route parses, rate-limits and answers. The phase engine reads
  the times on every tick.
- **No column by name** (#3542): every write goes through a wire field, so a stored name the wire does not share
  (`lyricsLeadMs`, `tvReactions`, …) is `400 bad_request`.

The global scope is the box settings below, admin only. The model settings are the profile's own route,
`PUT /api/admin/profile`.

### Box settings

D-46 (`src/lib/server/admin/box-settings.ts`, `storage.ts`): each admin page reads and writes its own shape. Without
the admin session every route answers `401 not_joined`, or `403 admin_only` to a joined guest (D-03). A body with a
key the route doesn't take, or a value out of range, is a `400` and writes nothing.

- **Rules** (A-16). `GET /api/admin/rules` -> `Rules`: `perSinger` (Processing at once: 0 = no cap, up to 20, 10 by
  default), `floor` (the active room's `songsPerGuest`, `null` = No limit), `maxPhones` (0 or 4–40,
  the env cap while `maxPhonesFromEnv`), `upgrade` (the profile's `stems.autoUpgrade`) and `upgradeModel`. `PUT`
  takes any of `perSinger`, `maxPhones`, `upgrade` and answers `Rules`; `upgrade` saves through the profile. A
  non-zero `perSinger` below a numeric `floor`, or any non-zero `perSinger` while `floor` is `null` (`detail.floor`
  `none`), is `409 below_queue_limit` with `detail.floor`, and nothing is written (NG-071 (5): Songs in queue ≤
  Processing at once). The
  profile and the global settings are written in one transaction, so it is all or nothing: if either write fails,
  neither is saved and the answer is `500 internal`. A `maxPhones` while `ENCORE_MAX_PHONES` is set is `403 forbidden` with
  `detail.env: 'ENCORE_MAX_PHONES'`, and nothing is written.
- **Network** (A-14). `GET /api/admin/network` -> `NetworkInfo`: the join address, the addresses on offer (a saved
  one that is neither `ENCORE_PUBLIC_ORIGIN` nor the box's own reads as `proxy`), and the last check.
  `PUT { joinOrigin }` saves it (`''` is the default) and answers `NetworkInfo`; Undo is a second `PUT`. A saved
  proxy address is also kept in `global_settings.proxy_origin`, so it stays on offer once another is picked (#4899).
  The address the admin's own request reached the box at is offered too, as `here` (#5280, `hereOrigin`), when it is
  a private IPv4 (not loopback or link-local) or a `<name>.local`: inside a bridge container `joinCandidates()` is
  empty, and that request already took the path a phone needs. It is offered, never saved by itself; saved, it stays
  `here` rather than `proxy`. The Host it reads is the caller's, but only an admin sees it, and core's Host check
  (421) has already refused any name that isn't an IP, `localhost`, the join address or an allowed one.
  `DELETE /network` forgets it and answers `NetworkInfo`; `409 stale` while it is the join address.
  `POST /network/check` fetches `<joinOrigin>/health` (5 s, no redirects) and keeps the result as `lastCheck`.
  The admin's browser checks the same address with `HEAD /api/ping` (#5202), a SvelteKit route on the one server, so
  it has no listener or port of its own and passes the host allowlist like every request. It is open, since a browser
  on another origin sends no cookie (`no-cors`), and it answers an empty `204` with `cache-control: no-store` and
  nothing else: no version, runtime, room or host, which `/health` names. Only `HEAD`; route-walk lists it as open.
  Any well-formed origin is taken, not only the offered ones D-46 names: a proxy address is typed in, so it is in no
  list before it is saved.
- **Sources** (A-15). `GET /api/admin/sources` -> `SourcesInfo`: YouTube is ok while a connected worker can fetch
  (named in `by`, with a worker's yt-dlp warning and the newest rate-limited fetch of the last day), lyrics while
  one can align. Each `env` row's `perWorker` maps every saved worker's id to `null` until workers
  report those settings.
- **Storage** (A-13). `GET /api/admin/storage` -> `StorageInfo`: the parts of the media volume and `clearPreview`.
  `POST /storage/clear { expectBytes }` removes the made files of songs nobody used in 90 days, never a kept song
  or one in the line, through the retention pass's own eviction, plus the thumbnail cache. A local song's original
  and `meta/` stay; a fetched song's cached download goes with its made files, as eviction does. `expectBytes`
  more than 10 % off the server's figure is `409 stale` with the fresh `{ gb, songs, bytes }` in `detail`.
  `stopGb` reads 0 until the fetch path has a floor. The volume is walked asynchronously, so a large library never
  blocks playback or the sockets while the page reads it.

The sentinels are where an innocent edit does damage:

- **`PROCESSES_UNCAPPED === 0` means NO CAP.** It inverts every ordinary comparison, so it must be tested
  BEFORE any `count >= cap`: reached with `0`, such a test refuses the first request of every party.
- **`MAX_PROCESSES_PER_SINGER_CEILING` bounds the number itself**, not a party, so a fat-fingered value
  cannot persist as a de-facto uncapped limit that still reads like a limit. Uncapped is spelled `0`.
  `normalizeMaxProcesses` therefore REJECTS a negative rather than clamping it to `0`, and floors rather
  than rounds.
- **`ModelProfile.maxQualityRank` is the one deliberate exception to fall-back-to-base** (D-31, it moved off the
  room): a `null` or invalid ceiling means NO ceiling, because falling back to the current cap makes the cap
  unremovable; only an absent field keeps it. It also lowers only — raising it would name an engine no worker
  advertises and the job would sit queued forever.
- **`joinOrigin: ''` means "not declared"** and is returned as `''`, so a caller can tell cleared from
  rejected; clearing it must fall through to the env var, not be refused.
- **`null` means INHERIT for every ephemeral field**, never zero. `keyShift` rests at `0`; `background`
  and `guideLevel` rest at `null`, so a room wanting a permanent faint guide does not lose it at each song
  boundary. Read them through `effectiveGuideLevel` / the room fallback, never raw.
- **`local` is never a legal profile `fetch.source`** — it describes one media's bytes, so storing it means
  "download nothing, ever". It degrades on read as well as write.
- **`lyricsBall` and `lyricsHighlight` must be read through `resolveLyricsPresentation`** and never off
  the room. It clamps downward against TWO independent bounds — the profile's `align.mode` and the playing
  song's own `timing` — and answering the per-song question from the global alone paints the word
  treatment over an empty `words[]`, so the current line loses its accent. Unknown song timing does NOT
  clamp. The reel's size, font, case and row counts are read straight off the room, because routing them
  through the resolver would dilute what its `clamped` flag means.

### Colour tiers

Retired with the old screens (ENC-CLN-002): the OKLCH singer and stage tiers (`presentation/colors.ts`) and
the 48-stop palette (`presentation/player-palette.ts`, its registry JSON and generator) had no caller left once
the colour ring and the old TV went (#2177). A singer's colour is one of the design system's ten slots
(`--enc-color-singer-*`), whose contrast DS-17 measures (`core/tests/unit/design/contrast.test.ts`).

### Queue ordering and rotation

The queue is ONE stored ordered list and that list is the truth: `rotationSeq` is each entry's durable
position, mutated in place and renumbered contiguously, and nothing re-derives order from entry fields.
Rotation lives in `src/lib/contract/queue/rotation.ts`, the policies in
`src/lib/contract/queue/queue-order.ts`. Narrative: `docs/ARCHITECTURE.md` §4.

- **An ordering algorithm is an INSERT-POSITION rule, not a sort.** It answers "at what index does this
  newly-added song go?" and is consulted ONCE, at insert, in `insertEntry` and nowhere else. After that it has
  no authority over the song, which is what makes a later drag durable by construction — there is no
  re-derivation for it to fight.
- **Every insert rule must be PURE, TOTAL and DETERMINISTIC**, so a resend lands where its first send did.
  `insertIndexFor` clamps an out-of-range result so the rule stays total.
- **A rule gets state beyond the queue ONLY through `Ordering`**, whose fields are server-owned and
  broadcast. `lastSungAt` absent means never sung, which is NOT `0`, and is why it is a map rather than a
  field; a locally derived map or a locally rolled `shuffleSeed` orders the queue differently on every device.
  `least-recently-sung` ranks an unsung singer at `-Infinity`, so a room whose clock reads 0 behaves like one
  at a real timestamp.
- **`Singer.lastSungAt` is stamped at song START, not end**, so a singer's remaining picks drop behind
  everyone else's the moment their turn begins. It lives on the singer and not in `plays`, because that table
  carries no singer id: this records THAT someone sang and when, never what, which is what makes it safe to
  broadcast on the public roster.
- **`assignSeqs` runs NO policy.** The list leaves in the order it arrived, so calling it on an unchanged
  queue is a no-op and switching the room's algorithm re-sorts nothing already queued.
- **The queued rows are permuted among the slots they already occupy.** A playing or terminal entry keeps its
  slot and never occupies a queued index, so an insert can never displace the song on stage.
- **The turn on stage counts as one pick for its singer and its duet partner** (#4503, #4506). `insertEntry` reads
  both from the stored list into `Ordering.stageSingerIds`, so under `fair` and `least-recently-sung` a pick made
  while singing goes behind another singer's later add. A queued duet counts the same way, one pick for each of
  its two singers (#4522).
- **`line.move-mine` counts the singer's OWN waiting picks; `line.move` counts every waiting entry.** `line.move-mine` permutes
  one singer's songs among slots that singer already holds, so it can never jump another singer — a
  cross-singer move must be `line.move`, gated on the `line` room control. `line.play-next` is a `line.move` to
  index 0, first after the song on stage, or, while someone else's turn is On deck, to the slot right behind it
  (`toIdx`, set by `line-cmd.ts`), so Play next never fights the hold below. Counting a playing entry in either index
  space makes every index one short.
- **A song the TV cannot play is not sung.** `tv:telemetry` with `status: 'failed'` advances the room exactly
  as `ended` does, under the same entryId rule, but the server-owned `play-failed` op sets the turn `picking`
  (03 D-11) in the slot it already held. `nextPlayable` and `upNextAfter` skip it — the same
  held-slot rule as a song still processing — and the screens' `nextUpOf` (`lib/party/derive.ts`) skips a `picking`
  turn too, so no screen crowns a turn the TV will pass over, and the Now bar's `myStatusOf` follows it (#4789). One
  exception, on purpose: a song still being made (`preparing`, or `held` for a maker) keeps its slot as Up next and
  On deck (G-23, #3148, #3150; the TV prototype's `packed` moment), though `nextPlayable` plays a ready turn behind it
  if the song on stage ends first. Nothing moves it, which is the whole of "a failed song keeps its spot". The next
  song starts held at 0 behind the TV's Couldn't play notice (T-06's `fail.tv` band; a hold, not a pause, below); the TV's `resume` telemetry, naming that song, starts it, and a
  play/pause/skip/restart from a phone outranks the hold (key, guide and background do not touch it). A TV that loses
  the `resume` frame (a reload, a socket drop) never sends it, so the server starts the held turn itself after
  `HOLD_FALLBACK_MS` (the shared `SKIP_NOTICE_MS` plus 2 s), and only while THE TV is connected (`tvConnected`: the
  seat has a live socket, `TvSeats.hasLiveHolder`). A copy does not count, since its frames are dropped and it could
  never report that song failing. With no seated TV the room stays paused at 0 and no phone is told "You're up"; the
  seat's next hello (or a copy's `tv:claim`) starts it, from 0, with its own card, so the TV and every phone start
  together. A copy PROMOTED when the seat's grace runs out does not start it; a play from a phone does. The timer only acts on the
  song still held, so a lifted hold leaves it nothing to do. **A TV that comes back INSIDE the hold shows its "Now
  singing" card silent for up to ~2 s:** only the TV that raised the notice sends `resume`, so the returning one waits
  out the fallback, by design. Each timer is keyed by a hold NUMBER, not the entry: Try again lets one entry be held
  twice inside one fallback window, and the first timer must not start the second hold early.
- **A hold is not a pause on the wire (#5231).** While the song is held, `now.state` reads `paused` (it isn't playing),
  and `now.heldUntil` carries the hold's end (`playback.heldUntilMs`, `nowOf`); `now.pausedBy` is absent, since
  nobody sent it. The TV reads `heldUntil` to show the failure's Couldn't play over its scene, not Paused (FRONTEND.md
  "T-06 Notice band"). A person's play, pause, skip or restart ends the hold, so a pause during it drops `heldUntil`
  and carries its `pausedBy` as any pause does.
- **The singer's way back from a `picking` turn is owner-only.** `turn.retry` ("Try again") is one of the owner ops in
  `on-deck-ops.ts`, with no `-any` capability: another singer, the TV and a socket with no session are refused. It
  sets the turn `queued` and moves nothing, so the turn plays straight after the current song, ahead of whoever is On
  deck (who gets #14's "going first" line), or at once in an idle room, through `reconcileOnReady`. `turn.retry`
  counts `retries` (the retries spent); at `MAX_RETRIES` (1) the hub refuses it and the phone offers only Pick
  another, so a dead song plays at most twice: the first try and one Try this one again (DL-BLD-69). `line.swap` sets it `queued` and starts the count again for a
  DIFFERENT song; the same song on a `picking` turn spends a retry and is refused at the limit, exactly like a Try again. On a `picking` turn
  `line.swap` is owner-only too: its `line` gate on someone else's turn applies only to a `queued` one. Its optional
  `guideLevel` (the new song's, from Your songs; absent is the room default) is a preset, so it is checked like one
  and only the singer may send it. Those two ops are the only client ops that leave `picking`. Both `status` and
  `retries` are server-owned: a re-sent `line.add` keeps the server's values. G-25's Sing instead adds `dropTurnId`:
  the same singer's later waiting turn holding the new song leaves the line in the same op, so a refusal changes
  neither turn (#5439). Only a `picking` turn's swap may drop one.
- **Pick another plays in the same turn (D-11).** While the room is still held for a failure's notice, the failed turn
  is the one on stage: a `line.swap` of it to a ready song (either wire) runs `playSwapped`, which plays the new song
  at once and sets the held song, never started, back to `queued` in its own place. Once the held song has started,
  a swap waits in the turn's place like any other. A Try again never takes the stage this way. `nextUpOf`
  (`party/derive.ts`) never names a `picking` turn, so the TV's Next up passes over it while its row keeps its place.
- **The turn moment's line ops (D-37, `realtime/turn-moment-op.ts`).** All three are the sender's own, so no room control
  applies. `turn.ready` (singer or joined partner, `turnRight('ready')`) sets `QueueEntry.ready` and moves nothing; any
  op that moves the turn or changes its song (`move`, `line.move`, Play next, Not yet, swap, Try again) clears it, in
  the shared `applyAndReseq` (`clearReady`), and a turn that leaves On deck for any reason (another turn moved or added
  ahead of it) is cleared too, in `AuthoritativeState.applyQueueOp` (`onDeckOf`, `nextPlayable`'s next). `line.step-out`
  stamps `outAt` on every turn of the sender's in the line
  (refused `forbidden` with `detail.reason: 'on-stage'` while their song is on stage, `stale` with none): `inLine` is waiting and not out, and rotation,
  indices and On deck count only those, so an out turn keeps its song, prefs and stored slot but is never played. The
  snapshot keeps it in `turns` with `out: true` and no place or time, after the line, and `line.order` leaves it out.
  `line.step-in` puts them back at the END of the stored list in their order; its Undo token (kind `step-out`) is a
  step-in for the same singer while that turn is still out. An add while out does not step the singer back in: the
  new turn waits in the line, and `line.step-in` (and the phone's Get back in) still works while any turn of theirs
  is out (#4727). `line.move-mine` counts only their turns in the line, and refuses an out one `stale`.
- **`turn.you-up` (D-37).** When a turn's intro begins, or else when the TV confirms its start (`startedId`), the room
  channel adds `turn.you-up` to the frame of every phone of that turn's singer and of its joined partner (`partnerId`),
  once per turn on stage; never the TV. A phone of either that says `hello` or `resync` while that turn waits in its
  intro, or while it plays or is paused (`startedId` is the song on stage, #5347), gets it as a `turn.you-up` event
  after the answer, once per socket (`youUpFor`), since the delta went to the socket it had then (#4628). The ring
  logs neither.
- **You're up after this (#6237, `upAfterOf`).** While a song is on stage, the phones of the room's next playable turn
  (`onDeckOf`: a song still being made is passed over, as the player passes it), its singer and joined partner, have
  `me.upAfter: { turnId, afterTurnId }`, the song on stage being `afterTurnId`. It is state, not an event: a hello's
  or resync's snapshot has it again, and a line change, a song made or the stage moving on takes it back with a
  `me.patch` of `upAfter: null`. Every other singer's `me` has `upAfter: null`, never no key, so a resume's replay
  (whose `me.patch` is the whole `me`) clears a phone that was told before it dropped. Not while the song on stage is the night's last (`endAfter`, D-39) or the night is
  ending (D-23), and not to whoever sings the song on stage. The time left is `now`'s, which every phone has.
- **The intro and Start (D-37, `player-transport.ts`).** A phone that shows Start says so in its `hello` (`start: true`), and so
  does the new TV, which shows the intro (T-03). A song whose singer or joined partner holds such a phone, in a room
  with such a TV, waits, paused at 0, in its intro (`playback.introUntil`,
  `now.state: 'intro'`); `play.resume` from either of them (anyone else needs `playback`) plays it, stamps `startedAt`
  and sends no notice. At the end of the countdown (`autoStartSec`, or `TAP_ONLY_START_SEC` with "tap only") the server starts it
  itself, so a phone asleep never stalls the room. A duet with one singer here and the other not (G-24's "Partner not
  ready") waits at the countdown's end instead, looking again each second (#5162). The partner's return, or the lead's
  Sing it solo (allowed over a joined partner only here; DL-BLD-62 holds for a partner who is present), runs the
  countdown again from the start. After one more `TAP_ONLY_START_SEC` the song starts anyway, so a phone left awake
  still never stalls the room. That fallback is the conductor's default while the design rules on
  it (D-37 has only the phone send Start). With no TV connected when the countdown ends, nothing would be heard, so the
  turn holds in its intro, looking again each second, and a TV's return runs the countdown again from the start; a
  skip, or the singer's own Start, ends the wait (#4683). A song that comes on stage with no TV holds the same way,
  with no phone showing Start too (#5513): it waits paused at 0 in an intro with no count (`introUntil` already
  passed), and a TV's return plays it at once, or runs the countdown when a phone shows Start. A singer with no Start
  to tap (no phone showing it, or every one of the turn's singers away) is called instead (#5161): while a TV shows
  T-03 and another turn could play behind, the song waits in its intro for the room's `callWaitSec`, so a backing track
  never plays to an empty mic. `callWaitSec` is a party setting anyone in the room may change (whole seconds 0-30,
  5 by default; 0 plays at once, as with no call); nobody answering never moves the turn back. While it lasts, `now`
  says `calling` (`callingNow`, DL-BLD-315) so T-03 reads "Calling"; it goes the moment a phone of the singers shows
  Start (and no longer all away), and a hello or close that turns it rebroadcasts the room (`callTurned`, `ws/room-presence.ts`).
  shortcut: a restart in a call resumes it as a plain intro, without `calling`. A call never takes the lead-in path. A phone back in that time gets You're up and Start, and
  the host's play starts it at any time. With a TV, a room song, the last turn and a TV that shows no T-03 start at once, as before. A failure's
  notice hold is its own wait and gets no intro. A pause in the intro ends its countdown; another
  guest's `play.resume` after it, and any restart in the intro, put the song back at 0 in its intro with a whole
  countdown, so its singer still starts it (#4641); that resume plays nothing, so it sends no notice. Another
  guest's `play.resume` in a running intro starts nothing either: the countdown runs on. The host's starts the song
  now, running or paused, as does a play with no singer behind it. The singer's own resume is their Start; their
  own restart in the intro is not, and starts the countdown again like anyone's. "Move us later" is `line.let-others-first` on the
  turn in its intro, from its singer or partner: the turn goes back behind the next playable turn, whose intro begins;
  `stale` with nobody to let through, and once the song plays. Its ack carries an Undo (kind `move`) that puts the
  turn back on stage in its intro, and the one let through back at the front, while that turn is still in its intro;
  after that, or from anyone but its sender, `undo_expired`. `play.resume` of a song already playing is `stale` for a
  caller who may send it (the second of two Starts), and before the party has started it is `starting`
  (`partyStarted`, D-39: `detail.reason: 'not-started'`). While the night is ending (`stageHeld`, D-23) the countdown starts
  nothing; it looks again each second, so an Undo of End the night still lets the song start. The wait's end is kept
  in `playback_state` (`intro_until`, and `held_until_ms` for a failure's hold), so after a restart inside either wait
  `resumeWait` arms it again for what is left, at boot (`bind`), on a TV's hello and on every `reconcileOnReady`, and
  the song still starts by itself (#4087).
- **Remembered per song (D-37).** A D-01 `line.add` with no `keyShift`/`guideLevel` gets the ones from this person's
  newest finished performance of the song (`performances`, `performances_song_person_idx`); none leaves 0 and the room's
  guide default. A swap by the singer brings back their guide the same way.
- **`tv.canKey` (D-37).** The TV sends `tv:caps { canKey }` once its stage's sound is built (false with no `AudioWorklet` or no pitch
  shifter), again on each reconnect and seat move; only the seat's counts (#5048). Phones read it on the snapshot's
  `tv.canKey` (and its `tv.status` delta), sent with nobody on stage too, true until the TV says; every Key control
  reads that one value (#5645). `tv.keyChange` says how a key is heard: `live` while the TV can shift, `made` when it
  can't but a worker can make keys ahead (`queue:sync.canShift`, `WorkerHub.canShift`, the same 10 s grace as
  `canMake`), `off` when neither can (`keyChangeOf`). `now.canKey` carries the TV's answer for its own stage. A
  `line.step-out` refused on stage carries `detail.reason: 'on-stage'`.
- **The for-room op: "Everyone's up" is a label, not a second singer (proposal 41).** `{ op: 'turn.for-room'; id; on }`
  sets `QueueEntry.forRoom` (column `queue_entries.for_room`, default false). It is ABSOLUTE, like
  `turn.prefs`, so a resend is a no-op rather than a toggle, and the reducer touches a waiting entry only.
  `for-room-op.ts` gates it, in this order: an unknown entry; then the turn's singer ONLY, refused `only the singer
can change this entry` for anyone else, the host and an admin session included (03 D-04, DL-OWN-05); then waiting
  only, so nobody flips the song on stage; then `on` must be a boolean, rejected rather than coerced. There is no
  `-any` capability: another guest can neither make your song the room's nor take it back. Nothing else changes: `singerId` stays the
  guest who added it, so rotation (nothing in it reads the flag), the per-singer cap, cancel, Not yet, and key and
  guide ownership work as before, and `for-room.test.ts` plays one night under every queue order with and without the
  label and asserts the same order. The field is server-owned through every other door: the hub strips it from a
  client `add`, and a re-sent add keeps the server's value. It rides `queue:sync` and the turn's deltas as an optional
  field, so an older phone, which never reads it, just shows the singer's name.
- **The duet ops (D-07): a partner joins the singer's turn; it stays the singer's turn (OPEN-Q7).**
  `QueueEntry.partnerId` and `.duet` (`queue_entries.partner_singer_id`, `duet_state`, `duet_to`, `duet_expires_at`)
  are server-owned like `forRoom`: only `line.add { partner }` (an invite or an open call) and the `duet.*` QueueOps
  in the queue reducer set them, and the hub writes `by` (the session) and `expiresAt` (its clock + 2 min, R12)
  itself. `duet-op.ts` gates them (DL-OWN-11): invite, open and Sing it solo are the singer's, Sing it solo only
  while nobody has said yes (a joined duet's is `stale`, DL-BLD-62); accept or decline of
  an invite only `duet.to`'s; an open duet's accept anyone's but the singer's, first accept wins and the second is
  `stale`; the joined partner may `duet.leave` ("I drop out") and set the guide (`turn.prefs` with the key
  unchanged), and on a failed turn Try again (`turn.retry`) or Pick another (`line.swap`, G-25 §5, #5132; the first
  op wins), never the key preset or End song (`turnRight`). On stage the partner's own are the key (`play.key`), the
  guide (`play.guide`) and the intro's Start, never locked for them (DL-BLD-188 supersedes DL-OWN-11 for the song on
  stage); their pause, resume, restart and skip follow the room's rules like any guest's (`decide.ts`
  `sendsAsOwner`, #5337), so a `playback` lock or "Who can skip: The singer" holds them.
  **The partner's guide change sets it for the whole turn**:
  the TV plays one guide track, so there is one `guideLevel` per turn and no per-partner level. An invite expires
  (`duet-expiry.ts`, swept from `emitNowPlaying` and one timer per invite) at 2 min, or when its turn MOVES ONTO On
  deck: an invite made on a turn already On deck (a short line) keeps its 2 minutes. A turn that starts with its
  invite unanswered ends it (DL-BLD-61); one with its open call untaken plays solo with no notice. A partner or
  invitee who leaves the room makes the turn solo. A decline, an expiry, a start and a leave send the inviter alone
  the same `notice.duetDeclined`, no reason; a partner dropping out tells the room `notice.duetSolo`.
  `duet.ask` (#4515) runs the other way: anyone but the singer asks to join a waiting turn with no duet on it. It is
  stored as an invite with `asked`, `to` the asker, and the turn's singer answers it. It is refused (`stale`) while
  the turn's singer or the asker is singing now, or the singer is away. The asker may take it back (`duet.leave`,
  nobody is told). A no, an expiry, or the singer's own invite (to anyone but the asker) or open call replacing it
  sends the asker `notice.duetDeclined`. Rotation
  reads only `singerId`, so the partner's own turns keep their place. A joined duet's performance row records
  `partner_singer_id`/`partner_person_id`, cleared by the partner's Delete me. A partner who said "Don't keep my
  nights" is never written there (#2434), and opting out clears them from rows already written; tonight's recap
  still counts them from an in-memory hold (`NightLog`, the same rule as an opted-out singer's turns).
- **`DEFAULT_QUEUE_ORDER` is what an unconfigured room does**, so changing it re-orders every existing room
  that never chose. An unknown or de-whitelisted id degrades to it rather than throwing.

### Lyrics candidates and grading

`src/lib/contract/lyrics/lyrics.ts` is the authority and `worker/encore_worker/domain/lyrics/` mirrors it; the
shared-corpus parity guard holds the two equal. The acquisition model is `docs/ARCHITECTURE.md` §8.

- **Text quality and timing fidelity are INDEPENDENT axes**, which is why a song keeps a SET of candidates
  rather than one doc. Keeping the losers buys an upgrade path with no recompute: a late-arriving
  authoritative text is re-aligned from retained audio, with no re-download and no re-separation.
- **NEVER-REGRESS is a property of keeping everything, not of a check.** Because nothing is removed, adding a
  candidate can only improve or preserve what `pickBestLyrics` returns, so a line-level source arriving late
  cannot displace existing word timings the way a "latest wins" write would.
- **The worker's verdict decides WITHIN its report; the ranking decides ACROSS reports.** An align completion
  reports every document it wrote (retention must name them all) and marks each one its ladder did not publish
  `selectable: false`: retried, moved past, or — a job that found no lyrics — all of them. `lyricsRank` gives such
  an attempt 0, so it is kept for retention and a person's re-pick but never auto-selected; ranked as a peer, it
  was shown over the document the worker chose (review M3) — replayed over the alignment bench's run_align
  ladders, in 319 of 768 song-modes, 236 of them a wrong text the worker had declined. Absent means selectable,
  so stored rows rank as before. When nothing is showable and the pointer names a file a report withdrew (a
  re-run rewrote it with a rejected attempt), `setMediaLyrics` clears the pointer instead of showing the reject.
  A report also WITHDRAWS an earlier job's candidate for words its gate refused: a refused attempt writes
  nothing, so the worker names each stored document of those words (same label, same text) `selectable: false`,
  and the merge by ref replaces the stored entry — without it, a re-align that refused a text left the earlier
  job's document of it ranked, and shown, over what the re-align published (review W1 r2).
- **`textConfidence` is the WORDS' standing, `timingConfidence` their placement.** The worker derives the first
  from the text's tier — a claim (a provider sheet, an authored caption track, a paste) is `high`; a transcript
  and YouTube's machine track are `low` — and sends its timing grade only as the second. One field carrying both
  made a well-timed machine caption authoritative and ranked every line-synced sheet as a guess.
  **A `low` timing grade now counts as LINE timing in `lyricsRank`** (W6, worker review §3.7): the grade is an
  aggregate of the worker's per-LINE verdicts, so a `low` word document is one whose word positions nobody
  stands behind, and 4 (authoritative + line) outranks 3 for the same reason it always did — what you cannot
  sing to is a failure. It is the same judgement the TV makes row by row, where a `low` LINE renders without
  the word wipe (`lib/tv/lyrics.ts` `wipesWords`); ranking a document as word-timed while rendering it as
  line-timed was the contradiction this closes. **The transition the current worker reaches is 3 → 2, not
  5 → 4** (W6 review r1-spec-17): it writes a document-level `low` in exactly one case — a pin a wrong-text
  gate would have refused — and sends `vouched: false` with it, so both legs move together onto the
  unauthoritative rungs. 5 → 4 is reachable only for a document STORED BEFORE `vouched` existed, which is why
  the rule reads `timingConfidence` on its own rather than hiding inside `isAuthoritativeText`. A person's
  re-pick (a job carrying `pinnedText` / `pinnedRef`) is `high` whatever its tier: a human chose those words, as
  the old worker had it. So a re-picked machine track reads as "Captions", while a re-picked transcript is
  still no claim, because core never counts `asr` words as one.
- **`vouched: false` is a THIRD axis: a wrong-text gate read these words and did not vouch for them.** The
  worker's lexical doubt band, a pin whose lift its gate would have refused, and a text no such gate could
  read (`domain/lyrics/lexical.py`, W3 review r1–r2). `isAuthoritativeText` reads it, so such a document ranks
  under one a gate passed — the timing grade could not carry that, because the doubt band's grade is `medium`
  and `lyricsRank` reads only a `low` one (and before W6 read none at all, so a doubted word document tied a
  fully vouched one at the top rank). It is a
  field of its own because `textConfidence` already carries a second claim: `lyricsSourceLabel` reads
  `captions` + `low` as "Auto captions", so sending the doubt there showed an uploader's hand-authored caption
  track as machine-generated — a false statement about its provenance rather than about its words. SENT ONLY
  WHEN FALSE; absent (every stored row, every earlier worker, a withdrawn document whose gate never ran here)
  reads as vouched, since nothing can infer it, while a value core cannot read fails safe to `false`. Both a
  worker's
  report and a stored row are READ through `parseLyricsCandidates` (fail-safe on values it cannot read), never
  cast; the cross-language fixture `tests/unit/contract/lyrics/worker-align-contract.json` is written by the
  worker and holds the two sides to one reading.
- **A human override is layered ABOVE the ranking, never inside it.** `resolveLyricsRef` is the one place
  override-then-rank is defined, and both rank-derivation sites must route through it. An override naming a
  ref no longer in the set is IGNORED, so a stale pointer falls back to the ranking instead of blanking the
  overlay. `lyricsOverrideText` travels with its ref and is CLEARED when a different candidate is picked, or
  it re-times abandoned words over the human's choice.
- **TWO AXES, and only one may be thresholded.** `agreement` is a RANKING score, `coverage` is BASELINE
  COVERAGE and is the only axis the absolute wrong-song judgement may threshold. Coverage is immune to the
  size asymmetry between a full text and a partial transcript; the ranking score is not, so thresholding it
  convicts a correct candidate whose baseline heard only part of the song — which is the NORMAL case, since
  automatic captions suppress sung vocals.
- **The directional split is the point, so ARGUMENT ORDER is load-bearing.** Averaging the two directions into
  one symmetric number destroys the fingerprint of "right song, wrong version" — near-complete coverage of
  the audible words while much of the candidate is not audible at all. Swapping the arguments swaps coverage
  and fidelity.
- **ABSTENTION, not zero, is what makes a weak baseline safe.** Below `MIN_TOKENS_TO_COMPARE` distinct tokens
  the comparison returns `null`. An instrumental transcribes to almost nothing, and scoring that as total
  disagreement condemns a correct lookup: "I cannot tell" and "these differ" must never be the same answer.
- **Ranking is threshold-free and both halves run.** `SEQUENCE_WEIGHT` is EQUAL with the count-aware term
  because any other split is a coefficient nobody has measured, so it steers a comparison and can never on
  its own accept or reject anything. `SUSPECT_COVERAGE` answers the different, absolute question.
  `SUSPECT_COVERAGE` is a SYNTHETIC-corpus calibration — re-derive it once a real corpus exists, and rename
  the constant rather than re-point this name at another metric.
- **Tier 1 needs a dedicated bottom rung.** Demoting a suspect text's `textConfidence` alone drops it only to
  the rank of the baseline that convicted it, and the tie-break then PREFERS it, because it carries a numeric
  agreement where a baseline carries none.
- **Both languages must produce bit-identical doubles**, so the rank-score expression and its operand order
  must match, every intermediate staying an integer count. The token fold (NFKC, punctuation strip) must match
  too. The parity corpus's expectations are hand-computed integer `[numerator, denominator]` pairs, never
  output of the code under test, and every token in it must be a NAMED const — the Python mirror resolves a
  template literal by joining its `${NAME}` interpolations and silently drops bare text.
- **An overshoot past the end of the audio DEMOTES comparatively; it is not a hard cutoff**, and it is a
  FRACTION of duration rather than raw seconds, or it is lenient on a clip and harsh on a long track.
- **Automatic captions are a baseline and never a candidate, and a machine-translated caption track is
  refused outright** — it is fluent, long enough to clear the compare floor, and about the right song in the
  wrong language, so it would not abstain, it would vote confidently against every correct candidate.
- **Baseline preference order is only for choosing a fallback to SHOW**, never to weight grading, where every
  speaking baseline gets one equal vote.

### Lyrics fixes

The host can change a song's lyrics; guests can't (proposal 32). Every change is data on the media, never baked
into a worker's file, so it survives eviction and a remake (`src/lib/server/jobs/lyrics-edit.ts`).

- **A song that settled with no lyrics** keeps why, and A-12 Song fix says it (#3544).
  - The reason is the latest align attempt's `lyricsNote` (`latestLyricsNote`). A-12's `GET /api/admin/library/{id}`
    carries it as `lyrics.note` while the song has no lines; `/api/audit/{mediaId}` returns it to the host only.
  - In its place A-12 takes a pasted sheet: the save's `lines` adds each non-blank line in order (index 0, 1, …),
    pinned and re-timed like any fix, and the later align clears the reason.
  - Core keeps a worker's note only when it is one of `LYRICS_NOTES` (#1221). `asr-offline`: an offline worker
    whose whisper checkpoint isn't cached completes align once with no lyrics instead of failing it three times.
    `asr-babble`: whisper's transcript was not words, so the worker withheld it (#1288,
    [`arch/04-alignment.md`](arch/04-alignment.md) §5.6).
  - `probe/offline-lyrics.spec.ts` covers it: one align, the reason, A-12's sentence and a paste that aligns.

- **The state** is three columns on the `media` row, exported to `meta/<id>.json` with it: the pin
  (`lyricsOverrideRef`), the host's words (`lyricsOverrideText`) and `lyricsEditRev`, which counts changes. The
  row is written whole, so clearing one really clears it.
- **The whole-song nudge** is a fourth field, `lyricsOffsetMs`: how far the host moved every line, negative for
  earlier, on a 50 ms grid up to 3 s either way (`clampLyricsOffsetMs`, which also reads a stored value back). The
  TV subtracts it from the room's lead (`nudgedLeadSec`), so it applies live with no worker and the document stays
  where the words were timed. It takes no rev and no Undo entry, since the host taps it back, and it outlives a fix,
  an Undo and an eviction: a re-time that lands wrong by the same amount needs the same nudge.
- **New words get a new ref**, `derived/lyrics/<id>-edit-r<rev>.json`, pinned with the words. The align re-times
  them from the vocals stem through the ordinary pinned path (`pinnedRef` + `pinnedText`), so the machine does the
  timing. A fixed name per paste was why a second fix never reached a TV that had loaded the first: the overlay
  only fetches when the ref moves. A remake re-sends the pin, so the fix comes back.
- **The old line timings seed the re-time.** Dispatch also sends `pinnedFrom`, the document on screen (which
  `lyricsRef` still names until the re-time lands). A host changes which words, not when they are sung, so the
  worker (`align_text.seed_times`) pairs the pasted lines with that document's lines in order: equal, an edited
  line that still reads mostly the same, or a line rewritten in place keeps its old slot, and the paste is
  aligned as a line-timed claim, the way an authored caption track is. An ADDED line has no slot. In a document
  with no word timings the line spans are the provider's own and swallow nothing, so the added lines share the
  gap they left as claims. In an aligned one the line before may have swallowed the missed line's audio, so it
  keeps only its start and the two are decoded in one window, up to the next claimed start. A MOVED line (the
  same text as an old line the pairing left over, `_moved`) has no slot either, and nor does every line it
  crossed: the old slots are where the audio sang the old order, not where those words are (#1218). The lines
  around them keep their slots whole, so the moved lines are found between them; in a document with no word
  timings they share that span as claims. A line the host left
  exactly as it was (the same text, case and punctuation included, since the TV draws the sung line from its
  words) is written back with its old words verbatim (`_written`), unless the re-timed lines beside it now
  overlap its old span. With no such document, or under half the lines paired, the paste is decoded blind as
  before, which on two of the three in-repo songs trailed the automatic document's timing.
- **Eviction keeps a host's fix.** `evictDerived` frees every derived file but the fix's own document (pasted
  words only, small, left out of the cap's count too). The remake's dispatch sends it as `pinnedFrom` when
  `lyricsRef` is gone, so the fix is re-timed from its own line timings, not blind. A pin that names one of the
  song's fix documents by ref, with no pasted words, keeps that document too. Every other `<id>-edit-r*`
  document goes by id, named or not, so a fix that Undo or Back to automatic replaced after an eviction doesn't
  pile up: each song keeps at most one uncounted document. Undo to one of them times its words again. Deleting
  the song removes the kept fix too. The eviction pass lists `derived/lyrics` once (`editRefsByMedia`) and
  hands that listing to every song's count and eviction; one listing per song was quadratic in the library.
- **Every change keeps the state it replaced** (pin, words, rev) in `media_lyrics_edits`, one row each,
  the newest 20, never on the wire. Undo puts the newest back. If its document is still stored, it shows at once;
  if eviction took it, the words are timed again. A source pick is kept the same way, so it can be undone.
- **Back to automatic** clears the pin and words and shows the ranked choice. Ranking skips `manual`
  documents, because every fix stays in the candidate set and the newest would otherwise win again. With nothing
  automatic stored, the words are timed again with no pin.
- **Stale saves are refused.** A save names the `rev` it was made from (`LibraryDetail.lyrics.rev`); another rev
  answers `409 stale`, so two admins can't overwrite each other. shortcut: `rev` is not in D-46's request; it is
  optional, and a save without it is not checked.
- **Routes** (D-46), admin only, JSON-only and same-origin like every write
  (`src/lib/server/media/admin-lyrics.ts`):
  - `GET /api/admin/library/{id}` answers `LibraryDetail`: the song, its state, size, Keep, "made with", plays, open
    reports, remake options and its lyrics: the shown lines (200, or all with `?lines=all`), their source, the
    sources it has, the nudge and the rev.
  - `PUT /api/admin/library/{id}/lyrics { source?, offsetMs?, lines?: {index, text}[], rev? }` answers
    `{ undo, lineCount, rev, undoMs }` (`undoMs` is how long `undo` holds, which A-12's toast lasts) and sends a
    room `queue:sync`, so the TV picks up the new ref at once. `source`
    (`lrclib`, `captions`, `asr`) re-times that stored candidate; `null` is Back to automatic (shortcut: not in
    D-46, for the old song page). `lines` edits the shown lines by index: one past the end adds a line, an empty one
    drops it (up to 400 of 300 characters), and the whole text is re-timed. A source and line edits in one save are
    `400`. `offsetMs` (within ±5 s, stored on the 50 ms grid within ±3 s) moves every word with no re-time; a song
    with no lyrics document yet answers `409 stale` with `detail.reason: 'no-lyrics'`. A save that changes the words or the nudge closes the song's open reports
    (`fixed`, D-29, #4994).
  - `POST /api/admin/library/{id}/lyrics/undo { undo }` puts back what that one save changed, words and nudge, within
    10 s (D-46 kind (b)); `410 undo_expired` after, `409 stale` when the lyrics changed again since. The old song page
    offers Undo only during those 10 s after its own save.
  - A deleted song's open reports close when its delete finishes.

### Lyrics problem reports

A guest can say a song's lyrics are wrong; only the admin fixes them (D-29, `src/lib/server/songs/lyrics-reports-repository.ts`).

- `POST /api/songs/<mediaId>/lyrics-report {kind, note?, line?}`, joined. `kind` is `timing`, `words`, `wrong-song`
  or `other`; `note` is trimmed and at most 140 characters, counted as code points (`codePoints()`), so an emoji is
  one. `line` is the lyric line on the guest's card when they reported from `/turn` (#3632): trimmed, and cut to 200
  code points rather than refused, since the guest didn't type it. One open report per person per song: a second answers `409 duplicate` (a kept person counts as one across
  nights; a unique index on open rows holds it per singer). Each singer gets 10 writes a minute, one back every
  6 s (`takeWrite`, the per-singer write bucket): past that, `429 rate_limited` with `Retry-After: 6`.
- `GET /api/admin/library/reports` lists the open ones, newest first, and
  `POST /api/admin/library/reports/<id>/close {reason: 'fixed' | 'not-a-problem'}` closes one.
  `POST /api/admin/library/reports/<id>/reopen` is its Undo (D-46): within 10 s of the close, else `410 undo_expired`;
  `404` for a report never closed or whose song is gone, `409 stale` when the same guest reported the song again
  meanwhile. All three are admin only.
  Reopen (Undo) is D-46's.

### Registries and the quality ladder

Every flat id-keyed set goes through `makeRegistry`; the two-level separator registry in
`src/lib/contract/lyrics/separators.ts` is deliberately excluded, as is the computed colour palette.

- **The whitelist is a SAFETY boundary, not curation.** A phone can only pick from the fixed set, so a tap
  can never trigger an arbitrary multi-hundred-MB checkpoint download onto the shared box.
- **A model id is a stable TOKEN, never a checkpoint filename**, so upstream can re-host or rename without
  touching stored jobs or settings.
- **`rank` is REQUIRED on every model and lives on the model**, not in a parallel table. That makes "a
  whitelisted model silently ranks 0 and drops off the ladder" a compile error. Ranks are globally ordered
  ACROSS engines, and `qualityRank` returns 0 only for a pairing absent from the registry — a rank-0 pairing
  can never displace a known-good artifact, which is what makes de-whitelisting safe.
- **`isQualityUpgrade` is STRICT.** A missing current is an upgrade; equal or lower rank is not, so a
  re-process at the same quality is a no-op and a worse engine can never replace a better one.
- **Equal quality is an equal rank.** The `melband` engine (`stems:melband`: MLX on a Mac, #3965; torch through
  the zoo elsewhere, #6015) measured within 0.02 dB of `bs-roformer-1297`, so both sit at 35: neither
  re-separates over the other. Listed after roformer, it is never what the quality-ceiling search lands on. On
  CPU it runs at about 4× the song's length, which is why it is the background upgrade and not the first pass.
- **A Mac MLX worker's first separation is melband (#4060).** When a `stems` job goes to a worker that
  advertises `stems:melband-mlx` and the profile still holds the default `demucs`/`htdemucs` pair, dispatch
  sends `melband`/`melband-kim-vocal-2` instead (`settingsOn` in `dispatch.ts`). The #3955 bench on an M5 Pro
  ran it at about a tenth of CPU roformer's time with instrumental SI-SDR within 0.5 dB, and htdemucs is the
  worst-ranked pair. The pair is chosen per worker at assignment, so another worker's pick is unchanged, and
  the hub keeps the pair each stems job was sent: the completion is ranked by it even when the worker has gone
  or an override changed meanwhile, so the song records melband, and since melband ties the roformer upgrade
  at 35, no `stems-upgrade` is queued after it. A job given back goes to whichever worker is free and is
  ranked by what that one ran. "Test this worker" sends the same pair. A hand pick wins: a profile pair other
  than the default, the worker's own `stems` engine or model override, a pinned remake, or a quality ceiling
  under rank 35. The profile stores its whole pair, so a profile set by hand to htdemucs reads as the default;
  to keep a Mac on htdemucs, set that worker's own stems model. Routing ranks each worker by the pair it would
  be sent (`RouteFacts.on`), so a Mac's melband counts at 35 against another box's htdemucs at 10, and a
  catalogue that lists melband as not downloaded is passed over while another worker has its own pair. A
  built-in engine is not probed and always reads as downloaded (`adapters/catalogue.py`), so a Mac still
  fetches melband's weights on its first job, as any box does for its first htdemucs. The estimates read the
  runs of the pair each stems job was sent; a step not yet assigned reads the pair every connected separator
  would be sent, or the profile's in a mixed fleet.
- **`liveSelectable: false` means upgrade-only** and must never be offered as the live default.
- **Cost numbers are measurements on ONE box.** `rtFactor` is a ratio for UI estimation and NEVER a gate;
  `provenance: 'estimated'` must never be cited as evidence. Two traps: `cpuPrecision` REVERSES per
  checkpoint, so there is no global precision switch; and parameter count does not predict cost, because
  window geometry dominates, so nothing may be inferred from checkpoint size. `overlap` is an integer window
  count and is ABSENT where the engine's overlap is a fraction instead — one field name for two meanings is
  how a `4` gets passed where `0.25` belongs.
- **A checkpoint's weights are not covered by the project's package-licence clearance.** Check the model
  card before adding one.
- **An unverified ASR token is a process that fails at model load**, which is what the whitelist prevents;
  `params` is a published fact about a checkpoint and not a measured cost, so do not add an rtFactor there
  until someone has timed it.
- **Presentation registries carry the constraint they are checked against.** `needsWords` and `granularity`
  are load-bearing FIELDS the resolver reads, not documentation — adding a style must stay a registry entry
  rather than an edit to the clamp. A font stack must be LOCALLY available (no webfont, no CDN, since the box
  may have no route out) and must end in a generic family; letter case is `text-transform` only, so the DOM
  text, the per-word spans and the marker stay untouched.
- **The reel's size is a PERCENT of the computed scale, never an absolute.** A stored pixel size discards the
  viewport term and renders wrong the moment the TV's resolution changes. Its MIN equals the neutral point,
  because the neutral render IS the legibility floor after the `LYRICS_SCALE_BASE` fold, and every row-count
  and lead bound exists for the same reason. A negative lead clamps to 0: running the highlight BEHIND the
  audio reads as the overlay being broken.

### Membership and presence

`src/lib/contract/queue/membership.ts` is a pure three-valued policy over transport facts — `here` (live
socket), `away` (no socket, still counted, shown greyed), `gone` (grace expired, name back in the pool).

- **Who is IN THE ROOM is not who holds a socket.** Conflating them drops a singer seconds after their phone
  locks, while they are standing there holding a microphone.
- **The grace clock does NOT start when the socket drops.** It starts once the singer holds no pending songs,
  because a queued song is a stake in the room — and a self-liquidating one, since songs play or get skipped,
  so the clock always eventually runs.
- **A grace of 0 means "no grace once your songs are done"**, never "vanish the instant your socket drops".
  Pending songs hold a singer at every setting, which is what makes the clock meaningful at all.
- **The roster every sync carries is tonight's** (#3954, `tonightSingers` in `app-wiring.ts`): the singers who joined since
  Start the party (`nights.party_started_at`), plus any singer a turn names (its duet partner too) and any presence has a
  record of (the night's close forgets every record with no open socket). Before Start it is only those two. A guest from a past party is in none of them, so no phone receives
  their name; their row stays for history, recaps and Your nights, which read `nights`/`performances` and the
  `participants` table directly. The room's order reads this same roster's sing-history, so the server and the phones
  order alike, even for a singer adding their first turn of the night after singing earlier.
- **Never seen means not a member.** That is what keeps a restarted server's roster empty until phones
  reconnect rather than inventing members it cannot vouch for.
- **Away starts 60 s after the last socket closes** (D-20, `AWAY_AFTER_MS` in `realtime/presence.ts`), so a
  reload or a tunnel is no blip. The close schedules one membership refresh for then; the new client hears it as
  one `person.upsert` carrying `awaySince` (the drop time), and `singer:presence` rides along for the old stores.
  `ENCORE_AWAY_AFTER_MS` shortens it for p8.
- **A quiet open socket reads away too** (D-20, `QUIET_AFTER_MS`): every frame is a beat, the new client beats
  only while visible, so a locked phone whose socket stays open reads away 60 s after its last beat (the sweep
  notices within 20 s), with `awaySince` at that beat. Its next frame brings it back. While the socket is open
  it never goes past away; once it closes, a grace that has already run out lets it go on the next sweep.
- **`Person.sungTonight`** counts the singer's turns that finished (not skipped or failed), from the night log
  (`NightLog.finishedBy`), so someone who doesn't keep their nights reads 0, as on "Tonight".
- **A replayed op applies once for 10 minutes** (D-20, `realtime/op-ledger.ts`): the room's ledger answers a
  `clientOpId` it has already applied as a re-ack, then forgets it. A sender past 512 entries drops its own
  oldest, and past the room's 4096 the sender holding the most drops its oldest, so no burst, one phone's or
  several, pushes out a phone under its own cap (#4603). A replayed `cmd` (line, Undo, playback or react op) gets
  the first `ack` it was given, the same `rev` and Undo token, from the room's `AckMemo` for the same 10 minutes
  (D-08, ruling R3); a refused op keeps no answer, so it can be sent again. Both are keyed by room, the socket's
  own singer and `opId`, so an `opId` names one singer's op and another phone's of the same id is its own.
  Both are on disk too, so a restart keeps their 10 minutes: a phone resends an op it heard no answer to after core
  restarts (#5204), and it gets the first ack back rather than the op applied again (#5228). That ack's `rev` may be
  the old core's; the phone settles on `opId`. It has no Undo token: the token was signed by the old process's key,
  so it could only answer "Too late to undo", and the memo drops it from every ack it reads back at boot (#5278).
  They live in a sidecar, `op-ledger.sqlite` beside `encore.sqlite`
  (`realtime/op-store.ts`), not in the schema baseline, so an existing install boots without a reset. A missing
  sidecar is made, a damaged one is moved aside (`.corrupt-<ms>`), and one that cannot be opened leaves the ledger in
  memory only. Rows are written behind in one transaction on the line's own 250 ms window. Each write first writes
  the line's pending change (`flushPending`), since an op is recorded before it is applied, so the change lands
  first; while that write fails, the rows wait with backoff, so a restart never re-acks a change it lost (#5278). A
  graceful stop writes them right after the line's flush.
- **A late Add of a turn already sung is re-acked** (#4172): the ledger keeps an op for 10 minutes, and a
  phone resends its dropped Add whenever it is back. An Add whose turn the play log shows went on stage, and that
  is no longer waiting in the line, is acked with nothing applied, rather than booked again or refused as an id
  taken. A turn removed before it was sung leaves no such record. An Add whose turn is still waiting in the line
  (same singer and song) is re-acked with nothing applied too, so a resend the ledger forgot (a restart, past 10 min)
  keeps the turn's place and its key and guide (#5228).
- **A late Remove of a turn already gone is re-acked** (#4603): after a restart the ledger has forgotten it, and the
  turn is no longer in the line, so the line is as the phone asked. It gets `ok`, not `stale`, and nothing else:
  nothing moved, so the room is not re-synced. A turn still in the line keeps every check.
- **A replay from an ended night is refused** (#4027): a phone's queued `cmd` goes back with the `nightId` it was
  made on, and one that is not `nightOf` the room now gets `reject room_ended`, applied nowhere. The phone replays on
  the socket's open, before the server has said which night it is, so this is what keeps an offline Add out of the
  next night.
- **The party is full at the cap** (D-18, `phoneCap` in `singers/join.ts`). Everyone not gone holds a spot, so
  one opens when someone leaves or passes the grace. A phone online through End the night's close is last night's:
  it holds no spot and no name tonight, and isn't in tonight's roster (`roomMembership`, #4811). At the cap `POST /api/join` answers `409 room_full` with
  `detail.cap`; a kept person coming back to a seat they still hold is never refused. The cap is `global_settings.max_phones` (default
  20, 0 or 4–40), and `ENCORE_MAX_PHONES` overrides it (0 = no cap); while it is set, `PUT /api/admin/rules`
  refuses `maxPhones` with `403 forbidden` and `detail.env`. `GET /api/join/{code}` carries `full` and `cap`, from
  the same `roomFull` the join uses, so a phone sees the full room before it taps; the snapshot's `room.cap` too.
- **The policy map is not the published roster.** The room's socket handler (`lib/server/ws/room-presence.ts`) holds a `membership` CACHE in its closure, and
  that — not `presence` — is what the per-socket replies it builds carry: a snapshot's `queue:sync`,
  via its per-frame `listOnline`/`listAway`, plus the `singer:presence` broadcast. Every
  `queue:sync` built elsewhere omits `away` (#5240): `roomSyncOf` (`app-wiring.ts`; media ready, a maker change, `syncRoom`,
  an `upForGrabs` settings patch, `/api/me`, `/api/me/password`, the admin library's item route) reads
  `presence.online()` live with no away list, and `serverHub`'s syncs pass `listAway: () => []`. It
  is re-derived on socket edges, on a line `cmd` or its undo and on the 20s sweep, so anything that changes who is
  in the room OUTSIDE those must say so by calling `app.outbox.refreshMembership()`. An explicit leave is the
  live example: `presence.forget` deletes their record, but the leaver's own socket closing cannot refresh the
  cache (`disconnect` is a no-op for a record already deleted), so without the call the next snapshot — a TV
  reload, or its resync after a patch — re-advertises someone who went home and the television names them as in
  the room.

### Song profile and readiness

- **`songProfile` is ALWAYS written once the stems job completes, with every inner field nullable.** That
  shape is what lets the `stems` gate tell "not analysed yet" (record ABSENT → still processing) from
  "analysed, found nothing" (record PRESENT, nulls inside → FINISHED). Keying the gate on range DATA
  instead leaves a song whose vocal stem came back as digital silence permanently unsingable AND unable to
  re-process, because the re-process check reads `hasInstrumental` rather than the gate.
- **The gate does not require the profile record, deliberately.** The worker writes it beside the ready
  mark, so `stemStatus === 'ready'` already proves it ran, while requiring it makes every song processed
  before profiles existed unsingable forever. A wire-shape regression is caught loudly by the parity test,
  not silently by the gate.
- **"Done" means the step RAN, never that it produced output.** A genuine instrumental finishes with no
  `lyricsRef` and is a finished song. Media predating a gate carry no status for it, so an existing
  artifact counts as done and an upgrade cannot make a library unsingable.
- **Two questions, two names, and they must not merge.** `playbackRef` / `hasInstrumental` answers "what
  file do I load" (the TV player, the re-process check); `readyToSing` answers "is this song finished"
  (rotation, the library, the Ready group). Adding a step to the first makes a finished song re-process
  from scratch. The room snapshot's `Song.state` is the second question: a song whose stems are written
  while its lyrics step still runs reads `prep`, so no phone offers Play for a song rotation won't start
  (#5494). A Play on an idle stage that starts nothing answers `stale`, never a silent ack.
- **`isPlayable` requires the status AND the artifact key.** They are written by separate steps, and a
  status running ahead of its ref hands the player an empty source.
- **Readiness is gate-driven, never a single status.** One status only ever sees the first step, so a song
  mid-align matches neither ready nor queued and falls through to `unacquired`, offering a Sing button on
  an already-separated song. `failed` is deliberately not a `CatalogReadiness` member: a dead process
  settles back to un-processed, so the catalog's honest answer is `unacquired` and failure is a live event.
- **A range is only meaningful as a complete, ordered set**, so a partial or inverted one is discarded
  whole. **`loudnessLufs: null` means NOT NORMALIZABLE** — leave the level alone and never substitute a
  default, since 0 LUFS reads as a deafening master and attenuates the song into inaudibility. Loudness is
  validated against a measurable window rather than finiteness, because an out-of-window number is a bad
  reading and trusting one attenuates by a gain derived from noise.
- **`bpm` (D-26)** is the tempo, folded into 70–180. It is the worker's when it sends one. Otherwise core works
  it out from the song's onsets (`derived/visual/{id}.json`, the median gap between them) the first time the
  song is on stage, and stores it here. The profile has no `bpm` until then. `Now.beat` carries it to phones
  and the TV with the next 64 onsets from the start of the current minute, refreshed each minute while the song
  plays, and the energy envelope at 1 Hz (`realtime/beat.ts`). It also carries the record's three colours as
  `palette`, for the new TV's Song colours (D-44 `tvBehind: 'beat'`, #2558); a song with no picture has none.
- **`rangeOctaves` must span the same pair `rangeLabel` prints.** Both are rendered adjacent as one value,
  so measuring one over the percentiles and the other over the extremes shows a reader two numbers they
  cannot reconcile.
- **Adding a processing step is one entry in `GATES`** in `src/lib/contract/queue/gates.ts`, including its
  `MEDIA_STAGES` stop. A separate gate-id → stage map means registering a new gate in two places, and the
  second is the one nobody thinks to look for. A gate whose stop is a new stage also adds it to `MEDIA_STAGES`
  (`src/lib/contract/core/events.ts`); the gate's `stage: MediaStage` type refuses one that isn't there.

## Server, realtime and persistence

### Authority and the hub

One Bun process serves both SvelteKit and the WS hub, so room state lives in memory, is authoritative, and
broadcasts never wait on a DB read. The reconciliation model is in `docs/ARCHITECTURE.md` §3.

- **There is exactly ONE `EncoreApp`, held on `globalThis` and not in a module-level binding.** SvelteKit's
  production bundle is a separate module graph from `server.ts`'s, so a module-level instance split-brains
  the state — and in dev gives the two graphs separate in-memory databases. `server.ts` injects the real
  `Bun.serve` publish sink into that one app once, at boot, never per connection.
- **The server is the only writer of server-owned fields.** `rotationSeq` is re-stamped on apply and
  `addedAt` is server-owned; a client-supplied value for either is ignored, not trusted.
- **`reconcileOnReady` is the single decision point after every queue mutation** — auto-start on
  idle-plus-queued, self-heal a dangling `currentEntryId`, re-derive `upNext` — and its tail emits
  now-playing exactly once per command. A caller must not emit one as well.
- **`roomTopic(roomId)` is the tenancy boundary for broadcasts.** Every event for a room publishes to that
  topic and no other, and the id comes from the internal `rooms.id`. Publishing anywhere else is how one
  room's event reaches another room's clients.
- **Every command is gated in ONE place**, `validateCommand` in `src/lib/server/realtime/queue-refusals.ts`, against
  the room gate ([The room host](#the-room-host)): `roomRefusal(deps, control)` asks `canRoom()` for the actor
  against the room's opt-in host and its locks. With no host, or no lock on that control, every joined singer
  may; an unjoined socket never may. An admin session grants nothing here (API-07), and a socket never carries one.
- **What each control covers is one table (#5852).** `src/lib/contract/controls.ts` says which control each op asks
  for (`controlOf`), that your own song or turn is always yours but for a reorder of the whole line
  (`controlNeeded`), which song controls a singer or joined partner owns (`ownsControl`; a partner's include an
  intro or solo skip, a seek that lands in a gap), and Who can skip (`othersMaySkip`, every skip, break skips too). The hub, the player, `decide` and the line Undo gate by it, and the phone shows its locks by it,
  so a new control or op is one row there.
- **Who may change the line (03 D-04, `controlNeeded`).** `line.move` and `line.play-next` ask the `line` room
  control for EVERY turn, your own included: reordering the line is the line's to lock. `line.remove` and
  `line.swap` of your own turn ask nothing; of someone else's they ask `line`, and removing the one playing is
  `skip`. `line.move-mine` (your own picks among your own slots, D-38) is yours alone (`not_yours` for anyone else),
  asks no room control, and can never cross singers by construction. A failed (`picking`) turn has no grip: its
  `line.move-mine`, `line.move` or `line.play-next` is `bad_request` with `detail.reason: 'failed_turn'`. Its own
  current index, or a Play next of the turn already right behind someone else's On deck turn, is an ack with nothing
  applied and no token or notice. When a `line.move`, `line.remove` or `line.play-next` touches someone else's turn,
  the hub emits one `notice.line` (`HubDeps.notice`, wired to `app.outbox.roomChanged`) naming that turn's singer (`name`);
  your own turns emit nothing.
- **The new socket's line `cmd`s** (`line.add`, `line.move`, `line.move-mine`, `line.remove`, `line.play-next`,
  `line.let-others-first`, `line.swap`, `line.step-out`, `line.step-in`, `turn.prefs`, `turn.retry`, `turn.ready`,
  `turn.for-room`, `turn.surprise`, and the five `duet.*` ops) are
  translated in `realtime/line-cmd.ts` onto the hub's `runQueueCommand` and answered `ack` or `reject`
  (`not_joined`, `locked`, `not_yours`, `forbidden` (a step-out on stage), `stale`, `pick_limit`, `song_banned`,
  `cant_make` (a metadata-only song, #5051), else `bad_request`; each refusal carries its code). Every RoomOp is
  routed: `ws/room.ts` fails to compile on one that isn't (#5053).
- **On deck is held (proposal 14).** While its On deck card shows — someone else sings and it plays next — the
  room's next playable entry keeps its turn. Which entry that is has ONE rule, `heldEntryId`
  (contract/queue/on-deck-hold.ts), read by the server, the phone's pinned row and both sides' add placement:
  - a `line.move-mine`, `line.move` or `line.play-next` by anyone but ITS owner that would move it, or put a row in front of it, is
    refused with `on deck is held: <id>` — the moved row's owner included (last check in `entryOpRefusal`);
  - an `add` lands no higher than just after it under every queue order: `insertEntry` clamps the policy's index
    through `Ordering.heldId`, which the hub supplies and the phone predicts from the same rule;
  - its owner keeps every move. Not held in an idle room or for the current singer's own back-to-back song (no card
    shows). It STAYS while its singer's phone is locked or away (the owner's ruling, `HOLD_LIFTS_WHILE_AWAY = false`)
    and cannot stall the room: it ends when that turn starts (and can be skipped then), on its owner's Not yet, on a
    host remove (`remove` is never held), and when they leave (`doLeave` removes their queued songs).
    Changing the room's queue order mid-song re-places only future adds, never existing rows, so it cannot reorder
    past the hold; a later "re-sort on change" would have to respect it.
- **A lock never takes your own song from you.** Removing your own turn, swapping its song and `line.move-mine` among your
  own picks ask no room control, so a host's `line` lock cannot take a guest's song away; only moving a turn in the
  whole line (`line.move`, `line.play-next`) is the line's.
- **The actor identity is resolved from the session cookie at WS upgrade and is never client-supplied.** A
  wire `line.add` carries no singer: the server stamps the socket's own (`line-cmd.ts`), and the hub re-checks
  that the internal entry's `singerId` MATCHES it (`queue-refusals.ts`), or any socket could queue songs as anybody.
- **`status` is never accepted from the wire.** Only `src/lib/server/realtime/player.ts` applies a status
  change directly. Admitting one from a client lets it forge a second `playing` entry, write an
  off-vocabulary string, or retire a song whose process is still running.
- **A malformed frame is IGNORED, never fatal, and must fail validation BEFORE any property is
  dereferenced** — one bad message otherwise crashes the process. An unknown op is REJECTED rather than
  falling through a switch as `undefined`, which a caller reads as valid. A cosmetic control (`background`,
  `guide`) whitelists its value server-side and drops an unrecognised one rather than tearing down the
  socket; `null` is accepted explicitly and means "hand the song back to the room default".
- **The op ledger must only record on a path that actually applies the op.** Use the non-recording peek on
  a validation-failure path: recording an invalid, never-applied op means its resend is falsely re-acked
  instead of rejected.
- **Presence comes from the socket, never from the `participants` table**, which persists across nights; the daily sweep deletes a guest row idle for 90 days that is not online and holds no turn, duet or pause in the live queue, after the guest turn and playlist sweeps; each column naming it then takes or blanks its row at its [foreign key](#schema-and-migrations), and a cheer on the song on now held in memory is dropped (`NightLog.forgetGuests`).
  Presence and settings broadcasts are FULL SNAPSHOTS, because an idempotent snapshot cannot drift the way
  an add/remove stream can after a dropped frame.
- **Every ephemeral `PlaybackState` field is reset through the single `EPHEMERAL_RESET` object** in
  `src/lib/server/realtime/player-stage.ts`, spread at all of its reset sites — song advance, play-from-idle and
  `reconcileOnReady`'s song-start branch. Nothing rebuilds that object per song, so a field reset by hand at
  some sites and missed at one leaks the previous singer's choice into the next turn and the type checker
  cannot see it. Adding a field means one edit to that object; the two nullable fields reset to `null`
  (INHERIT), never to a concrete value. A song START spreads `songStart(entry)`, which is that reset with the
  entry's on-deck preset (`QueueEntry.keyShift` / `guideLevel`, set by the owner-only `turn.prefs` op) in
  place of the key and guide; an entry with no preset starts exactly reset.
- **`state.reorder()` returns null when the order is unchanged** and then touches nothing, which is what
  makes it safe to call from the playback path as well as from a settings write.
- **The store SELF-HEALS a persisted dangling `currentEntryId`**; there is deliberately no boot resync and
  no boot reconcile. Playback advances only from a line `cmd`, from `onMediaReady`, or from a manual
  play — a boot path that started a song would resume a party nobody is in.
- **`setPlayback` / `setPosition` drop `undefined` and non-finite values before writing.** Either persists
  as SQL `NULL` against a `NOT NULL` column and crashes the process asynchronously from inside the flush
  timer, far from the call that caused it.
- **Sub-second position precision survives in memory and on the wire, and is floored only at the
  persistence boundary.** Flooring earlier makes the first second of every song broadcast an exact
  `positionSec: 0`, which the guide's sync logic reads as an unambiguous rewind.
- **`now.positionAt` is the time of the seated TV's last report of the song playing on** (`state.positionAt`),
  else the snapshot's time. A seek, a pause or play, a new song or an intro clears the report's time. Stamped with
  the snapshot's time, the last report before a dropped socket told the TV's redial the song was back there, and
  the TV seeked back by the drop (#4191). The time is saved as `playback_state.position_at`, less the fraction the
  floored `position_sec` dropped, so a TV playing on through a core restart keeps its place too (#4192). Boot keeps
  it only for a song saved playing.
- **A TV report from before the playhead's last move is dropped.** `now.headRev` is the rev of the last seek,
  pause or play, new song or intro (`state.headRev`), and the TV echoes the one it played under on every
  `tv:telemetry`. A position report with an older one left the TV before the move reached it: it neither sets
  the position nor stamps `positionAt`. Kept, a report still on the wire undid a seek sent just after a pause
  (#4207). A report with no `headRev` (an older TV) applies as before. The rev is memory only, so after a
  restart a TV's older echo reads as current until its redial. An `ended` or `failed` under an older one is dropped
  too, so one on the wire when the host restarts or seeks the song skips nothing (#4650). The TV says it again under
  a move to no new place (a pause or play), and a Restart or seek plays the song there. Its report fired just before
  a seek's `seeked`, with its clock still at the old place, isn't sent.

**Boot order is load-bearing, and this is it:** open the DB and run migrations → migrate the storage layout
(wrapped, never fatal) → load settings BEFORE constructing the authoritative state, because the state reads
ordering from settings live → mint or adopt the active room → hydrate the runtime media catalog before
anything reads it → reconcile stranded readiness gates SYNCHRONOUSLY, so a stranded song is never observable
as stranded → fire the detached boot-maintenance passes, each isolated so one failure cannot skip the rest →
recover orphaned `assigned`/`running` jobs. Only then does `server.ts` start the reaper's tick loop.

The passes run while the server is already answering phones and the TV, on the same event loop. A pass that
walks the whole library with synchronous work per song (the `meta/` import's SQLite writes, the eviction pass's
byte count) gives the loop back every 16 ms (`slice.ts`, `slicer`), so no request waits behind the library
(#1297). On 3,000 songs the count alone had held the loop for 28 s. The import runs only into an empty `media`
table, decided before its first yield, so it never touches a row a request writes while it runs.
`probe/eviction-pass-responsive.spec.ts` boots on 3,000 made songs and requires every answer within 500 ms.
`docs/benchmarks/boot-passes/loop-delay.ts` (not a gate) measures how long the count holds the loop, sliced and not.

**Graceful shutdown** on `SIGTERM`/`SIGINT` flushes the authoritative state, stops the reaper, then stops
the server — and exits NON-ZERO on a failed flush, so a supervisor is never told a clean stop happened when
queue and playback state was actually lost.

### The socket protocol

`/ws?role=phone|tv` speaks the D-01 envelope (`src/lib/contract/socket.ts`, 03 §1.2). Every frame with a `t` passes
`parseClientFrame` before any field is read.

| Client sends                                  | Server answers                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hello {epoch?, rev?, start?, viewer?}`, once | The current epoch and a rev within the last 500 deltas: those deltas, in order. The same rev: nothing. Anything else (no epoch, another run's epoch, a rev past the ring): one `snapshot`. A phone also says whose room it holds (`viewer`, the singer id or `''`); when that isn't this socket's singer (a join, or another tab's session changed the cookie), it gets one `snapshot` whatever its rev (#3901). |
| `hb {t0?}`, every 15 s                        | `hb`, with `t0` and `at` (core's wall clock, the one `positionAt` is on) when it sent `t0`: the page times core's clock off it (#3586). Nothing else: there is no periodic resync.                                                                                                                                                                                                                               |
| `resync`, on a gap                            | One `snapshot`.                                                                                                                                                                                                                                                                                                                                                                                                  |
| `cmd`                                         | `react`, the line ops, `line.undo` and `play.*` run (`room_ended` for another night's `nightId`); those are every `RoomOp`.                                                                                                                                                                                                                                                                                      |

- **A `cmd`'s bounds (#4664).** Its `opId` and `nightId`, and every id its op carries (`turnId`, `songId`, `to`, an
  Undo's turn ids), are at most 64 characters, else `bad_request`. A refused `opId` that is too long is never echoed
  back. An Undo's `id` is a signed token, bounded at the signer's 4096. A `play.seek` to the song's end or past it
  lands a second before its end, paused, and the TV's `ended` from there moves nothing: only a Play plays it out, so a
  seek is no skip (#4538). Not at the end itself: the TV's element has ended there, and a Play would start it over
  (#6329). A TV whose file has ended anyway (a pause in the last second, a file shorter than its library length)
  never plays it from 0: on the Play it says `ended` again, and the song ends (#6344). A song of no known length takes
  the position as sent. Each singer has a burst of 100 `cmd` frames, then
  10 a second (`ws/room-ops.ts`); past that, `reject rate_limited`. A phone keeps a replayed op so refused, unannounced,
  and sends it again with its opId 200 ms later, doubling to 3.2 s until that op is answered otherwise (`party/ops.ts`,
  #4732). Another op's ack doesn't reset the wait. A `?role=` other than `phone`, `tv`, `admin` or
  `worker` is refused at the upgrade with `400`; no `role` is still a phone (`socketRole`).
- **A worker frame's text (#4664).** A `job:failed` `error` is cut to 2000 characters and a `job:reject` `reason`
  to 500, not refused: a dropped `job:failed` would leave its job waiting out the lease. A `job:progress` `stage`
  over 64 is refused (`validateWorkerMessage`).
- **`hello`'s `start` (D-37).** Every phone and TV hello sends `start: true` (`party/client.ts`): this phone shows the
  turn moment's Start and this TV the intro (T-03). A song waits in its intro for Start only when its singer's phone
  and a TV screen both say so (`contract/socket.ts`; any TV socket counts, a copy too).
- **The payload.** A snapshot's `room` is the D-01 `RoomSnapshot` and a delta's `d` is `Delta[]`.
  `realtime/room-snapshot.ts` builds a socket's room from today's state, filling the fields later D-items own with
  their "not built yet" value, each named with a `shortcut:` comment. `realtime/room-diff.ts` turns one room into the
  next (`room-delta.test.ts` checks that the real client store, given those deltas, lands on the next room).
- **The build (#4133).** A TV's and a phone's snapshot carry `build`: SvelteKit's build version of the client core
  serves (`build/client/_app/version.json`, read once at boot by `server/build-version.ts`; absent with no build). A
  new core's epoch is new, so every page gets a snapshot on its first frame after the restart. A page on another
  build reloads at a quiet moment, never while a song plays (`quietToReload`): the Android shell at T-01, T-02, T-09
  to T-11 or T-16; a browser TV, whose sound may block after a reload (T-07), only at T-01, T-02 or T-16. A phone
  moves on its next link, or back from the background, with no op awaiting its ack, no sheet up and no field in
  focus. Both count against the TV lazy screens' reload cap (`lib/reload-cap.ts`, two in five minutes); once it
  refuses a build reload, that page stops trying (`onceCap`).
- **Place and time (D-25).** Every waiting `Turn` carries `round` (its fair round, 1 to 5), `place`
  (1-based, null after the singer's first waiting turn or when `out`) and `etaMin`, from the same pure `party/derive.ts` `etaOf` a
  phone uses for a "You'd be" preview: what is left of the song on stage, plus each turn ahead's song, rounded up. A turn's numbers depend only on the turns ahead of it, so a reorder upserts the moved range.
  - `round` is the contract's `fairRoundsOf`, the count the fair insert itself uses: the turn on stage and a duet as
    partner each count as one pick, so the stage singer's next song is round 2. The first turn of round k is where a
    new pick of round k − 1 lands, which is what G-20's and T-02/T-13's round markers draw (#5675). `TvTurn` carries
    the same `round`. `place` keeps its own singer-only count, so a screen that reads it is unchanged.
  - The TV's `line.turns` is the first 6 waiting turns (not `out`) in play order, later rounds included, each with
    its `round`; `line.more` counts the rest (#5675, DL-OWN-27). The room snapshot's `turns` are in the same order.
    G-20's Everyone and T-02/T-13 place their Round markers with the contract's `roundMarkersOf`, over the order
    they draw, so an optimistic move on the phone re-places them as the server will.
- **Time to ready (#5160).** A turn whose song is being made carries `readyMin`: what is left of its running step,
  plus its later steps, plus the jobs ahead of it on the box's compute slots (`jobs/eta.ts` `readyInSec`, fed by
  `WorkerHub.readyIn` in dispatch order). Any unknown part (no history, no length, no worker, a job ahead past its
  estimate) leaves it off. A queued song keeps the earliest time it was given (`promiseOf`) and is `overdue` a minute
  after it passes, as a running step is; the promise starts over when the line moves the song back. Whole minutes
  (`readyMinutes`), so a turn's delta goes out only when its minute changes. T-05 reads the same figure and the same
  `overdue` (`tv/making.ts` `makingFactsOf`, `TvMaking.readyMin`), so the TV never shows a wait the singer's phone
  doesn't; it no longer shows D-16's 30-day typical time.
- **A TV's snapshot.** A `/ws?role=tv` snapshot's `room` is the D-21 `TvSnapshot` instead, so a reload rebuilds
  every TV screen from that one frame (TV-44). `tv/tv-snapshot.ts` builds it from the room as a TV sees it, and
  `tv/scene.ts` decides the scene as a pure function of room state. The QR opens the address this TV's own request
  reached the box at, by IP; the address printed beside it is the mDNS name once it resolves (`typedOrigin`, #1791).
  Each line turn carries its song's title and artist (`TvTurn.song`), and so does the stage (`now.song`), since D-21
  names songs only by id. Each rides only in the delta that names it (`tv.line`, `tv.now`), never in `tv.patch`, so
  no later patch in a batched frame can overwrite it.
- **A TV's deltas (D-21).** A TV keeps the `TvSnapshot` it last had, and each broadcast sends it `tv/tv-diff.ts`'s
  `tv.*` deltas from that: `tv.status` (the screen's own state, first), `tv.scene`, `tv.line` (with `nextUp`),
  `tv.here`, `cheers`, `tv.now`, `tv.notice`, `tv.ideas`, `tv.extras`, and
  `tv.patch` first for everything else (`people`, `room`, ...; `drop` names a part that went away). They coalesce like
  a phone's, and `tv.now` is the TV's `playback`, sent at once. Neither goes for the playhead playing on, only for a
  jump (`realtime/playhead-jump.ts`): a seek or a restart moves the playhead and nothing else, paused or playing. The
  ring logs the phones' deltas, so a TV that is behind gets a snapshot, never a replay. `tv:clock` still reaches the copies, and `tv:telemetry` is read as before.
- **The failed-song band (D-11, T-06, #2115).** When the song on stage fails, the turn's end (`onTurnEnded`,
  `failed`) has the hub hold a `fail.tv` notice naming its singer for the band's 5 s (`app.outbox.songFailed`), while the
  next song waits for that notice (the failure hold). It goes to the TV alone; the phones have their own (G-25).
- **The between-songs cards (D-21, #2672).** `tv/holds.ts` holds the scene for `phase` (T-09) when the night's phase
  switches, `featured` (T-10) when a crate becomes featured by hand or by its phase starting, and `so-far` (T-11) on
  `POST /api/room/night/show`, each for its `TvTimings` length. One shows at a time in the order asked, never over a
  song (one asked mid-song shows as it ends); a new phase change replaces a phase card and goes ahead of
  every waiting card, and a featured card goes right behind a phase card waiting or on show (the crate its phase
  featured); a featured card ends with its crate, or when another crate takes its slot (an unfeatured hand pick's
  phase crate, DL-BLD-96, #5265); the night's close clears them all. The hub sets one timer for the card's end, whose
  broadcast returns the TV to the lobby or the next card. A card asked before Start the party spends its time on T-01
  and never shows, since `scene()` returns `attract` first (accepted, #5271 nit 30).
- **The hand-off waits for the cards (#5264, DL-BLD-104).** As a song ends, `advance` asks the phases for a switch held
  for it (`songEnded`: a pick, a due switch, a prompt whose minute ran out) before it picks the next turn, so T-09 and
  any T-10 it brings are asked inside the hand-off. A card shows, and gets its end, on core's clock as the gap starts
  (`TvHolds.at`, run on every broadcast and as a turn would start), so a room with no TV ends it too. One card per gap
  while a turn would start (`nextToStart`'s test: not while the stage is held, as before Start the party, where the
  cards run back to back): T-09 first, and a T-10 behind it waits for the next gap. While the gap's card is on show
  (`TvHolds.due`), no turn starts (`nextToStart`, as End the night's Undo holds it); its timer reconciles, and the next
  intro begins. A person's Play in that gap ends the card on show (`endCards`) and starts the turn now; any card
  behind it keeps waiting. A song that failed with a card due gets no T-06 hold of its own: the card is the wait.
  A card cut short (another pick or an Undo replacing T-09, a second crate, or its crate unfeatured or deleted) hands
  the gap on: what replaces it shows now, and with nothing to show the hub reconciles at once, so the waiting turn
  starts (`TvHolds.cut`, #5351). The cards live in memory: a core restart loses the one on show and any waiting, and
  boot starts the turn they held, as `bind` reconciles an empty stage once (#5361, #5378).
- **The intro (T-03, D-37, #2112).** The hub hands `scene()` its own countdown end (`playback.introUntil`), so a song
  in its intro is the `intro` scene, with that end as `introEndsAt`, until the countdown ends and the hub publishes
  the song playing. An intro held past its count (G-24's partner not ready, End the night's hold) stays `intro`, on
  "Here we go", while `now.state` is `intro` (#5353). `now.forRoom` marks a room song ("Everyone's up"). A turn whose
  singer has no phone showing Start has no intro and goes straight to T-04 (#5361). T-03 counts to `introEndsAt`
  (`autoStartSec`, or 30 s for "tap only"); `timings` has no intro length (#5361).
  T-05's turn is the first in line (`waiting[0]`): while it is still being picked, T-02 shows, even with a song being
  made behind it (#5361).
- **The TV feed additions (D-47).** The snapshot also carries:
  - `screen`, the whole `TvScreenState`: name, `limit` (`ENCORE_MAX_SCREENS`, default 4, 0 = no cap) and
    `audioBlocked`. It goes out whole as `tv.status` whenever it moves; a TV never merges a half state. `copy: true`
    marks a full-stage screen that doesn't hold the seat (or a first paint, which has no socket yet): it plays
    nothing, makes no AudioContext and sends no `tv:telemetry`. A fixture room's screen never carries it.
  - `cheers` (T-04's lane), the song on stage's D-06 `Cheers` with who sent each burst and `senders`, only while a
    song is on stage and someone cheered; each burst's person is in `people`. It goes out as D-06's own `cheers` delta, ahead of
    `tv.now` so it rides with the `tv.patch` that names its people; `people: 0` with no bursts drops the part.
  - `scenePayload`, the scene's server times (`introEndsAt`, `endsAt`, `reelStartedAt`) and facts
    (`tv/scene.ts` `scenePayload`), sent with every `tv.scene`, so a reload mid-hold resumes at the right second. The
    finale's `cards` drop each card with nothing true to say. `making` (T-05, also at the snapshot's top level) is
    the song being made for the turn T-05 shows (`tv/making.ts` `makingTurnOf`): with nothing on stage, the first
    turn in line while its song is being made, or for 3 s after its making failed (`FAILED_HOLD_MS`, from the
    failed job's `updatedAt`; `tv/making.ts` `makingFactsOf` gives the end). One scheduled republish then moves the
    TVs to the lobby. The rotation is unchanged: it starts the next ready turn, so T-05 shows only while nothing else
    can sing. A held song (D-12) is T-02's.
    `making` carries the song's title, artist and singers, and its step rows from its jobs. Each step is a live
    job's status (ready is done, assigned or running is working, otherwise next); a fetch never enqueued isn't
    listed; the step whose job failed last is `failed`, with nothing after it. `readyMin` is the song's own
    wait, the turn's `readyMin` (Time to ready, #5160), absent when the box can't tell or the making failed.
    `overdue` is set while a live step's `etaSec` is `ETA_OVERDUE` or a queued song is past its promise, the same
    figure the phone's "Taking longer than usual" reads.
  - `timings`, the holds as server constants (`TV_TIMINGS`).
  - `featuredCrate`: at most 3 songs, each ready and not sung tonight, and `by` (who featured it, else the crate's
    maker), from `tv/featured.ts`. It rides in `tv.ideas`, `null` when it went away.
  - `room.endAfterTurnId`, and `lastSong` on that turn's row (D-39).
  - `now.lyricsUrl` is `/api/tv/turns/{turnId}/lyrics`: the turn's `LyricDoc` (ms, with the song's offset), each
    line stamped `'a' | 'b' | 'both'` for a duet turn and `null` for a solo one (`tv/lyric-doc.ts`). Only for the
    turn on stage (`403`); `404` when the song has no lyrics.
- **`tv:audio { blocked }`** (D-47) is guarded: a bad payload gets `reject bad_request`. It is recorded on the
  screen that sent it; the room's TV's also feeds Ready for tonight's `sound` check and, mirrored, the
  `tap-for-sound` scene. A copy's is never mirrored.
- **Notices on the TV.** A room notice reaches phones as an `event`; the TV's copy is held by the server
  (`tv/tv-notices.ts`) for 5 s and rides in the snapshot and `tv.notice`, so a reload inside those 5 s shows it again
  with its own `expiresAt`. The TV hides an expired one itself.
- **`tv.status` to phones.** `TvSeats.status`: `ok` while the seat's screen is live or gone 5 s or less, then
  `reconnecting`, and `none` with no screen in the seat. A seat change, and a look just after a drop's 5 s, broadcast
  only when the answer moved.
- **Per socket.** Each socket keeps the room it last had (`view`). A broadcast builds each socket's next room and
  sends the difference, so `Turn.mine`, `me` and surprise redaction are that socket's own. A socket has no deltas
  before its first snapshot.
- **Coalescing (API-06).** `realtime/frame-coalescer.ts` holds a socket's deltas for 250 ms and merges the ones about
  the same row, so a socket gets at most 4 frames a second. `playback`, `turn.you-up`, `room.removed-you` and
  `room.ended` flush at once, with whatever was waiting. A frame covers every rev it gathered (`from..rev`).
- **Epoch and rev.** `server.ts` mints one epoch per start (`DeltaRing`, `realtime/ring.ts`). Every room broadcast
  (`broadcast`, presence included) is logged under one room-global rev. A frame to one socket (`tv:pong`, `tv:chime`, and a `cmd`'s `ack` or `reject`) and a TV-topic frame (`tv:clock`)
  bump nothing and are not in the ring.
- **Line Undo (D-04, `realtime/line-undo.ts`).** The `ack` of a `line.move`, `line.remove` or `line.play-next` of a
  waiting turn carries an `UndoToken`, as does Wait a turn's `line.let-others-first` (kind `move`, #5131) unless it
  moved nothing or let a turn through its intro. Its `id` is signed by the app's one signer (`signed-token.ts`, HMAC-SHA256,
  10 min, single use) over ids only: the turn, its waiting neighbours before the op, the turn on stage, the stage
  count and who made it. The fields beside `id` are for the phone and are not trusted. A removed turn's row is kept in memory for the
  token's life. `line.undo` puts the turn back against the line as it is now: after its old previous neighbour if that
  is still waiting, else before its old next one, else at the end. A removed turn comes back as the row it was, its
  `addedAt` included (not re-stamped as an add's is), and its place comes from that inverse move, not from the room's
  order policy. It is `undo_expired` when the token is forged,
  spent or past 10 min, when the stage changed hands since (the store's `stageTurns`, idle included; the night's close
  moves it too), or when the turn played, was removed or (for a remove) is back already. A remove's turn also stays
  out when its song is banned since (D-49) or its singer left the room: no longer present and in no turn, narrower
  than the roster on purpose (#4602). The one who made the change may always undo it; anyone else needs
  `canRoom('line')` (`locked`). A restart voids every token. End the night's own Undo runs inside its minute, before
  the close, so line and skip tokens still hold after it; once the close has run, every token from before it is dead.
  - **`move-mine` and `swap` (D-38)** are the actor's alone, while the turn is still theirs (`not_yours` otherwise).
    A `move-mine` token's neighbours are among your own turns, and its inverse is a `line.move-mine` back among them.
    A `swap` token is minted only for your own turn. Its inverse puts the old song back with the key and guide it
    had. It is `undo_expired` when the old song left the library or is banned, or when the turn was a failed one (`picking`),
    since that song failed tonight.
- <a id="playback-ops"></a>**Playback ops (D-05, `realtime/playback-cmd.ts`).** The `play.*` cmds replace the old
  `player:command` frame, which is gone. Each runs through the old engine, `handlePlayerCommand`, and its refusals
  become reject codes. A command the song can't take is refused, never acked with nothing changed: a key on a song
  whose stems aren't ready (its lyrics don't matter), a guide on a song with no guide track (`stale`, #5755). Every op refusal is logged at
  debug, `[room:cmd] <op> refused: <code>`, so a run's core log names the code a phone was sent.
  - <a id="one-decision-per-command"></a>**One decision per command (#5428, `realtime/decide.ts`).** The rules are
    pure functions of the room as read. `decide` refuses the op or names the one engine command it sends, and as
    whom. `settle` reads the room after it ran and picks the notice and whether a skip earns its Undo. The shell
    (`playback-cmd.ts`) reads the room, runs the command and mints the token. The engine still changes the room and
    publishes from inside, so `decide` doesn't yet return the next room; that waits for slice 6, with one revision per
    command. Every stage timer (the intro, the start confirm, the failure hold, the end watch) runs through `later`
    in `player-stage.ts`, which runs its work in one transaction (below). The engine is four files imported one way
    (#5852): `player-decide.ts` (its reads and `refusalOf`, the gate a player command passes first), `player-stage.ts`,
    `player-transport.ts` (which song is on stage, its intro and its end) and `player.ts` (the commands and the TV's
    telemetry), which re-exports the rest.
  - **Queue commands (`hub.ts` `decideQueue`).** The line ops' rules are one pure decision too: refused, re-acked
    with nothing applied (entered in the op ledger or not, the room resynced or not), or applied once the song a new
    turn needs is made. `runQueueCommand` is its shell: the ledger, the job, the write, the hooks, the broadcast.
    Every validator takes `RoomRead`, the hub's context without its writer hooks and with the state's reads only
    (the line, playback and the stage count), so the type checker keeps the rules pure and a test hands them plain
    rows.
  - <a id="one-transaction-per-command"></a>**One transaction per command (slice 4, `state.atomically`).**
    - A socket command and a stage timer's work each run in one SQLite transaction. The transaction holds every write
      the command makes: a sung record, a job, the cheers. The line and playback rows are written once, at its end, as
      a row diff (`state/persistence-repository.ts`).
    - A change outside a command (an HTTP route, a job's event) is written at once. Only the TV's position reports,
      about 4 a second, wait `flushDelayMs` (250 ms) and go out as one write. The add-all Undo (`undoAddAll`) is one
      transaction too, so its batch leaves the line in one write or not at all (slice 5).
    - A command that throws rolls all of it back: its writes, and the line and playback in memory. Its sender is
      rejected `internal`, and no screen is sent anything, so there is no resync (slice 6).
    - <a id="one-publish-per-command"></a>One publish per command (slice 6): inside a command, a broadcast waits for
      the commit (`state.afterCommit`), and all of a command's broadcasts are one ring rev. Its ack goes after it, so
      the ack's rev is the command's own.
    - Room memory outside the line waits for the commit too (#5721). A TV notice is added just before the
      command's broadcast (`ws/room-ring.ts` `onCommit`), and a phone's `event` frame (a notice, a phase prompt) goes after it
      (`afterCommand`), on the wire too: the socket's frame window is flushed before an `event` frame (#5731).
      Memory a command changes outside the store registers its own undo with `state.onRollback`, which runs, newest
      first, only when the command throws (#5725); an undo that throws is logged, and the rest and the store's own
      restore still run. The undos: a cheer's count, and `app.phases`' held or due
      switch, whose stored half the transaction rolls back; the TV's cards (`tv/holds.ts`); and the room's stage
      (`realtime/stage-room.ts` `roomOf`, saved once per command, the first time it is reached, #5727). A stage timer
      the command armed finds its count gone after the undo and does nothing.
    - The rest of a command's memory goes back the same way (#5740):
      - an Undo's token is given back and its kept turn kept (`signed-token.ts` `take`'s `rollback`), so the next tap
        undoes;
      - the op it recorded is forgotten (`OpLedger.forget`), so a resend applies;
      - the skip it replaced stays the one to take back;
      - End now's window closes, and its `gen` bump voids the close timer (`nights/night-end.ts`);
      - the last song, the night's failures and failed swaps (`app-wiring.ts`), the featured card's crate
        (`ws/room-tv.ts`), the roster and the host-away locks edge (`ws/room-presence.ts`) are restored.
    - A song a command files (`requestProcess`) goes back in `mediaById` with its rows, and `WorkerHub.dispatch()`
      inside a command runs once it commits (`afterCommit`). A worker is never sent a job whose row a throw took back,
      and a throw's dispatch is left to the reaper's next tick (#5741).
    - A failed line write on its own (a full disk) rolls back to its savepoint and is retried with backoff. The
      command's other writes still land, and a stage timer's failure never throws.
    - The row diff writes only the turns that changed. One changed turn costs about 2 ms where the old full replace
      cost 3.5–13 ms (10–60 turns, on file). The write rate is the command rate plus at most 4 position writes a second,
      the same ceiling the 250 ms window set.
    - The settings row cache (`db/row-cache.ts`) no longer forgets every row at a transaction's start and end. Each
      write still forgets its table, and nothing read inside a transaction is kept.
  - <a id="skip-a-break"></a>**Skip a break (#5676, 03 D-05).** Anyone can skip a long instrumental gap: the intro,
    a solo, or the outro. The gaps come from the lyric doc. Lines are aligned on the vocals stem, so a line ends where
    the voice stops, and no other detector runs. `lyric-gaps.ts` holds the one rule, shared with the TV's Instrumental
    row (8 s, `longGap`) and the phones:
    - A gap is the time before a line, from the line before it or from 0. The outro runs from the last line's end to
      the song's `durationSec`. Unsynced lyrics (every time 0 in the doc) have no gaps.
    - A gap of 12 s or more can be skipped. The phone offers it while more than 7 s is left. The server takes it while
      more than 5 s is left, which covers a tap still in flight.
    - `play.seek {turnId, toSec, fromGap: i}` skips the intro or a solo, the gap before line `i`. The server picks
      the landing and ignores `toSec`: 4 s before line `i`, moved back to the latest beat onset within 1 s, never
      before the gap starts. It is the `skip` control, not `playback` like a plain seek: `decide` marks its engine
      command `gap`, and the engine holds it to the Skip lock.
    - `play.skip {turnId, fromGap: lineCount}` skips the outro. It ends the song under the `skip` control and Who can
      skip, with the skip's notice and Undo. Every line was sung, so the turn is recorded `finished`, not `skipped`.
      The outro has no line to land before, and a seek past the last line would park the song at its end instead
      (#4538).
    - Every break skip rides the Skip lock and Who can skip, as Skip does (owner ruling, DL-OWN-26): open to everyone
      by default, and the host may lock it. Your own song's breaks are always yours. A joined duet partner may skip
      the intro and a solo, not the outro (DL-OWN-11).
    - Each skip tells the TV `notice.skipGap {by, what: 'intro' | 'solo' | 'outro'}`, "Jo skipped the solo". The
      intro and a solo undo with `play.seek {turnId, toSec, fromGap: i, undo: true}`, back to where the skip began,
      until the next line starts. It is the `skip` control like the skip, so whoever may skip may take it back. The
      server keeps `toSec` but refuses `stale` once the playhead has left the gap, and `bad_request` for a `toSec`
      outside it. It sends no notice and drops `notice.skipGap` from the TV. The outro undoes with Skip's `line.undo`
      token, which drops it too.
    - The server refuses `stale` unless the playhead is still in that gap with more than 5 s left. A gap under 12 s,
      or lyrics not read yet, also read `stale`. An outro gap sent as a seek, or a solo sent as a skip, is
      `bad_request`.

    A playback op runs at once and never waits on the store. So the room reads the song on stage's lines once, when
    the song reaches the stage, and again after a lyrics fix or a new offset (`realtime/stage-lyrics.ts`). They are the
    lines the TV builds from the same file and offset (`spansOf`). The onsets come from the song's beat record
    (`StageBeat`).
  - **Undo and reactions.** `line.undo` asks `decideUndo` (`line-undo.ts`) whether a token's inverse may run against
    the room now: refused with its code, or applied once the song a turn back needs is filed again. Its shell
    consumes the token and applies the inverse. A `react` is `cheerOnce` (`cheers.ts`): refused, or counted and
    recorded for the night; the socket handler only answers and broadcasts.

  The codes:
  - **`stale`:** an op naming a turn (`skip`, `end-mine`, `seek`, `key`, `guide`) that is not the one on stage, so a
    late tap never takes the next song.
  - **`not_yours`:** `end-mine`, `key` and `guide` on someone else's song, and a skip of it under "Who can skip: the
    singer" by anyone but the room's host (#4930). A joined duet partner's song is theirs too.
  - **`locked`:** `pause`, `resume`, `restart` or `seek` on someone else's song when the host locked `playback`, or
    a skip when they locked `skip`.
  - **`not_joined`:** no singer on the socket, or one from before End the night's close (#4740).
  - **`room_ended`:** `resume` (a Start included) or `restart` while the night is ending (`stageHeld`, D-23): it would
    start nothing, so it is refused rather than acked with a notice (#4676). End the night's Undo plays the song on.

  `pause` of a song already paused (not in its intro or a failure hold) is `stale` for a caller who may send it, as a
  second `resume` is: no second notice, and "Paused by" keeps who paused it.

  Pause, resume, restart and skip each send a `notice.pause` / `notice.play` / `notice.restart` / `notice.skip` to the
  room and the TV, naming who and the turn touched. A resume or a restart that leaves the song in its intro played
  nothing and sends none (#4641, #4698). `end-mine` (the singer's own End song) sends no notice, and its turn ends as
  `skipped`, like any skip: the night log and the turn's record read it as cut short, not finished. Their Undo is the
  inverse op, so the `ack` carries no token, except a skip of someone else's song, which carries an `UndoToken` of
  kind `skip`. A skip that starts the skipper's own turn (theirs, or a duet they joined) carries none: that start
  isn't taken back (#4639). The server keeps one `lastSkip` per room, the skipped turn's row, how its song was
  (`SkippedAs`), and the turn that started after it, for 10 min. `line.undo` of that token puts the skipped turn back
  on stage as it was: playing from where it was skipped (#4638), paused there with its "Paused by", or in its intro
  again from 0 when its singer hadn't started it (#4677), in the key and guide the room had set it to (#5743). The
  next turn goes back to the front of the line (R3-01).
  Its singer was told "You're up" when it first started, so the TV's confirm of the song it was given back sends no
  second `turn.you-up` (`isResumed`). It is `undo_expired` once the song on stage is no longer that next turn, and it
  is its maker's, or anyone's who may skip.

  A pause also records who sent it (`playback.pausedBy`, kept in `playback_state.paused_by`), and `now.pausedBy` carries it while the
  song stays paused, so the TV's Paused band (T-06) and the phone's "Paused by {a}" (G-24) name them. Playing again,
  a restart and every song change clear it; a pause no person sent names nobody. A failure's notice hold also reads
  `paused` but is no pause: it carries `now.heldUntil` instead, and T-06 shows its notice (#5231, D-11 above).

  A key or guide change records who sent it the same way (`playback.keyBy` and `playback.guideBy`, kept in
  `playback_state.key_by` and `guide_by`), and `now.keyBy` and `now.guideBy` carry them, so a singer's phone can toast
  "Sam set your key to −1" and say "Sam changed this." when the setter isn't them (#5674, G-26 §7). The singer and a
  joined partner are named too, so each hears of the other's change and the singer's own Undo takes the name back.
  Every song change clears both (the turn's own preset); a change that moves nothing keeps the name it had, and the
  admin channel's names nobody. A skip's Undo puts them back with the key and guide (`SkippedAs.sound`).
  - **Shortcuts:** the night log keeps the skip after an Undo; and the old phone's TV `background` command has no
    op and is dropped. Before the party starts (D-39) every playback op is refused `starting` (`decide.ts`).

- **Reactions (D-06, `realtime/cheers.ts`).** A `react` cmd names the turn on stage and one of the five kinds
  (`clap`, `love`, `fire`, `star`, `again`); any other kind is `bad_request` at the guard. It is refused `not_joined`
  without a singer, `forbidden` when nothing is on (a paused song is on: the old phone cheers through a pause), the
  room turned reactions off (`tvReactions`) or the sender sings that turn, and `stale` for a turn no longer on stage.
  The one exception (#6331): a cheer for the turn that left the stage under `CHEER_GRACE_MS` (2 s) ago still lands,
  acked and counted into that turn's night row (people, deduped), not the song on now's tally.
  Cheers are unlimited (NEW-08): no one rests, and one op carries `n`, 1 to `CHEERS_PER_OP` (8) cheers of its kind
  (absent is 1); only the per-singer cmd bucket bounds a phone. An accepted op is acked at once, and the counts go out
  at most once a second (`CHEER_TICK_MS`): every socket's `cheers` delta carries the turn's count in **people**,
  capped at the people here who are not singing, the 2 newest cheerers' first names, the newest 8 bursts, which the
  TV's cheer lane flies, the running `total`, and the count per kind (`kinds`). Only the TV's copy says who sent
  each burst and how many each person sent (`senders`): a phone's `cheers` is a `PhoneCheers` (`contract/state.ts`),
  its bursts `kind` and `at` only and no `senders` (#4308). A person is their kept person id, else their singer id,
  so a second phone adds no person. The song's `total` goes to the TV with its end, as `TvLastSong.cheers` (T-02's
  `last`); it is held in memory only, so the night's rows still count people.
- **Replay.** The ring keeps each broadcast's room-wide deltas, as a TV sees them, and nothing else: never the
  event that caused it. A replay sends the missed revs in one frame (`from` the first, `rev` the last; #5205), with
  `Turn.mine` set for the viewer, and this socket's `me` at the end. A hello with nothing missed gets one empty delta
  at its rev, so the phone, or the TV leaving T-16 (#4954), knows it has caught up. A delta logged while a surprise was hidden or held is flagged, and a replay that would include
  one is answered with a snapshot instead: redacting it against today's queue could name a song whose hidden turn
  has since gone.
- **Pacing.** A `hello` (up to 500 deltas, or a snapshot) and a `resync` each cost a whole room, so each socket gets
  at most one answer per second (`SnapshotPacer`). Asks inside the window get one trailing answer, to the latest ask,
  worked out when it is sent.
- **`role=admin`** is the admin channel ([below](#the-admin-channel)), with its own frames. A worker keeps its own
  dial-home frames.

### The admin channel

D-45 (ENC-API-092): `src/lib/server/ws/admin.ts`, with the snapshot in `src/lib/server/admin/snapshot.ts` and the
session read in `src/lib/server/admin/session.ts` (kept out of `ws/`, which never reads an admin session for a room
control, API-07).

- **The door.** `/ws?role=admin` checks the admin session at the upgrade (the `encore_admin` key session, or a kept
  phone whose login has the admin flag, D-03): none is `401` and no upgrade. The same-origin rule applies first.
  A browser sees that 401 only as a 1006 close, so the page asks `GET /api/admin/session` when a dial closes before
  it opens; `signedIn: false` ends the channel `expired` and the page goes to sign-in, as a 4401 does (#5049).
- **Frames.** `hello` is answered with `{ t: 'snapshot', epoch, rev, room: AdminSnapshot }`, or nothing when a
  repeated hello on the same socket says it is up to date (a new socket always gets the snapshot); `resync` always gets the snapshot; `hb` is not answered. The channel's
  `epoch` is the boot's and its `rev` counts its own frames, not the room's.
- **Deltas.** While an admin socket is open, each 250 ms window re-derives the snapshot and sends the parts that
  changed as one `{ t: 'delta', epoch, from, rev, d: AdminDelta[] }`: `admin.worker` / `admin.worker-remove` per
  worker, `admin.queue`, `admin.needs-you` (always the whole list), `admin.tv-extras` and one `admin.patch` for the rest. Nothing changed,
  nothing sent, so at most 4 frames a second. shortcut: the snapshot is derived state, so the channel re-reads it each
  window rather than hooking every mutation point; the window stops when the last admin socket closes.
- **Session end.** Each window re-checks each socket's session: one that ended or was revoked (signing out included)
  is closed with **4401**, which means nothing else.
- **Needs you** comes from the room's own check facts, so Admin and the phones agree (AR-12), in A-06's order:
  `no-worker` (no worker online) or `blocked` (job types no online worker takes), `worker-offline` (one each for one
  or two, one `worker-offline-many` for three or more), `storage-low` (the space check), `plain-http`, a
  `failed-song` for each song whose making failed tonight (`failedSongs`: the same rule as the phones' Can't make
  tonight, with the failed step, its worker, the error class or the worker's own line, and the singer it was for),
  then each admin ask. Each item keeps the time its cause was first seen, so an unchanged list sends no delta.
- **Failed today** (`failedToday.attempts`, `failedAttempts`) counts the attempts D-46's ledger closed `failed` in the
  same 12 h window; `newest` stays empty until a client reads it.
- **`GET /api/admin/snapshot`** answers the same snapshot over HTTP, the admin shell's server-side seed: `401
not_joined` without a session, `403 admin_only` for a joined guest, `500 internal` on a failure.
- shortcut: `model-missing` and `reports` join Needs you as their sources land (D-15 catalogue checks,
  D-29); the snapshot's storage has the cap (env), and the free space and songs it holds from the space check (`null`
  and 0 until read, #4991), with used and disk-free 0 (A-13 reads them from `GET /storage`); `admin.test` and
  `lastTest` come with D-15 B8; rooms have no name yet. (`tv-extra-off` is live, one row per auto-off extra, and the
  version is `releaseVersion()`: see Versions and protocol, #4134.)
- **No `legacy` on the wire (ENC-CLN-001).** A snapshot or delta frame carries the D-01 room and its deltas only.
  The hub still publishes its `ServerEvent`s inside the server, and the room channel turns them into per-viewer
  snapshots and deltas; the old screens' `legacy` copy of those events went with their stores (#2177).

  A phone sends only D-01 envelopes. The TV's `tv:*` frames keep today's shape until their D-item (061). The old phone's cheer and transport shims (`legacyReact`, `legacyPlayback` and
  `onReject`) went with its dock and `/queue`: the new phone sends the `react` cmd and the playback ops itself.

### Sessions and cookies

A singer's cookie runs the party; the host's runs the machine ([The host key](#the-host-key)).

- **Who is asking: `event.locals.caller` (#5427).** `hooks.server.ts` puts `resolveCaller`
  (`src/lib/server/http/caller.ts`) on every request: the session's singer, tonight's singer, the kept device and
  person, and whether this browser is an admin. Each field is looked up on first read only, with the same cookies
  and rows as the cookie helpers it replaced, so an asset request reads nothing. The hook's admin prefix
  rule and every handler's `requireAdmin({ cookies, locals })` read `caller.isAdmin`, and so does the `withCaller` family: `hostWrite` and `asJoined` take `caller.singer`, the playlists'
  and nights' wrappers take `historyOwnerOf(caller)` (the singer, and the person only when this phone's device names
  them), and songs and Tonight take `roomCallerOf(caller)`, that owner only while they are tonight's singer. The
  room's phase, night, screens, settings, start and history routes, `me` and `me/export`, search, library, process,
  audit and the lyrics routes read `caller` too, and so do the setup checks' routes (`joinedRef(caller)`, the
  singer as a PersonRef), End the night, the People routes (`peopleActor`), the screens' (`screensControl`), the
  phone pages' AR-31 guard, Discover's load and the admin pages' gate (`requireHost`). The kept-only routes (Keep
  me's Forget, the password, sign out other phones) take `keptCallerOf(caller)`: the session's singer and this
  phone's device, naming one person. The shelves, Leave (`caller.sessionCookie`: no cookie at all is its 401), /ended,
  the join's own-singer check, the admin door's refusal and the admin routes that ask how this browser is an admin
  (`caller.adminVia`) read it too. The socket upgrade (`server.ts`) reads its singer through `socketCaller`, the same
  `resolveCaller` over the upgrade's Cookie header, which shows it the session cookie alone (API-07). Nothing else
  reads the session, device or admin cookie to find who is asking (#5577): `session-cookie-reads.test.ts` fails on
  one. Its exceptions are token operations, not "who": the join's comparison of the token it answers with, and the
  admin key's own time left, rotate and revoke. A route that signs a phone in or out (login, reset, Log out, Keep
  me) reads `caller.device` and writes the cookie itself. `caller.device` reads the device cookie the origin's scheme
  names and re-sends a token still in its grace; `caller.anyDevice` reads either name and sends nothing, for the
  reads that only look: a cold /ended, and an admin login's own phones on Sign out everywhere.

- **One singer cookie: `encore_singer`.** It is written by exactly one writer, `setSessionCookie`
  (`src/lib/server/singers/session-cookie.ts`), which a join and Keep me call, and cleared by `cookies.delete`
  in `src/routes/api/room/leave/+server.ts` with a MATCHING `path` and `secure`, or the delete does not apply.
  SvelteKit's delete defaults to `secure: true` off localhost, and a browser drops a Secure clear from a plain-HTTP
  origin, so every clear (this one, Admin's sign-outs, the device cookie's) passes `publicOriginIsHttps` (#3891).
- **A cookie is a browser, not a tab, and a Leave ends it on the server.** The tabs of one phone share the
  cookie, so they are one singer. `POST /api/room/leave` replaces the singer's token (`endSession`), so no copy of
  the cookie resolves again, and releases every socket opened with it (`singer-sockets.ts`): each stops acting
  as them at once and every phone socket is closed, so its tab reconnects and asks `/api/me`. A socket's
  singer is still fixed at upgrade (`socketCaller`), and re-checked at open in case a Leave landed in between. On the phone,
  a tab that joins or leaves posts on the `encore-session` BroadcastChannel; every other tab, and any tab
  coming back to the front, asks `/api/me` again. A 401 is the join screen; a different singer reloads the
  tab as that singer.
- **Its five attributes are fixed:** `path: '/'`, `httpOnly: true`, `sameSite: 'lax'`, a 30-day `maxAge`,
  and `secure` derived from the real forwarded scheme via `publicOriginIsHttps`. `secure` must NOT come from
  `url.protocol`: the adapter (`svelte-adapter-bun`, as adapter-node) reports https for every request when
  `PROTOCOL_HEADER` is unset, which marks the cookie Secure on a
  plain-HTTP LAN party and the phone discards it.
- **A hand-rolled `Set-Cookie` serializer is forbidden.** SvelteKit owns serialization; a second writer is
  a place attributes can be hardened without the browser ever seeing it.
- **`encore_tz` is a zone name, not an identity.** `GET /api/me/nights?tz=` writes it with the singer cookie's
  attributes and a one-year `maxAge`, and only a name `Intl` accepts (`knownZone`); the nights' dates and the old
  You tab's year read it back through the same check. Nothing authorises on it ([Your night](#your-night)).
- **There is no room cookie.** A room is a tenancy boundary, so a room id resolves through the singer's row
  in `src/lib/server/realtime/room-scope.ts` and never as a client claim. Never reintroduce one, and never
  write prose claiming the room-scoping chain reads one.
- **`participants.session_token` holds the SHA-256 of the cookie, never the cookie**, under a unique index, and
  every lookup hashes the presented cookie first (`hashToken`). A copied DB file or backup is therefore not a
  set of logins: the stored value presented as a cookie resolves to no one. A row written before hashing is
  hashed in place at boot (`hashLegacyTokens`, idempotent: a hash is 64 hex characters, a token 32), so the
  phones already joined stay joined. Identity is derived from the cookie's token, never from anything the
  client asserts about who it is.
- **A phone learns who and where it is from the `POST /api/join` RESPONSE BODY** (`me`), never from a cookie.
- **Joining** (D-33, `src/lib/server/singers/join-request.ts`, contract types in `src/lib/contract/join.ts`):
  - **`GET /api/join/{code}`** → `ApiOk<JoinPreview>`, no session needed: the room's `names` tonight (here and away,
    the same `roomMembership` the name check refuses from), `here` (not counting you), `taken`, `suggestedSlot`,
    `now` (the singer on stage's first name), `full` and `cap`. `you` is set only from this request's cookies: a
    kept person's live device cookie first, else a singer cookie naming one of tonight's singers in this room (still
    here or away). 30 a minute per address (`AddressBucket` from `people/accounts.ts`, `429 rate_limited` with
    `Retry-After`). `400` for a malformed code, `404 not_found`, `410 code_expired` (D-19). `party` is `''`
    (shortcut: rooms have no name until ENC-API-135).
  - **`POST /api/join { code, opId, name?, slot?, returning? }`** → `ApiOk<{ me: MeView }>` and the one
    `encore_singer` cookie. The body is checked by `parseJoinRequest` (`400 bad_request` for any wrong shape; a name
    is 1–16 UTF-16 units after trim, a slot 1–10). A first-time join needs `name` and `slot`; a taken name is
    `409 duplicate` with `detail.name`. `returning: true` ignores any `name` and `slot` and is proved by cookies only
    (R1): a live device cookie joins as the kept person and rotates the device token; else a singer cookie of
    tonight's singer here gets that same singer back; else `401 not_joined`. A singer cookie from before End the
    night's close (a phone online through it) is not handed its old seat: that singer leaves, as Leave does, and the
    phone gets a new singer of tonight under the same name and colour (#4740). Until then that seat is not joined
    (`locals.caller.singer`), so the route guard opens `/join` for Join again and sends room routes there, and a socket
    still holding it is refused `not_joined` on every `cmd`; Leave and
    `/ended` still read its session. A `gone` seat gave its name and place back: when a join, a rename or a restore
    takes that name, or the room's last place, the seat's session ends (`endLostSeats`, #5300), so its phone is no
    one here and joins again, where both are checked. A seat gone only to a restart keeps its session until then.
    A gone seat whose phone comes back takes a place only while one is free: at its socket's join, in a room that
    filled meanwhile, its session ends and the socket closes with `4001`, so the phone joins again and the room never
    holds more phones than the cap (`keepSeatOrEnd`, #5377). Presence comes only from sockets, so that is where a seat
    comes back; its next request then finds no session. A turn in the line also keeps a seat, so Add all (the one
    HTTP route that books turns) asks `keepSeatOrEnd` first and answers `401 not_joined` when the seat no longer fits.
    `409 room_full` carries `detail.cap`; `404 not_found`, `410 code_expired`, `410 room_ended`.
  - **Idempotent by `opId` for 10 minutes** (D-20): a repeat returns the first answer and its session cookie, and
    makes no second singer, unless that answer's session has ended since (Leave, Remove): then the join runs again. A
    kept phone's replay also re-reads its device cookie, so a retry after a lost response
    is re-sent the token that response rotated to (inside the rotation grace). Only the same caller gets the replay:
    the answer is bound to the address, the body and the session and device cookies the request carried. Any other
    request with that `opId` is a fresh join and never gets the first answer's token. A retry that already holds the
    answer's session cookie (its `Set-Cookie` landed, its body was lost) is the same caller too.
  - **Behind a reverse proxy, set `ADDRESS_HEADER`** (and `XFF_DEPTH`), as for the log-in's limit
    ([Saved accounts](#saved-accounts), "Per address"); `ENCORE_TRUST_PROXY=1` covers only the forwarded host and
    scheme. Without it every request shows the proxy's address, so the replay binding above weakens and every phone
    shares one address's join limit, a proxy on this same machine included (core logs a warning once).
  - **Rate-limited per address** (ENC-API-150, DL-BLD-35): every `POST /api/join`, before its body is read, takes a
    try from a bucket of the log-in's own size and refill (`AddressBucket()`: `BUCKET_SIZE` 10, one back every 6 s),
    its own instance so a join burst spends no log-in tries. Past it, `429 rate_limited` with `Retry-After`; other
    addresses are unaffected. In a fixture build (`ENCORE_FIXTURES=1` at build time) a loopback peer is not limited:
    it is this machine, which can already read the database, and phones never arrive as loopback (a Docker port
    mapping shows the bridge address). A loopback request with `X-Forwarded-For` or `Forwarded` is a proxy relaying
    phones, so it is limited. A release build limits loopback like any address, so a proxy on the same box that
    drops those headers opens no door. The same build flag gates every local door: search's, below, and Surprise's
    `seed`.
  - **While End the night waits out its Undo** (`endedView`, D-23), the active room's code previews and joins as
    `410 room_ended` (D-39, #5302): G-02 opens G-01, whose load shows the ended view. The TV's QR opens
    `/join/{code}` (`tv-snapshot.ts`), G-01's join screen (#5241).
- **A TV carries no singer, and its one cookie names a screen, not a room.** A `/tv` in a browser that also
  joined as a guest still has no viewer: the upgrade drops the session's singer for `role=tv`, so the TV's
  snapshot, deltas and old-UI events are the room's, and it never counts that guest as here (#2320). It binds its room from the
  join CODE on the WS URL — the same code the QR encodes — resolved through the rooms table, and falls back
  to the active room for an absent or unknown code. That fallback is a deliberate spectator-safe default,
  not "go dark"; mutations stay gated by the per-command checks however a socket resolved its room.
- **`encore_tv` names a screen for the TV seat** (see [The TV seat](#the-tv-seat)). `GET /tv` writes it with
  the same five attributes as `encore_singer`, re-set on every load, from `mintSessionToken()`. It is an
  identity, not a password: the trusted-LAN line in the README is unchanged.
- **A socket falls into exactly three room classes**, and each gate reads the class rather than re-deriving
  it: IN-ROOM (full access), FOREIGN (refused, and subscribed only to its own room's topic), SPECTATOR (no
  room at all — a legitimate viewer, still gated per command on mutation). An unscoped viewer of the served
  room is not a cross-room leak, and treating it as one breaks the TV.
- **HTTP statuses are part of the contract, because the phone branches on them.** `429 rate_limited` means a limit
  (the per-singer write buckets, the join and log-in guards, the per-singer concurrent-process cap on
  `/api/process`, and others), so a limit is distinguishable from a generic refusal; `409` is a
  conflict the caller can resolve (a taken name, a song that is not processable); `404` is an unknown media
  or room; `400` is malformed input. Substituting one for another changes what the phone tells a guest.
  `/api/process` answers every refusal on the `ApiError` envelope with `detail.reason`: `429 rate_limited`
  (`over-limit`), `409 cant_make` (`not-processable`), `409 stale` (`playing`, or `not-started`), `404 not_found`.
- **Route auth posture, per method.** `POST /api/join` is necessarily ungated, since it is how a session is
  acquired, and `POST /api/admin/session` is how the host's is. `GET /api/search` asks the online sources and writes
  their hits to the catalog, so it needs a joined singer, an admin, or (a fixture build run with `ENCORE_FIXTURES=1` only) a caller on this
  machine by its own name, and caps `q` at 100 characters (#3811). A search with words takes D-36's bucket (20 in
  10 s per singer, one shared by admins; `429 rate_limited`), which that fixture caller skips, and leaves out another
  singer's surprise as `/api/library` does (#4534). `GET` on `/api/library`,
  `/api/join/{code}` (rate-limited per address), `/api/settings` and `/api/admin/session` is ungated; `GET /api/audit/[mediaId]`
  answers a guest joined to tonight's room with the song's catalog row alone, `{ media }` (`null` for a song with
  history and no row), the host with its history, and anyone else 401 (#4569); both are off the `ApiOk` envelope. ADMIN-ONLY (401 without a session,
  D-03): every `/api/admin/*` route but the door, which since D-03 holds the accounts, library, lyrics-fix and global
  settings writes, the model profile and its quality ceiling included (D-15, D-31), `/api/admin/metrics` among them, since
  guests get no metrics (D-16). HOST-ONLY: the `/admin` pages (signed out, a 303 to `/admin/sign-in`); the song page offers the
  lyrics re-pick to the host alone. ROOM CONTROLS (D-02, [The room host](#the-room-host)): every field of
  `PUT /api/room/settings` but the phase times (`settings`; those are `phases`), `/api/room/screens/{id}…`
  (`screens`), the `/api/room/crates…` writes and `PUT /api/room/featured-crate` (`crates`), `PUT /api/room/phase` and its
  pending answers (`phases`), `POST /api/room/night/show` and `POST /api/room/night/end` (`night`) and
  `POST /api/room/people/{id}/remove` and `…/restore` (`people`) are any joined singer's, `401 not_joined` without a
  session in the active room and `403 locked` when the room's host locked that control; an admin session alone is not
  joined. `DELETE /api/room/night/end` (Undo) is its maker's, or `night`'s, and refuses anyone else `403 forbidden`
  (see [Party lifecycle](#party-lifecycle)).
  `POST|DELETE /api/room/host` and `PUT /api/room/host/locks` are the room host's own. Everything that mutates a caller's own record or queues work is
  session-gated: `POST /api/process` stays a singer's, because picking a song to sing is the party; it answers
  `{ job }`, or `{ alreadyReady: true, job: null }`, off the `ApiOk` envelope.
  KEPT-ONLY: `DELETE /api/me/keep`, `DELETE /api/me/sessions/others`, `DELETE /api/me/session` and
  `DELETE /api/me/history` need the singer cookie AND this phone's device cookie, naming the same person
  ([Kept people](#kept-people)). `/api/me/nights*`, `POST /api/room/leave`, `/api/me/playlists`
  and `/api/me/export` are the caller's own and session-gated ([Your night](#your-night),
  [Playlists](#playlists)). No route fetches a URL the caller names: the old cover proxy, `/api/thumb`, went
  (#3838), and `GET /api/songs/{mediaId}/cover` fetches only a song's stored cover from an allowlisted host (#5484). Two route walks pin this from the route files themselves: `tests/unit/routes/admin/route-walk.test.ts`
  for `/api/admin/*`, and `tests/unit/routes/api/route-walk.test.ts` for the rest, where every method either answers a
  caller with no session `401 not_joined` before it does any work or is listed as open or as a named exception. The
  same walk, as a plain joined guest, holds that no gated route answers it `401`, and that the routes needing more
  than a session refuse it `403 forbidden` before any work.
- **`plays` carries no singer column, structurally.** That is what makes the public stats endpoints
  aggregate-only by construction rather than by a filter, so no per-singer figure can be served from them
  even by mistake.

### Shared reads

#5577. A read that both an API handler and a page load show is one function, so a load calls the service
instead of fetching the app's own `/api`. Each domain keeps its reads in its own `reads.ts` (`crates/`,
`playlists/`, `shelves/`, `singers/`, `songs/`); the shared pieces are in `lib/server/reads/`.

- **A read answers a `Read<T>`** (`reads/result.ts`): `{ ok: true, data }`, or `{ ok: false, status, code }`
  with `retryable` and `retryAfter` when they apply. It takes the request (`ReadEvent`: the caller from
  `locals.caller`, and the client address) and does its own checks, such as `401 not_joined`, so the handler
  and the load refuse alike.
- **The API handler** sends it with `readResponse`, on the 03 §1.3 envelope.
- **A page load** takes `readData` (the data, or null for a refusal, which the page shows as its error line).
  A load runs its read through `tryRead` or `readOrNull`, so a read that throws is reported by `loadFault`
  (S-02's one line under a request id, as `[core] load:`) and the page gets null, not a 500. The TV's first
  snapshot (`routes/tv/+page.server.ts`) reports a throw the same way, and the socket's snapshot paints the
  screen instead.
- **Fixture first.** `fixtureFirst(event, key, real)` (`reads/fixture-first.ts`) answers from the served
  fixture room (D-32, `dev/fixture-route.ts`'s `fixtureRead`) when it has an answer for `key` (a `ReadKey`),
  else runs `real()`. Only a build with `ENCORE_FIXTURES=1` imports the fixture door; elsewhere, unit tests
  included, `fixtureFirst` is just `real()`. It is a module of its own because the fixture door imports
  `result.ts`, and can't import the module that awaits it.

### The TV seat

One `/tv` per room is THE TV: only its socket's `tv:telemetry` can end the song or move the playhead. Any
other `/tv` (a guest reading along on a phone, a forgotten laptop tab, a cookieless `/ws?role=tv`) is a
copy. `src/lib/server/rooms/tv-seat.ts` owns the rules; `server.ts` only feeds it socket edges.

| What happens                                                                                            | The seat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A screen with an `encore_tv` cookie connects to a free seat                                             | It takes it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The holder reloads, or its wifi blips                                                                   | Same cookie, so it is the holder again; the newest socket of that screen is the live one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| The holder's link drops without a close (wifi gone, a cable pulled; #4611)                              | Core pings every TV socket every 2 s (`TV_PING_MS`, `ws/tv.ts`) and drops one that has sent nothing, not even a pong, for 6 s (`TV_SILENT_MS`). The gone windows then run as for a close: phones read `reconnecting` 5 s later, and the 15 s grace follows                                                                                                                                                                                                                                                                                                                               |
| The holder reloads under a new cookie but kept its storage (a TV shell that lost its cookie jar, #1773) | The page's storage id (`screen=` on the socket) names the screen the old cookie did, so it is the holder again at once, even while core still holds the old page's socket. That old socket is then left off the Screens list. Another screen's id never matches, so two live TVs never both hold it                                                                                                                                                                                                                                                                                      |
| Two devices share a storage id (two boxes restored from one Android backup, #1786)                      | The second to connect reads as the first's reload and takes the seat, until the first sends any frame: a reload's old page never talks again. Then the id and the seat go back to the first, and the second is closed with `TV_RESCREEN_CLOSE_CODE` (4004), mints a new id and redials as a copy, so the seat never trades between them. This relies on the Android shell unloading `/tv` before it closes its loopback forwarder (EncoreTV-Android): if a shell change keeps the old page running and talking after a reload, that reload is read as a second device and loses the seat |
| The core restarts                                                                                       | `rooms.tv_seat` kept the holder, so it gets the seat back when it reconnects, and a copy that reconnects first is not promoted for 60 s (`TV_SEAT_SLOW_BOOT_MS`): a TV boots slower than a phone tab                                                                                                                                                                                                                                                                                                                                                                                     |
| The holder is gone for 15 s (`TV_SEAT_GRACE_MS`), e.g. its cookie was cleared                           | The newest copy with a cookie stands in; with none, the seat goes free and the next screen stands in. Never while the holder's cookie connected within the last 60 s, so a TV that flaps while it boots keeps its seat                                                                                                                                                                                                                                                                                                                                                                   |
| The room's TV comes back while a screen stands in for it                                                | Between songs, it takes the seat back at once, and the stand-in becomes a copy (told first, so two screens never play). Mid-song it waits: a screen becomes the TV mid-song only when tapped (owner ruling), so the stand-in keeps the sound and the TV hears `next: true` ("TV again after this song"). It takes the seat at the next song boundary (`boundary`, run on every broadcast that moves the current song), at a tap, or at once if the stand-in closes                                                                                                                       |
| A copy sends `tv:claim` ("Make this the TV"; shortcut: no `/tv` screen sends it yet, #5050, only tests) | With `screens` and `skip` open and `whoCanSkip` `everyone` (D-02, DL-BLD-65, `tapNamesTv`), it takes the seat at once as the room's TV, and the old holder becomes a copy. Otherwise the tap moves nothing: the tab stays a copy, with no sound, that can end nothing. A `/tv` carries no singer, so it is never the host                                                                                                                                                                                                                                                                |
| **Make this the TV** on the Screens page                                                                | The same move, and the screen becomes the room's TV. The `screens` room control                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| A socket with no cookie                                                                                 | Never holds the seat and cannot claim it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Each TV socket hears whether it holds the seat as its own screen state: its snapshot's `screen`, then a `tv.status`
delta whenever that moves, with `copy: true` while it is a copy (D-47). `rooms.tv_seat` and `rooms.room_tv` store a
SHA-256 of the cookie, never the cookie itself.

**The room's TV** is the screen last named with **Make this the TV**, or, while none is named, the first screen into an
empty room: a free seat with no other `/tv` open, cookieless ones included (#1249).
Naming it is the `screens` room control: on the Screens page anyone may unless the room's host locked it. A tap on a
`/tv` also asks `skip` and `whoCanSkip` `everyone`, since the seat can end songs (`tapNamesTv`, DL-BLD-65); otherwise
the tap moves nothing, so a guest's tab or script never takes the seat round a skip lock. Any other screen holding the
seat only stands in: one promoted because the holder was gone. The host can remove it, and the room's TV takes the seat
back when it returns (#1204's review, R1).
The room's TV is saved next to the holder (`rooms.room_tv`, the same SHA-256), so after a core restart a stand-in still
gives the seat back when the TV returns, and Remove still refuses the TV (#4136). While no room's TV is named, removing
a stand-in hands the seat to the newest other open screen with a cookie, as a stand-in, and frees it only when none is
open, so a removed script that redials never finds a free seat to be named in (#1254's review, M1).

No admin cookie is read on `/ws` at all (API-07): a `tv:claim` asks the room's host and its locks at that moment,
never who the tapping browser is.

**The seat is an identity, not an auth gate.** Only the cookie's shape is checked, so a planted or known
`encore_tv` value (cookies are not port-scoped) counts as the same screen as its holder. That buys nothing a
`tv:claim` does not already give any LAN device under the no-lockout rule, so it is not a defect; never build
authorization on the seat. The same goes for the storage id: 16 random bytes only that page's storage holds, kept
in memory to link a new cookie to the screen it replaced, at most 32 per room, least recently seen out first. The seat's
screen, the room's TV and the connecting screen each keep their newest id (shortcut: lost on a core restart).

### The TV clock relay

A copy keeps its own muted element, so on its own it drifts: before the relay it ran up to ~90 ms off at 1x CPU
and a steady ~340 ms behind at 4x (proposal 34). Core relays the seat's clock so copies can follow it
(`src/lib/server/realtime/tv-clock.ts`; the copy side is `docs/FRONTEND.md#a-copy-on-the-tvs-clock`).

- **`tv:clock { entryId, positionSec, serverAt }`.** Built from each seated `tv:telemetry` `playing` frame (~4 Hz),
  after the seat check, and only for the current entry while the room plays, with a finite, non-negative position.
  `serverAt` is core's receive time (`performance.timeOrigin + performance.now()`). It goes on the room's TV topic
  with `ws.publish`, which skips the sender, so the seat never hears its own clock. Phones are not subscribed.
  The frame has no `rate` field (the proposal's had one): the seat always plays at rate 1, which
  `p34-copy-drift` asserts. A later PR that changes the seat's rate must add it.
- **`tv:ping { t0 }` -> `tv:pong { t0, serverAt, wallAt }`.** It is answered only on a `role=tv` socket, and only to
  that socket. `t0` must be a finite number and is echoed back. It moves nothing in the room. `serverAt` is core's
  monotonic clock (`serverNow`, what a copy's `tv:clock` is on); `wallAt` is `app.now()`, the wall clock every TV
  deadline is set on (the reel's start, an intro's end, a notice's expiry). A clock sync after boot moves the wall
  clock and not the monotonic one, so the new TV's `serverClock` reads `wallAt`.

**A copy can only receive the clock.** Nothing a copy, a guest phone or a cookieless `role=tv` socket sends feeds
`tv:clock`: the relay sits behind `seated(ws)`, so a copy's telemetry is still dropped before it gets there. The
clock says no more than `playback:state` already tells every socket in the room (which song, and where).

### The TV confirms a start

A song the room sends to the TV is not yet a song the TV plays: a dead file fails a moment later. So phones say
"You're up" only for `playback.startedId`, the last entry the TV was seen playing (#1078; `player.ts`). The seat sets
it with a `started` frame on its media element's `playing` event, which a file that never loads does not fire, or
with any `playing` frame past 0 s. Each sets it once per entry and publishes `playback:state`; neither moves the
playhead. Core stops waiting after `START_CONFIRM_MS` (20 s, past the intro card and the TV's own stall verdict),
and at once with no TV connected, so a silent TV cannot keep the singer from being told. A song that fails or is
skipped first is never confirmed, and its fallback cannot confirm the next one. Every song change resets
`startedId` to null (`EPHEMERAL_RESET`), so a Try again of a song that failed mid-song waits for the TV again.
`startedId` is never persisted: after a restart a song still playing waits for the TV's start again (`resumeWait`
at boot, on a TV's hello and on every `reconcileOnReady`), so it is confirmed at once with no TV back, else on the
TV's next frame or after `START_CONFIRM_MS` (#4147). Who paused the song (`pausedBy`, D-05) is kept in
`playback_state.paused_by`, so "Paused by Jo" outlives a restart.

### A song ends with no TV

The end is the TV's `ended` frame, but a room whose TV dropped mid-song still ends its turns (#4597; `watchEnd` in
`player.ts`). A song with no TV at its start holds at 0 instead (#5513, above) until a TV is back or a Start plays it. One watch per room ticks each second while a song is on stage and keeps
the room's playhead: the TV's last report, a seek or the start, plus the time it has played since (a pause stops it).
Once that playhead is past the song's `durationSec` plus a grace, with no TV frame for the song in that grace, the
turn ends as if the TV had sent `ended`. The grace is `END_GRACE_NO_TV_MS` (2 s) with no TV connected, and
`END_GRACE_MS` (20 s, as the start confirm) with a TV connected but quiet, past its own stall verdict. A TV that still
reports is never cut, however far behind the listed length it plays. A song with no known length never ends this way.

### Screens

The room's screens are room state (D-41): `RoomView.screens` is one `Screen` (`contract/screens.ts`) per screen
open or remembered tonight, removed ones included, the main TV first and then by `joinedAt`. Phones get it in the
snapshot and in `room.patch { screens }`, sent only when a row changed (a drift report inside the same tenth sends
nothing). The connected main screen whose `tv:audio` says blocked carries `soundOff: true` (#4513), so the host's
phone can say the TV needs a press. D-28 and D-41's routes, each answering `ApiOk` / `ApiError`:

| Route                                 | Body                                         | Does                                                           |
| ------------------------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| `GET /api/room/screens`               |                                              | `Screen[]`, for a cold HTTP load; anyone joined                |
| `PATCH /api/room/screens/{id}`        | `{ name?, shows?: 'all'\|'board'\|'words' }` | Renames it or sets what it shows; answers the `Screen`         |
| `DELETE /api/room/screens/{id}`       |                                              | Takes it out tonight; answers `{ undo }`                       |
| `POST /api/room/screens/{id}/restore` | `{ undo? }`                                  | Lets a removed screen back in, all night; answers the `Screen` |
| `POST /api/room/screens/{id}/resync`  |                                              | Fix: `syncing`, its scene and clock re-sent; the `Screen`      |
| `POST /api/room/screens/invite`       |                                              | `ScreenInvite { code, url, expiresAt }`                        |
| `POST /api/room/screens/{id}/make-tv` |                                              | Makes it the room's TV                                         |
| `POST /api/room/screens/{id}/reload`  |                                              | Sends it `event tv.reload { id, at, by }`; it reloads (T-16)   |

Every change is the `screens` room control ([The room host](#the-room-host)), checked first in each handler
(`rooms/screens-http.ts`), so a room's host who locks `screens` locks all of them together (`403 locked`, naming
the host). Errors: `400 bad_request` (a name over 24 or empty, an unknown `shows`), `401 not_joined`, `404
not_found`, `409 stale` (removing the main TV, a `shows` other than `all` for the main TV, restoring a screen that is not
removed, a resync of one whose socket is down), and `503 internal`, retryable, while the core has no screens
service. `src/lib/server/rooms/tv-screens.ts` keeps the list.
`server.ts` feeds it socket edges and wires the changes to the sockets and the seat (`app.screens`, built in
`ws/tv-screens-control.ts`, which also holds a removed screen's delayed shut-out).
A reload for a screen away tonight is queued: one per screen, the newest, delivered first thing at its next connect
and then cleared, and dropped after 10 min (`PENDING_RELOAD_MS`, D-47). A screen never seen is `404`.

- **A screen** is its `tvId`, the hash the seat uses. A cookieless `/tv` is one socket, and it can never be the TV.
  Each screen gets the lowest number no remembered screen has ("Screen 2"), and a name the host gives it replaces
  the number. A closed screen keeps its number and name for a day (`REMEMBER_MS`), so it comes back as itself. At
  most 64 closed screens are remembered (`REMEMBER_MAX`), and the oldest goes first, so a script minting cookies
  cannot grow the maps or the numbers.
  shortcut: names live in core's memory, so they survive a screen's reload but not a core restart. Persist them per
  room if hosts mind.
- **Drift.** shortcut: no copy sends `tv:drift` yet (`T14Words.svelte`), so a copy's sync never reads behind. A copy
  would send `tv:drift { ms }` (copy minus TV) every 2 s at most, from the error it measures while
  following. Core keeps the latest one per socket, only from a TV socket that does not hold the seat, only when finite,
  and clamped to ±60 s. A report older than 10 s is not shown.
- **Make this the TV** moves the seat at once, as a `tv:claim` would, and makes that screen the room's TV. A screen becomes the TV mid-song only when it
  is tapped there (owner ruling, proposal 34), so the action is refused with `409 stale` and `detail.reason: 'mid-song'` while a song is
  current. A cookieless screen gets `409 stale` with `detail.reason: 'no-cookie'`.
- **A screen's row** (D-41): `status` is `ok` while a socket is up, `reconnecting` for 30 s after the last one drops
  (`RECONNECTING_MS`), then `not-connected`, and `removed` after a `DELETE`. `sync` is `behind` past 300 ms of
  drift, with `behindSec` to a tenth, else `ok`; `syncing` for the 2 s after a resync. `name` is null until named,
  trimmed, NFC, at most 24. `id` is the screen's own id, also for the main TV.
- **Remove** keeps the row (D-41) with `removedBy`, so C-08's "Taken out tonight" lists it, and answers an `undo` the
  Undo toast spends on `…/restore` within `DELETE_UNDO_MS` (10 s; DL-H-11). The room hears `notice.screen { by, what: 'remove', name }`. Every socket of the
  screen gets one snapshot with `screen.status: 'removed'` and `removedBy` (T-15 names who) and leaves the seat as if
  it had closed. The socket stays open (D-47): it hears no room deltas from then on, only its own `tv.status`, and
  nothing it sends is read. Reconnecting, it is shut out again, until **restore** lets it back in, with or without the
  `undo`, any time tonight (`notice.screen { what: 'restore' }`); the night's close lets it back in too (#4875). The old page closes itself on that snapshot and
  says "This screen was removed" with **Open again**. No close code ends a removed screen's socket (4002 is retired, #5053); a TV
  socket still closes for a re-screen (`TV_RESCREEN_CLOSE_CODE`, 4004) or when it goes silent.
  The [room's TV](#the-tv-seat) cannot be removed (`409 stale`). A screen standing in for it can:
  the room's TV takes the seat at once if it is open; otherwise the seat waits the 15 s grace for it, and then the
  next screen stands in.
- **What a screen shows** (`TV_SHOWS`: `all`, `words` or `board`, see FRONTEND.md's T-14 and T-13) is
  set with `PATCH { shows }`, which must be one of the three (`400` otherwise). Core keeps it per screen with its name,
  and the screen reads it as its `tv.status` role (`screenState`). The seat's screen shows everything: setting it
  otherwise gets `409 stale`, and a screen that takes the seat is switched to everything. shortcut: D-41 lets a new
  seat keep its own `shows`; dropping the switch is a behaviour change for its own PR.
- **Resync** (Fix) sets the screen `syncing`, sends it its snapshot and the clock again, and settles to `ok` or
  `behind` on its next drift report. A second one while `syncing` answers the screen as it is.
  shortcut: the clock re-sent is the seat's last report, not extrapolated.
- **Invite** answers `ScreenInvite`: a `TV-n` caption (one more than the screens not removed), the URL by the typed
  address rule (#1791) with the room's join code, and a 10-minute `expiresAt`. The code is a label, not a secret.
  shortcut: the URL is `{address}/tv?room={code}`, since the TV page takes the room as `?room=`; D-41's
  `{address}/{code}/tv` needs a route of its own.
  `/tv?show=words` (or `board`) sends it on the socket, which core parses and keeps only for a screen with no layout
  yet, so a bookmark opens as that layout and a later choice of the host's survives its reloads.
  shortcut: layouts live in core's memory, like names, so a core restart puts every screen back on Everything until
  the host picks again or a `?show=` bookmark reconnects. Persist them per room with the names if hosts mind.
- **Only cookieless screens are capped: `ENCORE_MAX_SCREENS` per room** (default 4, `0` = no cap, then `too-many`
  never happens; the same number each screen is told as `limit`, D-47). One more is not closed (4003 is
  gone, D-28): at open it is sent one snapshot with `screen.status: 'too-many'`, joins nothing, and what it sends is
  dropped, so T-15 can say so. The TV lets that socket go and asks again every 8 s (`PartyClient`, `FULL_RETRY_MS`),
  staying `full`, so once a slot frees its next ask is let in and the screen leaves T-15 by itself. Each ask is a
  plain `hello` (no epoch or rev), so the one let in is always sent the room whole (#2778). A cookieless
  socket can never hold the seat, so it never counts against a screen that can.
  - A screen with a cookie is never turned away. A cookie is free to mint (`GET /tv`), so a cap on those could never
    hold back a script, only refuse the room's own TV (#1204's review). Memory stays bounded by `REMEMBER_MAX` and
    `REMEMBER_MS`, and no other socket kind is capped either.

None of this is on `/ws` for an admin: a socket never carries an admin session. A copy can report its drift and
nothing else here (a `?show=` only seeds its own layout, as above); the one room check on `/ws` is whether a
`tv:claim` names the room's TV ([The TV seat](#the-tv-seat)).

### The room host

D-02 (ENC-API-010, #1909; ENC-API-011, #1911). A room has at most one **host**: the phone that tapped Take host, or
accepted a hand-over. Hosting is opt-in and locks nothing by itself; the host then locks room controls one by one.
The machine's admin ([The host key](#the-host-key)) is a different role, and an admin session grants nothing in the
room (API-07).

- **On disk.** `rooms.host_singer_id` and `rooms.host_since` (null: no host), a `room_locks` row per locked room
  control (#5429), and `rooms.host_lock_all`, Lock everything (D-40). `host_invites` holds the hand-over
  invites (below), and `host_asks` only when each person last asked the host about each control; both are read and
  written through `RoomRepository.invites` (`src/lib/server/rooms/invite-repository.ts`).
  `RoomRepository.host(id)` reads them back as the contract's `HostState { by: { singerId }, since, locks, all }`,
  keeping only real controls, in `ROOM_CONTROLS` order. `hostNow(app)` (`src/lib/server/rooms/room-gate.ts`) adds
  `away`, which is not stored; the gate, the snapshot and a tap on a `/tv` all read the host through it.
- **The ten room controls** (`ROOM_CONTROLS`, `src/lib/contract/roles.ts`): `playback`, `skip`, `sound`, `line`,
  `people`, `screens`, `settings`, `crates`, `phases`, `night`. `canRoom(actor, room, control, now)` is the one rule, shared
  by the server and the snapshot: no host, yes; the host, yes; otherwise `locked` when `all` or the control is in
  `locks`. The server asks it through `roomGate(app, singerId, control)` (`src/lib/server/rooms/room-gate.ts`), which
  first needs a singer joined to the active room (`locals.caller.singer`); its HTTP refusals are `401 not_joined` and
  `403 locked` with `detail.host`, the host's singer id. On `/ws` a locked line op or `play.*` op is answered
  `reject` with code `locked`.
- **Where each control is asked.** `playback`: play, pause, restart and seek on someone else's song. `sound`: the
  key and guide of someone else's song on stage (#5674; On deck presets stay the singer's own). Their change plays
  live, but the turn's night row, which D-37 remembers per song, keeps the turn's own values (`player.ts`
  `ownSound`). C-23 has no switch for it yet, and the lock counts leave it out until #5674's UI part. `skip`: a skip
  or removing the song playing, on someone else's song. `line`: removing, moving or swapping someone else's turn.
  `people`: removing someone, and undoing a removal someone else asked for. `screens`: every Screens page action and
  a tap on a `/tv`. `settings`: every field of `PUT /api/room/settings` but the phase
  times, which are `phases`'s with `PUT /api/room/phase` and its pending answers. `crates`: the room's crates and the
  featured crate. `night`: Show the night, End the night and its Undo. A singer's
  own song and turn ask nothing: key and guide stay the singer's alone, and "Who can skip: The singer" keeps a
  skip with the singer and the room's host (#4930).
- **Another phone of the host's own kept person is not the host** (DL-OWN-05): hosting is a singer, not a person, so
  that phone gets `locked` like any guest.
- **`POST /api/room/host`** (Take host) answers `ApiOk<{ host }>`: `401 not_joined`, or `409 host_taken` with `detail.host` when someone else
  holds it. Two at once: the UPDATE is conditional on no host, so the first wins and the second gets the 409.
  Taking it again is a no-op. **`DELETE /api/room/host`** (Stop being host): the host only, else `403 forbidden`; it
  clears the locks and Lock everything too, and keeps them 5 s (`RESTORE_MS`, in this process only) for that singer:
  `POST /api/room/host { restore }` inside the window makes them host again with that exact state and the same
  `since`; after it, from anyone else, or after a restart, `410 undo_expired`; `409 host_taken` if someone took it.
  **`PUT /api/room/host/locks { locks, all }`** → `ApiOk<{ host }>`: the host only; `locks` must be an array of room controls and `all` a
  boolean, both required (`400 bad_request` otherwise, so nobody turns Lock everything on or off by omission). `all`
  keeps `locks` as they are under it, so turning it off brings the single locks back.
- **Ask the host** (C-24, C-22). **`POST /api/room/host/ask { control }`**, a room control or `'host'`: joined and not
  the host, with a host (`403 forbidden` otherwise, `400` for no or an unknown `control`); it sends
  `event { kind: 'host.asked', by, control }` to the host's phones and keeps only a `host_asks` cooldown row. A second
  ask about the same target within 2 minutes is `429 cooldown`.
- **The host write cap.** Take, Stop, the locks, Ask, and a hand-over's invite, accept, decline and Cancel share 20 a
  minute per singer (`429 rate_limited`, `Retry-After: 60`), so a hostless room's guests can't flood a phone with
  invites.
- **Hand-over** (C-11 Make host, C-25). **`POST /api/room/host/handover { to }`** → `ApiOk<{ invite }>`: the host, or anyone joined while the
  room has none (a plain invite to take host); `to` must be someone else in the room now, here or away
  (`400 bad_request` for yourself or a missing `to`, `404 not_found` for no such member, one who left or was removed, `403 forbidden` from a guest while there is a host). It
  writes a `host_invites` row (`from_singer_id`, the host who handed over or null in a hostless room, and `asked_by`,
  whoever sent it) that expires 2 minutes later (`HOST_INVITE_MS`, R12; with `ENCORE_FIXTURES=1` set at run
  time, `ENCORE_HOST_INVITE_MS` shortens it for C-25's AT-07 probe), replaces a pending one (now
  `cancelled`), and sends `event { kind: 'host.invite', id, from, expiresAt }` to the invitee's phones only
  (`app.outbox.toSinger`). **`POST …/handover/{id}/accept`** (→ `ApiOk<{ host }>`) and **`/decline`** (→ `ApiOk<{}>`):
  the invitee only (`403 forbidden`);
  past `expires_at`, or once settled, `410 invite_expired`; if hosting moved since the invite was sent, `409 stale`.
  Take host cancels a hostless room's pending invite, as Stop being host does (`host.invite-cancelled`
  `reason: 'stale'` to the invitee), so its accept is `410`. Accepting makes the invitee host with `since` restarted and the room's locks
  unchanged, and the room hears `notice.hostNow`. The server's clock decides expiry; no client timer moves host
  state. **`DELETE …/handover/{id}`** (Cancel): whoever sent it (`asked_by`), the host or anyone in a hostless room
  (`403 forbidden` otherwise, `404` for no such
  invite, `410 invite_expired` once settled or past its time); the invitee hears `host.invite-cancelled`, as an
  invitee whose invite a new one replaced does. A decline, and an expiry (a timer at `expires_at`), send
  `host.invite-answer { id, answer, by }` to `asked_by`; an accept is told by the deltas and `notice.hostNow`.
- **The pending invite is state** (D-40, AR-04), rebuilt from `host_invites` on every snapshot: `HostState.invite`
  on the host's own sockets only, and `MeView.hostInvite` (its `from` is `asked_by`) on the invitee's, so a reload
  on either phone shows it with
  the time left. A replay to the host carries it on its last frame, since the logged deltas are the room as a TV sees
  it. Every change to it sends the deltas.
- **Host away** (D-20, DL-OWN-06). Going away never ends hosting. Once the host's phone is away (no socket, or a
  quiet one, for D-20's minute), `host.away = { since, opensAt: since + presenceGraceMinutes }`, and from `opensAt`
  `canRoom()` answers yes for every control while the locks stay stored. They apply again the moment the phone is
  back. The away time is remembered past the presence record, so a host whose phone went `gone` is still host, and
  still away. The room channel's membership sweep (and every socket edge) sends the deltas at both edges and
  `notice.open` when locks lift that were set. shortcut: up to one sweep (20 s) after `opensAt`.
- **Hosting ends with the host, or the admin.** When the host leaves or is removed (`doLeave`), or the admin calls
  **`POST /api/admin/rooms/{roomId}/release-host`** (A-19; admin only, `404` for no such room, a no-op with no
  host), the host, the locks and every pending invite go, and the served room hears `notice.release`. An invite to
  or from someone who leaves expires.
- **What every phone hears.** Each change runs `app.outbox.roomChanged(...notices)`: the room's snapshot is diffed once, so
  phones get a `room.patch` with the new `host` and a `me.patch` with their `capabilities` and `isHost`, then one
  `event` frame per notice: `notice.host`, `notice.hostNow`, `notice.release`, `notice.open`, or one `notice.lock` per
  newly locked control with `what` naming it (`all` when Lock everything turns on). Opening a control sends the deltas and no
  notice.
- **The TV seat follows it.** A tap on any `/tv` takes the seat, as the room's TV, only while both `screens` and
  `skip` are open and "Who can skip" is Everyone (`tapNamesTv`, DL-BLD-65); otherwise it moves nothing and the tab
  stays a copy, so a guest cannot seat their own tab to get around a skip lock.

### Night phases

D-22 (ENC-API-065). The room is in warm-up, peak or late (`nights.phase`, default `warmup`, DL-BLD-66), `auto` or `manual`
(`nights.phase_mode`), with a Last call flag; `RoomView.phase`, `phaseSince`, `phaseMode`, `lastCall` and
`phasePending` carry it, and every change is one `room.patch`. `realtime/phases.ts` decides; `ws/room.ts` ticks it
every 10 s and whenever the stage changes.

- **Auto** follows the clock, forward only: peak from 22:00, late from 00:30 (`PEAK_AT` 1320 and `LATE_AT` 1470,
  minutes after local midnight; before 06:00 counts as the night before). "Local" is `TZ` when the core has one
  (`docker/.env`, copied from `docker/.env.example`, e.g. `TZ=America/Chicago`); without it, the zone the host's phone reported on its socket
  (`?tz=`, #2346), else the latest joined phone's; before any phone has, the core's own clock, which is UTC in a container. A due phase asks the host, else whoever
  last turned auto on, with `event phase.prompt` to that person only and `phasePending` (`to`, `askedAt`,
  `switchesAt`, never whom it asks) for everyone; the asked person's `MeView.phasePrompt` adds `askedOf`, so a reload
  rebuilds their prompt (DL-BLD-67), and every other singer's is `null`, so a resume clears an answered one; with nobody to
  ask it just switches. No answer in 1 min switches. "Switch now" (`POST /api/room/phase/pending/switch`) switches
  once no song is on, and "Not yet" (`POST /api/room/phase/pending/not-yet`) holds it 20 min; each answers
  `ApiOk<PhaseState>`. The clock suggests at the room's own times (D-43, `times` in `realtime/phases.ts`). shortcut: D-22's energy
  signal comes later.
- **Never mid-song (OPEN-P1).** A song on stage, paused or not, holds every switch until it ends: a due one, a
  prompt's minute running out, `switch`, and a pick. A pick (`PUT /api/room/phase { phase }`) turns auto off at once and
  shows as `phasePending` until the song ends, and as the picker's own `MeView.phasePrompt`. The switch lands as the
  song ends, before the next turn starts (#5264, above), with the picker's `notice.phase`. The held pick is stored
  (`nights.phase_held`), so a core restart mid-song still lands it (#5360). Turning auto off drops
  auto's own prompt, whoever turns it off; a held pick stays (#4856).
- **Who.** `PUT /api/room/phase { phase?, mode?, lastCall?, hold? }` → `ApiOk<PhaseState>` is `canRoom('phases')`. `hold: true` goes only
  with `mode: 'auto'` (H-08's Undo): Auto on, held 20 min as Not yet holds it (#4929); with a phase, that phase comes back
  in the same step, one `room.patch` (#5455). The pending answers are the asked
  person's, or `canRoom('phases')`; nothing pending is `409 stale`, checked before the lock. A switch by hand sends `notice.phase`; an auto
  one sends none.
- **Each night fresh.** End the night's close resets the phase to warm-up on auto with Last call off, and drops any
  prompt, held pick or Not-yet hold (#4876). The clock moves nothing while the party hasn't started (`started`), so
  a night closed at 01:00 stays in warm-up until the next Start the party, and only then reads the time (#4944).

### The host key

Proposal 30, PR 1 (#1080, #1119), and its v2 settings split. Settings come in two halves. **Party** is the room's:
turns, sound, the TV, lyrics, Ready for tonight, Show the night, the Screens page and People, each anyone joined
unless the room's host locked it ([The room host](#the-room-host)). **Server** is the admin's: processing (the
quality ceiling included), the library, accounts, the join address and the operator pages. A singer still runs the
queue (skip, reorder, remove, pick a song); the TV only displays.
`can()` (`src/lib/server/capabilities.ts`) says what the machine lets an actor do: `settings:write-processing`,
`settings:write-global`, `operator:read`, `media:delete`, `media:edit` and `people:reset` need `actor.host` (an admin);
playback and the Screens page are room controls (`roomGate`, `canRoom`), not capabilities; the setup checks ask a joined singer
directly ([Setup checks](#setup-checks)). The quality ceiling is the
model profile's (D-31), on the admin-only `PUT /api/admin/profile`. No room control is a capability, so an admin session alone
changes nothing in the room (API-07).

- **Where the key comes from.** With `ENCORE_ADMIN_TOKEN` set, that is the key. Unset, core mints a 256-bit
  key at every start (`HostKey`, `src/lib/server/host-key.ts`) and prints it once, as
  `[core] Admin link: <address>/admin#k=<key>` (D-03, `adminLinkLine`); `docker compose logs core` shows it. A
  rotation (`POST /api/admin/key/rotate`) prints the new one the same way. That line is the whole key, so anyone who
  can read core's log can open Server until the next restart or rotation: keep the log as private as the key, and
  cut the line out of a log you share. A fixed `ENCORE_ADMIN_TOKEN` is never printed. The minted key stays in
  memory only, for an admin's `GET /api/admin/link` (D-30), and is never written to the DB; a fixed
  `ENCORE_ADMIN_TOKEN` is kept only as its SHA-256 and never handed back. The address is the bound one when `HOST` is
  a specific address and no join address is declared; otherwise the same pick as the TV's QR
  (`startupAddress`), falling back to `localhost`.
- **One tap.** The key rides in the URL FRAGMENT, which no browser sends to a server, so it never reaches a
  request log, a proxy or a `Referer`. The admin gate (`src/lib/server/admin-gate.ts`, ADM-SH-10) sends
  every signed-out `/admin/*` URL but `/admin/sign-in` and `/admin/key` to
  `/admin/sign-in?next=<path+query>` with a 303, which keeps the fragment; an admin URL with no screen yet is gated by the `[...rest]` route, then
  404s. The admin layout's script, the first admin code to run, reads `#k=` once and strips it with
  `replaceState` before the page makes any request (ADM-SH-14); signed in it drops the key and sends nothing,
  signed out the sign-in page `POST`s it to `/api/admin/session` and replaces itself with `next` (a same-origin
  path under `/admin`, else `/admin`). A host need not have joined. The sign-in page (A-04) also takes the key by hand, for the
  `ENCORE_ADMIN_TOKEN` case and a link that lost its fragment.
- **A session lost mid-use (ADM-SH-13, AR-29).** An admin call answered `401 not_joined` calls `sessionLost`
  (`src/lib/admin/api.ts`): it stashes the page's unsaved form in `sessionStorage['enc-admin-draft:<pathname>']`
  (`src/lib/admin/draft.ts`, one JSON entry per route, read once and removed; never the key) and goes to
  `/admin/sign-in?expired=1&next=…`. The page reads its draft back with `takeDraft` after sign-in and toasts
  "Your unsaved changes are back". Only A-12's lyric edits and rename fields have drafts, so no page stashes one yet.
- **The session.** `encore_admin` is 256 random bits, `httpOnly`, `sameSite: 'strict'`, `path: '/'`,
  `secure` as `encore_singer`, 30 days, and expires on the server too (`admin_sessions.expires_at`). Only its
  SHA-256 is stored. Every unlock mints a fresh one, so a value planted from another port on this machine
  (cookies are not port-scoped) is never promoted. The old name, `encore_host`, is never read: a browser
  holding one signs in again, and an `/api/admin/*` 401 clears it.
- **The door's endpoints (D-03).** `POST /api/admin/session { key }` → `ApiOk<{ until, via: 'key' }>` and the
  cookie (`400 bad_request` empty, `401 forbidden` wrong key, never a lockout). `GET /api/admin/session` →
  `{ signedIn, until?, via: 'key' | 'login' }`. `DELETE /api/admin/session` signs out this browser only
  (`409 stale`, `detail.via: 'login'`, for a login, which has no row); `DELETE /api/admin/sessions` deletes
  every row (A-20's "Sign out everywhere"); from a login it signs out that login's own phones instead and leaves
  every key session, so a login never locks the key's owner out. Every other `/api/admin/*` route needs a session:
  `hooks.server.ts` refuses by matched route id (`needsAdmin`) and each handler calls `requireAdmin()` too,
  both through `adminRefused`: `401 not_joined` with no session at all, and `403 admin_only` to a joined phone, the
  room's host included (D-46). The admin UI sends either one to A-04 (`adminRequest`); the old screens read only
  `ok`, so they treat both alike.
- **Access (D-30).** `GET /api/admin/link` → `{ link, masked }`, or `{ fixed: true }` with `ENCORE_ADMIN_TOKEN`,
  always `Cache-Control: no-store`. `POST /api/admin/key/rotate` mints a new key, keeps this browser's session,
  signs out every other key session (login sessions have no row and stay, DL-OWN-08), and prints a new Admin
  link line; `409 stale` with `ENCORE_ADMIN_TOKEN`. A restart mints a new key but keeps every session. Both are
  the key session's alone (#3812): a login session gets `403 forbidden` with `detail.need: 'key'`, since the link
  would hand it the key, and a rotate from it would sign out every key browser and keep none. A-20 greys both rows.
- **Read caps (#3813).** Core's own `Bun.serve` passes `maxRequestBodySize` and its `/ws` `maxPayloadLength`
  (`src/lib/server/http/limits.ts`, 1 MiB each). The adapter's `BODY_SIZE_LIMIT` lives only in its own server
  (`index.js`), which core never runs, so without these Bun's defaults (128 MiB, 16 MiB) applied.
- **An admin login.** A login can carry `person_logins.admin`, so the owner
  unlocks Server by being logged in rather than pasting the key. `hostByTokens` (`src/lib/server/host-check.ts`)
  is the one check: a live `encore_admin` session, or a device cookie (`__Host-encore_device`, else
  `encore_device`) that resolves to a kept device whose person's login has the flag. `locals.caller.isAdmin` runs it
  for every HTTP admin gate. The socket never runs it, and reads neither cookie (API-07).
  `PUT /api/admin/session/login { use }` (D-30) sets it on the caller's own login only: turning it on needs the
  key's own session (`locals.caller.adminVia === 'key'`, else 403 with `detail.need: 'key'`), turning it off needs
  an admin; 409 with no login on this phone.
  **Turning it on signs out the person's other phones** and re-keys this one, as "Sign out the other phones"
  does: the flag follows the person, so without that a phone kept before the login existed would be the host
  too. From then on, only this phone and phones that log in afterwards count.
  The You page shows its switch, "Unlock Server with this login", to the key holder and to a login that has it.
  A stolen device cookie of an admin login is a host session, as a stolen `encore_admin` is; logging out,
  "Sign out the other phones" and a reset code all end it, and the flag goes with the login.
- **What a guest sees.** The party's pages are Room settings (`/room`, C-01 to C-14) since #2821, open to anyone
  joined, each room control behind its lock (C-24). The box's settings are the admin's: the admin pages send
  anyone else to `/admin/sign-in`. The server refuses a write either way, with 403.

**Threat model.** The audience is phones on the host's Wi-Fi, over plain HTTP; the north star rules out
exposure to the internet. What each attack gets:

| Attack                                                                                                | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A guest elevates to host                                                                              | Refused. The host capabilities read only `encore_admin`, or the device cookie of a login the key holder made admin; a singer cookie presented as either resolves to no session, and only the key's own session turns the admin flag on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| A guest retargets the QR (`joinOrigin`) to a phishing page                                            | Refused (403); this was the most direct path to stealing a session.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| The TV, or a cookieless socket or request                                                             | Holds no capability: no singer, no admin. A socket never carries an admin session and reads no admin or device cookie (API-07); every room check on `/ws` is `canRoom()` against the room's host and locks ([The room host](#the-room-host)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A guest's script claiming the TV seat                                                                 | With `screens` and `skip` open and anyone allowed to skip, it moves the sound and names the room's TV, as any guest's tap may (D-02, the no-lockout rule). The seat's holder can end songs, so otherwise the claim moves nothing (DL-BLD-65): the script stays a copy the host can remove from the Screens page. A Remove never leaves a free seat while another screen is open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Brute-forcing the key                                                                                 | Infeasible, because of key length alone: a minted key is 256 bits, and core refuses to start with an `ENCORE_ADMIN_TOKEN` under 24 characters. Characters are code points, counted after control and invisible format characters (U+200B, a BOM) are dropped and the ends trimmed; `ENCORE_WORKER_TOKEN` is read the same way, by core and the worker alike (#1197). There is no wrong-key lockout (#1173): a per-address one cannot slow guessing while the right key is still accepted, and a lock the right key obeys would let a guest behind the host's NAT, or anyone flooding, lock the host out. At a rate the LAN allows, say 10,000 guesses a second, a 256-bit key outlasts the universe, and so does a 24-character `ENCORE_ADMIN_TOKEN` if it is random; one built from a word or a pattern is the operator's risk, so use a password manager's random string. The comparison hashes both sides to 32 bytes and uses `timingSafeEqual`, so neither length nor content leaks. |
| A guest behind the host's address (NAT, a proxy, Docker Desktop) locking the host out with wrong keys | Can't. Wrong keys are not counted, so the correct key always unlocks, which is safe because a random key of at least 24 characters cannot be guessed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A percent-encoded or otherwise re-spelled path (`/%61pi/metrics`, `/api/%6Detrics`, `..`)             | Gets nothing. The Origin and JSON checks run on every unsafe method on every path, matched or not. The host gates live in each route and page load, which SvelteKit reaches only after decoding, and the hook's second layer keys on `event.route.id`, never the raw path. p9 sends each spelling raw.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Stealing a token from the DB file or a backup                                                         | Useless: singer and host tokens are stored as SHA-256 and looked up by hash.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Replaying a copied singer cookie after Leave                                                          | Refused: Leave replaces the stored hash with one of a token nobody holds (`endSession`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Sniffing the Wi-Fi                                                                                    | Over plain HTTP any cookie can be copied, as before. Put Encore behind an HTTPS proxy when guests are not trusted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| The key in logs, `queue:sync` or `/api/admin/metrics`                                                 | The minted key appears in the boot line, the line a rotate prints, and an admin session's `GET /api/admin/link` (never cached), and nowhere else. No payload carries a token or its hash: rosters come from `listPublic`, which strips both.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| CSRF from another site on the LAN                                                                     | See [Requests from other sites](#requests-from-other-sites).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A LAN discovery probe used to amplify, flood or fingerprint                                           | It can't amplify: a reply is sent only to a probe at least as long as it, from a private or link-local source, and at most 5 per source per 10 s. A malformed or oversized probe gets nothing. The reply says only where the HTTP listener is (no room code, token, user name or path). See [LAN discovery](#lan-discovery) (#1691).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| An mDNS query used to flood or fingerprint, or a forged answer to take the name                       | Only queries for Encore's own names get a reply, only from a private IPv4 address on the LAN link's subnet, at most 5 per source per 10 s, and a multicast record set at most once a second. Replies give only the name, address, HTTP port and service type. A forged conflict can only push core to `encore-2` and on, and past `encore-20` mDNS turns off; every QR keeps the IP either way. See [mDNS](#mdns) (#1781).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| DNS rebinding                                                                                         | Refused (421) before any route, `/ws` included: a rebinding page sends its own name as `Host`, and core answers only to IP addresses, the loopback names, the join address and `ENCORE_ALLOWED_HOSTS`. `X-Forwarded-Host` counts only with `ENCORE_TRUST_PROXY=1`. See [The host allowlist](#the-host-allowlist) (#1144).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| A copy or a cookieless `role=tv` socket feeding the TV clock, or flooding `tv:ping`                   | Can't feed it: `tv:clock` is built only from the seat's telemetry ([The TV clock relay](#the-tv-clock-relay)). A ping is unthrottled but answered 1:1 to its sender only, with a small fixed-size pong (`t0`, `serverAt`, `wallAt`). A socket's `hello` and `resync` together get at most one answer (a replay or a snapshot) a second ([The socket protocol](#the-socket-protocol)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A `/tv` socket lying in `tv:drift`, or opening screens to fill the room                               | A drift report sets one number on its own row of the host's Screens page, clamped, and moves nothing. A room takes [at most 4 cookieless screens](#screens), which can never hold the seat. Screens with a cookie are not capped (a cookie is free to mint, so a cap would only refuse the real TV); the room's TV always gets back in and takes its seat back from a stand-in (at the next song, if one is playing), and the host can remove any screen but the room's TV. Screen memory is bounded (64 closed screens, a day).                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| A guest renaming, promoting, removing or relaying out screens                                         | Allowed, as the `screens` room control, unless the room's host locked it (`403 locked`); a cookieless caller or the TV gets `401 not_joined`, and nothing on `/ws` but a tap on a `/tv` does any of it. A `/tv?show=` only seeds the layout of its own screen, and only one with none yet; a value core does not know is dropped, never stored or echoed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| A rogue worker                                                                                        | `role=worker` needs core's token (constant-time compare); with no usable token core refuses every worker. See [The worker token](#the-worker-token) (#1196). Like `ENCORE_ADMIN_TOKEN`, a set `ENCORE_WORKER_TOKEN` under 24 characters stops core from starting. The Origin check passes the worker, which sends no Origin. The token rides in the upgrade's `Authorization` header (#4640), cleartext on `ws://`, so it stops "connect to the port", not someone sniffing the Wi-Fi.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**A lost key.** Restart core and open the new link (a signed-in admin can also make a new key); or set `ENCORE_ADMIN_TOKEN` and open
`<address>/admin#k=<that value>`. Existing admin sessions survive a restart.

### Join codes

A room's join code rotates; the people already in the room stay in, since sessions are keyed by their own cookie,
never by the code (D-19, `src/lib/server/rooms/code.ts`).

- **Its shape.** 4 letters then 2 digits ("MANE42"), minted by `mintRoomCode` from `CODE_ALPHABET`
  (`contract/core/room-code.ts`), which leaves out O, I, L, 0 and 1 so a code read off the TV can't be mistyped into
  another valid one. Phones and the API accept any of that alphabet and any case (`normalizeRoomCodeInput`).

- **When it rotates.** On the admin's `POST /api/admin/rooms/<roomId>/code` (A-14, admin only, no Undo), and after
  12 h with nobody in the room (OD-15): the membership sweep pushes `rooms.code_expires_at` on while anyone is here
  and rotates the code once it passes. End the night (D-23) calls the same `rotateRoomCode` once its Undo
  window closes ([Party lifecycle](#party-lifecycle)).
- **The old code.** It is kept as `rooms.previous_code`. A join or a room preview with it answers `410 code_expired`
  with no `detail`, so the new code never leaks; any other unknown code is still a 404. The TV snapshot carries it as
  `room.previousCode` until `previous_code_until`, 10 minutes after the rotation, for T-01 to show struck. The
  rotation's broadcast sends the new code, QR and old code in one `tv.patch`; the room hub's 20-second sweep sends
  the patch that drops it, so a quiet room loses it at most 20 s late. The rotation's broadcast is `roomChanged`,
  which carries no event of its own.

### Singer colour slots

A singer's colour is one of 10 slots, `participants.slot` and `people.slot`, each an integer from 1 to 10 (D-27, OD-04).

- **Choosing a slot.** Any slot may be chosen, even one someone already holds (R9), because a name always shows beside
  the colour. `POST /api/join {slot}` and `PATCH /api/me {slot}` keep the slot asked for. `PATCH` refuses a slot
  outside 1–10 with a 400.
- **The server's pick.** With no slot sent, the server picks one. It takes the lowest free slot, and once all ten are
  held it takes the least-used one (`suggestSlot` in `src/lib/server/singers/join.ts`).
- **The join preview.** `GET /api/join/{code}` returns `taken` (each held slot with the name of whoever took it first)
  and `suggestedSlot`.
- **No hex colour.** The slot is the only colour a singer or person carries. The old screens' hex `color`, drawn from
  the slot, and the old ring's `color` mapped back to one went with them (#2177): a `color` a client still sends is
  ignored, and the server suggests a slot as if none were sent.

### Kept people

Proposal 30, PR 2 (#1109). A guest is a `participants` row for one night and stays the default. After their first
song, a guest can tap Keep me on the You tab; next time the QR opens on "Welcome back" and one tap joins them
as the same person. There is no email, no password and no signup screen.

- **Tables.** `people` (name, [colour slot](#singer-colour-slots)) and `person_devices` (one row per phone, keyed by the SHA-256 of its
  cookie, with `last_seen_at`). `participants.person_id` links a night to its person and is NULL for a guest.
  `src/lib/server/people/` owns both.
- **Keep me** (`POST /api/me/keep`, D-34) needs only the phone's singer cookie, at any time: no first song, and
  no live room, so it still works on `/ended` after the room closed. On a phone already kept for this person it
  is a no-op `200`. It is `403 forbidden` with no session, on a phone that holds someone else's live device
  cookie (so a borrowed phone cannot be taken over), and for a singer kept on another phone (log in instead).
  It creates the person from tonight's name and colour, moves tonight's playlists to it, sets the device cookie,
  and swaps the singer token (`linkPerson`), so a copy of the old singer cookie, one planted from another port
  say, never becomes the kept person. It answers the caller's `MeView`.
- **The device cookie.** `encore_device`: 256 random bits, `httpOnly`, `sameSite: 'lax'` (the QR opens the
  app from the camera, a cross-site navigation that must carry it), `path: '/'`, one year. Over HTTPS it is
  `__Host-encore_device` and `secure`, so a plain-HTTP sibling on the same host cannot plant one. Only its
  SHA-256 is stored.
- **Server-side expiry.** A device whose `last_seen_at` is 180 days old resolves to no one, whatever its cookie
  says. A returning join and opening the You tab count as use. At boot and then once a day on the reaper tick
  (`dailyPersonPrune`), idle devices are deleted, and a person left with none is deleted as though they had
  tapped Delete me, since nothing can bring them back.
- **The token rotates** on every returning join and on Sign out other phones: the device row gets a new hash and
  the phone a new cookie. The token it replaced keeps working for 2 minutes (`ROTATION_GRACE_MS`) or until the
  new one is first presented, whichever is sooner, so a response the Wi-Fi drops, a reload mid-request or a second
  tab does not un-keep the phone. "Presented" includes the phone's `/ws` upgrade, which carries the cookie about a
  second after a join (`seenOnSocket`), so on a normal join the window lasts about a second. A use inside the
  window is answered with the CURRENT token again and rotates nothing; anything older resolves to no one. The new
  token is `sha256(salt:previous token)` with a fresh salt, so the server can re-send it to whoever presents the
  previous one without storing any token in plain text. The salt and the previous hash are cleared the moment the
  window ends: on the new token's first use, on a late use of the old one, and on the reaper tick for a window
  that ran out unused (the tick writes only once the earliest window is due, #4246). Until then, the DB plus an old cookie would derive the live token.
- **A lost response with no retry un-keeps the phone.** If a returning join's response never reaches the phone
  and the phone does not try again within those 2 minutes, its old token is past its grace and the new one never
  arrived: the phone is no longer kept, and joins as a guest. Nothing else is lost (the person stays, with no
  live phone, until the daily prune or a host Reset phones), and a Keep me keeps it again.
- **A returning join that rotates the token ends every other night of the person** (#1250), in any room, online
  or not, through the same `endOtherSessions` Sign out other phones uses: each session ends and its sockets are
  released. So a thief who copied both cookies loses tonight's singer session too when the owner returns, not
  only the device cookie. A night still holding a turn keeps its name until the turn is done (below). When that
  turn makes the return a 409, the token rotates anyway, since the other nights have already ended, so a copied
  device cookie has no way back either, once the grace ends or the owner uses the new token.
- **A grace use only replaces its own stalled night**: a returning join on the token before a rotation rotates
  nothing, and ends only a night of the person in the room with no socket and no turn (the join whose response
  was lost), so it does not hold the kept name against the retry. A grace use does not by itself end the owner's
  live night. But it is handed the current token, so a copy used inside the grace is the owner's equal from then
  on: its next return rotates and ends the owner's nights, as in the copied-cookie row below.
- **The returning phone.** `GET /api/join/{code}` sets `you: { name, slot }` only when the request carries a live
  device cookie (or a singer cookie of tonight's singer here), with `cache-control: private, no-store`.
  `POST /api/join` with `returning: true` reads the person from the cookies alone (`401 not_joined` when none is
  live) and never takes a name (D-33, R1): when someone in the room holds the kept name it is `409 duplicate`, and
  the old screen then joins under a new name as a first-time guest, not as the person. The name is never a
  credential: a phone without the cookie is a new guest, whatever name it types.
- **A rename** (`PATCH /api/me`) of a kept night renames the person too, so the next night has it.
- **Sign out other phones** (`DELETE /api/me/sessions/others`, D-34) is for a phone kept with a login (`403
forbidden` otherwise, `401 not_joined` with no session). It deletes every other device of the person, ends every
  other night of theirs still signed in (`endSession` and the socket release a Leave uses), rotates this phone's
  token, and answers `{ signedOut }`, the number of phones it signed out.
- **Delete me** (`DELETE /api/me/keep`, D-34) needs the person's own device cookie (`403 forbidden` otherwise),
  and the client confirms first. `forgetPerson` deletes every past night's `participants` row and then the
  person's, and the [foreign keys](#schema-and-migrations) take the rest: every device, its login, every
  [night](#your-night) and [playlist](#playlists), their searches, lyrics reports, cheers and pending night drops.
  Tonight's row stays, unlinked, so the guest is still in the room; a night still holding a queue entry is unlinked
  instead of deleted, so the queue keeps its singer. Tonight's playlists (made since tonight's join) go back to
  tonight's singer first, so the night keeps working. The records of any account merge naming them go too. A duet
  they sang in, a night they ended, or a room still in End the night's Undo window, no longer names them. A column
  added later naming a person or a participant needs its foreign key, or `db/foreign-keys.test.ts` fails. The deletes
  are one transaction, so a failure part way leaves the person whole; other phones' sessions end after it commits.
  It answers the caller's `MeView`, now `kept: false`.
- **Sign out phones** (`/admin` → Accounts, "Reset phones" on the old page; `POST
/api/admin/accounts/{personId}/sign-out-phones`, admin only, #2547) is the admin's way to end a kept person's
  phones when their own phone can't: every device is revoked and every signed-in night ended with its sockets
  released (`signOutPhones` in `people/keep.ts`), so no old device cookie is welcomed back. The account stays:
  its login, recorded nights and playlists are untouched, and the owner logs in again (or joins fresh and taps
  Keep me). A person left with no login and no phone can't come back, so the daily prune forgets them. It answers
  `{ signedOut }`; an unknown id is 404. Nothing is broadcast: guests see only that person's own nights leave, as
  on any session end.
- **An ended night's name** (a rotating returning join, Reset phones, Sign out other phones, Delete me): the night's sockets stop counting
  (`PresenceTracker.endSession`), and its name stays held while it has a queued or playing turn, so a new guest
  cannot join under the name that turn waits under. Once the turn has played or been removed, the name is free
  at once, with no grace window, since nobody can come back as that night. Someone else rejoining meanwhile gets
  the usual "That name is taken".
- **One name per room ignores what cannot be seen** (#3820). A join or a rename stores the name NFC, with C0 and C1
  controls and invisible format characters dropped (`guestName`; U+200D stays for emoji sequences). It compares the
  name with every default-ignorable and the braille blank dropped, then NFKC, then case folded (`guestNameKey`). So
  "Jose" plus a combining accent is "José", "Alex" plus a zero-width space, a variation selector or a Hangul filler
  is "Alex", a fullwidth or math-bold "Alex" is "Alex", and a name with nothing visible left is `400 bad_request`.
  Known limit: lookalikes from another script, such as "Alex" spelled with a Cyrillic A (U+0410), stay distinct. Catching them needs
  UTS #39 confusables, which is out of scope.
- **Turns follow a proven return** (proposal 30 v2, PR 1). A returning join on the current device token (one that
  rotates) frees the name from the person's own ended nights in that room and hands their queued turns to tonight's
  night, in place, with their key, guide and holds (`AuthoritativeState.handOverQueued`), then re-syncs the room. While
  one of those nights is singing, nothing moves and the join gets "That name is taken" as before. A grace retry, a
  typed name and anyone else's turns never move: the device token is the only proof, the same one that already ends
  the person's other nights.
- **Nothing reaches the room.** `publicSinger` strips `sessionToken`, `roomId` and `personId` from every wire
  projection: rosters, `singer:joined`, `/api/me` and the settings loads. The TV learns nothing about accounts.

| Attack                                                                           | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typing a kept person's name on another phone                                     | A new guest. "Welcome back" needs the device cookie.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| A forged device cookie, or another phone's after Sign out other phones           | 401: it resolves to no row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| A copy of this phone's own cookie (sniffed over HTTP)                            | It shares this phone's row, so it works only until the token rotates (the owner's one-tap join or Sign out other phones) and the owner's phone then presents the new one (its `/ws` upgrade, about a second later), or 2 minutes pass; after that it gets 401. Inside that window the copy is answered with the current token, as the owner's own retry would be.                                                                                                                                                                                                                                                                         |
| A copy of both cookies, device and singer, kept in the room with its socket open | The owner's one-tap return ends that night: its session is refused and its socket closed, so the copy can no longer queue or skip as them (#1250).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| The thief uses the copy first                                                    | The rotation goes the other way. Once the grace ends, the owner's phone is no longer welcomed back, which is how the theft shows, and it can no longer sign out, rename or delete the person. The thief, holding the only live token and a linked night, CAN rename the person and Delete me them, history included. The recovery is the admin's Sign out phones: it signs out every phone kept as that person, the thief's included, and keeps the account, so the owner logs in again (or joins fresh and keeps themselves again). This sits inside the plain-HTTP Wi-Fi sniffing risk below: an HTTPS proxy is what prevents the copy. |
| A phone lost or sold                                                             | Sign out other phones from the phone you have, or Delete me, or ask the host to Reset phones. Or wait: 180 days unused and it is signed out.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A guest resetting someone's phones                                               | 403: Reset phones needs the host session; a guest's or the TV's cookie holds no host capability, and a cross-site request is refused by the Origin check first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| A device cookie planted from another port on this host (plain HTTP only)         | The victim sees "Welcome back" with the planter's name and taps "I'm someone else"; the planter gains nothing from it, but the plant blocks the victim's own Keep me (403). `__Host-` closes it over HTTPS.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Deleting or signing out someone else                                             | 403 `forbidden` unless the singer cookie and the device cookie name the same person. Every `/api/me/*` route reads the person from the cookies, never the URL or body.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| CSRF from another site                                                           | The Origin check refuses every write ([Requests from other sites](#requests-from-other-sites)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The DB file or a backup                                                          | Device tokens are stored as SHA-256 only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Sniffing the Wi-Fi                                                               | As for every cookie over plain HTTP. A kept person holds a name and a colour, never an email or payment detail; a [saved account](#saved-accounts)'s password crosses plain HTTP once per login.                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### Saved accounts

Proposal 30 v2, PR 2 (#1109): an optional username and password on a kept person, so the person can log in on
another phone. Keep me stays the one-tap way in; there is no email. `src/lib/server/people/accounts.ts` owns the
rules and `PeopleRepository` the rows.

- **Table.** `person_logins`: `person_id` (one login per person), `username` (lower-cased,
  unique), `password_hash`, `failed_count`, `locked_until`, and `reset_code_hash` / `reset_expires_at` for the
  admin reset code (below). `PeopleRepository.delete` removes it with the person.
- **Routes.**
  - `PUT /api/me/password { username?, password?, currentPassword? }` (D-34, G-32) → `ApiOk<MeView>` adds a login
    or changes it, the one route that writes one. It needs the kept caller: tonight's singer and the device cookie
    naming one person, as every `/api/me/*` route (`401 not_joined` with no session, `403 forbidden` otherwise).
    The old `GET|POST /api/account` had no caller left and went (#3838). A first login needs both a username and a password; after that it can change the username, the
    password, or both (DL-BLD-42), and `currentPassword` is required: a wrong one is the same `401 bad_login` a
    failed log-in gives. A taken username is `409 duplicate` with `detail.field: 'username'` (DL-BLD-43). A new
    password signs out every other phone and rotates this one's token; a username-only change does neither. 10
    writes a minute per singer. The answer carries `hasLogin` and `username`, and the room's re-read sends this
    person's phones `me.patch` with them.
  - `POST /api/account/login { username, password }` (`LoginRequest`) → `ApiOk<{ person: LoginPerson }>`, the
    display name and slot only. It keeps THIS phone for that person: a new `person_devices` row
    and the usual `encore_device` cookie (HttpOnly, `SameSite=Lax`, a year, `__Host-` and `Secure` over HTTPS, stored
    as SHA-256, rotated on each returning join). A phone already kept for that person rotates instead; one kept
    for someone else loses that keeping. The phone then joins with `returning: true`.
  - `DELETE /api/me/session` (D-35) logs out a kept phone: this phone's device row and cookie go; the account, its
    other phones and tonight's singer session stay, the session unlinked from the person (G-37). Leaving tonight's
    room is `POST /api/room/leave`.
- **Usernames** are case-insensitive, unique across the server, and separate from the display name. Only the
  person and the admin see one. One set through `PUT /api/me/password` is 3-24 of `a-z 0-9 _` (`USERNAME_RE`,
  DL-BLD-42); log-in still takes `.` and `-`, so a login made before keeps working.
- **Passwords** are 8-128 characters (NIST SP 800-63B: no composition rules), never the username, and never one of
  the 1,000 most common passwords of 8 or more characters (`common-passwords.ts`, from SecLists' `Pwdb_top-10000`,
  MIT; about 10 KB, server only; shorter common ones already fail the length rule) or a few party words
  (`karaoke1`, `encore123`). Compared lower-cased. They are hashed with **argon2id through `Bun.password`**, at m = 19 MiB, t = 2, p = 1 (OWASP's
  minimum; about 30 ms a verify on the reference host), and the PHC string keeps its parameters. At most two
  hashes run at once, so a burst of logins can't take the CPU from playback or the worker.
- **Lockout.** Five failures lock a username for 1 minute, doubling to 15 at most; a success clears it. Tries
  during a lock don't count, so guessing can't stretch it. It is stored on the row, so a restart keeps it, and
  usernames with no login get the same lock in memory. Attempts on one username (logins and password changes) run
  one at a time (`LoginGuard.serial`), so each reads the strikes of the one before: a parallel burst of ten wrong
  guesses is ten strikes, and the right password inside it is still locked out. A kept phone never needs the
  password, so a lock delays only the owner's NEW phones.
- **Per address.** 10 tries, one back every 6 s, across all usernames, in memory and keyed on SvelteKit's
  `getClientAddress()` (one shared bucket when the adapter can't say, so the limit never drops). Served directly,
  that is each phone's own address (`server.ts` hands the Bun server to the handler, which reads `requestIP`).
  **Behind an HTTPS reverse proxy** (README, Security) it is the proxy's address, so every phone shares ONE bucket
  and one guest's ten wrong tries refuse everyone's logins for a minute. Set svelte-adapter-bun's `ADDRESS_HEADER`
  on core to the header the proxy writes (`X-Forwarded-For`, with `XFF_DEPTH` the number of proxies from the right,
  `1` for one; or `X-Real-IP`). Set it ONLY behind a proxy that writes that header on every request: without one,
  any client can send it and pick its own bucket, and a request missing it fails. Under Docker, add both names to
  core's `environment:` list in `docker/compose.yaml`, which passes only the names it lists.
- **No enumeration.** Every failed login is the same `401 bad_login` with no detail, byte for byte: an unknown
  username, a wrong password and a malformed field read the same (a body that isn't a JSON object is
  `400 bad_request`, before any lookup), and each runs exactly one verify (against a
  random dummy hash when no login matches, made once at boot so the first one costs no extra hash), so neither the
  body nor the time tells them apart. A lock answers `429 rate_limited` as the address bucket does (D-34, R20),
  after the same one verify, with `Retry-After` the whole seconds left on the lock (the bucket's is its 6 s refill);
  an unknown username locks the same way and counts down alike, so a lock says nothing about whether the name
  exists. Adding a login
  has to say "That username is taken." (409), which needs a kept phone and spends the same bucket.
- **The idle prune** drops idle devices but keeps a person who has a login.
- **Nothing secret in logs.** The account code logs nothing, so no password, code or failed username (a password
  typed into the username field is the usual leak) reaches the log.
- **The reset code** (proposal 30 v2, PR 5) is the recovery with no email. The host, on `/admin` → Accounts →
  **Reset password**, gets a one-time code for a person with a login (`POST /api/admin/accounts/{personId}/reset-code`,
  admin only; 404 unknown, 409 no login; `cache-control: no-store`).
  - 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O, 1/I/L; about 39 bits), from `crypto.randomInt`,
    valid 15 minutes (`RESET_CODE_MS`). Only its HMAC-SHA-256 is stored, keyed by 32 random bytes that live only in
    core's memory, so a copy of the database can't brute-force a live code; a restart voids live codes, and the host
    issues another. The plain code is in that one response and the host's dialog, never logged. A new code replaces
    the old one and lifts the lock, since the host vouches.
  - The owner redeems it with `POST /api/account/reset { username, code, password }`, from the login sheet's
    **Use a reset code**. The new password follows the password rules first, which say nothing about the code.
    Then, in the username's queue, the code's hash is compared with `timingSafeEqual`, always once (against a random
    hash when no live code exists), so a missing, expired or wrong code costs the same and answers the same 401
    `bad_login` as a wrong login. The reset answers the API envelope as login does: 400 `bad_request` for a refused
    password, 429 `rate_limited`, else `{ person: LoginPerson }`. A failure strikes the login's own lockout; the per-address bucket applies. The right
    live code passes that lock, so someone failing logins on purpose can't block the owner's recovery; guessing
    stays bounded by the bucket (about 150 tries per address in a code's 15 minutes, against 31^8).
  - A good code works once: in one transaction the password is set, the code spent, the lock cleared and every
    phone of the person signed out (their nights end too); this phone is then kept as a login keeps it.
- **The admin's accounts (D-46, A-17 to A-20)**, admin only (`401 not_joined` without an admin session), in
  `people/admin.ts`. Every answer is `ApiOk<T>`:
  - `GET /api/admin/accounts?cursor=` lists every kept person as an `AccountRow`, last seen newest first, 50 a page,
    with an opaque `next` and `total`, every kept person (A-17's sub). `lastSeen` is their newest phone's, else when they were kept; `nightsKept` counts their
    nights with a song sung (DL-BLD-59, as the history list; the export's per-night `songs` the same); `isHostNow` is one of their singers holding the room's host right now (the stored host names a singer).
    A person being merged away or deleted is gone from the list and from the detail at once, inside the Undo window.
    `GET /api/admin/accounts/{personId}` adds `username`, `isMe` (the caller's own kept person) and `lastAdminLogin`
    (theirs is the box's only admin login), and `pending` while a merge into them waits out its Undo window, so A-18
    can tell a `409 stale` "being merged" from "changed" (DL-BLD-309); `404` for nobody.
  - `POST …/sign-out-phones` answers `{ signedOut }`, the phones it signed out, and keeps the account (Sign out
    phones above).
    `POST …/reset-code` answers `{ code, expiresAt }`, the time as ISO.
  - `PUT …/admin { on }` gives or takes a login's admin power. Giving it needs the key's own session (`via: 'key'`):
    a login session gets `403 forbidden` with `detail.need: 'key'`. It then signs out every phone the person is kept
    on, so only a phone they log in on again holds it, and answers `{ admin, signedOutPhones }`. Taking it away needs
    no key. A person with no login is `409 stale` (`detail.login: 'none'`).
  - `GET /api/admin/sessions/count` answers `{ open }`: the open key sessions, plus the caller's own when it is a
    login session, which has no row. A count only, never which browser.
- **Deleting and merging accounts** are D-46 pending operations: each answers a signed `{ undo, undoMs: 10000 }`, and
  `POST /api/admin/accounts/{personId}/undo { undo }` is the one inverse of both inside the window (`410
undo_expired` after, or for a token that isn't this person's). While either side of a delete or merge waits, a
  second merge or a delete of either is `409 stale`.
  - `DELETE /api/admin/accounts/:personId` holds the delete for the library's Undo window (`PendingDeletes`), then
    runs `forgetPerson`, as Delete me does. An unknown id is 404. A delete still waiting when core stops is
    dropped, so nothing is deleted.
  - `POST /api/admin/accounts/{from}/merge { into }` waits out the same window, recorded in `account_merges`
    (pending, then applied or undone; a row a restart left pending is applied at boot, `settleMerges`). Then it
    moves every column naming `from` onto `into`, in ONE transaction (`PeopleRepository.merge`), and deletes
    `from`: phones, nights, history (duets sung as partner too), cheers, searches, lyrics reports and playlists. The
    columns are the ones SQLite lists as pointing at `people` (`moveRefs`), so none can be missed. A song both saved
    keeps `into`'s row;
    `into`'s login wins, or takes `from`'s when it has none; the stricter night choice wins, so if either had opted
    out of kept nights, `into` ends up opted out. One person is `409 duplicate`, an unknown id `404`. A merge can
    carry an admin login to other phones, so with one on either side it needs the key's own session, as giving admin
    does (`403 forbidden`, `detail.need: 'key'`); and a side whose phones would come out admin without having been is
    signed out in the same transaction (#4529).
  - The ids come from the admin's own list and are checked to exist; the routes read and change nothing else.
- **Plain HTTP.** On `http://` the password, and a reset code, cross the Wi-Fi in clear when used, as every cookie
  does; see the README's Security section. A reset code is short-lived and single use. Nothing about the listener
  changes.

### Removing people

Proposal 50, PR 4 (#1109). A guest whose phone is gone, or who rejoined under another name, can be removed from the
room on Settings → People, so their name is free and their turns stop waiting. `src/lib/server/singers/remove.ts`.

- **Who.** The `people` room control ([The room host](#the-room-host)): anyone joined may remove any member, here or
  away (`roomMembership`), unless the room's host locked it; then only the host may. An admin session alone may
  not (API-07). Nobody removes themselves; that is Leave. Who asks is the request's caller alone (`peopleActor`).
  Membership is read on the server when the request lands, never taken from the phone. Removing the host ends the
  hosting.
- **`GET /api/people`** answers `{ here, away }`, each row `{ id, displayName, slot, songs, canRemove }`, for the
  asker's room only. `songs` counts the turns a removal would take off the queue. 401 for anyone not joined and
  not the host.
- **`POST /api/room/people/{singerId}/remove`** (D-24) removes them at once and answers `ApiOk<{ undo }>`. Refused:
  `404 not_found` when the id is not a member of the asker's room, `400 bad_request` for yourself, `403 locked` (or
  `401 not_joined`) from the room gate. The singer on stage is skipped first, under the skip rules (D-05): a skip
  the room refuses refuses the removal (`403 not_yours` under "Who can skip: the singer", `403 locked`). The confirm
  answers those as the skip would: the rule toast, or C-24 for `skip`.
- **What a removal does, in order.** Their phones hear `room.removed-you {by}` in a frame of its own, sent at once
  and ahead of every delta of the removal. Then the night ends as a Leave does: `doLeave` takes their waiting turns
  off the queue, forgets their presence and ends the hosting if they hosted; `endSession` replaces the token, their
  sockets are released and `singer:left` is broadcast. The room hears `notice.person {by, name}`. The name is free
  at once. A kept person's devices and history are untouched, so they can come back with Welcome back.
- **`POST /api/room/people/{singerId}/restore { undo }`** within 10 seconds (`REMOVE_UNDO_MS`) plus 2 seconds of
  grace puts back their session (the same phone is in again once it reconnects; away until then) and each waiting
  turn beside its old neighbour, as a line Undo does. `undo` is signed by the app's signer over ids only and is
  single use; a forged, spent or late one is `410 undo_expired`. From inside the removed person's room only
  (`404 not_found` otherwise), by whoever removed them, or anyone the `people` control lets in (the room gate's
  refusal otherwise). Their name was free at once, so while someone who joined in the window holds it, the restore
  is `409 duplicate`, as a join under that name is: never two people of one name. So is a phone that joined again
  in the window, under any name: a kept person's, or a guest's still sending the `encore_singer` cookie the removal
  ended (`noteRejoin`, #5301). Only that same cookie is caught: from another browser, or with cookies cleared, the
  restore goes ahead. A refused restore does not spend
  the token, so it lands once the name is free again inside the window. A turn whose song was deleted since is not
  booked again.
  shortcut: a host the removal cleared stays cleared, and a skipped song stays skipped.
- **In memory.** What a restore puts back does not survive a restart; a restart voids the token.

| Attack                                                                 | Outcome                                                                                                                                       |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| A guest removing someone holding their phone                           | Allowed while `people` is open (D-02), with the 10-second Undo; a room's host who minds locks `people`, and the guest then gets `403 locked`. |
| A guest removing someone in another room, or an id that isn't a member | 404: the room is the one on now. A session from an earlier room is `401 not_joined` (#4631).                                                  |
| A guest cancelling someone else's removal                              | Allowed while `people` is open; `403 locked` once the room's host locked it, unless they are the host.                                        |
| A cookieless request, or the TV                                        | 401: it names no singer and no host session.                                                                                                  |
| A prank removal of someone away                                        | They leave the list, but their night ends only after the 10-second Undo. Anyone can rejoin afterwards, a kept person with Welcome back.       |
| CSRF from another site                                                 | The Origin check refuses every write ([Requests from other sites](#requests-from-other-sites)).                                               |

### Your night

Proposal 29, PR 2 (#1108). Each singer's turns are kept for their own recap ("Your night"). The phone's screens
are PR 3 ([FRONTEND.md](FRONTEND.md#your-night)); the TV's come later. `src/lib/server/nights/` owns it:
`NightLog` (`repository.ts`) holds what lives in memory and the rules over it, and extends `NightRows`
(`night-rows-repository.ts`), every query and write that needs no memory; `night-types.ts` has the shapes.

- **Tables.** `performances`: one row per turn that finished, was skipped or failed, with the song, start and
  end, the key and guide it ended on, how many times its singer changed the key, and how many people cheered it
  (D-06). `performance_cheers` holds who, one row per person (the participant, and the person once kept, so a kept
  person's two phones count once), only so a person counts once (a Try again too); nothing
  reads it but that count. It goes with its turn, and Delete me deletes the cheerer's rows; the counts on others'
  turns stay. `nights` groups a room's turns: a turn more than 6 hours after the
  room's last one starts a new night (`NIGHT_GAP_MS`). The snapshot names the night as `room.nightId` (D-20,
  `NightLog.nightOf`): the night still going, else the next night's, so a night has one id from its first
  snapshot on. The phone's offline queue scopes its ops by it. The next night is its `nights` row from that first
  snapshot, not yet begun (`ended_at` null) until its first turn or End the night begins it (#4051, #5429), so a
  restart before the first turn keeps the id and a phone's replay from before the restart still matches. A row not
  yet begun is never the current night, in anyone's history or a cold /ended. There is no device data, no
  IP and no user agent.
  `plays` is unchanged and stays singer-free (the old `/api/stats` that read it is gone, #3983).
- **Recording.** `advance()` in `realtime/player.ts` calls `onTurnEnded`. `recordTurn` takes the turn's counts,
  end time and kept person at once, and writes the row on `setImmediate`, after the handoff's frames are
  flushed; a failure is logged and never reaches playback. The start time is the turn's `plays` row. Key
  changes and cheers are counted in memory for the turn on stage only, so a restart mid-song loses that song's
  counts, and a turn that leaves the stage another way (removed, or its song deleted) is not recorded and its
  counts are dropped when the next turn counts. A failed turn sung again on Try again keeps its one row and
  takes the later outcome.
- **The gap before the write.** A Delete me that lands between a turn's end and its write wins: the turn's
  person is gone, so no row is written. A guest's Delete my history in that same gap does not catch the turn
  that just ended; its row lands a moment later and can be deleted again.
- **Recording is on by default**, as the north star sets for home parties. "Don't keep my nights" adds the singer, and the
  kept person when the device cookie proves it, to `night_opt_outs`; a turn of anyone listed writes nothing.
  Opting out stops new rows only: the nights already kept stay until Delete my history.
  The opt-out is its own table so no roster projection can carry it, and Keep me copies it to the person.
- **The D-35 endpoints** (ENC-API-135; G-33, G-34, G-37, G-29). Types and guards in `contract/nights.ts`, the
  shapes in `nights/history.ts`, the shared caller in `nights/http.ts`. Every one is `ApiOk`/`ApiError` (03 §1.3):

  | Endpoint                            | Body         | Answer                | Auth                                      |
  | ----------------------------------- | ------------ | --------------------- | ----------------------------------------- |
  | `GET /api/me/nights`                | —            | `ApiOk<MeNights>`     | joined (history actor)                    |
  | `PUT /api/me/nights/keep`           | `{ keep }`   | `ApiOk<{ keep }>`     | joined (history actor)                    |
  | `GET /api/me/nights/{id}`           | —            | `ApiOk<NightRecap>`   | joined; `404 not_found` unless it's yours |
  | `GET /api/me/nights/tonight`        | —            | `ApiOk<TonightRecap>` | joined                                    |
  | `GET /api/me/songs`                 | —            | `ApiOk<MeSongs>`      | joined (history actor)                    |
  | `PUT /api/me/songs/{mediaId}/prefs` | `SongPrefs`  | `ApiOk<SongPrefs>`    | joined; `404 not_found` if not in library |
  | `GET /api/me/stats`                 | —            | `ApiOk<MeStats>`      | joined (history actor)                    |
  | `POST /api/room/leave`              | `{}` or none | `ApiOk<{}>`           | joined                                    |
  | `DELETE /api/me/session`            | `{}` or none | `ApiOk<{}>`           | kept (`403 forbidden` without the device) |
  | `DELETE /api/me/history`            | `{}` or none | `ApiOk<{ deleted }>`  | kept (`403 forbidden` without the device) |

  No singer session is `401 not_joined` on every one. A body of the wrong shape is `400 bad_request`. The five
  writes take the shared write bucket: each charges tonight's singer, and a kept phone's also charges the person
  every phone of theirs shares, so Keep me / Delete me never hands a phone a fresh one. 10, one back every 6 s,
  then `429 rate_limited` with `Retry-After`. Anything else is `500 internal`, retryable, naming no detail.

- **Reading.** `GET /api/me/nights` lists your **ended** nights, newest first, with no paging: a night is ended
  once it is neither the room's current night nor the id its next will take, so tonight (and a night End the
  night's Undo brought back) is not listed. Each `NightSummary` is your sung songs that night (DL-BLD-59, as the
  singer or a joined duet's partner), their cheers in people (`cheersUnit: 'people'`, D-06), your most-cheered
  song inline, the date as "Sat 14 Nov" in the phone's zone and the place. `count` is `nights.length`: G-29's
  "Your nights", cached on the phone in `src/lib/client/you/nights.ts` ("–" until it answers). With Keep off the
  list is empty. `?tz=<IANA name>` is remembered in `encore_tz`, the zone the dates are in (anything
  `Intl.DateTimeFormat` refuses is ignored). `GET /api/me/nights/{id}` is one ended night's `NightRecap`: your
  songs in the order sung, the first duet partner as `with`, and from the whole night's sung turns the room's
  most-sung title (`top`) and how many people sang. Both answer only about the caller: the singer from
  `encore_singer`, and the kept person only when the device cookie names them too, as for Delete me
  (`historyOwnerOf`). A copied singer cookie is not the person: once the owner's device token rotates, the copy
  reads and deletes only its own night. A night you sang nothing in, one still going, one deleted and the
  reserved id `tonight` are all 404, and with Keep off every night is, as the list hides them (#4018).
  `GET /api/me/nights/tonight` returns `recapNow()`'s recap **unmodified** as `room`, the same pass the `recap` delta and the TV read (D-17), and `mine`: your own songs tonight from that
  pass, oldest first; a failed turn (D-11) is not one. It is tonight's room's only: a seat from a night that has
  closed, or a session from another room, is `401 not_joined` (#5033).
  The phone reads them on G-33 (`/you/nights`) and G-34 (`/you/nights/[id]`); the old You pages that loaded them on
  the server went with ENC-YOU-090.
- **Sung before and your stats** (NEW-05, NEW-06; ENC-NGBE-003/-005). Both read the rows `GET /api/me/nights`
  lists (`keptHistory`: ended nights, sung, none with Keep off), so the three can never disagree.
  `GET /api/me/songs` is each song you sang once, latest first, with `lastSungAt` and the `keyShift` and
  `guideLevel` your next add of it would use. `GET /api/me/stats` is `{ songs, nights, cheers }`: sung turns,
  distinct nights, and the cheers in people on them, the You hero's "23 songs · 6 nights · 214 cheers".
- **Remembered key and guide** (D-37, NEW-05). `line.add` with no key or guide of its own, and Sung before, both
  take them from `rememberedFor` (`songs/remembered.ts`): the `song_prefs` row you saved for the song, else the
  newest finished performance's, else key 0 and the room's guide. `PUT /api/me/songs/{mediaId}/prefs` saves
  exactly `{ keyShift, guideLevel }`: an integer within ±`MAX_KEY_SHIFT`, and `null` or a level
  `clampGuideLevel` keeps as it is. Only a song the library holds is taken, checked before the body, so an
  unknown id is 404 whatever is sent (XR-API-04). A row has one owner, like a playlist: a kept phone's is the
  person's, so every phone of theirs reads it; a guest's is tonight's singer's, and Keep me moves it to the person
  (`linkRows`). With Keep off it is still saved, under tonight's singer: setting a key is an explicit act, not the
  history Keep governs. Delete me and the guest prune take it by foreign key, a merge moves it, and
  the export lists it as `songSettings`, by title.
- **Place.** `nights.place` is written when the night's row is made, and `nights.cheers_unit` is `'people'`.
  shortcut: rooms have no name (no 03 §3 item adds `rooms.name`), so `place` is null and every night reads the copy
  `you.nights.placeUnknown`, "a party". `nights_place_idx (room_id, ended_at)` is `nights_room_idx`, made once.
- **Keep my nights** (`PUT /api/me/nights/keep`) is "Don't keep my nights" inverted: `keep === false` is a
  `night_opt_outs` row for the singer, and the kept person when the device proves it. It is your own setting, so
  no room control or host lock is asked. Turned off mid-night, tonight still answers `tonight` and its rows are
  dropped when the night ends instead of kept (held unnamed for the recap, like any opt-out); turned back on
  before the end, they stay.
- **Delete history** (`DELETE /api/me/history`, `NightLog.deleteFor`): your rows in ended nights, your name on
  others' duets there, and any of those nights left with no row at all; `deleted` counts your nights that went.
  A night left empty that isn't `closed` yet (lapsed, or mid-close) keeps its row, the room's live state and the
  close's crash marker, until a settle after its close (#5773). One that settle no longer reaches (its discard
  expired first) goes at the next boot or daily sweep, once it ended over 48 h ago (#5779).
  "You sang last time" (D-10) reads the same rows, so it empties with them. **Tonight's rows stay**, so the room's
  live recap does not move under everyone else (you still are not counted a first); they are dropped when the
  night ends, as with Keep off. That pending drop is a `night_discards` row (#2481), so it survives a restart: the
  socket's boot (`settlePending`) drops a night that ended while the server was down, and End the night or the next
  read drops one that ends later. Playlists and the account are untouched. Keep me stamps tonight's rows with the
  person (`performances.person_id`), and Delete me deletes them all.
- **Log out** (`DELETE /api/me/session`) deletes this phone's device row and `encore_device` only. The person,
  their playlists and nights, and tonight's singer session stay, so the caller is still in the room. The session is
  unlinked from the person, since the room reads a linked session as kept (`accountOf`); songs already sung keep
  their `person_id`.
- **Leave** (`POST /api/room/leave`, `leaveRoom` in `singers/leave.ts`): the leaver's own song on stage ends
  first, as End song does (D-05), so the TV never holds a singer who has gone; then `doLeave` removes their
  queued turns, turns a duet they were partner to solo with `notice.duetSolo` (D-07), drops them from `here`,
  and releases the host with `notice.release` when it was them (D-02, D-40). The session ends on the server, its
  sockets close (`releaseSinger`), `singer:left` is published and `encore_singer` is deleted; the device cookie is
  not touched, so Join again still knows a kept person. A cookie whose session already ended answers `ApiOk<{}>`
  again (idempotent). After End the night closed the night the singer joined, it is `410 room_ended`.
- **What D-35 deleted.** `PATCH`/`DELETE /api/me/nights`, `GET`/`POST /api/leave` and
  `DELETE /api/account/session`. The old You page and the adapter that bridged it to the new paths went with
  #2177.
- **Retention.** At boot and once a day on the reaper tick (`dailyNightSweep`), a guest's rows older than 90
  days go (`GUEST_NIGHTS_RETENTION_MS`). The `nights` rows stay: each holds only a room id and two times, no one's
  data. A kept person's rows stay until Delete me, or until the person is pruned after 180 days with no phone. Both
  periods are constants for now.
- **Nothing reaches another phone.** No frame carries a performance, and the host has no route to a guest's
  history: the host cookie is not a singer cookie. The room gets only [the recap](#the-recap) below, and your own
  songs tonight (`me.tonight`) reach only your own phones.

### The recap

D-17 (ENC-API-055; T-11, T-12, G-34, S-07). The room's recap totals are worked out on the server, once per
broadcast, by the shared `recapOf()` in `src/lib/party/derive.ts` (`src/lib/server/nights/recap.ts`). They go out as
the snapshot's `recap` (and the `recap` delta), and the same pass fills each phone's own `me.tonight`. Phones and the
TV never compute it.

- **Tonight's turns.** The room's `performances` rows over the last 48 hours, plus the turns held in memory for
  people who opted out (below), from the room's last End the night (`nights.closedAt`; the song it stopped started
  before, so stays in the closed night), cut to the latest run with no 6-hour gap (`tonightPlays`). Up for grabs
  reads "tonight" the same way (#4880).
- **What counts as sung (DL-BLD-59).** A finished turn, or one skipped or ended with End song after
  `SUNG_MIN_PLAY_MS` (30 s) of playback (`countsAsSung`, the same rule as the shelves' SQL). A skip under 30 s
  never counts, and neither does a failed turn, or a song cut by End now (`end: 'cut'`, DL-BLD-116, #5357). The
  songs, singers, cheers, the loudest song, duets, firsts and `me.tonight` all use it.
- **Totals.** `songs`, `singers` (singers and joined duet partners), `cheers` (people, summed per song) and `people`
  (everyone in the room, here and away, so going away moves no recap). `duets` lists the joined duets. `firsts` are
  those with no song before tonight: by person once kept, otherwise by singer.
- **Opted out (OD-12, OPEN-Q10).** "Don't keep my nights" still writes no row. The turn is held in memory only
  (`NightLog.holdUnkept`), so a restart forgets it. Those people, and a partner or singer whose kept row now
  belongs to someone who opted out, are counted in every total and in `privateCount`, and never named. A song with
  one of them on it is never `loud` (the loudest song that names nobody who opted out is) and never a duet, and they
  are never a first. `me.tonight` is yours alone, so it still lists an opted-out person's own songs. It leaves off a
  partner who opted out.
- **Songs inline (DL-BLD-39).** `loud`, `duets` and `me.tonight` carry `RecapSong` (`id`, `title`, `artist`,
  `signColour`), read from the media row, so a recap renders after the line and the song map are empty. A recap
  song wears its own colour, `signColourOf(id)` as on every screen (#3960); there is no `artId` yet.
- **When it moves.** A turn's row is written just after its handoff frame, so `recordTurn` broadcasts once more
  when it lands. The pass is cached until a turn is written, someone opts in or out, the headcount moves, or a
  minute passes.

### Tonight

Proposal 29, PR 4. "Show the night" shows the room's recap on the TV (T-11; [The recap](#the-recap)).

- **The route.** `POST /api/room/night/show` (D-17; it replaced `POST /api/host/tonight`) is the `night` room
  control ([The room host](#the-room-host)): anyone joined unless the room's host locked it, refused
  (`401 not_joined`, `403 locked`) before anything is read. It answers `409 stale` with `detail.reason: busy` while
  a song is current or any turn is waiting in line (`inLine`), so it never plays over a song. A stepped-out, held or
  failed turn doesn't block it, and the phone's row disables on the same rule. It answers `404 not_found` with
  `detail.reason: empty` when nothing counts as sung tonight ([The recap](#the-recap)). Otherwise it answers
  `ApiOk<{ recap }>` and holds the TV's T-11 "So far" (D-21, `soFarMs`), which the room broadcast carries. Nothing
  plays it on its own: the phone's Room hub calls it from Tonight's moments (`HubAreas`).
- **What the room saw.** Tonight is the room's performance turns (`recapNow`, `nights.recapTurns`, looking back
  48 hours), cut to the latest run with no 6-hour gap that ends within 6 hours of now (`tonightPlays`), as
  [Tonight's turns](#the-recap) says. The singer-free `plays` log is read only for Up for grabs (`upForGrabsFor`).

### Party lifecycle

D-39 on D-23 (H-03 Start the party, H-09 End the night, S-07 Party's over;
`src/lib/server/nights/night-end.ts`, `ended-view.ts`, types in `src/lib/contract/night.ts`).

- **The open night (#5429).** The night going on is the room's `nights` row whose `status` is not `closed`:
  `open`, then `ending` inside End the night's window, then `closed` by the close. A room has one at most
  (`nights_open_idx`), and `ending` always has its `ending_at` (a CHECK). Its row keeps the night's live state, all
  below: Start the party, the phase, End now, One more song. `RoomRepository` reads and writes them there
  (`nights/open-night-repository.ts`), so `rooms` is the room alone. The row is the one the snapshots name (`room.nightId`), made
  by the first snapshot, or by the first write when none has run. A night that lapses ([Your night](#your-night)'s 6 h)
  hands that state to the next night's row, so the party goes on there, and a turn End now stopped that brings a lapsed
  night back takes it back at the close, with any Delete history or Keep off asked for the next night meanwhile
  (#5774). A night the close has ended (`closed_at`) is never handed over, and it stays
  `ending` until the close's last step, so a crash before then is closed again at boot, code rotation and all. A
  snapshot built mid-close names a fresh next night, still `closed` and unbegun; the last step closes the ended night
  and opens that one, and the closed night keeps who ended it.
- **Start the party.** `POST /api/room/start {}` → `ApiOk<{ startedAt }>`, joined only (not `canRoom`: the checklist
  stays open under every lock). It sets `nights.party_started_at` once; a second Start is `409 stale`, and one inside End
  the night's window is `410 room_ended`. `RoomView.started` is `party_started_at !== null`. Before it, nothing goes on
  stage (`HubDeps.stageHeld`), so the TV stays on `attract`, and every playback op is refused `starting` with
  `detail.reason: not-started` (retryable, ruling R24). Afterwards the first turn starts under the normal rules.
  The close closes the night, so the next party waits for its own Start. The hold is always on (CLN-001): every
  box runs the new screens, whose H-03 has the Start the party button. Probes start the party right after each join (the world's
  `startParty` option; H-03's own probe turns it off).
- **End now.** `POST /api/room/night/end { when?: 'now' | 'after-next' }` (absent is `now`) →
  `ApiOk<EndNightResult>`, under the `night` room control (`401 not_joined`, `403 locked`). End now answers
  `{ when: 'now', at, undoUntil, by }`. It writes `nights.ending_at` with `nights.ended_by_*`, so a restart inside the
  window still names the ender. The room hears `room.ended { at, undoUntil, by }` at once (`by` is required), and
  the TV `notice.endNight { by }`;
  `RoomView.ended` carries the same while the window is open, and `room.patch { ended: null }` clears it. A second
  end while one is open is `410 room_ended` (the first won). A song on stage with under 30 s left finishes; any
  other is paused where it is (`nights.ended_paused`, so an Undo after a restart still plays it on, #4085). Nothing
  new starts while the window is open: a song that finishes leaves the stage idle. A new turn (`line.add`) is
  refused `room_ended` then, since the close would clear it; a re-add of a turn already in the line is re-acked
  (#5229). The close removes every waiting turn but cancels none of their songs' jobs: a made song is the
  library's, as on a leave. A song still on stage at the close is ended `cut`, at End now's time (`ended_at`), not
  the close's: it is never sung, as the finale, which reads only the turns written before, never counted it
  (DL-BLD-116, #5357). The TV shows the finale, after a song left playing has ended (#5355), and the phone's room
  routes go to `/ended`.
- **One more song, then end.** `when: 'after-next'` answers `{ when: 'after-next', endAfter }` and stores
  `nights.end_after_*`: the first waiting turn in line order that can play (queued, not stepped out or picking,
  #5307), never the one on stage. It is `RoomView.endAfter`, and
  the TV marks that turn `lastSong`. When that turn ends, nothing else starts and End now runs with `by` = who asked.
  The turn removed before it played moves One more song to the next waiting turn; nothing waiting ends the night at
  once. One more song is the next song, not that turn: moved behind another before it reaches the stage (a Wait a
  turn, a move), it moves to the line's new first waiting turn (#5229). Asked with nothing waiting, or while one is pending, it is `409 stale`. End now clears it. When that turn
  reaches the stage, `nights.end_after_staged_at` records it, so a restart while it's on stage still ends the night
  after it (#2548); a new or moved One more song clears it.
- **Undo and cancel.** `DELETE /api/room/night/end {}` → `ApiOk<{}>`. Inside the minute it undoes End now: the line
  and the code are as they were, a paused song plays on, and an idle stage starts its next turn. With One more song
  pending it cancels that, and the night goes on. Its maker may always; anyone else needs `night`, or it is
  `403 forbidden`. After the window, or with nothing to undo, it is `410 undo_expired`.
- **The close.** A timer one minute on, and a check on every end, Undo, join and room-page load (so a restart
  mid-window still closes it; at boot a window still open gets its timer again): every waiting turn is removed,
  the song on stage ends as skipped, the night is closed (`nights.ended_at`, `nights.closed_at` and
  `nights.ended_by_*`; a turn that starts after the end begins a new night; a night with no turn yet gets its row
  here, under its `room.nightId`, so a cold /ended still finds it) and the code rotates
  ([Join codes](#join-codes)), so the old code answers `410 code_expired`. The host goes, with their locks and
  invites, and so does every removal's Undo (#4850). Every screen taken out tonight is let back in (#4875). The
  phase starts again at warm-up, on auto, with Last call off and no prompt or hold left over (#4876). The recap reads
  tonight's turns, so it still shows.
- **A cold /ended.** `GET /api/room/ended` → `ApiOk<EndedView>`, from the night record rather than the live room.
  Inside the window it is the room's night with `undoUntil`. After it, it is the room's latest closed night under
  12 h old, when the caller's session singer was in the room before it closed or their singer or device person
  sang in it; otherwise `404 not_found`. `byMe` compares the night's `ended_by_*` with the caller's cookies;
  `tonight` and `kept` are the caller's own. shortcut: who was there is gone with the live room, so a closed night's
  `recap.people` is its singers. A night closed before D-39 names nobody (`by.singerId: ''`, `byFirstName: ''`).
- The night's close is `nights.closed_at` (#2486), read back when the night log starts. After a restart, then, a turn
  within 6 hours still starts a new night, Leave still answers `410 room_ended` for a singer of the closed night, and a
  Delete history's drop at boot (#2481) still sees that night as ended.

### History shelves

D-10 (G-05 Discover, G-07 See all; `src/lib/server/shelves/`). Both routes need a caller joined to the room
on now. A live session from an earlier room is 401 `not_joined`, so it sees no shelves.

- **`GET /api/room/shelves?phase=`** sends Discover's shelves in the order it renders them, the prototype's:
  `featured-crate`, `room-loves`, `sung-tonight`, `crates`, `your-playlists`, `you-sang-last-time`. A history shelf
  is sent only from 3 songs (DL-BLD-54): one or two read as broken in a row.
  - **The lead crate** (`featured-crate`): the featured crate, else the first crate guests can browse that is linked
    to `phase` (`warmup`, `peak` or `late`; absent is the room's phase). It is titled with the crate's name, its
    songs in the crate's order. Only a crate guests can browse leads (D-09, 3 ready): a featured one that falls under
    3 ready, or is hidden, gives way to the phase's, so the phone always finds it and draws its See all, the
    crate's page (G-05 §11, #5294). The 3 are counted per caller, without another singer's Surprise songs, so a
    featured crate at exactly 3 can give way for the one guest who picked one of them. The TV's T-10 still shows the
    featured crate under 3, while one of its ready songs is unsung (`tv/featured.ts`).
  - **The room loves:** songs sung here in the last 90 days, most sung, then most cheered, then latest.
  - **Sung tonight:** the room's night still going, newest first.
  - **`crates` and `your-playlists`** are order markers with no songs, filled by the client from
    `GET /api/room/crates` and `GET /api/me/playlists`. `crates` is sent when guests can browse a crate (not hidden,
    3 ready songs); `your-playlists` when the caller has a playlist.
  - **You sang last time:** a kept person's latest night before tonight, in the order sung. It is sent only when
    the phone's device cookie proves the person, never to tonight's guest alone.
  - **Ready tonight:** ready songs, most played first. It is sent only when no other shelf has songs, and then
    from 1 song: early in a night or on a new box it is all there is to sing, so the 3-song floor doesn't apply to it
    (#3815).
  - A shelf shows up to 20 songs. A song may sit on more than one shelf; the client hides repeats on wide screens.
  - The lead crate's "Picked by" tag is the client's, from the crate's `by` in the crates list.
- **`GET /api/room/shelves/{id}?cursor=&f=ready`** pages one of the four history lists 50 at a time.
  - `total` and `readyCount` count the whole list, for the chips.
  - `next` is the offset of the next page.
  - Any other `f` is 400 `bad_request`. Any other shelf id, and the crate and playlist shelves, are 404 `not_found`.
- <a id="room-history"></a>**`GET /api/room/history`** (#2881, `media/room-history.ts`) answers The room loves' See
  all head, behind the same gate: `{ sung, weeks, artists }`. `sung` is the play log's total, all time. `weeks` is 12
  counts, oldest first, each 7 days, the last ending now. `artists` is at most 5 `{ name, sings }`, most sung first,
  rolled up by the canonical artist (the raw `artist` is the uploader, so a song without one is left out). It reads
  the singer-free `plays`, so it names no one. The page draws the head only from 3 plays (`HISTORY_MIN`).
- **What counts as sung** (DL-BLD-59, `SUNG_MIN_PLAY_MS`). A turn that finished counts, and so does one skipped
  or ended early (End song) after 30 s of playback. A skip under 30 s, a wrong pick or a false start, does not
  count, and a failed turn or a song cut by End now never does. Playback is the turn's end minus its start, so a
  pause counts as played.
- **Privacy.** The lists read `performances`, so a singer who doesn't keep their nights adds nothing. Shelves
  carry songs only: no names and no counts.
- Titles are copy keys, `shelf.<id>.title` and `shelf.<id>.caption`. `performances_room_ended_idx`
  `(room_id, ended_at)` serves the room-loves window.

### Up for grabs

Proposal 42, PR 1. When nobody's queued, the TV lobby offers three songs the box has already made, so a pick
starts with no wait. The host's "Suggest songs when nobody's queued" (`upForGrabs`, a room setting, on by default)
turns it off.

- **The pick** (`upForGrabs` in `src/lib/server/media/up-for-grabs.ts`, pure). Songs ready now with words
  (`isPlayable`, `readyToSing` and a `lyricsRef`), minus anything played tonight (`tonightPlays`), queued, or
  waiting out a delete. Ranked by plays in the last 180 days; ties go to the newer song. Only songs the room has
  sung are offered, with no filler. At most one per artist (an unknown artist blocks nobody), three in all. A box
  with fewer than 5 ready songs, or with no plays, offers nothing.
- **Privacy.** The pick reads `plays`, which has no singer column, so nothing about who sang reaches a screen.
  Each record is `{ mediaId, title, artist }` and nothing else, which a unit test holds.
- **On the wire.** `queue:sync` carries `upForGrabs` only while nothing is waiting (`queueIdle`: no `queued` or
  `picking` entry, `isWaiting`, a song playing or not, #1535) and the switch is on; otherwise the field is absent. A queue change sends only its deltas, so the publisher
  (`setPublish` in `app.ts`) sends one room `queue:sync` when the queue goes empty, and the switch sends one when
  it flips. The pick is taken afresh when the queue empties and reused for at most a minute otherwise
  (`grabsSource`), but a song that stops being playable leaves the very next sync. The new TV reads the same pick
  into `TvSnapshot.ideas` (`tvIdeasOf`, T-02's Up for grabs), so it moves in `tv.ideas`. Phones get it as
  `RoomView.upForGrabs` (`UpForGrab[]` of `{ songId, title, artist }`; absent or null when there is none), so it moves in `room.patch`; the
  Line's empty Everyone view shows it.

### Surprise song

#1463. A singer can hide their waiting song from everyone else until it starts. The flag is `QueueEntry.surprise`
(`queue_entries.surprise`), set by the absolute `{ op: 'turn.surprise'; turnId; on }` (the core form names it `id`);
the wire `line.add` carries no `surprise`.
`surprise-op.ts` refuses anyone but the singer (the host too: the host cannot see it either) and anything but a
waiting song. Rotation never reads it.

- **One rule, at the seams that send songs.** `realtime/surprise.ts` projects every frame that names a song for its
  viewer (`redactFor`). For everyone but the singer (other phones, the host and every TV), a hidden turn's `mediaId`
  becomes its own stub id (`surprise:<entryId>`), and the stub `Media` beside it is titled "Surprise song". It carries the
  song's readiness (the stems and lyrics gates, so rotation, On deck and "making" read right) and no title, artist,
  art, source, length or file ref. `queue:sync`, the room snapshot every socket's deltas come from,
  `nowplaying:changed` and `media:status` all pass through it. A song's live status goes out under each hidden turn's stub,
  and not under the song's own id when only hidden turns name it.
- **Where it is applied.** The room channel (`server/ws/room.ts`) builds each socket's room from the queue as that
  socket's viewer may see it, so its deltas are redacted with it. A snapshot,
  a replayed delta, and every reply to one socket are redacted for that socket (`redactedFor`).
- **Over HTTP.** `/api/library` (`maskLibrary`) leaves the song out of the ready catalog and lists it in flight only
  under its stubs, except to its singer's cookie. The empty search's recent and popular picks leave it out
  (`secretMediaFor`). The admin's metrics leave it out of their titles (`metricsContext`), the admin queue and Needs
  you leave it out (`admin/snapshot.ts`), and `metrics.csv` blanks its rows' song id, processing id and error. Up for
  grabs needs an idle queue, so it is never offered while a surprise waits. Every seam that takes a song id answers
  another singer's surprise as a missing song (#4569): crate and playlist adds (`404 not_found`), the lyrics report
  and `/api/audit/{id}` (which also needs a joined caller or the admin).
- **A duet partner.** Once a partner has joined a surprise turn they sing it, so they see the song as its singer
  does (`hiddenFrom`). An invitee who has not joined still sees the stand-in.
- **Only a turn is hidden.** A singer makes a waiting turn a surprise from the line (`turn.surprise`), so nothing hides
  a song before its turn exists. The old pre-add hold on `/api/process` (`SurpriseHolds`) had no caller left on the
  new phone and was removed (#4531).
- **The TV.** It gets the stub too, so it preloads nothing of the song: the song loads when it starts. The reveal is
  the start itself. `beginSinging` flips the entry to `playing`, the next `turn.upsert` names it to everyone, and the
  TV's "Now singing" card shows it.
- **Known limits.** `shortcut:` the library's artist facets still count a hidden song; drop it there if a host reports
  guessing from them. A guest who searches the exact song can see it is being made, but not who picked it.
- **Tests:** `surprise.test.ts` (who may set it, a reboot, and each leak path, each checking the whole frame for any
  trace of the song), `surprise-library.test.ts` (the real `/api/library` and `/api/search`), and the
  `surprise-song.spec.ts` probe.

### Setup checks

03 D-13 (ENC-API-050) replaced proposal 39's `/api/host/ready*`. The room's seven checks are `Check[]`
(`contract/state.ts`), in `CHECK_IDS` order: `tv`, `sound`, `join`, `make`, `space`, `screens` and `test`
(`contract/checks.ts`). The phone lists six; `screens` is for the admin and the TV. `src/lib/server/checks/` builds
them: `facts.ts` reads live state, `build.ts` turns it into checks (pure), and `service.ts` (`app.checks`) keeps the
list built.

The list is rebuilt every 15 s, on every `GET`, and after every check action. A rebuild that changes a check calls `roomChanged`,
so the room gets `room.patch { checks, boxWarnings }`; a rebuild that only moves `lastChecked` tells nobody, so
`lastChecked` is when the list last changed. Nor does the free space drifting: the space check keeps the figure the
room saw until it moves 1 GB or the check turns red or back (#4246). It sizes the library again only when the ready
songs or the cap changed, or every 10 minutes, and a sizing lists each media folder once rather than stat every file a
song might have: the local store checks the folder once with `safeMediaPath` and sizes its own regular files from
that listing. A symlink in media is not counted (core never writes one, and the `/media` route only follows one that
stays inside). The per-file name blocks (the database, the worker token) are not run on those files: a sizing reads
and serves nothing, so the worst case is a byte count in the admin library total. `boxWarnings` are the box checks with a sentence (`make` → `maker`,
`space` → `storage`) that are not ready and not hidden for the room.

| Route                                                               | Answers                                                                                                                                                                                                                                                       | Who                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `GET /api/room/checks`                                              | `ApiOk<Check[]>`                                                                                                                                                                                                                                              | joined, or an admin |
| `POST /api/room/checks/{id}/recheck`                                | `ApiOk<Check>`; `make` sends every worker `worker:recheck`. 429 `rate_limited` (`Retry-After: 5`) within 5 s for the same check; 404 for an unknown id                                                                                                        | joined              |
| `POST /api/room/checks/sound/test`                                  | `ApiOk<{}>`; one `tv:chime` to the seat, then the sound check needs you. 409 `stale` with no TV seated; 429 `cooldown`, `detail.reason = 'song-playing'`, while a song is current; 429 `rate_limited` (`Retry-After: 6`) from the shared write bucket (#5036) | joined              |
| `POST /api/room/checks/sound/heard { heard }`                       | `ApiOk<{}>`; `true` is ready, `false` is not ready; `409 stale` while untested (no chime yet, #5034)                                                                                                                                                          | joined              |
| `PUT /api/room/checks/{id}/hidden { hidden }`                       | `ApiOk<{}>`: Skip for tonight, for the room                                                                                                                                                                                                                   | see below           |
| `PUT /api/admin/box-warnings/{checkId}/hidden { hidden, restore? }` | `ApiOk<{}>`, or `{ restore: { by, at, sig } }` when it showed a hidden one                                                                                                                                                                                    | admin               |

- **A joined phone proves the address (#5273).** With no join address saved, set or found, `join` is not ready until
  a phone joins from another machine (`fromAnotherMachine` in `server/loopback.ts`: a non-loopback client at a
  non-loopback origin, so Docker's bridge at `localhost` doesn't count). Then `app.checks.phoneJoined` marks it ready
  until core restarts. The test song has no fix (#5275): it turns ready when a song plays, and is skippable until then.
- **The test screen (T-08).** A test sound opens a 30 s window (`SOUND_TEST_MS`, `app.checks.testEndsAt()`): the
  room's TV shows scene `test` until "Did you hear it?" is answered or the window ends, and the room channel's hold
  timer sends the TV its next scene then. A second test restarts the window. A song started inside the window is
  shown: the stage outranks the test (`scene()`).
- **Under every lock.** Ready for tonight stays open under any lock (R4B-07): reading, rechecking, the test sound and
  "Did you hear it?" need only a joined singer. Nothing here asks `canRoom()`.
- **Who may hide one for the room.** A box check (`join`, `make`, `space`, `BOX_CHECKS`) needs the room's host or an
  admin, whatever the locks. This holds with no host too: then only an admin may (DL-BLD-55). A room check (`sound`,
  `test`) is anyone joined's. A check in `HARD_CHECKS` (`tv`, `join`) is `403 forbidden` for everyone on the room's
  route. Admin may still hide `join` from its own list (`PUT /api/admin/box-warnings/join/hidden`, A-home's Hide on
  the plain-http row), but it keeps blocking: the gate reads the check's `state`, never `hiddenForRoom` (#5036). Hiding a box
  check sends `notice.box-hidden { by, what: checkId }`. Hide on my phone sends nothing; it is the phone's own.
- **A skip lasts until the problem clears.** `room_check_state` keeps who hid each check and when, plus D-14's ask.
  There is no `skip` state: a hidden check stays `not-ready`, with `hiddenForRoom`. When a check reports ready, its
  row is deleted, so a problem that comes back shows again for everyone.
- **The admin's Undo keeps the original author.** Showing a hidden box check from Admin answers `restore`: `by` and
  `at` from the stored row, and `sig`, a token from [the shared signer](#signed-tokens) over `{ id, by, at }` (`id` is the check's)
  (use `box-warning.restore`, 10 s, single use). Re-hiding with that `restore` puts the same `by` and `at` back. An
  expired, used or altered one is `410 undo_expired`, and a refused try does not spend it. Without `restore`, the
  admin's own skip is stored under their phone's singer, or an empty `singerId` when no phone of theirs is in the
  room (until D-45 gives the admin a PersonRef).
- **Ask the admin (D-14).** `POST /api/room/checks/{id}/ask` → `{ askedAt }`: anyone joined, a box check only
  (`403 forbidden` otherwise), and not one that is ready (`409 stale`), once per check every 5 s (`429 rate_limited`
  with `retry-after`, as a recheck). One ask per check per night: asking again
  moves `asked_by`/`asked_at` in `room_check_state`. The check then carries `askedAdmin { by, at, admin }`, where `by`
  is who asked and `admin` is the oldest admin login's display name, or null when there is none (the client then
  says "the box's admin", DL-BLD-57). `POST /api/admin/needs-you/ask-{checkId}/seen` (admin only) marks it seen
  (D-46): a `needs_you_seen` row by item id, so the item stays in Needs you with `seen: true` and the phone keeps
  "Asked …". It answers `{ undoMs }` (`SEEN_UNDO_MS`, 10 s), the window the admin's Undo toast lasts. `DELETE` on the
  same path is its Undo, within that window (`410 undo_expired` after; `404` when it
  isn't marked). Asking again, or the check reporting ready, clears the ask and the flag. An ask reaches a connected admin as an
  `admin.needs-you` delta within one 250 ms window ([The admin channel](#the-admin-channel)); otherwise it is stored
  and the admin sees it at their next sign-in.
- **The details are the admin's.** `details` is the technical line: the device, a worker's own note, the http
  detail. `forGuest()` strips it from every guest's copy. Every socket gets the guest copy, since no socket is an
  admin's until D-45; the admin reads the details from `GET /api/room/checks`. No check carries a path, a token or a
  worker id. A note's `detail` is the worker's error class (`lrcmux: DNS`).
- **Lines are composed here.** `name` is the copy key `room.check.<id>.name`. `line` is H-04 §8's sentence from
  `copy/en.ts`, with its facts filled in (the TV's name, the minutes, the free space), so the phone, the TV and
  Admin say the same thing.
- **Where each check comes from.**
  - `tv`: the seat's screen (`app.screens.list()`). Its fix, "Pair the TV", is the recheck.
  - `sound`: in memory. It is untested until the chime plays, then needs you until someone answers. A seat whose
    last `tv:audio` said `blocked: true` (the check reads it as `locked`) adds the tap hint to the details. A `PUT /api/room/settings` that changes
    `audioOutput` to a different value sends it back to untested and refreshes the checks (D-43, D-13); the same
    value changes nothing.
  - `join`: ready when the box has an address phones can reach (the saved join address, `ENCORE_PUBLIC_ORIGIN`,
    or a home-network address; `startupAddress()`). Plain http never turns it red; it adds a detail (DL-BLD-55).
  - `make`: the connected workers, `WorkerHub.canMake`, a YouTube downloader with no `youtube-gap` note, and the
    speed page's typical pick-to-ready over 30 days (3 songs at least). It is `checking` until a lyrics check
    answers, at most 2 s after a recheck. A lyrics service out of reach, or a check that never answered, is a
    detail, never red: songs are still made, with heard words.
  - `space`: free space on the media volume (under `ENCORE_MEDIA_MAX_GB` when set) ÷ the library's median song.
    Under 10 songs is not ready, and it is `checking` if the volume cannot be read in 2 s.
  - `test`: shortcut: no short test song ships yet (D-37 plays one). Until then it is ready once a song with
    lyrics played tonight, and its recheck reads that again.
  - `screens`: shortcut: always ready with one TV, until D-41 (ENC-API-141).
- **Schema.** `room_check_state (room_id, check_id, hidden_by, hidden_at, asked_by, asked_at)`, keyed by room and
  check; `*_by` is the participant id (null for an admin with no phone, or once they are deleted: `*_at` alone
  says the stamp is there), so the guest prune sees it, and the PersonRef is built on read (#5421).
  `nights.party_started_at` is written by D-39's Start the party, and `room.started` is
  derived from it (`partyStarted`), so it is `false` before Start ([Party lifecycle](#party-lifecycle)).
- **Worker notes.** `worker:hello` carries `warnings: [{ code, text, detail? }]`, the lines the worker prints at
  boot: `youtube-gap`, `auto-lyrics-off`, `diarize-off`, `no-capabilities`, and `faster-setup`, which says why
  the box runs below its hardware and, where `dev.sh` has one, the command that fixes it. On Apple Silicon without `demucs-mlx` it is silenced by a hand-set
  `ENCORE_SEPARATOR_BACKEND`. On Linux x86_64 with an NVIDIA GPU and CPU-only torch wheels it is silenced by a
  hand-set `ENCORE_DEVICE` or by `CUDA_VISIBLE_DEVICES` set to `""` or `-1`; a box that chose CPU on purpose
  (`ENCORE_TORCH_EXTRA=cpu`) sets `ENCORE_DEVICE=cpu` to stop it. A CUDA build of torch that finds no GPU (an old
  driver, no `nvidia-container-toolkit`, no GPU reservation) gets a `faster-setup` note naming those causes on
  any platform, with the same two silencers (#4292). After its lyrics check (once after the
  first connect, and on every `worker:recheck`) the worker sends `worker:warnings`, the FULL set, which replaces the
  last: `lyrics-unreachable` when no provider answered. `workerNotes` keeps only well-shaped strings, 300
  characters and 16 notes at most. The check is one lookup of a fixed public song through the providers, opener and
  proxy every song uses; it carries no guest data and never runs on a timer. `worker:warnings` names its own
  `workerId`, and the hub files the notes under that id. Like every worker frame, it is refused unless that id is the
  one the socket's `worker:hello` bound it to (`ws/worker.ts`). No
  note names a path: the YouTube gap says what yt-dlp is missing, and the boot log lists the config files it read.
- **The chime.** The TV plays a 1 s tone with WebAudio and answers `tv:audio { blocked: false }`, or
  `{ blocked: true }` when its sound needs a tap (the sound check reads these as `ok` and `locked`). Blocked, it shows
  the tap hint at once (on the lobby too) and plays again on the next tap, answering `{ blocked: false }`.

### Playlists

03 D-08 (ENC-API-040). Playlists replaced `saved_songs` in place: that table and every `/api/me/songs*` route are
gone, and no "Saved songs" playlist is made, so a playlist exists only once someone makes one.
`src/lib/server/playlists/` owns it; the item ops and Add all are ENC-API-041's (below).

- **Two tables.** `playlists` (an owner: `singer_id` for a guest, `person_id` once kept; a name; created and updated
  times) and `playlist_items` (the song's origin, `media_ref_source` and `media_ref`, a title and artist snapshot,
  a position, unique per playlist and song). Keyed on the origin, an item outlives the song's library row: it then
  shows as `gone` with its stored title and artist, `count` still includes it and `readyCount` does not.
- **The routes.** `GET /api/me/playlists?songId=` lists yours, last used first (NEW-07, ENC-NGBE-007:
  `last_used_at`, set when a song from the list is added to the line, from its page or by Add all; a list never used
  sorts after, newest change first), each as a `PlaylistSummary`
  (with `containsItemId` when `songId` is given). `POST` makes one, `GET`, `PATCH` (rename) and `DELETE …/{id}` act
  on one, and `POST …/{id}/restore { undo }` undoes a delete. A name is 1–24 UTF-16 code units after trimming;
  anything else, or a malformed body, is `400 bad_request`. Every answer is the 03 §1.3 envelope.
- **Whose playlists.** The caller comes from the session only: tonight's singer from `encore_singer`, and the kept
  person only when the device cookie names them too, the same rule as [Your night](#your-night). Every id route
  looks the playlist up through that owner, so someone else's playlist is `404 not_found`, the same as one that
  does not exist. No cookie is `401 not_joined`.
- **Delete and restore.** `DELETE` answers `{ undo }`, a [signed token](#signed-tokens) that puts the playlist and
  its items back within 10 s. An expired, used, forged or someone else's token is `410 undo_expired`, and a refused
  try does not spend the owner's token. The deleted rows wait in this process only, so a restart ends the window.
- **Items (`items.ts`).** `PUT …/{id}/items` takes one `PlaylistItemOp`: `add { songId }` (at the end; the same song
  twice is `409 duplicate`), `remove { itemId }`, `move { itemId, toIndex }` (clamped), or `undo { undo }`. Each answers
  `{ items, undo }`; `undo` is a signed token that applies the inverse against the list as it is now (a removed item
  back at its old index, clamped; a moved one back where it was) and answers no new token. It lasts 10 min and works
  once; else `410 undo_expired`. Every call carries `Idempotency-Key: <opId>`, without it `400`: the reply is kept per
  playlist and key for 10 min and replayed, so a queued edit sent again applies once. Kept in this process only, so
  a replay after a restart is judged afresh (#5277): a `remove` of an item already gone answers `{ items }` with no
  `undo`, as asked, not `404`; an `add` of a song the list has is still `409 duplicate`, which the phone's replay
  reads as landed and drops with no word, as the save sheet reads another phone's add (`party/ops.ts`).
- **Add all (`add-all.ts`, G-16).** `POST …/{id}/add-all/preview` sorts every item into the five counts: `ready`,
  `needPrep`, `cantMake` (a song gone from the library, or one no source can fetch), `already` (a waiting turn of yours)
  and `dontFit`. With `needPrep`, `prepMin` is the longest of their make times (`makeMinOf`, the box's measured rate
  times the song's length; the make alone, not the wait behind other jobs), absent once any can't be told (#5160).
  The summary reads it as "3 to make, up to 7 min each". Every song that fits takes one of the room's `songsPerGuest` (D-43), counted from your waiting turns
  as the line add counts them. A song already being made takes nothing more; one that needs a new process also takes
  a slot of the singer's `max_processes_per_singer`; what is left over is `dontFit`. While the room has no maker
  (D-12), a song still to be made is held, so it counts as `ready` and takes no process slot, as the line add books it
  (see Held songs). `POST …/{id}/add-all { confirm: true }` counts again
  and adds what fits, in list order, each through the line's own gate (`handleQueueCommand`), so the line's deltas go
  out and fair order decides when each plays; a song the line refuses then counts as `dontFit`, `added` lists the
  new turns and `place` is your place in the line after (D-25). `POST …/{id}/add-all/undo { turnIds }` is the toast's
  Undo, all or nothing (#5456): a turn gone, on stage or sung stays; one that isn't yours is `403 not_yours` and nothing
  is taken out. All three are the owner's only: anyone else's playlist is `404 not_found` (DL-OWN-07). A song not ready whose
  making failed tonight (`songFailed`, D-11) counts as `cantMake` and is never added, as the list tags it (#5296).
- **Limits.** Writes share 03's cap, 10 a minute per singer with one back every 6 s (a kept phone also charges its
  person's bucket, as `/api/me`'s writes do, #4000); past it, `429 rate_limited`
  with `Retry-After`. A failure inside is `500 internal` with no detail; the log names only the error's kind.
- **An add counts as use.** The derived-eviction pass takes a song's recency as the later of its last play (else
  when it was added) and its latest add to anyone's playlist. It is a soft signal: the cap still wins, and only Keep
  protects a song outright.
- **`GET /api/me/export`** is "Download my data", one JSON file with `content-disposition: attachment` and
  `no-store`: your name and colour, your phones' kept and last-seen times (kept people only), your playlists with
  their songs, and your nights with their turns. Every field is listed by name: no token, hash or salt, and no
  internal id of any kind.
- **Keep me** moves a guest's playlists to the new person; **Delete me** deletes the person's and every singer
  row's of theirs, with their items. Merging two people (admin) moves the playlists; duplicate names are allowed.
- **Retention.** The guest nights sweep also deletes a guest's playlists once the singer has not joined, sung or
  changed a playlist for 90 days, and skips any singer row linked to a person. A kept person's stay until Delete
  me, or until the person is pruned after 180 days with no phone.
- **The old screens (DL-BLD-53)** are gone: their Now-line heart and the Your songs list rebuilt from
  `/api/me/nights*` went with the G-12..G-17 switch PRs and the old stores (#2177).

### Crates

03 D-09 (ENC-API-045, ENC-API-046). Crates are the room's own song lists. They belong to the box and are scoped by
`room_id`, so they outlast a night. `src/lib/server/crates/` owns them. D-42 (ENC-API-142) adds the crate editor's
`?all=1`, `add-many`, the item `undo` and `cratesRev`.

- **Two tables.** `crates` (room, name, an optional phase, hidden, position, who made it, times, `deleted_at`) and
  `crate_items` (crate, `media_id`, position, unique per crate and song). Every read skips a crate whose
  `deleted_at` is set. An item whose song left the library drops out of the crate's reads.
- **Two counts.** A crate's `readyCount` is its songs that are not `cant` (`prep` and `held` count), for who sees it
  and C-13's plate. `readyNow` is its songs that are `ready`, for a guest tile's "N ready" (#3926).
- **Who sees which.** `GET /api/room/crates` is Discover's list: crates that are not hidden and have at least 3
  songs that are not `cant`. `?for=feature` is H-10's sheet: every non-hidden crate, for a caller whose
  `canRoom('crates')` is yes; anyone else gets Discover's list. Any other `?for=` is `400 bad_request`. `GET …/{id}` answers `404` to a caller who may not
  edit crates when the crate is hidden or under 3 ready, so G-08 shows S-03. `?all=1` is C-12's list: every crate,
  hidden and under 3 ready too, featured first then the room's order, for any joined person (read-only when `crates`
  is locked).
- **Writes.** `POST`, `PATCH …/{id}` (`name`, `phase`, `hidden`, `order`), `DELETE …/{id}`, `POST …/{id}/restore`
  and `PUT …/{id}/items` (`add`, `add-many`, `remove`, `move`, `undo`) need `canRoom('crates')`. `add-many` (1–50
  ids) appends in the given order, skipping a song already in the crate or not in the library: the answer's `items`
  is the truth. A locked caller gets `403 locked` naming
  the host, and nobody joined gets `401 not_joined`. A name is 1–24 UTF-16 code units, as for playlists. A second
  `add` of the same song is `409 duplicate`. A `move` outside the list is `400`.
- **Limits on creating.** With no host every guest may make crates, so creation alone is capped: 60 a minute per
  singer (`429 rate_limited`, `Retry-After: 60`) and 200 per room (`403 forbidden`, `detail.limit`), deleted crates
  counted until the daily sweep. Edits and reorders are not capped, so an editor can sort a crate item by item.
- **Undo.** `DELETE` answers `{ undo }`, a [signed token](#signed-tokens) that brings the crate back, with its items
  and its place, within 10 s, and tells the room with `notice.crate` (`what: 'delete'`). The token also brings back
  its featured state, when it was the featured crate and nothing else has been featured since. Each item op answers
  the list and an `undo` for its inverse (`add`/`add-many` → take those items out, `remove` → the song back at its
  index, `move` → back to its index), spent once by `{ op: 'undo', undo }` within 10 s against the list as it is now:
  an item already gone stays gone, an index past the end is the end. A spent, expired, forged or another crate's token
  is `410 undo_expired`. The answer carries a token that redoes it. The daily sweep deletes crates deleted over a day
  ago.
- **`cratesRev`** (`RoomView.cratesRev`). One integer per room, bumped by every crate write that succeeds and sent as
  `room.patch { cratesRev }`, so another phone's open C-12/C-13 refetches. In memory: a restart starts again at 0.
- **The featured crate** (`crates/featured.ts`, DL-BLD-56). One at a time, in `rooms.featured_crate_id`, first in
  every list and `featured: true`. `PUT /api/room/featured-crate { crateId }` features one by hand (not a hidden
  one: `400`, `detail.reason: 'hidden'`, since guests' Discover never shows it; nor one under 3 ready songs, D-09:
  `400`, `detail.reason: 'needs3'`, #4931, except with `restore: true` for the crate the slot last lost (by hand, a
  hide or delete, a phase swap; every write goes through `setFeaturedSlot`), within its 10 s Undo window and once,
  kept in memory; any other `restore` is counted, #5020) or stops with `null`; it needs `canRoom('crates')`, records the singer in `featured_by`, and sends
  every phone and the TV `room.patch { featuredCrateId }` with `notice.crate` (`feature` or `unfeature`).
  - **Phases.** When a phase starts, its linked crate (the first visible one with that `phase`) is featured, or the
    slot empties if it has none, unless a crate is featured by hand: a hand pick stays through every phase change.
    `featured_by` null with a crate set marks a phase's pick. End the night's close ends a hand pick (#4880),
    and, the phase being warm-up again, features warm-up's linked crate as any phase start does (#4892).
  - **Stopping.** Stopping a hand pick lets the current phase's linked crate take over at once; stopping the phase's
    own pick leaves the slot empty until the next phase starts. Hiding or deleting the featured crate stops featuring
    it the same way.
- **Starters.** `GET /api/room/crates/suggestions` returns the names Belters, Duets, Warm-up and Last call, less any
  the room already has; a chip is a plain `POST`. Names from library tags and history wait for a tag source.

### Song search

03 D-36 (ENC-API-136). Three joined endpoints (read-only to the caller; `part=online` does write `media` rows) in `src/lib/server/songs/catalog.ts`, each answering `Song`
(D-01) so a result renders with the song card and is added with `line.add`. Every answer is `private, no-store`, and
nobody joined to the room on now gets `401 not_joined`. The one exception is an admin session (ADM-SH-11, A-26's Add a
song): one that isn't a guest in the room may call `part=library` with a `q`, never logged, under one rate limit
shared by every admin; anything else from it is `400 bad_request`. The types are `src/lib/contract/songs.ts`.

- **`GET /api/songs/search?q=&part=library|online&limit=&log=`** (R15: one endpoint, two parts). `q` is trimmed and at most
  100 characters; `limit` is 1–50 (default 50); anything else is `400 bad_request`.
  - **No `q`:** the door's chips, `{ part: 'suggest', recent, tonight }`. `recent` is this person's last 6 distinct
    queries (their singer's, and their kept person's on any phone); `tonight` is the room's queries of the last
    6 hours that at least two people used.
  - **`part=library`:** the catalog only, no network. Today's matching: a case-insensitive substring of title or
    artist. `ready` lists ready songs first (most played, then by title), then songs still to make (`held` while
    nothing can make songs, D-12); `cant` is its own list; `total` counts before `limit`. With `log=1`, a query
    that matched something is written to `search_log` (lower-cased), except for someone who chose "Don't keep my
    nights". The client sends `log=1` only for a query the person settled on: unchanged for 2 s, or a result added.
    Requests sent while typing are never logged (D-36's "logged only when it settled", #2498). A logged query
    replaces the same singer's rows from the last 5 minutes that are prefixes of it, so "c", "ca", "car" leave only
    "car". Rows over 7 days old go on each write and in the daily sweep; Delete me takes the person's rows and their
    singer rows'.
  - **`part=online`:** the online sources only (`media/online-search.ts`, shared with the old `GET /api/search`).
    `q` needs 3 characters. Each hit is materialised as a `media` row, so it can be added like any song. A hit the
    library part already lists is left out, each title keeps at most 3 versions with a karaoke one first, and
    `clipped` says more existed. Every source failing is `503 offline_worker`.
  - **Paging (NEW-04, ENC-NGBE-001):** an online answer with more to give carries `next`, an opaque cursor; the
    same `q` with `&cursor=` returns the next page and no row of the pages before. The cursor holds each source's
    place: YouTube Music's continuation token (each page fetched once and cached), the other sources' row offset.
    A source that failed keeps its place, so the next page asks it again. After 4 pages, or when every source is
    done, `next` is left out. A cursor with `part=library`, no `q`, or one that does not decode is `400`. The
    3-versions cap and the dedupe hold within one page only.
  - More than 20 searches in 10 s from one singer is `429 rate_limited` with `Retry-After: 1`.
- **`GET /api/songs/{mediaId}`** (G-10): the song whatever its state, `savedIn` (the caller's own playlists that hold
  it, by the song's origin), and for a song that can't be made three ready alternatives from its crate, else from the
  room-loves shelf (fewer than 3 and the field is left out). A miss while boot's `meta/` import runs is
  `503 starting` with `Retry-After: 2`, since the song may only not be back yet; after it, `404 not_found` (#3451,
  `missingSong` in `server/songs/http.ts`, which the lyrics-report route shares).
- **Vocal range on the song (NEW-02, ENC-NGBE-010).** Song detail's `song` and the room snapshot's `songs` carry
  `range` (`lowMidi`, `highMidi`, `p05Midi`, `p95Midi`, unshifted) when the profile measured one (`withRange`);
  without data the field is absent and the Range row is left out. The client shifts it by the turn's key with the
  `song-profile.ts` helpers. Search, shelves, crates and the TV leave it off to keep those lists lean; a hidden
  Surprise's stub has no profile, so its range never reaches another singer.
- **`GET /api/room/surprise?not=`** (G-11): one ready song, uniformly at random, not on stage, not in the line, not
  sung tonight, not banned (D-49) and not `not`. Fewer than 3 qualifying is `200` with `song: null`, an answer rather than a fault. `seed` makes the pick repeatable for the
  parity suite, and is `400` unless the build is a fixture build, `ENCORE_FIXTURES=1` is set and the caller is on loopback
  (`localFixtureCaller`, as the fixture route).
- **The surprise op is `turn.surprise`** (DL-BLD-33): the old queue op `surprise` is renamed in place in the one
  reducer, the hub's gate and the old store.
- **Not yet:** the query `duets` matches no song until lyrics carry duet parts.

### Outside lists

#6103 (P1). Curated lists from outside services (charts, editorial playlists, tag lists), each track matched to a
song the box can make. The adapters, the host and the matcher's test are the lists service's, the repo's `lists/`
package (#6104; no dependencies, its own CI job), whose `Catalog` answers for the providers and whose `Lookups`
look a list's tracks up on YouTube Music: as its own process under compose and `dev.sh`, else in core's. The
library check, and the song a match becomes, are core's `src/lib/server/lists/`. The wire types are
`src/lib/contract/lists.ts`.

- **One adapter per provider.** A provider is one module in `lists/src/providers/` that exports
  `provider: ListProvider` (`lists/src/types.ts`): its `info` (id, the hosts it may reach, capabilities, auth, limits,
  terms) and two parsers, `browse` and `tracks`. Core's `registry.ts` finds every module there with one
  `import.meta.glob`, so a new provider is one file and nothing else. Deezer, ListenBrainz and Last.fm ship.
- **The host does the rest** (`lists/src/host.ts`), for every provider alike. A request goes only over https to one of
  the provider's own `hosts`, so a list id from a phone can't reach anything else. Calls are spaced at 80% of the
  provider's published rate (one a second with none). A 429 backs off for its `Retry-After`, else doubling up to
  60 s, and so does a rate-limit error inside a 200 that the adapter reports. A reply that says its window is spent
  (`X-RateLimit-Remaining: 0`, as ListenBrainz sends) holds the next call for its `X-RateLimit-Reset-In`, up to
  60 s. Past 90% of a month budget the provider isn't asked until the next UTC month. Fetches time out after 8 s, follow no redirect and read at most 2 MB. A reply that isn't JSON counts
  as down. A log line names the provider and the reason only, never a URL (Last.fm's key is a query parameter).
  The lists service keeps the month counts in `budget.json`, so a restart doesn't start them again; in process
  (`ENCORE_LISTS_URL` unset) they are in memory.
- **Terms decide the cache.** Lists and browse answers are kept per provider, fresh for the provider's
  `listTtlSec`, within one `maxCacheBytes` budget for both (UTF-8 bytes), oldest first. Expired entries go on
  every write. Only a provider whose terms say `persist` (ListenBrainz, CC0) is also kept on disk, in the lists
  service's `lists-cache.json`, and for its `staleSec` past freshness (a week) its last good copy is served,
  marked `stale`, while it can't answer. Nothing else is served past its time: when a provider is down the list is
  `503`, and while it holds off `429`. A provider
  whose terms exclude images (Last.fm) never has art sent. Every list carries its `attribution`, and with
  `linkEachTrack` (Last.fm) each track's `sourceUrl` is the link the phone shows.
- **Off until an admin turns it on.** `global_settings.lists_on` holds the ids that are on (null: none). A provider
  that needs a key (Last.fm: `LASTFM_API_KEY`) stays out while it has none. Keys are read from env only, and only the
  names the provider lists. ListenBrainz's optional `LISTENBRAINZ_TOKEN` adds tag lists. Turning a provider off
  drops everything kept from it.
- **One matcher** (core's `lists/matcher.ts`; the lookups in `lists/src/lookups.ts`, the test in
  `lists/src/match.ts`). The library first, by MBID, then by parsed title, artist and a length within
  5 s. Only `youtube` and `local` songs count, since a Spotify row is metadata only. Then the lists service's one
  YouTube Music lookup per track the library doesn't have, at most 2 at once (`lists/src/ytmusic.ts`, the search
  core's online search pages through too). Only the top hit can match, and only with the same title, artist and length.
  "Same" takes only the spellings catalogues use for one song (`lists/src/aliases.ts`): a release tail ("Explicit Ver.",
  "2006 Remaster"), either side of a bilingual title, Hangul in Revised Romanization, and a credit billing the
  other's first-billed artist, bracket alias included. A credit splits at feat, ft, featuring and with, a comma, and
  a spaced `&` or `/` ("AC/DC" stays one name). Both must bill the same first artist; a second-billed one counts only
  on a two-name credit, so "Fire" never matches "Earth, Wind & Fire". Both titles name the same takes, bracketed or
  not: "(English Ver.)", "(Live)" or "(Remix)" on one side only is another recording. No similarity score. A match
  becomes a `media` row in core, as `part=online` does, or is the one already there with its origin. The answer is
  the service's, kept 30 days under a SHA-256 of artist, title and a 5 s length bucket, with the top hit when it
  matched: `matches.json` in its data directory under compose and `dev.sh`, memory only in process. No provider's
  names are copied to disk (Deezer allows no local copy). A lookup that fails, or gets an error status, is not kept.
  A miss is shown and never addable: it carries no `song`.
- **`GET /api/admin/lists`** (admin): every provider with `on`, `keySet` (never the key), `keyRequired`, `keyEnv`,
  `kinds`, `termsUrl` and its last failure as `health`. **`PUT /api/admin/lists`** takes exactly
  `{ id: string, on: boolean }` and answers the same list. An unknown id is `404`.
- **`GET /api/lists?provider=&kind=&region=&tag=&limit=`** (joined): `ListRef[]` from every provider that is on and
  can answer the query: a kind only it makes, a country only `byRegion`, a tag only `byTag`. A provider that fails is
  left out. `limit` is 1–50 (default 20), `region` two letters, `tag` at most 40 characters.
- **The party setting** is `RoomSettings.listShelves` (`room_settings.list_shelves`, JSON): the kinds, up to 6
  countries and up to 8 tags Discover shows, open to everyone like every room setting (`PUT /api/room/settings`,
  replaced whole, `isListShelves`). Editorial and chart by default. **`GET /api/lists/options`** (joined) is what
  the providers that are on can make, from their `ProviderInfo` alone (a kind an unset optional key unlocks is left
  out), so the setting offers only those. A pick no provider answers today is kept and not shown.
- **`GET /api/lists/shelves?limit=`** (joined): Discover's read, `ListShelf[]`, one per pick a provider that is on
  answers, holding only lists of that kind, country or tag, in the setting's order; an empty one is left out.
  `limit` is 1–20 (default 10).
- **The probes' provider.** A fixture build with `ENCORE_FIXTURES=1` also offers `fixture`
  (`dev/fixture-list-provider.ts`), which answers with no network. A plain build has no such module.
- **`GET /api/lists/{provider}:{key}`** (joined): `ListDetail`, each track `matched` (with `song`), `miss` or
  `pending`. `matching` says lookups are still running, so ask again. `stale: true` marks a `persist` provider's
  last good copy, served while it can't answer. An unknown list, or one whose provider is off, is `404`; a provider
  that didn't answer is `503 provider_down` with `Retry-After: 30`, and one holding off (its own `429`, or a spent
  month budget) is the same `503` with its own `Retry-After`. This route's `429` stays the singer's own search limit.
- The guest routes that may ask a provider (browse, shelves, a list) count against song search's online limit (20 in
  10 s per singer, `429 rate_limited`).
- **Not yet:** the Discover shelves, the party setting's controls and the admin switches (UI, behind the design flow).
  The interface is explained in [`arch/06-lists.md`](arch/06-lists.md).

#### The lists service's API (#6104)

`bun run start` in `lists/` runs the service on its own: the same `Catalog` core can run in process
(`lists/src/catalog.ts`), behind a small JSON API for machines.

- **Who starts it, and how core reaches it.** Compose runs it as the `lists` service, from core's image, with no
  `ports:` entry: only core reaches it, as `http://lists:3100`. `dev.sh` starts it on `127.0.0.1:3100` beside core
  (not with `--ui`, which leaves `ENCORE_LISTS_URL` unset).
  Both set core's `ENCORE_LISTS_URL`, and core then asks the service for everything outside lists need
  (`src/lib/server/lists/client.ts`), its tracks' lookups included. With `ENCORE_LISTS_URL` unset (a bare
  `bun run start` of core, the unit tests, the probes), core runs the catalog and the lookups in process, asking its
  own YouTube Music resolver and keeping the answers in memory.
- **When it is down,** or has no token for core yet, core reads that as no outside lists: no shelves, no lists, a
  list is `503 provider_down`, and so is an admin's on/off. A list that came but whose match ask didn't is all
  `pending` past the library's songs, so the phone asks again. Nothing else in the room changes.
- **Private by default.** It listens on `127.0.0.1:3100` (`ENCORE_LISTS_HOST`, `ENCORE_LISTS_PORT`). Compose sets
  the host to every interface inside the container, where nothing is published, so neither the host nor the LAN can
  reach it.
- **Every request, in this order:** a Host it answers to (any IP, `localhost`, `lists`, or a name in
  `ENCORE_ALLOWED_HOSTS`; else `421`), no `Origin` header (a browser is never a client; else `403`), then
  `Authorization: Bearer <token>` (else `401` with `WWW-Authenticate: Bearer`). Errors are `{ error: { code } }`.
- **The token** is the worker token's pattern: a set `ENCORE_LISTS_TOKEN` wins, and one under 24 characters stops
  the service at start. Otherwise `auth/lists-token` beside `ENCORE_LISTS_DATA` (`./data` by default), made on
  first boot from 32 random bytes, `0600` in a `0700` directory. Compared in constant time and never logged. Core
  sends it from `ENCORE_LISTS_TOKEN`, else reads `ENCORE_LISTS_TOKEN_FILE` (compose: the `lists-state` volume,
  mounted read-only in core; both run as the image's `bun` user), again after any `401`.
- **Which providers are on** is the service's own, in `providers-on.json` in its data directory; every one is off
  until turned on, and an admin's switch in `/api/admin/lists` reaches it through core. Keys come from the service's
  env only: compose passes `LASTFM_API_KEY` and `LISTENBRAINZ_TOKEN` to `lists`, never to core.
- **Its files**, in its data directory, all `0600`, each JSON written whole: `providers-on.json` at once, and a
  second after the last change (and on `SIGTERM`/`SIGINT`) `matches.json` (the lookup answers), `lists-cache.json`
  (only the `persist` providers' lists) and `budget.json` (each provider's month count). One that doesn't parse
  reads as empty, and one that can't be written is logged by name and tried again on the next change. At start,
  `lists-cache.json` loses every provider no longer shipped or no longer `persist`, and every entry past its
  `staleSec`.
- **Bodies:** the server reads at most 64 KiB of any request. The on/off route refuses more than 1 KiB and the
  match route more than 64 KiB, with `413 payload_too_large`. Core reads at most 2 MB of any answer, and one past
  that is no answer.
- **Routes:** `GET /v1/health` (`{ ok, version, providers: [{ id, ok, lastError? }] }`); `GET /v1/providers` (the
  admin list, as `/api/admin/lists`); `PUT /v1/providers/{id}` with exactly `{ on: boolean }` as
  `application/json` (`204`, `404` for an unknown id); `GET /v1/options` (as `/api/lists/options`);
  `GET /v1/lists?provider=&kind=&region=&tag=&limit=` (as
  `/api/lists`); `GET /v1/lists/{id}` (`{ list, tracks, stale? }`, each track with its `position`, unmatched;
  `stale: true` for a `persist` provider's last good copy; `404`; `503 provider_down` with `Retry-After: 30`; or
  `429 rate_limited` with the seconds until the provider answers again as `Retry-After`);
  `GET /v1/lists/{id}/matched` (the same, each track also with its `/v1/match` answer, and `matching` while any is
  `pending`, so a client with no library of its own needs one ask); `POST /v1/match` with exactly `{ tracks }` as `application/json`,
  1–100 tracks of `{ title, artist, durationSec?, mbid?, isrc? }` (names 1–300 characters), answering
  `{ answers }` in the same order: `{ state: 'matched', hit }` (a YouTube Music song: `source: 'youtube'`,
  `sourceRef`, `title`, `artist?`, `durationSec`, `thumbnail?`, `viewCount?`), `{ state: 'miss' }`, or
  `{ state: 'pending' }`, which queues the lookup: ask again. Core asks a longer list 100 at a time, and takes a
  `matched` answer only with a YouTube id, a title, a length and an https thumbnail if any.

### Banned songs

03 D-49 (ENC-API-153). A banned song can't be queued from anywhere, and the phone that tried shows a light-hearted
popup (G-06 §12). **Sweet Caroline · Neil Diamond is built in** (`BUILTIN_BAN`): a constant, never stored, so no
write, reset or bad JSON can remove it. Only the admin's **Allow** switch lets it through (#3583, off by default):
on, it is searched, queued and picked by Surprise like any song; off, banned again. The admin keeps the rest of the
list and the headline pool (A-26). Types and
limits are `src/lib/contract/banned.ts`, the list `src/lib/server/banned.ts`, the endpoints
`src/lib/server/banned-http.ts`.

- **One matcher, on the server.** `banKey(title, artist)` normalizes each side: NFKD with the marks stripped and
  lower-cased; a trailing `(…live…)` / `[…live…]` and ` - …remaster…` off the title; `feat.`, `ft.` or `featuring`
  and everything after it off both; every other character a space. So a live take, a remaster or a featured credit
  is the same song, and the same title by another artist is not ("Caroline" by Status Quo is allowed). A song matches
  on its raw title and artist or on its canonical ones. The search text is never matched for a ban; the phone's
  `namesTitle` (same normalizer, `contract/banned.ts`) only decides when Search's popup may open (G-06 §12).
- **Stored** on the `global_settings` row, edited in place: `banned_songs` (JSON `BannedSong[]`, the admin's bans,
  `null` = none), `shame_phrases` (JSON `string[]`, `null` = the 8 defaults) and `builtin_ban_allowed` (boolean,
  default false). Bad JSON in `banned_songs` is
  logged once and read as no bans; the built-in one still holds.
- **Search marks, never filters.** `part=library` and `part=online` (and song detail) give a banned `Song`
  `banned: true` and `shame: 'builtin' | 'custom'`, where it would be anyway: order and `total` don't change.
- **Covers (#5484).** The box serves every cover, so a phone never reaches an image host (G-36's Privacy line).
  Every `Song` these endpoints build, and every song on Discover's shelves and their See-all pages, in a crate, a
  playlist and Your nights (one rule, `songs/art.ts`'s `withArt`), carries `art` = `/api/songs/{mediaId}/cover?v=<key>` when the media's stored
  `thumbnail` (the YouTube Music cover, the video still, or Spotify's image) is on the allowlist in
  `media/thumbs.ts`: https on the default port, to exact YouTube, YouTube Music and Spotify image hosts. The route
  is joined and keyed by song id. It takes no URL from the caller, so "no route fetches a URL the caller names"
  holds. A song the caller may not see (unknown, being deleted, another singer's Surprise) is `404`, and so is one
  with no allowed cover. The box fetches the cover once, with a 5 s timeout covering the body, a 2 MB cap,
  `image/jpeg|png|webp` only, and redirects followed only onto the allowlist. It caches the cover under
  `derived/thumbs/<thumbKey>`, which retention counts and a song's delete removes, and a hit makes no network
  call. The `v` key changes with the cover, so the answer is `private, immutable`. A refused or failed fetch is a
  bodiless `400`/`502`, and `SongArt` keeps the groove under the image, so no cover or a failed load draws the
  groove. Room snapshot songs carry no `art`.
- **Queueing is refused everywhere** by one guard in the hub, `assertNotBanned`: a NEW `line.add` (search, shelves,
  crates, the song sheet, playlists, an offline replay) and a `line.swap` TO a banned song reject `song_banned` with
  `detail.shame`. A swap away from one, or a Try again of the same song, is allowed, and a turn already in the line
  when its song is banned stays. Add all counts a banned song in `cantMake` and adds the rest. Surprise never picks one.
- **Private.** The refusal goes to the asking socket only: no notice, no event, no TV delta, no admin Needs-you item,
  and no log line.
- **Admin endpoints**, each also checked in its handler behind the hooks' prefix rule. A joined guest or the room's
  host gets `403 admin_only`, nobody joined `401 not_joined`, as on every admin route (D-46).
  - `GET /api/admin/banned-songs`: `BannedSongsAdmin`, the built-in row first, the admin's bans newest first, the pool.
  - `POST` `{ mediaId }` or `{ title, artist }`: `bad_request` for neither or an empty title (an empty artist is
    a song with none, matched as that), `not_found` for an unknown song, `duplicate` for a ban already there
    (`detail.builtin` for Sweet Caroline), `bad_request` (`detail.max`) past 200. Sweet Caroline while allowed is
    banned again: the switch goes off and the built-in row comes back. Both sides are stored as a library rename
    keeps a title (`foldText`: no control characters, one space between words). There is no length cap: Undo
    re-sends a removed ban's title, which may be a long library one.
  - `PUT …/builtin` `{ allowed: boolean }` (#3583): `{ allowed }`; anything but a boolean is `bad_request`.
  - `DELETE …/{key}`: the removed row, so Undo can post it again; `403 forbidden` for the built-in key, `404` for a
    key that isn't banned.
  - `PUT /api/admin/shame-phrases` `{ phrases }`: trimmed, empty and duplicate lines dropped; 1 to 50 lines of at
    most 60 characters, else `bad_request` (`detail.index` for a long line, `detail.max: '50'` for too many).
    `POST …/reset`: the 8 defaults.
  - Every write bumps `rev`; nothing is broadcast. A failed write is `500 internal`.
- **`GET /api/songs/shame-phrases`**: the pool, joined only, for a custom ban's popup.
- shortcut: the ban set is matched in memory per request; move to an indexed table only if a box ever needs more
  than 200 bans.

### TV extras

03 D-48 (ENC-TVX-001), the server and admin half. A TV extra is a heavier TV effect behind a per-box switch, **off by
default**. Each has a base fallback, so switching one off never leaves a hole. Types are `src/lib/contract/tv-extras.ts`,
the catalogue and state `src/lib/server/tv-extras.ts`.

- **The catalogue** is a server constant (`TV_EXTRA_DEFS`), in order: `beat-visualizer`, `glow-flicker`,
  `dense-cheers`, `hype-meter`, `phase-crossfade`, then `music-video-bg`. The last is reserved, not built, and
  `listed: false`, so it never appears in the state or A-25. Each def carries its label, description and fallback as
  copy keys (`admin.tvExtras.key.*`) and its budget from 04 §12.1 (except `glow-flicker`'s `frameMsP95`: 16, not 14,
  because frames are measured as rAF gaps, never under 16.7 ms at 60 Hz: the ruling on #2173), and its `default`, off
  for every extra until it graduates (TV-67, PH-06; the `extras-graduation` check in docs/E2E.md).
- **The switches** are `global_settings.tv_extras` (JSON `TvExtraState[]`), edited in place. A key missing from it, or
  bad JSON, reads as the extra's `default`, so a box that never opened A-25 needs no write. Keys this build doesn't know are ignored on
  read and kept on write. Each switch on stores `onSince`, the time it went on, which an `on` or `auto-off` state
  carries (A-25 no longer draws it, DL-BLD-312). An on stored before the box kept the time reads without it.
- **Auto-off is per screen, for that screen's session, in memory.** `reportOff(screenId, report)` turns one extra off
  for one screen; another screen that copes keeps it. The extra's state reads `auto-off`, with the first reporter's
  `autoOff` detail, while `enabled` stays the admin's choice. A second report from the same screen, or one for an extra
  the admin has off, is ignored. Switching the extra on or off clears it on every screen; a box restart clears it too.
- **What a TV renders** is `effectiveFor(screenId)`: `enabled` and not turned off by that screen, or the dev
  `?extras=` override when given. The TV never sees the catalogue or `enabled`.
- **Endpoints**, each also checked in its handler behind the hooks' prefix rule. A joined guest or host gets
  `403 admin_only`, nobody joined `401 not_joined`.
  - `GET /api/admin/tv-extras`: `TvExtrasAdmin`, `{ defs, state, screens, connected }`. A-25 §7 adds `screens`, the
    `{ id, name }` of each live screen an auto-off names (`autoOff` carries only the id), and `connected`, how many
    screens are on the box now.
  - `PUT /api/admin/tv-extras/{key}` `{ enabled }`: `{ state }`. A body that isn't exactly `{ enabled: boolean }`
    is `400`, an unknown key `404`, an unlisted one (`music-video-bg`) `403 forbidden`, a failed write `500`.
- **The admin channel:** `AdminSnapshot.tvExtras` is the same `TvExtrasAdmin`. Any change, a write or an auto-off, is one
  `admin.tv-extras` delta in the next window. Each auto-off extra is one `tv-extra-off` Needs-you row, with the
  extra's label key, the reporting screen's name and the time in `params`.
- **The TV feed (ENC-TVX-005):** every TV snapshot carries `effectiveFor(screen.id)` as `extras`, and `diffTv` sends
  a change as one `tv.extras` delta with the whole map. The admin's `PUT` republishes the room at once
  (`app.outbox.roomChanged`), so each TV hears it within one delta. A fixture room's `?extras=` map (D-32, loopback and
  `ENCORE_FIXTURES=1` only) stands in for `effectiveFor` and never writes `tv_extras`.
- **`tv:extra-off` (ENC-TVX-002):** a screen's report, guarded by hand (`extraOffReport`: a listed key, `fps` or
  `long-frames`, finite numbers; else `reject bad_request`), goes to `reportOff` for that screen. When it turns
  something off the room republishes, so the screen's map loses the extra (`tv.extras`) and the admin's Needs-you
  row comes with its channel's next window; a repeat, or an extra already off, changes nothing. A TV page's first
  socket says `fresh=1`, a reload, and `forgetScreen` lets it try every extra again; a socket that only reconnects
  keeps its auto-offs.
- **Not here:** the A-25 screen and its copy are their own PR.
- shortcut: auto-off resets when the box restarts, which is D-48's intent (a restarted box tries the extra again);
  store a per-screen flag only if a box is found flapping across restarts.

### Signed tokens

`src/lib/server/signed-token.ts` is the one signer for every short-lived Undo or restore token: for example the
playlist and crate restores and item undos (D-08), the admin's box-warning restore (D-13), a skip's Undo
(`playback-cmd.ts`), a removed singer's or screen's restore, the library delete and lyrics undos, and the account and
worker-forget undos. The line's Undo (D-04, ENC-API-021, `realtime/line-undo.ts`) signs with it too, rather than its own.

- **Shape.** A token is a base64url JSON envelope (`use`, a random `jti`, `exp`, `data`) and its HMAC-SHA256,
  checked in constant time. `use` names the purpose, so one kind can never be spent as another.
- **Spent once.** `take()` accepts a token only if it is this signer's, for that `use`, before `exp`, not taken
  before, and passes the caller's own check (the playlist is the caller's, say). Only then is it spent, so a
  caller it is not for cannot burn the owner's token.
- **The key** is 32 random bytes made when the app starts and kept in memory only: it is never configured,
  stored, logged or put in a response, and a restart voids every outstanding token, which their short lives
  allow. One signer per app, as `app.signer`.

### Requests from other sites

`src/lib/server/http/same-origin.ts`, run by `src/hooks.server.ts` on every request whose method is not
`GET`, `HEAD` or `OPTIONS`, whatever its path, and by `server.ts` on every `/ws` upgrade, so a page on another
site cannot make a guest's or the host's browser act with its cookies. The hook never tests the raw path: a
client can percent-encode it (`/%61pi/room/leave`) and SvelteKit still routes it.

- **Origin, or failing that Referer, must be ours**: the request's own host, the join address or
  `ENCORE_PUBLIC_ORIGIN`. Another host, another port on this machine, or the literal `null` a sandboxed
  iframe sends is refused with 403. A request with neither header is a non-browser client (the worker,
  `curl`, a probe), which carries no borrowed cookie, so it passes.
- **The WebSocket upgrade gets the same check.** CORS does not cover a WebSocket, and `SameSite` does not
  separate ports, so without it a page served from any other port on this machine (or a same-site name)
  could open `/ws` with a guest's cookie and act as them.
- **Only JSON bodies are accepted** (415 otherwise), twice: the hook refuses a body of any other type, and
  every route that reads a body refuses a missing or wrong `Content-Type` itself (`readJsonBody`,
  `requireJsonType`). A cross-site `<form>` can only send urlencoded, multipart or text/plain, and a no-cors
  `fetch` with a `Blob` body sends no type at all. An empty body (`POST /api/room/leave`) is not a body of the
  wrong type; the Origin check is what guards it.
- `encore_admin` is also `SameSite=Strict`, so no other SITE's request carries it. Another port on this
  machine is the same site and does carry it, which is why the Origin check, not the cookie, is the guard.
- "The request's own host" is safe to trust only because the host allowlist below has already checked it.

### The host allowlist

`src/lib/server/http/allowed-host.ts`, run by `server.ts` first on every request, before `/ws`, `/health` and
SvelteKit (#1144). A DNS-rebinding page is opened under the attacker's name and then pointed at this box, so the
browser sends that name as `Host` and treats the box as the attacker's own origin; the Origin check above cannot see
it. So core answers only to:

- **Any IP address**, v4 or v6, on any port. A browser that sends an IP opened that IP, so its origin is the IP.
  This covers every LAN address, the QR's address, Docker port mappings (the container cannot see the box's LAN
  address, so a list of its own would miss it) and loopback.
- **`localhost` and `*.localhost`**, which the browser resolves to loopback itself.
- **The declared addresses**: the saved join address and `ENCORE_PUBLIC_ORIGIN`, read per request, so a new join
  address is answered with no restart.
- **This box's own names, on a native run only**: `os.hostname()` and its first label with `.local` (mDNS), so
  `http://mybox.local:3000` works with no setting (#1186). `.local` never resolves through public DNS, and a bare
  hostname resolves through the LAN's own search domain, so neither is a name an outside page can rebind. When the
  hostname is a full domain name (`mybox.corp.example`), that whole name is allowed too. That is safe because only
  the operator of that DNS zone could point it elsewhere, and that is the box's own zone, not an attacker's.
  Docker and Podman are detected (`/.dockerenv`, `/run/.containerenv`): there the hostname is the container ID, so
  nothing is added and Docker users set `ENCORE_ALLOWED_HOSTS`. Kubernetes and LXC are not detected, which is
  harmless: the only names added are the container's own ID or pod name, which no outside page can register.
- **`ENCORE_ALLOWED_HOSTS`**: comma-separated names, case-insensitive, ports ignored. A router's DNS name, or a
  `.local` name under Docker, goes here.

Anything else gets `421` with a plain-text line that echoes the refused name (lowercased, anything outside
`a-z0-9.-:_` shown as `?`, capped at 100 characters) and says to add it to `ENCORE_ALLOWED_HOSTS`, in `docker/.env`
under Docker, then restart core. Ports are never compared: a rebinding page uses this box's port anyway, and Docker
maps it. One trailing dot is dropped (`mybox.local.` is `mybox.local`).

A `Host` that is not a host at all gets `400` (#1187): none on HTTP/1.0, an unbracketed `::1`, a duplicated header
(which reads as `a, b`), or one holding `\`, `%` or `,`. WHATWG reads `\` as `/` and percent-decodes, so the name
checked would not be the name sent. Only `X-Forwarded-Host` is a comma chain.

- **`X-Forwarded-Host` and `X-Forwarded-Proto` count only with `ENCORE_TRUST_PROXY=1`**, here and in
  `public-origin.ts` (`requestHost`, `resolveOrigin`). Otherwise any client could send them. Behind a trusted proxy the
  forwarded name is the one checked, so it must be on the list too. Behind an HTTPS proxy, set `ENCORE_PUBLIC_ORIGIN`
  or `ENCORE_TRUST_PROXY=1`: with neither, core sees plain HTTP and sets and clears its cookies without `Secure`.
- **With `ENCORE_TRUST_PROXY=1`, core must be reachable only through that proxy.** The proxy must set
  `X-Forwarded-Host` itself, replacing any the client sent. If core's own port is also open on the LAN, a rebinding
  page can reach it directly with an `X-Forwarded-Host` of an allowed name and pass this check. It is a same-origin
  request, so a browser sends that header with no preflight. Bind core to the proxy's network (`HOST=127.0.0.1`, or no
  published port under Docker).
- **A `/ws` handshake with no `Origin` passes.** A browser always sends one on a WebSocket, so this is the worker
  (`ws://core:3000` in compose) or a script, which can send any `Host` anyway. An HTTP request with no `Origin` is
  still checked, because a browser's same-origin `GET` sends none.
- Under `bun run dev`, Vite's own `server.allowedHosts` check applies instead; `server.ts` is not running.
- SvelteKit answers a route-resolution request (`__route.js`, #1364) before the request hook in `hooks.server.ts`
  runs, so a page check placed in that hook does not apply to it. This allowlist still does, because `server.ts`
  runs it first.
- `probe/host-allowlist.spec.ts` sends foreign and allowed names to `/api`, `/tv` and `/ws`.

### LAN discovery

`src/lib/server/discovery.ts` (#1691). A TV client finds Encore on the LAN without anyone typing an address: it
broadcasts a probe, and each Encore answers with where its HTTP listener is. This is part of the TV-client
contract, versioned by the reply's `v`.

- **On by default.** `ENCORE_DISCOVERY=0` turns it off. `ENCORE_DISCOVERY_PORT` sets the UDP port, default
  **7368** (not Jellyfin's 7359; unassigned at IANA and below Linux's ephemeral range). A port that isn't 1-65535
  falls back to the default. If the port can't be opened, core logs one warning and runs without it.
- **The bind follows the HTTP listener's.** The socket opens on `HOST`, so `HOST=127.0.0.1` keeps discovery on
  this machine too. Under Docker, compose publishes the UDP port on `ENCORE_BIND`, beside port 3000.
- **Probe** (client to `255.255.255.255:7368`, or the subnet's broadcast address): the ASCII bytes
  `ENCORE_DISCOVER 1`, then padding (spaces, NULs or line ends) to at least the reply's length, at most 512 bytes.
  Clients should pad to 512: the reply's length varies with the name and version, and 512 always covers it.
- **Reply** (unicast, to the probe's source address and port): one JSON object, about 150 bytes and never over 512.
  `version` is the build's release version, the same one G-36 and A-07 show (#4134).

  ```json
  {
    "service": "encore",
    "v": 1,
    "id": "<instance id>",
    "name": "<server name>",
    "port": 3000,
    "version": "v0.4.0-12-g1a2b3c4",
    "tv": "/tv"
  }
  ```

  It carries no address: the client uses the reply's source. `id` is a random UUID kept in `DATA_DIR/instance-id`
  (new each start in an `ENCORE_EPHEMERAL=1` run). `name` is `ENCORE_SERVER_NAME`, else the host name, with control
  characters dropped and cut to 63 UTF-16 units of whole characters.

- **Exposure rules.** A datagram is answered only when all of these hold; anything else gets silence:
  - it is a well-formed probe of at most 512 bytes;
  - it is at least as long as the reply, so a reply can never amplify;
  - it comes from a private, carrier-grade NAT, link-local or loopback address (10/8, 172.16/12, 192.168/16,
    100.64/10, 169.254/16, 127/8, fc00::/7, fe80::/10, ::1, and their IPv4-mapped forms);
  - that source has had fewer than 5 answers in the last 10 s (the limiter remembers 1,024 sources).

  The reply is built once at boot and never echoes probe bytes. It holds nothing secret: no room code, token,
  user name or path.

- **Docker.** Docker's published-port rules match only packets addressed to the host itself. So on a bridge
  network a unicast probe to the host's address is answered, but a LAN broadcast probe does not reach the
  container. For TVs to find a Docker install by broadcast, run core with `network_mode: host` and drop its
  `ports:`. `ENCORE_BIND` is a publish setting, so it does nothing without `ports:`. The image sets `HOST=0.0.0.0`,
  which puts HTTP and discovery on every host interface, and discovery has to stay there to hear broadcasts: a
  socket bound to a unicast address gets no `255.255.255.255` or subnet-broadcast probe. A `HOST` set to a LAN
  address (in core's `environment:`; `docker/.env` doesn't reach it) narrows HTTP but turns broadcast discovery
  off. Leave it unset and narrow with the host's firewall instead.
- **Docker's proxy and the source.** Behind a bridge, the container sees each probe's source as the proxy hands it
  over. If the userland proxy rewrites sources to the bridge gateway and that gateway is in private space (Docker's
  usual default pool, 172.17/16, is), every probe that reaches the published port looks private and is answered.
  That includes a probe from outside the LAN, if the host's port is reachable from there, and all of them share the
  gateway's one rate-limit bucket. Nothing amplifies (a reply is never larger than its probe), and the reply says
  nothing port 3000 doesn't already serve. If the pool is outside private space, every probe gets silence instead.
  Host networking avoids both cases. Set `ENCORE_SERVER_NAME` under Docker, where the host name is the container's
  id.
- `tests/unit/server/discovery.test.ts` covers the defaults, the source filter, reply size, the rate limit,
  the limiter's 1,024-source cap, malformed probes, the reply's fields, and a real probe on loopback.

### mDNS

`src/lib/server/mdns.ts` (#1781), on the `multicast-dns` package. Phones and TVs on the LAN open Encore by name,
`http://encore.local:3000`, instead of by IP address.

- **On by default.** `ENCORE_MDNS=0` turns it off before any socket opens.
- **The name** is `ENCORE_SERVER_NAME` as one DNS label: accents dropped, lowercased, every run of other characters
  turned into one `-`, at most 63 characters (`Living room` is `living-room.local`). Unset, or nothing left, is
  `encore`. Core never claims the machine's own host name (the first label of `os.hostname()`): on a box named
  `encore` it starts at `encore-2`.
- **Conflicts.** Before answering, core probes for the name (RFC 6762 §8: three probes 250 ms apart). Any answer for
  the name while probing is a conflict, even one with core's own address, such as the system responder's. Core then
  tries `encore-2`, then `encore-3`, up to `encore-20`, then stays off. Two instances probing at once settle it by
  address (§8.2). Once the name is live, an answer with other data starts the probing again.
- **What goes out**: an A record for the name, a `_http._tcp` service (`<name>._http._tcp.local`: SRV with the HTTP
  port, an empty TXT) and the DNS-SD service list entry. Nothing else: no room code, token, user name or path.
  Records carry a 120 s TTL; a reply to a one-shot query (sent from a port other than 5353, as `dig` sends) is
  unicast back with a 10 s TTL (§6.7). On shutdown core sends a goodbye (TTL 0, §10.1), so caches drop the name.
- **Beside the system responder.** Core joins `224.0.0.251:5353` with address reuse, so Avahi or Bonjour keeps
  running, and answers only for its own names, so the machine's own `<hostname>.local` stays the system's. One
  limit: Linux hands a unicast datagram on a shared port to one socket only, so while core runs, a one-shot query
  sent straight to the machine's address for its host name may get no answer. Multicast resolution is unaffected.
- **One link: the LAN address the TV shows** (§15). With `HOST` 0.0.0.0 (the default) that is the address the join
  QR uses: the default route's interface, else 192.168/16, then 10/8, never a Docker, VPN or Tailscale interface.
  172.16/12 counts only on the default route's interface, and only when that route is not a container's veth (its
  `iflink` is not its own `ifindex`) or WSL2's (a kernel release naming Microsoft), so an office LAN on that range
  is named and Docker's and WSL2's NAT are not. WSL2's mirrored mode, and a VLAN or macvlan default route (its
  `iflink` is the parent's), are refused too (#1823). Core joins the group on
  that interface only, and its probes, announcements and replies carry only that address, so a box with Docker
  networks or Tailscale is never named by an address the LAN can't reach. AAAA records only with `HOST=::`, because
  only then does HTTP answer on IPv6. A specific `HOST` is advertised as itself if it is a private address here. A
  loopback, public or IPv6 `HOST`, or no LAN address at start, leaves nothing to advertise, so mDNS stays off. A box
  on two LANs is named on one.
- **A new address** (#1823). Core reads the link again every 30 s, after a socket error, and when a query arrives
  while the address no longer matches, so a reply never carries a renumbered interface's old address. A new address
  (a DHCP lease, a move to another network) sends a goodbye for the old one, then joins on the new link, probes and
  announces again; a goodbye that can't go out on the old link goes out on the new one. No LAN address left closes
  the socket and withdraws the name until an address comes back. The typed address and the host allowlist drop the
  name at once, without waiting for the check.
- **Exposure rules.** A query is answered only when all of these hold; anything else gets silence:
  - it asks for one of Encore's own names;
  - it comes from a private IPv4 address on that link's subnet (RFC 6762 §11);
  - that source has had fewer than 5 answers in the last 10 s (LAN discovery's limiter);
  - a multicast answer repeats the same records at most once a second (§6).

  A datagram that isn't DNS is dropped. A socket error (an errno such as `ENETDOWN`, or a failed group join) closes
  the socket and withdraws the name; core joins again after 1 s, doubling per repeated error up to 30 s, so the
  retries and their warnings stay rare. Anything that throws in the responder turns mDNS
  off for good; core keeps running.

- **The join address.** Every QR keeps the IP: a scan needs no typing, and every phone opens an IP, while not every
  phone resolves `.local`. The addresses printed for people to type use `http://<name>.local:<port>` once the name is
  claimed and resolves to that IP: the TV's join address beside its QR, and the TV address on **Ready for tonight**
  and **Screens**. Otherwise, and for a tunnel name or https, they show the same address as the QR. Core answers to
  the claimed name, so the [host allowlist](#the-host-allowlist) needs no entry for it.
- **Docker.** Multicast doesn't cross Docker's default bridge network, so for `<name>.local` to reach the LAN run
  core with `network_mode: host`, as for broadcast discovery (drop its `ports:`; `HOST`/`ENCORE_BIND` then choose
  the address). On a bridge the container has only a 172.16/12 address, so mDNS stays off.
- `tests/unit/server/mdns.test.ts` covers the name rules and the suffix, skipping the machine's own name, that only
  the LAN address is advertised on a box with Docker and Tailscale, the source filter, the rate limit, what each
  reply carries, conflicts and the simultaneous-probe tie, and, on a stand-in socket, the goodbye on stop, a new
  address, a lost address and a socket error. `tests/unit/server/public-origin.test.ts` covers the 172.16/12 rule.

### The worker token

`src/lib/server/jobs/worker-token.ts` (#1196). A `role=worker` socket can take jobs and report their results, so
a guest phone on the Wi-Fi must not be able to open one. There is always a token, with nothing to set:

- **A set `ENCORE_WORKER_TOKEN` wins**, on core and on the worker. Under 24 characters, core refuses to start.
- **Unset, core makes one on first boot**: 32 random bytes (base64url) written to `ENCORE_WORKER_TOKEN_FILE`, and
  reused on every later boot. The default is `auth/worker-token` beside `DATA_DIR`.
  - The write is whole or not at all: a temp file beside it, linked into place.
  - An empty or short file (under 24 characters) is replaced the same way, so it cannot become a crash loop.
- **Never served by `/media/...`.** Under compose the file is `/app/auth/worker-token` on the `worker-auth`
  named volume, which core mounts read-write and the worker read-only. Under `dev.sh` it is `<repo>/auth/worker-token`.
  - `safeMediaPath` refuses the token file and its temp files wherever they are, and the database files; and, when
    they sit inside a served root, the whole default `auth/` directory and `DATA_DIR` (#1213, below).
  - So a path inside `MEDIA_DIR` or a storage class directory only logs a warning at boot. The default lands there
    in the one-folder layout `MEDIA_DIR=X`, `DATA_DIR=X/data`, which still starts with zero setup.
  - Both checks compare **real paths**, with every symlink followed on both sides. So `MEDIA_DIR` as a link to the
    disk that `DATA_DIR` names directly, or the reverse, is caught too.
  - Separately, `safeMediaPath` refuses any dot-file segment, because no media ref is one.
- **Who can read it.** Natively both processes run as one user, so the file is `0600` and its directory `0700`.
  - In compose, core is `bun` (uid and gid 1000) and the worker is uid 10001. So in a container (`/.dockerenv` or
    `/run/.containerenv`) the file is `0640` and its directory `0750`, and compose gives the worker gid 1000 with
    `group_add`.
  - The image seeds `/app/auth` as `bun:bun 0750`, so a fresh volume is not root-owned. Its build fails if the base
    image's `bun` is not 1000:1000. `container-layout.test.ts` pins all of this.
  - Kubernetes and LXC are not detected as containers. A worker there with its own uid needs `ENCORE_WORKER_TOKEN`.
- **Modes are put back at every boot.** Core sets the file to its exact mode whenever it differs. A `0666` file
  left by a hand edit is closed again; a `0600` file is opened to `0640` so a container worker can read it.
  - The directory is changed only when it is the token's own: the default `auth/` (by real path), or one core just
    created.
  - A hand-set file in `/tmp` or `$HOME` leaves that directory as it was. If the directory is group- or
    world-writable, core logs that another user could replace the file.
  - If a change fails, core logs a line naming the path and keeps booting.
- **The worker reads the file at every dial**, not once at start, because compose may start it before core has
  written the file. Until then it gets `401` and retries.
- **A worker on another machine** needs the value copied into its `ENCORE_WORKER_TOKEN`. Core logs the file's path
  at boot, never the token.
- **Fails closed, loudly** (DL-BLD-35). If core can neither read nor write the file (say, a root-owned volume), it
  still boots, logs one line naming the file and the error, and refuses every `role=worker` upgrade with `401`
  until it restarts with a usable token. No path accepts a worker socket without one.
- **It rides in a header** (#4640): the worker sends `Authorization: Bearer <token>` on the upgrade, and the URL
  carries none. A query string is the part of a request a reverse proxy, tunnel or load balancer writes to its access
  log; a header is not.
  - **Only the header counts** (#4709). A `?token=` in the URL, which a worker from before #4640 sends, is refused
    with `401` like no token at all; update that worker.
  - `presentedWorkerToken` (`worker-token.ts`) reads the header alone; `probe/worker-token-header.spec.ts` dials each
    way.
- **The caveat.** On plain `ws://` the header is cleartext too, so the token stops a device that merely reaches
  the port. It does not stop someone who can sniff the Wi-Fi.
- `probe/p9-settings.spec.ts` dials with no token (401), a wrong one (401) and core's (opens), and checks core's log
  never holds the token. In the `MEDIA_DIR=X`, `DATA_DIR=X/data` layout, it checks that core boots with the warning
  and that `/media/auth/worker-token` (and its spellings) is a 404. `probe/media-data-dir.spec.ts` checks the
  database is a 404 there too.

### Schema and migrations

`src/lib/server/db/schema.ts` is the truth, media included; `meta/<id>.json` is a one-way export of each
song's row that boot imports after `db:reset` (`docs/ARCHITECTURE.md` §6).

- **A Drizzle `enum` on a text column is NOT enforcement.** It generates no `CHECK` constraint, so the
  column enforces `NOT NULL` alone — never an enum and never finiteness — and an out-of-vocabulary value
  persists SILENTLY. Validate before the write; the enum's values are read only to CLASSIFY. What
  write-behind persistence actually rejects is a null or missing value, which crashes the flush; an
  off-vocabulary string or a non-finite number goes through.
- **A client may only ever mint `queued`.** The add arm's allowed set is that single literal and NOT the
  column's enum membership, because `playing` and `done` are real column values but server-owned lifecycle
  states.
- **A multi-statement write runs in ONE synchronous transaction.** The repository's delete-then-insert paths
  (removing a media, replacing its tags) would otherwise leave orphaned rows behind a crash.
- **Foreign keys are enforced** (`PRAGMA foreign_keys = ON`), so a row is written after the row it points at, in
  tests too (`seedRows` in `db/test-db.ts`). `participants` (#5429, one phone's place in one room, the wire
  `Singer`) points at `rooms` (`ON DELETE CASCADE`) and `people` (`ON DELETE SET NULL`: deleting a person leaves
  their nights a guest's). Every other column naming a participant or a person has its foreign key too, and
  that is what Delete me, the guest prune and a merge rely on, with no list of columns kept by hand (#5429):
  Delete me is the person's delete, the prune a participant's, and a merge moves every column SQLite lists as
  pointing at `people` (`moveRefs`, `db/foreign-keys.ts`). A row that is someone's own goes with them: their turns,
  cheers, drops, opt-out, playlists (and their items), searches, devices and login, under either key; an invite or
  ask to or from them. A row that is the room's or someone else's stays, blanked (`SET NULL`): a duet's partner,
  who ended a night, the room's host, featured-by, end-after and the check stamps, a crate's maker, a job's asker,
  a Needs-you seen-by, and a lyrics report's guest, so a pruned guest's report stays the admin's to read. Keep me
  stamps tonight's rows so far with the person, so their delete reaches them. The exceptions, each tested
  (`db/foreign-keys.test.ts`): `queue_entries`' singers and `playback_state`'s `paused_by`, `key_by` and `guide_by` are the in-memory queue's
  snapshot, written whole every flush, so the live queue keeps them (Delete me unlinks a singer holding a turn; the
  prune passes over one, and over anyone online); `account_merges` outlives the person merged away, and
  `PeopleRepository.delete` clears it. No column holds "a participant or a person": `performance_cheers`,
  `night_opt_outs` and `playlists` carry `singer_id` and `person_id` (an opt-out or a playlist has exactly one, a
  CHECK says so; a cheer always names the participant and the person when kept). A delete from `participants` or
  `people` forgets the whole row cache (`db/row-cache.ts`), since its `SET NULL` reaches `rooms`; so does one from
  `rooms`, whose own rows cascade with it (#5429): `room_locks`, `room_check_state`, `host_invites`, `host_asks`,
  `nights`, `performances`, `night_discards`, `queue_entries`, `playback_state`, `room_settings`, `crates` and
  `search_log`. A night's `performances` and `night_discards` cascade with its `nights` row, and a crate's
  `crate_items` with it. A song's rows point
  at `media` with `ON DELETE CASCADE` (`media_tags`, `queue_entries`, `jobs`, `job_attempts`, `held_completions`,
  `crate_items`, `plays`, `lyrics_reports`), so removing it leaves none behind. `performances.media_id` alone has
  no foreign key: a turn keeps the id of a song that left, and the recap shows it as can't-play.
  `host_invites.status` and `account_merges.status` have a CHECK on the values the code writes. The other tables
  gain theirs slice by slice.
- **`jobs` carries a PARTIAL unique index** on `(media_id, job_type)` excluding terminal statuses. That is
  the dedup guarantee, enforced by the DB even when a dispatch race slips past the application check, and
  excluding terminals is what lets a song be re-processed after a failure or a cancel.
- **`plays` is unique on `entry_id`.** That durable index is the idempotency guarantee for play counting —
  the in-memory dedup is not trusted alone, and without it a restart double-counts the song on screen.
- **`job_attempts` is deliberately unique on nothing but `id`.** A second attempt is a second row.
- **Column defaults are part of the contract.** Every `room_settings` and `global_settings` column carries
  a `NOT NULL DEFAULT` matching the TypeScript default, so an inserted row is valid without the
  application, so a default is a literal in `DEFAULT_ROOM_SETTINGS` and `DEFAULT_GLOBAL_SETTINGS`
  (`contract/core/settings.ts`) rather than a computed value. The contract is the source of truth, so change `DEFAULT_*` first, then the
  column, then `bun run db:generate`, never the reverse (`tests/unit/server/db/room-settings-defaults.test.ts`
  fails on any `room_settings` drift; no test holds the `global_settings` defaults yet; nothing reads the column default at runtime). A changed default reaches no existing
  row, and needs not to: dev databases are remade with `bun run db:reset`, not upgraded.
- **There are no migrations: one baseline, regenerated in place.** Encore has no production usage, so
  `schema.ts` is edited in place (columns added, renamed, retyped and deleted in the PR that needs them) and
  `bun run db:generate` rebuilds `drizzle/` from it as one `0000_baseline.sql`: pure `CREATE TABLE`, one
  journal entry. No data is preserved, nothing is backfilled. `bun run db:reset` deletes the dev database
  (`$DATA_DIR/encore.sqlite`, default `./data/encore.sqlite`, with its WAL and SHM files, and the op ledger's
  `op-ledger.sqlite` beside it with its own) and builds it again
  from the baseline. It refuses, exiting non-zero and touching nothing, under `NODE_ENV=production`, inside
  the core image (`ENCORE_IMAGE`, which the image sets and nothing else does), or when given any other path. The fixture database (`ENCORE_FIXTURES=1`, `fixtureDb()`) is an in-memory one on the
  same baseline, and its rows insert by column name, so a fixture written for another schema fails at load.
  `tests/unit/server/db/schema-baseline.test.ts` holds all of it: the baseline matches a fresh
  `drizzle-kit generate` of `schema.ts`, a `db:reset` database has exactly the baseline's tables and columns
  with their types and defaults, and each spec row's columns and deletions.
  - **Every index is in the baseline,** an added one too, like any other schema change (#5423).
  - **Core refuses a database from another baseline and deletes nothing.** Before migrating, `runMigrations`
    reads `__drizzle_migrations`. No tables at all (an empty migrations table aside): a fresh database, migrated
    as usual. A first row whose hash is this baseline's: migrated as usual. Anything else, including tables with
    no migration record, was made from another schema, and boot stops before writing a byte with
    `PreResetDatabaseError`: "This database was made from an older Encore schema, so this version can't open
    it. Delete the data folder (`<path>`) and start Encore again to begin fresh. From a dev checkout, run `bun run db:reset` in core/
    instead." `<path>` is the database's
    folder; inside a container (`IN_CONTAINER`) that path is the container's, so it names the host side of the
    bind mount instead: the data path `./dev.sh compose` prints (`.encore/data` in the checkout, or
    `$ENCORE_DATA_VOLUME` if it is set).
  - **Why it must refuse:** drizzle's migrator compares each migration's journal `when` with the newest
    `created_at` it recorded and never checks hashes, so an old database would either replay `CREATE TABLE`
    over its tables or skip the baseline and boot half-migrated. The baseline's hash is what tells a current
    database from an old one, so never hand-edit `0000_baseline.sql`; regenerate it.
  - **Core never deletes on boot.** Removing the data folder, or `bun run db:reset`, is the owner's step.
    `tests/unit/server/db/migration-reset.test.ts` holds all three boot paths: fresh, booted twice, and an old
    database refused with its file unchanged byte for byte.
- **Widening a Drizzle enum needs NO migration**, precisely because the column is plain text with no
  `CHECK`. The corollary is that a hand-edited database can smuggle an unknown value into any column the
  application does not normalize on read.
- **`rooms.code` is uniquely indexed and an insert RETRIES on collision.** The index is the collision
  safety; the retry is what keeps a collision from surfacing as a failed join.
- **These NULLs mean something specific and losing the distinction strands data:** `song_profile` NULL means
  the job has not run (the gate reads still-processing) whereas an all-null profile INSIDE the JSON means
  analysis ran and found nothing (a finished song); `guide_mix_ref` NULL routes to the two-element path;
  `background` / `guide_level` NULL mean inherit the room; `artist_canonical` / `title_canonical` NULL mean
  the parse was not confident, and a wrong guess is worse than nothing.
- **A room id is always required.** `src/lib/server/state/settings-repository.ts` takes it as an argument
  and there is no default-room constant anywhere in `src/**` or `server.ts` — a fallback id is how one
  party writes another party's settings.
- **A restored song must come back with its artifact keys.** Dropping one from hydration replays a song
  with stems but silently without its lyrics overlay.

### Media storage and paths

The four storage classes, the ref layout and the audio policy are in `docs/ARCHITECTURE.md` §6.

**Where media lives.** `MEDIA_STORE=local` (the default) keeps it on the media volume. `MEDIA_STORE=object` keeps
audio and derived files in `S3_BUCKET` (#3976), and workers publish into it with no shared volume; the S3 client is
built lazily, only then (`src/lib/server/compose.ts`, `media/object-store.ts`). Boot refuses an object store it can't use, rather
than falling back to the volume: no `S3_BUCKET`, or only one of `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`
(`media/store-problem.ts`, run by `server.ts` and `vite.config.ts`). The refusal names the variable, never a value.

**Identity and authority.**

- **`sourceRef` is immutable.** Search dedupes on `(source, sourceRef)`, so overwriting it with an artifact
  path forks one song into two rows — the processed one in the library, a fresh unprocessed one on the next
  search — and makes the result unmatchable against its own future searches. IDs name files, never titles.
- **The `media` row is the truth, and `meta/<id>.json` is its one-way export (#5429).** Every write of the
  row decides its canonical names from the row's earlier per-field provenance (`namesOf`, `names.ts`), so a
  write never downgrades a citation to a re-parse and never undoes the host's rename. A `high` citation may
  never be overwritten by a `medium` one (`applyAnnotation`). Runtime code never reads `meta/`; boot imports it
  only into an empty `media` table (after `db:reset`). An import cut short (power lost mid-boot) leaves a table
  that is not empty: `db:reset` again finishes it, since the files are untouched. Hand edits to `meta/*.json` are not supported: the next
  change to the song rewrites the file from the row. Schema 7 and older files are still imported.
- **Status and artifact are written by separate steps, and the ORDER matters**: publish the artifact, then
  flip the status. A status running ahead of its ref hands the player an empty source.

**Paths and bytes.**

- **A ref's first segment selects its root**, and `safeMediaPath` in
  `src/lib/server/media/local-files.ts` performs containment PER ROOT — never against the media root
  globally, because a class directory may legitimately point outside it. It is the single containment
  authority, shared by the `/media` route and its test so "what is safe to serve" cannot drift; a join that
  skips it serves any file the process can read.
- **Core's own state is never media (#1213).** Where `DATA_DIR` sits decides what `/media` hides:

  | `DATA_DIR`                      | Example                           | Refused                                                             | Songs  |
  | ------------------------------- | --------------------------------- | ------------------------------------------------------------------- | ------ |
  | inside `MEDIA_DIR` (one-folder) | `MEDIA_DIR=X`, `DATA_DIR=X/data`  | all of `DATA_DIR` and the token's `auth/` dir                       | served |
  | equal to `MEDIA_DIR`            | `MEDIA_DIR=X`, `DATA_DIR=X`       | `encore.sqlite` and its `-wal`, `-shm`, `-journal`                  | served |
  | equal to `MEDIA_DIR`            | `MEDIA_DIR=X`, `DATA_DIR=X`       | `op-ledger.sqlite` and its `-wal`, `-shm`, `-journal`, `.corrupt-*` | served |
  | above `MEDIA_DIR`               | `DATA_DIR=X`, `MEDIA_DIR=X/media` | nothing extra: the database is outside media                        | served |
  - The database and token files are refused by name in every layout. A whole directory is hidden only when it is
    strictly inside the ref's root, because hiding `DATA_DIR` at or above the root would hide every song.
  - Each comparison uses the plain and the real path, case-folded, as do `meta/` and the thumbnail caches. A
    case-insensitive volume (macOS, or a Docker Desktop bind mount) would otherwise open `DATA/encore.sqlite`. Only
    the folded comparison is tested; no case-insensitive filesystem was run.

- **Symlinks are resolved, not trusted (#1206).** The check runs on the real path too: a ref's real path
  must stay inside the real path of its class root, and outside `meta/` and the thumbnail caches. A link that
  leads out (to the worker token, the SQLite file, `/etc`) or dangles is a 404. A link that stays inside
  media is served, and a media root or class dir that is itself a link or a mount keeps working. That is
  why this resolves instead of refusing every link: no part of the library scan relies on per-file links, but
  installs do point `MEDIA_DIR` or a class dir at another disk. A song file linked into `library/` from
  outside media is refused, and the scan skips it as unreadable. Limit: the route opens the path after the
  check, so swapping a link inside that window needs write access to media already.
- **Shared dirs are group-writable, never world-writable.** `ensureLayout` sets the worker-written dirs to
  `0775` (core's group) and their parents, the media root and `derived/`, to `1775`. Compose adds the worker
  (uid 10001) to core's group (`bun`, gid 1000) with one `group_add` block, so it writes there. `meta/` is
  set to `0755` whatever the umask, and the sticky bit on the parents means only an entry's owner may rename
  or remove it, so that group membership never lets the worker write `meta/` files or swap `meta/` (or `audio/`,
  `library/`) for its own. The leaf dirs carry no sticky bit, because there the worker replaces its own files
  over ones core may have made. Core sets `1775` through the API, which needs Bun 1.4.3 or later (Bun 1.3's
  `chmod` drops the sticky bit, #1222), and leaves a dir that is already `1775` alone, so a hand-set bit
  survives a boot on an older Bun. When the bit still isn't set it logs a warning naming the cause (the Bun
  version, when it is older than 1.4.3) and the command to run; `dev.sh` warns at startup on such a Bun. Any dir core would re-mode (`MEDIA_DIR` or an `ENCORE_*_DIR`) that
  is, or sits above, the home dir, the temp dir or `/` keeps its own mode, with a warning: core re-modes only
  a directory that is media's alone. Core re-modes a `0777` dir it owns on its next boot; a dir the worker
  created stays as it is, since only its owner can change it.
- **A store answers BYTES, never a URL.** There is no presigned or direct link and no `url()` member to
  re-add, which is what keeps media same-origin.
- **The raw audio's real extension is recorded nowhere.** Any consumer must enumerate every known extension
  rather than trust one key: a superset costs nothing, while naming one too few permanently orphans the one
  storage class that cannot be regenerated.
  **Durability and deletion.**

- **A `meta/` file is written to a unique sibling temp file and RENAMED over the target.** An in-place write
  leaves partial JSON behind after a crash or a full disk. The import reads a schema-8 file column by column
  against the `media` table (type, enum, required) and a schema-7 file only when every section is an object,
  so a bad file is skipped before anything is written. A MISSING file is normal and silent; one that exists
  and will not parse is logged, because that song's backup is gone.
- **Every export runs in the song's queue (`queueSidecarTask`), and reads the row when its turn comes**
  (`exportSidecar`), so a late export never writes an older state. Delete unlinks again behind the queue, so a
  queued export cannot re-create the file. A file is read with one `readFile`, never `Bun.file`: that
  caches the size at `exists()`, so a file renamed over in between is read cut short and fails to parse (#1185).
  Keep is a column, read synchronously, so a decision that reads it (delete, eviction) sees a Keep tapped a
  moment earlier. Removal reads it again as it acts (#1241): the end of
  a delete's Undo window (`finishDelete`) puts a song kept during the window back instead of deleting it, and
  eviction (`evictUnlessKept`) skips a song kept since the pass made its plan. The steps after each re-read, up to
  the removal's first await, stay synchronous, so no Keep lands between check and removal. A delete counts
  as pending until its finish settles, so the song never reads as ready mid-finish. Shutdown waits up to 5 s for
  every delete, waiting or already running, logs any still unfinished, then flushes state. A second signal flushes
  state and exits at once (code 1) without waiting for deletes. Boot removes write temps (`.<id>…tmp`) left in
  `meta/` by a crash, once they are over a minute old (#1230).
- **Clearing artifacts is an ordinary upsert.** The row is written whole and the export is the row, so there
  is no merge with an earlier record to bring back just-deleted refs and republish an evicted song as processed.
- **Delete order: unlink the `meta/` file before the DB row.** A crash between them otherwise leaves a file the
  next `db:reset` would resurrect the song from. The delete path must also delegate to retention's
  ref enumeration rather than keep a rival one.
- **Eviction is derived-only and true-LRU.** `meta/` and an upload's `audio/` are never touched: that audio
  cannot be re-acquired once its source disappears, and meta is the library's backup. `derived/` and a fetched song's
  kept original are evictable, because they come back from a re-process. A host's lyrics fix is not: it would
  come back only re-timed blind (see "Eviction keeps a host's fix" above).
- **An evicted song is not made any more, on every screen.** `evictSong` resets the media to not-made
  (`stemStatus: 'none'`, lyrics gate cleared) and frees its finished `stems`, `stems-upgrade` and `align` job
  rows (`forgetEvicted`, through `forgetProcess`). Those rows still hold the dedup slot, so without this the next pick got the old
  `ready` stems job back and marked the deleted stems ready, and the TV was handed a song it could not play.
  The pass then broadcasts `media:status` `canceled` for each reset song, the quiet terminal status, so a
  phone that loaded Library or search before the pass finished settles the song to not made and re-reads
  Library without a reload. The phone, the TV and Library all read `isPlayable`, so they agree the song
  needs making, and the next Sing runs the normal process. Limit: a "+" on a row a phone still shows as
  ready is a plain queue add that never checks the file, which is #1162.
- **A pick checks the file, not just the status.** For a song that claims stems, `/api/process` asks the
  media store whether the stored instrumental ref exists. A song whose status (or finished stems job) says
  ready but whose file is gone is treated as not made: `processState` stops answering `ready`, and
  `requestProcess` forgets the process before it enqueues. A store that errors or takes over 2 s is
  trusted as before. This also covers songs evicted before the reset above shipped.
- **`protectedIds` (the playing song, everything queued and every kept song) is enforced INSIDE the pure
  planner**, not left to callers, so no caller can forget it. A protected song still COUNTS toward the total,
  so an unreachable cap reports "evict everything allowed" rather than under-reporting pressure.
- **A lossy stem is never recompressed to FLAC** — lossless cannot recover discarded data, it only bloats
  the file. Only a legacy uncompressed stem is recompressed in place, and both refs follow it: `instrumentalRef`,
  and a `vocalsRef` that named the deleted `.wav` (#4781). It encodes into `<id>-<kind>.part.flac`, flushes it
  to disk, renames it into place and flushes the folder (#5522, #5525). `derivedRefsOf` names both part files,
  so a song deleted or evicted after a hard kill takes its leftover part file with it.

### Managing the library

Proposal 33, PR 1 (#1164). The host manages the library from the Library tab; a guest's Library is
unchanged and none of these routes answer a guest. Every write is JSON only. They live under
`/api/admin/library/*` (D-03), so each needs an admin session: `401 not_joined` without one, and `403 admin_only`
for a joined guest (D-46), from the hook and the handler. D-46's routes (the list, rename, delete, restore, Keep)
refuse with their own codes and any reason in `detail.reason`; the rest still carry the old sentence in
`detail.message`. Every answer is on the `ApiOk` envelope, `sizes`'s `ApiOk<LibrarySizes>` included. A waiting
surprise is `404 not_found` on every per-song route, word for word an unknown song (never `409 stale` for being
queued), so no admin route names it. p9 sends each one, in every spelling, from a guest, a cookieless caller and another site.

| Route                                        | Body                | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/library/sizes`               |                     | `LibrarySizes`: per ready song its bytes, plays and Keep, the total, the kept total and the cap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET /api/admin/library`                     | `?q=&show=&cursor=` | D-46 (A-11): `ApiOk<LibraryPage>`, every song on the box (ready, being made, failed, or a library file not made yet; a search hit nobody picked is not one), 50 a page in title order, `total` over the filter. `show`: `all`, `problem` (`cant` or an open lyrics report), `making` (`making`, `waiting`, `held`), `kept`. Each `LibraryRow` carries A-11's state, size, Keep, open reports and `madeWith` (the newest finished stems and lyrics attempts; null before the job log). The cursor is an offset.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `PATCH /api/admin/library/{mediaId}`         | `{ title }`         | The admin's name, trimmed, 1 to 120 characters; answers `{ title, was }`, and Undo is a second `PATCH` with `was`. The artist is untouched.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `PUT /api/admin/library/{mediaId}/keep`      | `{ kept }`          | `media.kept`, exported to `meta/<id>.json`; answers `{ kept }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `DELETE /api/admin/library/{mediaId}`        |                     | `409 stale` with `detail.reason` `queued` while the song is playing or still to come tonight, or `kept` for a kept song. Otherwise the song leaves every screen at once, is deleted when the Undo window closes, and the answer is `{ undo, undoMs }`: an `undo` token from the app's signer, for this song only, good for the window.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `POST /api/admin/library/{mediaId}/restore`  | `{ undo }`          | Cancels a pending delete with its `undo`, once; `410 undo_expired` once the window has closed or for another song's token.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `POST /api/admin/library/rescan`             |                     | PR 5. Look for new files: the boot scan of `library/` again, rebuilding the search index, so a file copied in mid-party appears with no restart. Answers `ApiOk<{ found, skipped }>` (D-46) once the index is fresh; `found` counts files new since the last press, whichever scan indexed them, and `skipped` names the files that couldn't be read. Every indexed file gets its media row then, so it is listed on A-11 at once, not only after a search finds it (#5200). Every scan probes 4 files at a time and skips a file whose size and mtime have not changed since it was last read; a probe that throws fails the scan only after all 4 have stopped, and a file gone from the folder is forgotten. No `library/` folder counts as an empty library, so the first press after one appears counts its files. Admin only (D-03, `requireAdmin`).                                                                                                                                                                                                                  |
| `GET /api/admin/library/remake-bulk/preview` |                     | D-46 (A-11): `ApiOk<RemakeGroup[]>`, the ready songs whose stems came from a model ranked below the profile's upgrade model (`stems.upgradeModel`), one group per old model, largest first. A song with no recorded model is left out.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `POST /api/admin/library/remake-bulk`        | `{ stemsModel }`    | D-46: re-makes the sound of every song in that group (`null` = every group) with the upgrade model, in one request, behind every song people picked (`NO_QUEUE_PRIORITY`). Answers `ApiOk<{ batchId, queued }>`; a song whose remake is already queued joins it and is not counted. `400` for a model that is no group. shortcut: `batchId` names the request only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `POST /api/admin/library/{mediaId}/remake`   | `{ what?, using? }` | Make it again (PR 3, D-15 B9), answering `ApiOk<{ jobId, held }>`: `what: 'sound'` (the default) queues a `stems-remake`, `'lyrics'` an `align-remake`, and `'auto'` the lyrics for a song with a vocals stem and no timed words, else the sound; `409 stale` (`detail.reason: 'no-vocals'`) for lyrics on a song with no vocals stem, `400 bad_request` for any other `what`, `404 not_found` for no such song. `using` is `'default'` (the profile's, on any worker), `'best'` (the highest-ranked stems model or aligner a connected worker reported, downloaded first), `{ workerId }` (only that saved worker takes it; 404 for one never seen) or `{ engine, model }` (that stems pair, sound only; 400 for one this server does not know). The pin is kept on the job (`jobs.pin_worker_id`, `pin_engine`, `pin_model`), so routing, the job's params and its quality ranking all read it, after a restart too. `held` is true when no connected worker can take it yet. A sound remake still waits for the song's turn; one already under way is returned as it is. |

Keep, delete and remake act only on a ready song outside an Undo window (`librarySong`); anything else is 404. A
rename takes any song in the catalogue outside an Undo window.
A remake pinned to a saved worker that is offline waits for it, off the unservable clock. Forgetting that worker
(`DELETE /api/admin/workers/{id}`) sends its queued remakes to default routing (`JobRepository.unpinWorker`); a
stems pair or aligner pin stays.

- **New files in `library/` are found without a restart** (PR 5, `media/library-watch.ts`). Boot, the host's Look
  for new files and a folder watch all run one scan, one at a time: a scan asked for during one runs once more
  after it. The scan replaces the whole search index, so a file is never listed twice. The watch fires 2 s after
  a burst of changes goes quiet, so a file still being copied is scanned again once it is whole. A missing or
  removed folder is looked for every 30 s, and its arrival counts as a change. The watch is not persistent and its
  timers are unref'd, so it never holds the process open or polls a folder that exists.

- **A rename is never overwritten.** The route sets `title`, the canonical fields and `annotation: manual` on
  the row in one upsert, and `namesOf` records `by: 'manual'` on title and artist. `applyAnnotation` refuses
  to touch a manual row, and `namesOf` keeps a manual name over a parse and over a citation. `raw_title`,
  written only when the row is first made, keeps the source's title; an import shows the manual one. Lyrics lookups use the
  new name from the next job on.
- **Sizes come from the media store**: `store.size()` over every ref a delete would free (retention's
  `derivedRefsOf` plus every audio candidate), so an object store reports its own bytes. Retention's cap
  still measures derived files on the local disk.
- **Keep.** The boot eviction pass adds kept songs to `protectedIds`. When kept songs alone pass 90% of the
  cap it logs `kept songs use X of Y GB`, naming the unkept songs it evicted, and Manage shows the same line.
  A cap below the kept total leaves Encore over the cap. A song with a live `stems-upgrade`, `stems-remake` or
  `align-remake` is protected too: evicted, the remake's work would be thrown away on completion (#4786).
- **Delete with Undo, not a dialog.** `PendingDeletes` (`src/lib/server/media/library-manage.ts`) holds
  each delete for `DELETE_UNDO_MS` (10 s) plus 2 s, so an Undo tapped as the phone's toast closes still
  lands, then runs `deleteSongNow`, which also takes the song out of every queue. D-46 deleted the old immediate
  `delete-media` route. Shutdown flushes pending deletes before the state flush. A library-folder song keeps its
  file in `library/`, and the toast says so. `/admin`'s two-step confirm is unchanged. A hard kill (SIGKILL, OOM) inside the window skips the
  flush, so the song stays, which is the safe way to fail.
- **No one is cut off.** A song in tonight's queue is never deleted from here (`inTonightsQueue`); the sheet's
  Delete is locked, named "Delete, after tonight's turn". `requestDelete` reads Keep first, then checks the
  queue and starts the window with no await between them, so a turn added meanwhile is always seen.
- **During the Undo window the song is offered nowhere.** `/api/library`, `/api/admin/library/sizes` and
  `/api/search` (Sing's recent and popular lists included) leave it out, and the hub refuses an add of it as `unknown media` (`HubDeps.isDeleting`), so a
  phone says the song is gone.
- **Every screen follows.** Scheduling a delete broadcasts `media:status` `canceled`, and Undo `ready`, so each
  phone re-reads Library. A rename of a ready song broadcasts `ready`, and every rename sends a
  room-wide `queue:sync`, so the TV and the queue show the new name at once.
- **Make it again, the sound, never un-readies the song.** It is a `stems-remake` job, which shares the
  re-separation path with the auto `stems-upgrade`:
  - **Tonight's separator** (`separatorFor`, as a first `stems`), accepted whatever it ranks against the
    published one (`markMediaReady`'s `force`), because the host asked for it. An upgrade is still accepted
    only when it outranks.
  - **No readiness gate.** The song keeps its stems and stays in `listReady` throughout, and phones see no
    "Making karaoke" (`shouldBroadcastProcess`).
  - **New names.** Stems are cached a day by name, so a re-separation is dispatched with `outputTag` (from its
    job id) and the worker writes `derived/stems/<id>-<tag>-instrumental.<ext>` and its siblings. The playing
    files are never overwritten.
  - **One swap, then the delete.** The completion sets the three refs in one media write (`persistMedia`),
    then retires the files they replaced. A refused or silent re-separation retires only what it wrote. An
    untagged report from an older worker retires nothing, since its names are the song's own.
  - **Core deletes only a job's own output.** Of the files a worker reports, only those under
    `derived/stems/` named `<id>-<that job's tag>-…` are ever deleted, so a buggy worker cannot point core at
    another song's stems or an original. A cancelled re-separation (the song deleted or evicted mid-run) that
    still reports deletes its own new files the same way.
  - **Retired files wait for the turn.** A TV streams the file it plays by range requests, and preloads the one
    on deck, so the hub keeps a retired file while its song is queued or playing and deletes it on the first
    3 s tick after (`WorkerHub.settle`). Each delete is queued behind the song's `meta/` export
    (`queueSidecarTask`), so `meta/<id>.json` never names a deleted file. The list is in memory: at boot,
    `staleStemsOnDisk` finds again what a restart kept from deleting (a song's tagged files it does not name
    and no live or held job writes, and its untagged ones once it plays tagged stems), and those wait for the turn
    too.
  - **Never a swap mid-song.** The TV reloads a changed src from 0, so a re-separation that finishes while its
    song is playing is held and swapped in when the turn ends. The held `job:complete` is kept in
    `held_completions` until the swap, written in the same transaction that marks the job `ready`
    (`jobs.completeHeld`), so a restart during the hold holds it again at boot (`Settlement.restoreHeld`, in save
    order, ties broken by job id), the stale sweep spares its files (`writingTags`), and the first tick after the
    turn swaps it in (#1317). A row is dropped unless its job is `ready` and its message is that job's own
    `job:complete` (#1350).
  - **The host's remake starts after the turn** (`waitsForTurn`): it is not dispatched while its song is
    queued or playing. An auto-upgrade does not wait, so a song picked tonight can get the better stems before
    its first turn.
  - **Behind every pick**: at `NO_QUEUE_PRIORITY`. A second tap while one waits returns the same job.
  - **A failed remake says so.** The room hears nothing (the song stays ready), so `GET /api/admin/library/sizes`
    carries `remakeFailed` while the song's latest remake has failed, and the song sheet shows it under Sound.
  - **An older worker** rejects a remake as an unknown action. The job goes to another connected worker that
    can serve it, and fails with "update the worker" only when none is left. A hello from that worker as
    another version forgets its refusal, so once updated it is offered the job again (#4167).
  - **Nothing is orphaned.** Eviction and delete read the stored refs, which name the tagged files, and delete
    also removes any tagged stem left on disk by a crash before its swap (`isTaggedStemOf`).
- **Make it again, the lyrics (PR 3b)**, is an `align-remake` job, the same way round:
  - **A fresh search**: align's params with no pin. A host's fix still outranks what it finds, so to show the
    remade words the host goes Back to automatic.
  - **No gate and no broadcast**, as for the sound. It is routed on the `align` capability and is not held for
    the song's turn: the TV's T-04 stage reads a new `lyricsRef` and rebuilds its lines. shortcut: it does so at
    once, with the region empty while the doc loads; the old TV's swap at a gap between lines went with it at the
    switch (ENC-TVC-090).
  - **New names.** The worker's `store_ref` names each attempt `derived/lyrics/<id>-<tag>-<label>-<timing>.json`.
    A pinned re-time keeps its pinned ref.
  - **One swap, then the delete.** Its candidates REPLACE the automatic set (`remakeMediaLyrics`) rather than
    merge, because a merge by ref would keep every old candidate ranking beside the new; the host's fix and
    pasted words stay. One media write, then the replaced documents are deleted, behind the `meta/` export. A
    remake that finds nothing showable keeps the old set and deletes only its own files: only documents the song
    named, or `<id>-<its tag>-….json` (`lyricsTagOf`), are ever deleted. Unlike stems they are not held for the
    turn, since the TV reads a document whole, once. A cancelled remake that still reports deletes its own.
  - **A failed one says so** on the sheet, under Lyrics (`lyricsRemakeFailed`), as for the sound.
  - Delete removes any remake document a crash left behind (`<id>-<tag>-….json`).
- **Bulk Make it again** is the same remake per picked song: each its own job and tag, each at `NO_QUEUE_PRIORITY`
  behind every guest's pick, so a whole library can be asked at once and the worker gets to it between turns. A song
  already being remade keeps its job. It takes `{ stemsModel }` alone and files `stems-remake`; there is no bulk
  lyrics remake, and only one song's Lyrics again files an `align-remake`.

#### Same song

PR 4 (`src/lib/server/media/same-song.ts`). All three routes need an admin session (D-03), and p9 sends the two
writes from a guest and from another site. Each answers on the `ApiOk` envelope: `ApiOk<{ pairs }>`,
`ApiOk<{ moved }>` and `ApiOk<{}>`.

| Route                               | Body                   | Does                                                                                                                                                                                                             |
| ----------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/library/same-song`  |                        | `{ pairs: [[a, b], ...] }`, the ready songs that look like one song twice.                                                                                                                                       |
| `POST /api/admin/library/merge`     | `{ keepId, dropId }`   | `dropId` becomes `keepId` everywhere, then is deleted. Answers `{ moved }`, queued turns moved. 409 `stale` (reason `playing`) while `dropId` is on; 404 for one song, an unknown one or one in its Undo window. |
| `POST /api/admin/library/different` | `{ mediaIds: [a, b] }` | "They're different": a `media_not_same` row each way, so the pair is never offered again.                                                                                                                        |

- **A pair** (`likelyPairs`) has the same title after `songKey` (no case, accents, brackets, "feat." or video
  words such as Official and Karaoke), the same artist when both have one, and lengths within 5 s
  (`SAME_SONG_SECONDS`). The title is the parsed one, or the raw one after an uploader's `Artist - ` prefix. Every
  script is kept, so 東京 and Tokyo never pair.
- **The merge keeps the history.** `drop`'s queued turns become `keep`'s through `line.swap`, in their places and
  with their key and guide. Its plays and recaps (`plays`, `performances`) move to `keep` in one transaction
  (`MediaRepository.moveHistory`), and so
  do its playlist items (`playlist_items`, by origin); a playlist holding both keeps one. In the same transaction `keep`'s row takes the play
  counts summed, the earlier added date, the later last play, Keep if either had it, and both songs' "They're different".
  Then `drop` goes through the same `deleteSongNow` as a delete, with no Undo window: picking the version to keep is
  the choice. A library-folder file stays in `library/`, as for a delete.
- **No one is cut off.** The checks and the moves run with no await between them, so a turn added meanwhile is
  moved too. `drop` playing now is refused, as a delete of a queued song is.

## Jobs and the worker

### The attempt ledger

`jobs` is the DISPATCH SLOT: exactly one live row per `(mediaId, jobType)`, mutated in place. `job_attempts`
is the history. The narrative is in `docs/ARCHITECTURE.md` §7; these are the invariants.

- **The two tables exist because dedup and history are incompatible in one row.** A retry reuses the `jobs`
  row, so there is nowhere in it to put a second attempt, and `updatedAt` is overwritten by every progress
  frame. An unrecorded duration is gone permanently.
- **An attempt row is APPEND-ONLY**: opened when the job enters the queue, filled in as that one attempt
  progresses, and NEVER written again once it has an outcome. A retry opens a new row.
- **Four clocks — `enqueuedAt`, `assignedAt`, `startedAt`, `finishedAt` — and each stays null until its
  moment happens.** A job nothing picked up has no `startedAt`, and writing `0` there invents work that
  never ran. Every reported duration is a subtraction between two of them.
- **`processingId` groups a run; `mediaId` cannot.** A song can be processed more than once, so grouping by
  media blends distinct runs and makes an end-to-end duration meaningless. `stems-upgrade` therefore starts
  a NEW process rather than inheriting one: it is background work on an already-finished song, and folding
  its cost into the process that delivered a singable song would make every average a fiction.
- **The resolved engine / model / backend / device / asrModel / syncMode are NOT re-derivable later.** They
  resolve from operator-editable global settings at dispatch, so reading today's settings to explain a past
  process answers confidently wrong. Written at assign time from the dispatched params, then overwritten by
  the worker's own reported resolution. `backend`, `device` and `threads` are the assigned worker's profile
  from its `worker:hello` (`WorkerProfile`, shape-checked by `workerProfile`), stamped at assign so a failed
  or abandoned attempt still records what it ran on. A **fetch** attempt gets none of `backend`, `device`,
  `threads`, `demucsJobs` or `asrCompute`: yt-dlp and ffmpeg use no model and no accelerator, so they stay
  NULL (#1112). `threads` is torch's in-process count (alignment, the song profile, diarization) as
  stamped. Each completion override comes only from a job kind that runs it (`resolvedFacts`, #1113): an
  **align** or **stems** completion may overwrite `backend` and `device` with where its model really ran
  (`cpu` for a Mac's transcriber, where separation runs on `mps`; a separator that fell back to CPU), never
  a fetch; only a **stems** completion (any of its kinds) `threads` and `demucsJobs`, with its separator's
  share. The same field from another kind is dropped. A completion fact that is not a
  bounded string is dropped, and a completion `backend` or `device` must be a name hello would accept, so a
  `null` cannot blank what assign wrote and no path lands in those columns.
- **`concurrency`, `demucsJobs`, `asrCompute`, `asrThreads`, `asrBatch`, `asrEngine`, `warmSeparator`, `warmup` and
  `handSet` finish the profile on every attempt.** `asrThreads` and `asrBatch` are whisper's CTranslate2 threads and batch, counts like
  `threads`. `asrEngine` (`job_attempts.asr_engine`, #5700) is the engine behind the default ASR, one of `ASR_ENGINES`
  (`whisper`, `cohere`); anything else is dropped. `vadThreads` (`job_attempts.vad_threads`) is the count voice detection ran at, from an align completion
  only. `emissionThreads` (`job_attempts.emission_threads`, #5534) is hello's count for the alignment emission
  pass, which decides every word score; a fetch gets none, and an accelerator worker sends none unless `ENCORE_EMISSION_THREADS` or
  `ENCORE_THREADS` is set by hand. `warmSeparator` (`job_attempts.warm_separator`) says whether torch demucs stayed loaded between songs, so a
  warm stems attempt can be told from a cold one; a fetch gets none, like `threads`. `handSet`
  names which of `PROFILE_SETTINGS` the worker's operator set by hand (comma-joined; `''` means none, and
  `NULL` means a worker too old to say); `roformerDevice` there means `ENCORE_ROFORMER_DEVICE` was set (#5660), `asrModel`
  that `ENCORE_ASR_MODEL` was, even to `base`, which then keeps the auto engine on whisper, and `alignModels`
  `ENCORE_ALIGN_MODELS`, a count the worker profile keeps but no attempt column stores. hello's `asrCompute` must be one of `ASR_COMPUTE_TYPES`, `warmup` and
  `warmSeparator` booleans, and `handSet` an array of at most 32 entries, of which only known names are kept, so nothing but
  the allowlist reaches the column. `warmup` says whether the worker's boot warm-up ran, because without it the
  first song pays every model load, so a slow attempt can be told from a cold box (#4351); a fetch gets none.
  The audit, the metrics CSV and the song log API (`AttemptRow.settings.warmup`, on every step but a fetch) carry
  it, and A-24 says "no warm-up" when it did not run. A-24's song log shows each attempt's step settings and what was set by hand
  (`AttemptRow.settings`, `handSet`); `/api/audit/{mediaId}` carries `handSet` too. It is [host only](#the-host-key),
  and a guest's `/api/audit/{mediaId}` gets the catalog row alone. On an align row the mark on `device` is about
  `ENCORE_DEVICE`, even where the completion replaced the device with the transcriber's (`cpu` on a Mac).
- **`audioSec` is snapshotted onto the attempt**, not joined from `media`, because a media row's duration
  can be re-annotated later and would silently rewrite historical rates. Every reported cost is a rate.
- **The named lifecycle helpers are the only supported way to touch a job row.** Writing a status directly
  bypasses the ledger and leaves no trace of the attempt.
- **Inside a transition the order is fixed: SEAL the dying attempt BEFORE the status write, OPEN the fresh
  one AFTER it.** Sealing first dates the abandonment from the pre-transition attempt; opening after means
  the new attempt's 1-based number counts the row just sealed. Reordering either breaks attempt numbering
  and duration accounting at once.
- **The attempt number is derived from the ROW COUNT, not from `job.attempts`.** `job.attempts` is
  not incremented on a worker's reject or a boot recover, so using it undercounts physical attempts. A lost
  lease does count, an ack timeout included (#4573): a job that crashes its worker before `job:accept`
  fails at `maxAttempts` instead of being offered forever. The cost: a network blip during an offer (the worker
  reconnects, or the 10 s ack lease runs out) costs that job one attempt too.
- **An inapplicable fact is recorded as NULL, never as a placeholder.** A fabricated engine on a `fetch` row
  corrupts every per-model rollup. A worker's report overwrites only the fields it actually reports, so a
  partial report can never blank out what dispatch recorded as the request.
- **A window over finish TIME, not a row-count cap.** A process straddling the window edge must be flagged
  `clipped` and excluded rather than measured from its surviving rows, which understates its duration.
- **The ledger is observability and NEVER a failure mode.** It is optional on the repository, and a
  lifecycle event with no open attempt is a no-op rather than a throw — otherwise deploying it with jobs in
  flight fails on the first completion.
- **Transitions are keyed on the EVENT, never on the status pair**, because a pair is event-lossy:
  `assigned → queued` is both `REJECT` and `LEASE_EXPIRED`, and `running → queued` is a progress-lease
  expiry, boot `RECOVER`, and an upgrade's `YIELD` to a live pick. Keying on the event is also what makes `REPRIORITIZE`, a status-free
  scheduling write, a legal edge of the machine rather than an escape hatch around it.
- **Sealed attempts are kept 180 days** (`ATTEMPT_RETENTION_MS`). The reaper's tick prunes older ones once a
  day and on the first tick after boot, so no new timer exists. An open attempt is never pruned. A song's
  log (A-24, `/admin/metrics/<mediaId>`) loses attempts past that age.
- **Dead job rows go on the same pass** (`JobRepository.pruneDead`, #3981): failed or canceled jobs past the same
  180 days. A deleted song's jobs already went with its row (the `media` foreign key cascades). A song's `ready` job
  stays, because it is the dedup slot `enqueue` hands back, and so does any job with a held completion.

### Keys made ahead

A key set on On deck is made on a worker before the turn (#4514), so the TV can play a file already in that key
instead of shifting it live on its audio thread (#2546). The worker side is docs/arch/05-worker.md §2.7.

- **When.** On every reaper tick, `WorkerHub.makeKeys` looks at each waiting turn whose key is not 0. If its song is
  ready and has not made that key from the stems it plays now (`keysWanted`, `jobs/shift.ts`), the song gets a
  `shift` job at `NO_QUEUE_PRIORITY`. This happens only while some connected worker advertises `shift`, so the job
  never sits unservable and fails. A song's wanted keys must hold still for `KEY_SETTLE_MS` (2 s) first, so a run
  of ± taps files one job, not one per step (#5645).
- **Which keys.** The job carries no keys of its own. At assignment it is sent the song's published
  `instrumentalRef` and `guideMixRef`, plus every key its waiting turns want then, so a singer who changes key
  while it waits is included. If no key is wanted by then, the job is cancelled. While one runs, keys set since
  wait for the next tick after it ends.
- **Which file.** Only the file the TV plays (`srcOf`): the guide mix whenever the song has one, at every guide
  level, else the instrumental (#5645). A made key names whichever it has.
- **In line.** A `shift` for the next waiting turn's song is ordered with the songs still being made
  (`#inLineOrder`), ahead of a later song's stems: on a TV that can't shift live it is what the room hears next.
  Any other `shift` stays background work.
- **Once per stems.** A key is asked for once per instrumental (`#keysTried`, in memory). A worker that fails or
  leaves one out does not get asked again on every tick. A TV that can shift plays that key live, as it always has;
  for one that can't, `Turn.keyUnmade` (`WorkerHub.keyUnmade`: tried, not made, nothing still making it) lets On
  deck say "Can't make +2". A `shift` sends no `media:status`, so its terminal failure (`reportTerminalFailure`'s
  `keysEnded`) republishes the room as a completion does; a retry that requeues still reads as making.
- **Silent.** `shouldBroadcastProcess` is false for `shift`, so phones never see it and the song stays ready. It
  is left out of ready-in estimates and the pick-to-ready metric (it has its own process id).
- **What it records.** `media.madeKeys` (`made_keys`, JSON) holds `{ from, made: [{ key, instrumental?, guideMix? }] }`.
  The files are tagged stems, `<id>-<tag>k{p|m}<n>-{instrumental|guidemix}.flac`. A completion is read by
  `parseMadeKeys`: every file must be this song's and this job's own (`isShiftTagOf`), and the key must match the
  file's name; a file that isn't is dropped from its key, and a key left with none is not one. The result is kept
  only if `from` is the song's `instrumentalRef`, merged over the keys already made from it.
  The files of a key made again are retired, and so is a whole result made from stems since replaced. A key no
  waiting turn is set to by completion (`keysAsked`: changed, sung or removed while the job ran) is not kept, and its
  files are deleted at once: no song ever named them, so no TV can be streaming them.
- **Kept with the stems.** `stemRefsOf` names the live keys, so `settle` and a re-separation's swap treat them as
  stems. A re-separation that replaces the instrumental drops `madeKeys` and retires their files after the turn.
  Eviction and delete name them (`derivedRefsOf`), `forgetProcess` clears them, and the boot sweep keeps the live
  ones and those a live `shift` job is writing (`staleStemsOnDisk`).
- **Played.** A song start (`songStart`, player.ts) pins `playback.bakedKey`: the preset key, if `playableMadeKey`
  finds the file the TV plays made in it from the stems the song plays now; else 0. The TV snapshot's
  `stageMediaOf` then serves that key's file and `audio.bakedKey`, and the TV shifts only the difference.
  Never persisted, so after a restart the song plays its original files and the TV shifts all of it. On deck reads
  `Turn.madeKey`, the turn's key once it is made; phones read the pinned key as `now.bakedKey`, the key heard on a
  TV that can't shift.
- **Mid-song.** On a TV that shifts (`HubDeps.tvCanKey`, the seat's `tv:caps`), a key set on stage moves only
  `keyShift` and the TV shifts the difference, as before. On one that can't, the `play.key` cmd sets `bakedKey`
  to the key the room hears now: the new key if it is made already, else the key it has (0 for the original).
  `WorkerHub`'s `stageKey` adds the stage's key to the wanted keys, so it is made and kept at completion even
  with no waiting turn on it, and its `shift` sorts first in `#inLineOrder`, ahead of the next turn's. At
  completion `onKeysMade` runs `landMadeKey` (player.ts): if that song is still on stage and its key is now
  made, `bakedKey` moves to it and `playback:state` goes out. The TV gets the made file's URL and swaps it in at
  the playhead (FRONTEND.md, TV stage audio). `now.keyUnmade` says the stage's key was tried and not made, so the
  Key sheet says "Can't make +2" and the room keeps hearing `now.bakedKey`.

### When a song counts as made

Goal 2's number is **pick to ready as a multiple of the song's length**. The `readySongs` rollup in
`core/src/lib/server/jobs/metrics.ts` decides which songs it counts, and `GET /api/admin/metrics` (below) reads it.

- **A song counts once its chain reached a ready align** (`pickReachedReady`). The process must have a
  `stems` job and an `align` job, and the last attempt of each must be `ready`. Align is the last step of a
  pick (`followUps`). Only sealed attempts are read, so a song still being processed fails this check
  through its missing align row.
- **Left out:** a failed song, including a refused silent instrumental. A lyrics-only re-align (a re-pick
  or the boot backfill), since it has no `stems` job; a pick that skipped separation would be left out the
  same way, though core runs none today. Also `stems-upgrade` processes, which redo a song that was already ready, and
  a process that began before the window. A retried song does count, with its retry time in its
  total, because the singer waited through it.
- **The time is `enqueuedAt` of the first step to `finishedAt` of the last**, divided by the snapshotted
  `audioSec`. A ready song with no known length, or one that finished at or before it started (the clock
  jumped back), has no multiple. The split is the final attempt's processing time per step (download, vocals
  out, lyrics timing); waiting is the rest of the total: queueing, gaps between steps and abandoned retries.
- **What went wrong** groups `failed` attempts by `classifyError` over the stored error text: rate-limited,
  removed, hung, worker lost, silent, out of memory, other. `abandoned` attempts were retried, so they are not
  failures here.

### Processing metrics

A-23's numbers (D-16), from the same rollups over a filtered set of attempts
(`core/src/lib/server/jobs/admin-metrics.ts`). Both routes are admin only.

- **The filter** (`admin-metrics-request.ts`): `from` and `to` as local `YYYY-MM-DD`, `to` inclusive, or `days`
  (default 7, at most 180, the ledger's retention) back from now; `worker` (a worker id), `model` (a stems model,
  speech model or aligner) and `jobType` (one of the six). It reads sealed attempts by `finishedAt` in SQL
  (`AttemptLedger.finishedIn`). A bad date, `from` after `to`, an over-long filter value or an unknown `jobType` is a
  400; a `days` that isn't a positive number reads as 7, and one past 180 as 180 (`clampDays`).
- **`GET /api/admin/metrics`** answers `Metrics`. `n` is the attempts in the filter, so a worker filter changes it
  and every breakdown. `fresh` is a job log with no sealed attempt at all, whatever the filter: A-23's "No songs
  made yet", where a quiet range on a box with history is "No jobs match" (#4862). `tooFew` is fewer than 10 songs
  made, the averages' sample. The overview's p50 and p90 are
  pick to ready over the songs that reached ready (`pickReachedReady`), leaving out one that began before the
  window. `okPct`, `failedPct`, `made` and `songs` count songs, not runs (#5201): processes are grouped by `mediaId`, a
  song made by any of its runs is made once, a song counts as failed only when its last run ended failed or abandoned,
  and a song still being made is in neither. Earlier failed tries stay in Failures and `failedAttempts`. Whether a song was made is read
  from its whole process up to the window's end (`AttemptLedger.ofProcesses`), not from the rows the window and
  filter kept (#4782). So a song whose stems sealed before midnight and whose lyrics sealed after it counts as made,
  and a `jobType` or `worker` filter narrows the rows, not the songs' outcomes. `madeToday` (since local midnight)
  and `madeWeek` ignore the filter and count the songs whose last step sealed in that span. `timeSplit` is `readySongs`' split: the median song, and the newest
  8 without a waiting surprise. `daily` has one row per local day in the range: songs made, attempts failed or
  retried, and that day's median, null on a day nothing was made. `byAsr` groups by speech model and aligner; an
  aligner of null is a row from before B5's column, which A-23 reads as "Not recorded".
- **`GET /api/admin/metrics/failures`** answers `{ items: (AttemptRow & { failure? })[]; next? }`: the filter's failed
  and retried attempts, newest first, 50 a page, `next` an opaque cursor (an unknown one is a 400). An align row's
  `aligner` is null when not recorded; other steps have none. A row that is its song's newest attempt, when that
  failed, carries the song log's `failure` (`lastFailure`, song-log.ts), so A-23 §5 shows the same lean fail line as A-06 and A-24, named from that newest attempt.
- **`GET /api/admin/metrics.csv`** takes the same filters and serves the same attempts as `text/csv`, one row each
  with `CSV_COLUMNS` (times in epoch ms), so its row count is `/api/admin/metrics`'s `n`. A cell that starts with
  `= + - @`, a tab or a return is prefixed with `'`, so a spreadsheet never runs it as a formula. Its file name is A-23's,
  as the page names its download: `encore-attempts-{days}d[-{worker}][-{model}][-{jobType}].csv` (`csvFileName`), with
  `{from}-{to}` for a date range.
- **`GET /api/admin/metrics/queue`** answers `{ running, waiting }`, each waiting job with why (`no-worker`, `held`,
  `busy`, `model-missing`): the admin channel's `admin.queue`, over HTTP.
- **`GET /api/admin/metrics/songs/{mediaId}`** (A-24) answers `SongLog`: the song, how often it was sung, every
  attempt newest first as `AttemptRow`, and, when the newest failed, `failure` with its step, worker, reason and who
  asked. `404 not_found` (S-03) for a song not in the library, or a waiting surprise, which the metrics never name.

### The dead turn

A DEAD TURN is a queued entry whose song can never become singable: the rotation holds its slot and skips
it on every pass. It is made by the compound "make karaoke" action half-landing — the queue add succeeds,
the process half does not — or, which is what actually happened on the owner's box, by the process landing
and its `fetch` job dying 120 s later for want of a connected worker.

- **A queued entry is dead iff `!readyToSing(media)` AND no OUTSTANDING job for it**, where outstanding is
  `findOutstandingForMedia`'s rule: a `fetch`/`stems`/`align` job that is not terminal. Both halves are
  reused, never restated — `readyToSing` is the shared gate table and the job half has a one-select twin,
  `mediaWithOutstandingJob`, pinned against the per-media walk by a parity test.
- **`findLive` RETURNS a terminal `ready` job**, since only `failed`/`canceled` free the dedup slot. A
  predicate built on its truthiness calls every finished song "still working", which inverts this test.
- **The answer is DERIVED on every read and MARKED NOWHERE.** There is no `stem_status: 'failed'` (a dead
  process settles back to un-processed by design, so a mark would un-reprocess the song forever), no new
  `EntryStatus` (it would be a parallel mechanism to `isTerminal`/`applyAndReseq` and would race an add a
  phone re-sends on resync), and no cancel — cancelling is the rollback that
  deletes a turn the guest genuinely asked for the moment the refusal was transient.
- **Ledger-only, not `stem_status`-based.** `settleStemsGate` resets that column to `'none'`, so the media
  row erases the failure by design, and `TerminalFailureDeps.persist` is optional in the type — a
  column-based predicate is hostage to every terminal path remembering to pass a sink.
- **Nothing is broadcast, because every `queue:sync` already carries the turn's media** and each screen draws
  the turn from it; the only thing `media:status` could add is `'failed'`, which claims a process ran. The missing witness was the OPERATOR's: a boot census plus a per-pass warning when
  a turn newly dies, on the reaper's existing `onTick`, so no new timer is added.
- **Two consecutive passes, not a grace constant.** The hub's `prepareAdd` starts the job before the add is
  booked (below), so Sing leaves no window where a turn exists and no job does; requiring the same song dead on
  two passes covers any other gap with no number to defend.
- **Snapshot shortcuts were measured and rejected.** On the owner's library copy `instrumental_ref IS NULL`
  matched the same turns only because no job was in flight; `attempts` is 0 on the unservable kills too;
  `lease_expires_at` is never written for them; and job age is confounded (the long rows are the dead ones).
- **One window is judged, not measured:** core dying between `jobs.complete(fetch)` and the `stems` enqueue
  leaves a turn this reader calls dead, which it is. It stays rare only while both sit in one synchronous block
  in `WorkerHub`'s `#onComplete`.
  A server-side `addedAt` grace would also be sound, since the hub re-stamps `addedAt` from the room's own clock; the same comparison on a CLIENT is cross-clock and is not.

### Idempotency and the process cap

- **The dedup key is `(mediaId, jobType)` over every status but `failed` and `canceled`**, enforced by a partial unique index
  as well as by the application. Note that a `ready` job still OCCUPIES the slot — only `failed` and
  `canceled` free it — which is why unblocking a re-run means explicitly superseding the terminal occupant
  rather than enqueueing past it.
- **`clientOpId` is the queue-op idempotency key.** A replayed op re-acks without a state change, and the
  patch then omits `entries` because nothing moved. Every reducer arm is a no-op for an unknown id.
- **`plays` dedupes on `entryId` via a unique index**, so a restart cannot double-count the song that was
  on screen.
- **The per-singer cap counts live process JOBS, never queue entries.** The entry rides the WebSocket and
  the process rides HTTP, and only the entry is droppable — a phone tapping Sing while its socket
  reconnects files a process with no entry to count, so an entry-derived cap admits every tap.
- **A queue add never books a turn nothing will make** (#1162). A `line.add` or a Pick another (`line.swap`) runs
  the hub's `prepareAdd` (`jobs/start-process.ts` `prepareTurn`) before the op enters the `clientOpId` ledger, since a
  phone's stale Library row can still offer "+" on a song that isn't ready any more:
  - **Ready by the Sing tab's rule (`readyToSing`):** booked. Its stems are then checked in the store, and a song
    whose file is gone (evicted, deleted by hand) is made again, as a pick through `/api/process` would make it.
    When that remake is refused (the singer is at the cap), the song is reset to not made, as eviction resets one.
    The turn is then the honest dead turn, with Try again and Pick another (#1341).
  - **Being made (a live fetch or stems job):** booked onto that job. Rotation holds the turn until the song is made.
  - **Otherwise:** the process starts as `/api/process` starts it, through the same `startProcess`. A process that
    can't start refuses the add with the route's own words, such as the cap or a name-match-only song. The cap's
    refusal is `bad_request` with `detail.reason: 'over-limit'`, on an add and on a line Undo alike, and the phone
    shows its one cap line for it (#4743).

  A resend of an add already applied is re-acked and never checked again.

- **`PROCESSES_UNCAPPED` (0) must be tested BEFORE any `count >= cap` comparison.** A comparison reached
  with `0` refuses the first request of every party. See [Settings scopes](#settings-scopes).
- **`processState` evaluates in a fixed order, and it is not cosmetic.** `not-processable` is a permanent
  property of the song, so it is decided before `playing` / `ready` / `processing` / `over-limit`, which are
  states a song passes through; `over-limit` is evaluated LAST, and only when a singer is named.
- **`Job.singerId` is `null` for internal callers** — lyrics backfill, chained follow-ups inheriting their
  parent's attribution — and a `null` imposes no cap. Attributing background work to a singer spends their
  quota on work they did not ask for.
- **Settings must be threaded to BOTH `processState` and `requestProcess`.** One resolves the over-limit
  check and the other the fetcher choice; supplying it to only one path makes the deployment's
  `defaultFetcher` silently miss every HTTP-requested process.
- **Follow-ups CHAIN and are never enqueued together.** `fetch → stems → align`: each step's input does not
  exist until the previous finishes, so enqueueing them together races producer against consumer for the
  same cores. `stems-upgrade` is an optional extra chain, gated by a setting.
- **The default upgrade is Mel-Band Kim, and it is on (#6015).** A new profile has `autoUpgrade: true` and the
  pair `melband`/`melband-kim-vocal-2`: htdemucs is still the first pass, so a song plays as soon as it did, and
  Kim (rank 35) re-separates it afterwards. Any box with the zoo runs it on torch (`stems:melband`); a Mac runs
  it on MLX and, its first pass being Kim already, queues no upgrade. Turning `upgrade` off in Box settings, or
  picking another upgrade model, is the hand override. A profile saved before #6015 keeps the pair and the
  switch it had. Measured on 3 songs: `docs/benchmarks/stem-separation/results-6015-upgrade.md`.
- **An upgrade is queued only when a connected worker can take it (#6075).** The stems completion checks the
  hub's `held` before it queues one, so a box with no `stems:melband` worker queues none. A queued upgrade
  nothing can run would sit on a ready song, and the song log and the Library would show it as still being made.
  A song made while no capable worker is connected gets its upgrade when one connects (#6077): the completion
  keeps the skipped upgrade, and each worker hello queues the ones it can now take, at the song's first priority.
  They are kept in memory, so a restart before then forgets them. The Library's live flip and the admin home's
  Being made counts ignore Better stems, and the song log names a run of only that step "Better stems".
- **An upgrade replaces the instrumental and guide mix, never the vocals.** The song keeps the first pass's
  `vocalsRef`, and the upgrade's own vocals file is retired. Every later re-time aligns on that stem, named on
  the align job (`vocalsRef`): on CPU, Kim's vocals timed and transcribed worse
  (`docs/benchmarks/stem-separation/gate-6015/README.md`).
- **An upgrade never holds a worker a live pick could use** (`#giveWay` in `worker-dispatch.ts`). An upgrade is
  offered only to a worker with no live compute job. One that is running gives way (`YIELD`, `running →
  queued`, the attempt sealed `abandoned` and not spent) when its worker takes live work, or when a live job is
  left queued while that upgrade fills a capable, full worker. Core keeps the slot counted until the worker's
  next heartbeat says the job has stopped, which the worker sends as soon as it has; the upgrade then waits for
  an idle worker and starts again from the retained raw audio. It starts from zero, so each yield also holds it
  back for a while: 2 min, then doubled per yield up to 30 min (`YIELD_BACKOFF_MS`). In a busy room it stops
  restarting between picks, which on CPU come faster than its roughly 3x-song run, and it still finishes once
  the room goes quiet. Starving an upgrade costs nothing a guest sees: the song plays on htdemucs. A pick
  that lands beside an upgrade still stopping is sized without it (`Client.running_jobs`), so its demucs gets the whole box, not half.
- **`inheritsProcess` controls the process id AND singer attribution together.** A chained step keeps the
  parent's process id so its duration folds into that process; `stems-upgrade` takes a NEW, unattributed
  process id, so background re-separation neither corrupts the end-to-end figure nor spends a singer's cap.
- **Gate settlement is ONE table read by two callers** — one for a job that just died, one for boot-time
  staleness — so the per-type mapping cannot drift between the two directions. A gate's in-flight predicate
  counts only the explicit `queued` marker: a null or absent status means "predates this gate" or "never
  started", and settling either forges a step that never ran.
- **Cancellation settles only the gate its job type maps to, and only when something was actually
  cancelled.** A no-op cancel must never touch an unrelated media's status.
- **Slot release is EVENT-keyed, and the set is `REJECT` and `COMPLETE` only.** A lease expiry and a boot
  recover are excluded because the registry reclaims those slots itself on heartbeat or session drop; a
  failure is excluded because it is not exclusively worker-reported — the reaper and the unservable TTL also
  fail jobs. A worker-reported failure releases explicitly at its own call site, guarded on the job's worker
  id matching the reporter, which is what proves the worker is alive to release for.
- **Reprioritizing bypasses the state machine on purpose**, because `queued → queued` is not a legal edge,
  and it can only ever LOWER a priority number. That is what makes it safe to call unconditionally on every
  queue add.
- **Priority is the earliest `rotationSeq` needing that media, not FIFO.**
- **Leases:** `ackTimeoutMs` is 10s (grace to `job:accept` after dispatch) and `progressLeaseMs` is 30s
  (grace to the next progress frame while running). The lease KIND is inferred from the job's status and is
  not stored. Either expiry BURNS an attempt (`lostLease`): a `running` worker is assumed dead, and an offer never
  accepted counts too (#4573), or a job that crashes its worker before `job:accept` is offered forever. The requeued
  job then backs off like a retryable failure (`backOff`, #4786). `maxAttempts` defaults to 3, and
  `attemptsExhausted` is the one place that rule is written — the reaper and the `job:failed` handler both
  call it rather than re-testing the comparison. The heartbeat interval advertised to a worker is
  deliberately HALF the progress lease, so one dropped tick cannot breach it.
- **The reaper's `onFailed` hook must stay wired.** The reaper has no catalog access, so the app settles the
  song's readiness gate; skip it and a reaper-killed process leaves its gate mid-flight forever, holding up
  rotation. `onTick` fires on EVERY tick and `onReaped` only on a changed one — a purely time-based expiry
  folded into `onReaped` never fires, and parks its job `queued` forever.
- **Boot resets orphaned `assigned`/`running` rows to `queued`** through `RECOVER`, which is a distinct
  event precisely so the ledger can tell it from a lease expiry.
- **A job whose capability no connected worker advertises is flagged `unservable`** on `media:status`, and
  only when the song is not already playable — a stalled `align` follow-up on a published song is left
  alone, because missing lyrics is not missing audio.
- **Held songs (D-12).** While the room's `canMake` verdict is false, an unservable job is never failed at the
  120 s TTL: it waits, and its clock restarts until a maker is back. The snapshot reads every song still to be
  made as `held` (`Song.state`) and every turn on one as `held` (`Turn.status`), in its place; ready songs still
  play. A capable worker joining flips `canMake` at once, the room re-reads its turns as `preparing`, the checks
  are rebuilt so the `maker` box warning clears, and dispatch orders jobs by their turns' places in the line as
  it stands then, not as it stood when the jobs were filed. With a maker present nothing is held: a job whose
  capability is missing still fails at the TTL, as before. While no maker is in the room, an add of a song still to
  be made (a phone's, or Add all's) is booked held even past the singer's `max_processes_per_singer`: its job is
  filed for them and waits, and once a maker is back dispatch takes all of them in line order. The room's
  `songsPerGuest` still bounds them, as it bounds every add (Songs per guest). shortcut: whether the cap applies when
  held songs are dispatched is open with design.
- **Songs that can't be made (D-11).** A song that isn't ready and whose last readiness step failed tonight, with
  nothing queued after it (`JobRepository.songFailed`, the `lastChainJob` rule the TV's T-05 reads), is `cant` in the
  snapshot and in Search's catalog, and a turn on it is `failed`. `nextUpOf` never names a `failed` turn, the TV's Up
  next included. A Try again (`POST /api/process`) queues a newer job, so the song reads `prep` again at once.
  shortcut: "tonight" is the last 12 h (`FAILED_TONIGHT_MS`), not the night's own start.
- **Songs per guest (D-43).** A `line.add` whose singer already has the room's `songsPerGuest` waiting turns
  (queued or picking; ready, being made or held alike) is refused before the song's process is started, so no job is
  filed for it: on the old wire `op:reject` with the `pick_limit` copy, on the D-01 wire `reject` with
  `pick_limit`. `null` is no limit; the default is 10 and a room may set 1-20 (NG-073). `PUT /api/room/settings`
  refuses a `songsPerGuest` above the box's `maxProcessesPerSinger`, or `null` while that is capped, with
  `409 below_queue_limit` and `detail.cap`; `RoomSettings.processCap` carries the cap so the stepper stops there. A swap keeps its turn and is not counted, and neither is a re-add of a turn
  already in the line (a resend after a restart, whose op the ledger no longer knows): it books nothing new. A
  stepped-out turn still counts here, though the fair order does not count it when it places that singer's next add
  (only turns in the line have a round). A swap's song is filed for the turn's singer, under their processing cap,
  whoever sent it (#4728).
- **Dispatch follows the line.** Every pass, a queued job whose song has a waiting turn takes that turn's current
  place as its priority (the first waiting turn on the song), so jobs run in line order even after moves. That
  includes a lyrics backfill (`BACKFILL_PRIORITY`) on a song someone has queued: it runs at the turn's place
  rather than last. A job with no waiting turn keeps the priority it was filed with, after every song in line. Work no
  turn waits on (a `stems-upgrade`, a host's `align-remake`) goes after all of a song's readiness steps, whatever its
  song's place (#4684). A retryable failure, or a lost lease (the reaper's or a reconnecting worker's hello), waits
  `RETRY_BACKOFF_MS` per attempt spent, at most `RETRY_BACKOFF_MAX_MS`, before it is offered again (#4786). The
  failure's reason is kept on the attempt it ends (#4785). And
  a job that prefers a GPU counts its wait from when its attempt was queued, which a later reprioritize does not move.

### Saved workers

Every worker that says hello gets a `workers` row (D-15 B1, `src/lib/server/jobs/saved-workers.ts`), so the admin
still sees it offline after a restart. Routing still reads only the live registry.

- The first hello names the worker after its id. Later hellos refresh `last_hello` and `last_seen` and keep the
  name, and a socket close stamps `last_seen`.
- `last_hello` keeps named fields only: capabilities, version, the shape-checked profile, and the host's
  platform, architecture, cores, memory and accelerator. The OS hostname is never stored, and `machine.host` is
  the platform string (DL-OWN-09).
- `GET /api/admin/workers` lists every saved worker as `working`, `idle` or `offline`.
  `PATCH /api/admin/workers/<id> {name}` renames it (1–24 characters, trimmed).
  `DELETE /api/admin/workers/<id>` forgets it, and answers `409 stale` while the worker is online. Both answer
  `404 not_found` for an unknown or forgotten worker. All three are
  admin only.
- **Forget and its Undo (D-46).** Forget stamps `workers.forgotten_at`: the worker is gone from every read at once,
  and the answer carries a signed `undo` (`undoMs: 10000`). `POST /api/admin/workers/<id>/restore {undo}` inside the
  window clears the stamp and answers `{ worker }`, its name and settings as they were; after it, `410
undo_expired`. The row is deleted when the window ends, or at the next boot if a restart cut the timer short. A
  forgotten worker that says hello again is back as it was. Its row still counts toward the 64 until it is deleted.
- **Offline for 30 days (#3668).** Once a day, from the reaper's tick and first a day after boot (so a worker online
  across a restart has said hello again), core stamps every connected worker as seen now, then deletes every other
  one last seen over 30 days ago (`dailyWorkerPrune`), so a crash with no socket close leaves a worker at most a day
  stale. A forgotten row is left to Forget's Undo and `purge`. A dropped worker's past attempts show its id, not its
  name; one that comes back is a new row, named after its id, with no settings.
- **Versions and protocol (#4134).** Core and the worker carry one build version: `ENCORE_VERSION`, which each
  image stamps from its build arg (`dev.sh compose` passes `git describe --tags --match 'v[0-9]*'`), else that
  `git describe` of the checkout, else `dev`. `worker:hello` sends it as `version` (`ENCORE_WORKER_VERSION` overrides
  it) and the wire's revision as `protocol`, the `PROTOCOL` that `contract/core/events.ts` and the worker's
  `protocol/frames.py` both hold (`worker-wire.test.ts` keeps them equal). Bump it with any change an older peer
  must be told apart by. A worker on an older one, or with none (0), is never refused: core logs it once per worker
  id, and A-07 marks its row "Needs an update" while it is connected. Its page shows the worker's version (#4868:
  core's is A-21's, not a Machine fact).
- **`device.fromEnv`.** A connected worker whose profile lists `device` in `handSet` (its `ENCORE_DEVICE` picked it)
  carries `device.fromEnv: true`, so A-08 names the variable only then (#5202).
- **A worker gone before it was asked.** A settings save whose worker left the registry between the read and the ask
  is `503 offline_worker` with nothing saved; a worker that refuses stays `422` (#4868).
- `GET /api/admin/workers/<id>/jobs?limit=10` (max 50) lists its finished attempts as `AttemptRow`s, newest first,
  every outcome, without a waiting surprise's song (D-46).
- Limits (DL-BLD-35). A worker socket speaks for one id, the one its first `worker:hello` named
  (`src/lib/server/ws/worker.ts`). Each of these is dropped and logged:
  - a frame before that hello;
  - a frame, or a second hello, naming another id;
  - an id over 64 characters;
  - a hello over 16 KB.

  The table keeps at most 64 workers. A 65th new one still connects and works, but it is not saved, and that is
  logged.

### The model profile

What every worker runs unless its own overrides change it (D-15 B2, B3; D-31). `src/lib/contract/core/model-profile.ts`
holds the shape and its normalizers; `src/lib/server/jobs/model-settings.ts` decides each write.

- **One row**, `model_profile` (`id = 'default'`, `profile` JSON), seeded from `DEFAULT_MODEL_PROFILE` when the database
  is made, never copied from older settings (DL-BLD-37). It replaced the `global_settings` model columns and
  `room_settings.max_quality_rank`. A missing or unreadable row reads as the defaults, field by field.
- **`GET /api/admin/profile`** answers `{ profile, usage }`; `usage['stems.model']` is how many saved workers run the
  profile's value and how many override it. **`PUT`** takes a partial patch. A field that cannot be saved as sent is
  `400` with `detail.field`, and nothing is saved: the profile refuses rather than quietly keeping the old value, so
  the admin is never told "saved" for a typo.
- **The catalogue** (D-15 B4). After its hello every worker sends `worker:catalogue` with `stems`, `aligners` and
  `asr`: `ModelInfo { id, label, downloaded, memGb?, gpuOnly?, rank }` per model it can run, `rank` higher better
  within a list (`worker/encore_worker/adapters/catalogue.py`). Core keeps each list's well-shaped entries
  (`workerCatalogue`) on the live session, shows it as `Worker.catalogue` and `WorkerSettings.catalogue` while the
  worker is connected, and keeps the aligner and speech-to-text ids in `last_hello` for an offline check. A worker
  set by hand (`ENCORE_ALIGN_MODEL`) lists only its own aligner.
- **Only reported models are pickable.** A changed stems pick (the pair or the upgrade pair) must be one a connected
  worker reported, by the capability dispatch routes it by (`stems:<engine>`, or `stems:model:<token>` for a model a
  worker announced); a changed `align.aligner` or `align.asrModel` must be in a connected worker's catalogue.
  Otherwise it is `422 model_missing` with `detail.field`. An unchanged pick is never checked, so a worker leaving
  does not lock the rest of the form.
- **Per-worker overrides** live in `workers.settings`: `GET /api/admin/workers/<id>/settings` answers
  `{ effective, overrides, does, catalogue }`, `PUT` patches them (`{ stems?, align?, fetch?, does? }`), and
  `DELETE …/settings/<jobType>.<field>` is Reset. A field the admin sets is the worker's own even when it equals the
  profile's value, so it stays when the profile changes; only a Reset field follows the profile. An override's model
  must be one THAT worker reported (live, or in its last hello and catalogue when offline). `does` turns a job type
  off for one worker (B3); A-07's `differs` counts the override fields, a stem engine set with its model once, as
  A-08 gives the pair one row and one Reset.
- **Jobs read the profile** through `processSettingsOf` (`ProcessSettings`, dispatch's field names), with the quality
  ceiling resolved into the stems pair by `resolveProcessSeparator`. An align `job:assign` carries `aligner`, the
  profile's English bundle (B5); `job_attempts.aligner` records it at assignment, and the worker's completion facts
  overwrite it with the bundle it ran (its own when set by hand), or clear it to null when they name none (the device
  default ran). Another language routes to its own bundle, which the attempt's trail notes.
- **Routing** (B6, ENC-API-083, `planAssignments` and `routeFactsFor` in `jobs/dispatch.ts`). A job goes to the eligible
  worker with the best score. Eligible: it has the job's capability, the job's kind is not turned off for it (`does`;
  a re-separation is a stems job, a lyrics remake an align one), and its catalogue does not list the job's model as
  not downloaded; when no capable worker has that model downloaded, any capable one may take it and fetch it, so a
  fresh box still works. Score: 100 when the profile's `preferGpuForStems` covers the job (the stems kinds) and the
  worker is a GPU box, plus 10 × the model's rank in that worker's catalogue (0 unlisted), plus its free slots. A job
  that prefers a GPU waits while every eligible GPU is busy, and goes to a CPU worker only once it has been queued
  longer than `cpuFallbackAfterSec` (default 60). The model a job names is the stems model (or engine) it is
  dispatched with, or for an align job the profile's aligner. The "no worker can ever run this" check
  (`hasCapableWorker`) applies the same switched-off rule, so a job whose kind is off on every capable worker fails
  as unservable after the usual TTL instead of waiting forever.
- **A save asks the workers first** (B7). Core sends `worker:config { configId, concurrency?, threads?, device?,
aligner?, asrModel? }` to each connected worker the save changes, and the worker answers `worker:config-ack { ok,
error?, restarting? }` (`WorkerHub.configure`, `src/lib/server/jobs/model-settings.ts`). A changed jobs-at-once count
  (`stems.concurrency`, 0 = the worker's own boot pick) is applied live, and the worker's next heartbeat carries its
  new `lanes`, which resize the compute lane core routes by (#5047); a changed aligner or speech-to-text model is
  loaded and run once, only on the workers whose catalogue lists it. Any refusal refuses the whole save: nothing is
  stored, a worker that already took a new count is put back, and the answer is `422 model_missing` for a load
  (#1947 AC 3) or `422 bad_request` for the count, with the worker's line in `detail.error` and its id in
  `detail.workerId`. A worker that does not answer refuses after 15 s (120 s for a load, which may download first); an
  offline worker takes its count after its next hello (`configFor`), since a worker forgets a live setting on restart.
  A `device` or `threads` change needs a restart: the worker saves it in its cache (`host/overrides.py`, read under
  the real environment, so a variable set by hand still wins), acks `restarting`, and exits for its supervisor to
  start it again; it refuses while a job is running. Nothing in the model profile sends `device` or `threads` yet.
- **Saves take turns** (#4783). Profile saves run one at a time, and so do one worker's saves and Resets. Each one
  reads, asks and writes only after the one before it has finished, so a save waiting on a model load can't write
  back values from before a quicker one. A save for one worker never waits on another worker's load.
- **Not yet:** routing reads the profile, not a worker's own overrides of it.

### Test this worker

03 D-15 B8 (ENC-API-084), `jobs/worker-test.ts`, owned by the hub as `workerHub.tests`. Admin only.

- **`POST /api/admin/workers/{id}/test`** answers `{ testId }`, `404 not_found` for a worker not connected, and
  `409 stale` while a test of it runs (`detail.testId`, so a second admin follows that one, #5284), or (retryable, `detail.reason: 'busy'`) while it has a job for the room
  assigned or running. **`GET /api/admin/workers/{id}/test/{testId}`** answers `WorkerTest`
  (`running`: the step under way, the first one while the sample is still being written, null once it is over; `result`: a `TestResult`, one `{ job, ms, ok, error? }` per
  finished step). The last finished test per worker can be read back until core restarts.
- **What runs:** every job type the worker does (`workerDoes`: it said so and it is not turned off), in the order
  fetch, stems, align, one at a time, sent straight to that worker as `job:assign` with a `local` source. Each step
  reads the same 20 s sample, which core writes at `test/enc-test-<testId>.wav` (a generated chord, tune and beat,
  so the repo carries no audio file). A failed or refused step says why, and the next one still runs. A step the
  worker never answers fails after 10 minutes. A worker that leaves fails the running step and every one after it at
  once, and the test ends.
- **Lyrics:** the align step carries the sample's own four lines (`TEST_LYRICS`) the way a host's pasted fix does
  (`pinnedRef` + `pinnedText`), so the worker re-times them and asks no lyrics provider: a test needs no network for
  its words and never looks a song up.
- **Never published:** a test's frames are taken before any hub handler (a `job:claim` naming a step is answered
  by the test, `owned` for the running step and `revoked` for a finished one, #5046), so no job row, attempt row, media row,
  `meta/` file or `media:status` is written, and the line is untouched. When it ends, core deletes the sample and every
  file the worker reported whose name starts with the test's media id (no other name, so a worker cannot point
  core at another song's files). A test a restart cut short is cleaned at boot: every `enc-test-…` file in the
  folders a test writes to.
- **Not yet:** progress is polled; the `admin.test` socket deltas wait for the admin socket (ENC-API-092). The
  sample's tune is not sung, so the align step proves the aligner runs end to end, not that its timing is good. A
  test's step takes a worker slot routing does not know about.

### What the worker is told

The boundary runs one way: **the core decides what a process produces; the worker decides how its own box
executes it.** The full axis list is in `docs/ARCHITECTURE.md` §7.

- **Core-side, because they are persisted and feed the never-regress upgrade ladder:** separator engine and
  model, ASR model, sync mode, fetcher, lookup keys. If workers chose their own, two boxes would publish
  inconsistent instrumentals and a quality rank would mean nothing.
- **Worker-side, because they change throughput and not output, and only the worker can see them:** device,
  backend, thread counts, parallelism. All PROBED, never configured. An EXPLICITLY configured backend or
  device that turns out unavailable must RAISE at worker startup rather than silently downgrading.
- **A job DECLARES its fetcher; nothing infers one from a URI's shape.** The worker parses the declaration
  at its boundary, so an unknown value fails before a byte moves.
- **A song is downloaded once.** The fetch job's one yt-dlp call brings the audio and every `en.*` caption
  track, and keeps the audio at `audio/<id>.<ext>` and one track per kind at
  `derived/captions/<kind>/<id>.captions.<ext>`. The kind is read from the info JSON (`subtitles` is
  authored, `automatic_captions` is machine). Authored is any `en.*`, `en` first. Machine is `en-orig`, or
  `en` only when `en-orig` exists, because without it machine `en` is a translation. Core records the audio
  ref and its size as `media.originalRef` / `originalBytes` (only an `audio/` ref at a known ext with a
  positive size; an older worker's scratch path is ignored). Every later job for that song (stems,
  stems-upgrade, align) is sent `fetcher=local`, that ref as `sourceUri`, `originalBytes`, and the watch URL
  as `remoteUri`. A worker downloads from `remoteUri` instead when the kept file is missing or not that
  size. Align reads the kept caption tracks and never calls yt-dlp when the original is usable. Under
  `ENCORE_MEDIA_MAX_GB` the kept original is evicted with the song's derived files, and later jobs use the
  watch URL again.
- **A music video is kept only when asked for, and never on the way to ready** (proposal 31). A first
  `stems` job whose params carry `video: true`, or any first `stems` job on a worker started with
  `ENCORE_SAVE_MUSIC_VIDEOS=1`, downloads the video ALONGSIDE separation, from the watch URL (`remoteUri`
  for a kept original), with a video-only yt-dlp call: `bestvideo[height<=480][vcodec^=avc1]`, muted, no
  captions. The fetch is untouched, so it completes and starts `stems` as before. A video still downloading
  when separation ends is stopped and not kept, so ready never waits on it. It is a call of its own because
  in the audio's call a song with no audio-only format would have its muxed fallback named as the video.
  **An album-cover still is not a music video** (#1629): a YouTube Music "song" upload, which the default
  search picks, has a square still as its video. A video that isn't widescreen (square, or portrait) is
  dropped, and the worker searches YouTube for `<artist> <song> official music video` (`ytsearch5`, the
  names as yt-dlp reports them, the artist once) and keeps the first hit that names the artist and the
  song, is no lyric, live, cover, audio, acoustic, piano, reaction, parody, sped-up, nightcore, 8D or
  fan-made upload (unless the song or the artist's name has that word), runs from 60 s shorter to 90 s
  longer than the song, and downloads widescreen; with none, nothing is kept (#1632). It
  keeps the file at `derived/video/<id>.mp4` and its brightness at `derived/video/<id>.json` (`lumaMean`,
  `lumaPeak`: the mean and the brightest second, 0-1, from ffmpeg `signalstats` on one decoding thread, so
  it doesn't compete with separation for cores), and the stems
  `job:complete` declares it as `artifacts.video`. A library file never gets a video. It is best effort:
  every failure (no H.264 music video at 480p or less, a failed call, a store error, an out-of-memory kill, a lost
  lease) is recorded as the job's `video` state and keeps nothing, and the song is ready as before. A video
  stopped because separation finished first is recorded as `stopped`, not as missing (#1622).
  Retention evicts both files with the song's derived files. Nothing in core sends `video` or reads the files
  yet; the host's switch and the TV's player are proposal 31's later PRs.
- **Capabilities are proven by a probe and matched on the action PREFIX.** Both axes namespace their tokens
  (`stems:roformer`, `fetch:ytdlp`), so a literal comparison rejects work the worker can genuinely run — and
  that refusal is invisible, because the core keeps the job `assigned` and the song sits at 0%. The prefix match is
  the worker's accept check (`protocol/vocabulary.py`); core routes on the exact token `requiredCapability` names
  (`dispatch.ts`, `capabilities.includes(cap)`), so a worker must advertise that full token. A token with
  no backing engine may be kept in the vocabulary but must never be ADVERTISED: a box claiming work it
  cannot do is indistinguishable from a hung worker.
- **Everything the worker reports UP is additive and optional**, so an older worker still completes a job:
  `worker:hello`'s `host` runtime block, and `job:complete`'s `facts`, `stages` and `selection`. A
  diagnostic must never fail a handshake.
- **What the worker reports is a MEASUREMENT, never a setting.** `cpuCount` is the EFFECTIVE count (the
  tightest of host cores, scheduler affinity and the cgroup quota), because a container throttled to two
  cores on a large host is the case worth knowing. `vramBytes` is physical capacity, so it says a card is
  big enough to consider and never that a checkpoint will fit beside what is resident. `accelerator`
  supersedes the `cuda` boolean, because ROCm masquerades as `cuda` in torch's API.
- **`ResolvedFacts` is what ACTUALLY ran, and it routinely differs from what was asked**: a processor
  applies its own default for an absent model, resolves a token to a checkpoint, and falls back to CPU when
  a requested backend will not load. Metrics built from dispatched values report requests as facts.
- **`StageTiming` is the split the core cannot see.** The core derives total time from its own
  accept→complete stamps; only the worker observes a stage transition, and it times the named steps it runs
  (`stage_clock.timed(...)`), so no processor contains timing code.
- **Every artifact key the worker writes must be DECLARED in `JobArtifacts`**, and the nesting is part of
  the declaration. With the core reading one level and the worker publishing another, the key arrives
  `undefined` on every process, each side's tests pass against its own mock, and because the `stems` gate
  requires the profile PRESENT every separated song stalls forever. `songProfile` is a SIBLING of `stems`,
  never a member, because `stems` holds file keys.
- **A declared type is not a validated one.** Normalize an incoming frame at the boundary
  (`normalizeSongProfile`) — it is untrusted.
- **A new attempt belongs to the CORE**, because the core owns the attempt ledger: a worker-internal loop over
  engines would report one process where three were tried. Inside one attempt the worker re-runs only a failed
  step, through DBOS's bounded step retries, and never one whose fault says it is not retryable
  (`_worth_retrying` in `workflows/dbos_align.py`; docs/arch/05-worker.md §8).
- **Annotation is best-effort by construction.** A declined match, an unreachable service or a disabled
  flag all leave the normalizer's values in place and must never fail a process: a karaoke night does not
  stop because a metadata service is down.
- **The MusicBrainz gate is process-global and SERIALISED**, with bounded exponential backoff on a 503 and
  the wait off the event loop. The published limit is one request per second per source IP and the penalty
  is TOTAL rather than partial, so a per-client interval check is not enough — two clients in one process,
  or two fetch jobs racing an unlocked timestamp, produce exactly the burst that gets an IP refused. A
  blocking wait would also stall another job's progress reporting and expire its lease.
- **In lyrics grading, ABSTENTION is what makes a weak baseline safe.** Agreement is null below
  `MIN_TOKENS_TO_COMPARE`, so a baseline that transcribed to almost nothing does not VOTE. Returning `0`
  instead makes it vote confidently against every correct candidate. "I cannot tell" and "these differ" must
  never be the same answer.
- **The absolute wrong-song judgement thresholds COVERAGE and never the ranking score**, and the
  TypeScript side is the authority the Python mirror matches — same expression, same operand order, so both
  produce bit-identical doubles. A machine-translated caption track is refused OUTRIGHT: it is fluent, long
  enough to clear the compare floor, and about the right song in the wrong language, so it would not
  abstain — it would vote confidently against every correct candidate.
- **`worker/encore_worker/protocol/frames.py` mirrors the `WorkerMessage` / `WorkerCommand` frame names**, and a parity guard
  asserts the two unions match. Adding a frame means adding it on both sides.

### Worker runtime

Rules that live in the worker process itself rather than in what it is told. The plan model is
`docs/ARCHITECTURE.md` §7.1.

- **Read config ON CALL, never snapshot it at import.** Host-derived values — capabilities, worker id,
  alignment device — are filled in by the startup resolve, so a module-level snapshot freezes to empty.
- **Drains run DETACHED from a dropped connection.** A blocking step is an uninterruptible native thread, so
  awaiting one inline holds the redial loop for a whole align pass; the task set pins them so they are not
  collected mid-flight, and cancellation stays synchronous so the subprocess still dies the instant the
  socket drops.
- **Validate a frame's required fields BEFORE touching state.** A raised key error escapes the read loop into
  the reconnect handler and tears down the socket, killing EVERY in-flight job on it for one malformed
  frame — so fail just that one job, and when there is no usable job id, log and drop the frame alone.
- **An unknown frame type is logged, not dropped silently**, or protocol drift is invisible from both ends.
- **Scratch is the worker's to delete, and it survives a RETRYABLE failure.** A core retry requeues the SAME
  job id, so the scratch directory resolves to the same path next attempt and each step's own
  "output already on disk" guard can skip what the last attempt finished, instead of re-downloading and
  re-separating from step one. A permanent failure falls through to cleanup like a success. The worker cannot
  tell an exhausted retry from a retryable one, so an exhausted job's scratch is reclaimed by the startup
  sweep instead. Core-side cleanup is not an option: a `rmtree` from the core hits a permissions error in any
  deployment where the two run as different users.
- **The cleanup must delete the path the PRODUCER computed**, not a hand-rebuilt copy of its layout, or the
  two spellings drift silently.
- **Refuse rather than complete dishonestly.** No downloaded file raises non-retryably; a digitally silent
  stem fails the job; and object-mode config with no uploader wired is REJECTED at assignment, because
  completing with a local path makes the core mark a song ready and then serve it from a store nothing was
  written to.
- **Retryability has one decision point.** A structured flag wins, else a permanent-marker table, defaulting
  to retryable. An explicit-but-unknown model token is PERMANENT: retrying re-resolves the same bad token
  forever.
- **A provider gate is process-global and lock-serialised across the wait AND the in-flight request.** An
  unlocked check-then-fire race is exactly the burst that gets an IP refused; a 503 or 429 retries with
  bounded backoff while other transport errors surface immediately as "provider down" rather than a silent
  miss.
- **Engine resolution is a pure per-job fold, never shared-instance mutation**, or concurrent jobs race each
  other's cached weights. A box that proves a capability by import but resolves to a backend no engine backs
  must refuse at BOOT, not fail every job at plan selection.
- **Step order carries real dependencies:** diarization runs after word timing and before publish, so it has
  words to attribute and can stamp parts before the doc is written; presplitting runs before grading, so a
  text demoted to low confidence is never handed to the line-splitter.
