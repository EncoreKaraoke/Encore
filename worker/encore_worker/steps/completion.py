"""The terminal frame each job kind sends core: `job:complete`'s artifacts and facts, or `job:failed`.

Pure builders over a job's outcome, moved out of the composition root so `__main__` keeps the wiring. The
wire contract they write: docs/arch/05-worker.md §3, §6; docs/SERVER.md.
"""

from __future__ import annotations

import os
import time
from collections.abc import Mapping, Sequence
from typing import Any, Protocol

from encore_worker.adapters import ml
from encore_worker.artifacts import keys
from encore_worker.domain.identity import Identified
from encore_worker.domain.lyrics import lexical
from encore_worker.host.config import Config
from encore_worker.protocol import frames as f
from encore_worker.steps.align_text import Superseded, superseded_candidates
from encore_worker.steps.api import asr_model_of, pin_of, sync_mode_of
from encore_worker.steps.records import AlignOutcome, JobRef, PublishedStems, tier_of_label


class _Fetched(Protocol):
    """What a fetch completion reads off `workflows.fetch.FetchOutcome`, which this layer may not import."""

    @property
    def published(self) -> str: ...
    @property
    def identified(self) -> Identified: ...
    @property
    def why(self) -> str: ...
    @property
    def unidentified(self) -> bool: ...


class _Separated(Protocol):
    """What a stems completion reads off `workflows.stems.StemsOutcome`, which this layer may not import."""

    @property
    def published(self) -> PublishedStems | None: ...
    @property
    def why(self) -> str: ...
    @property
    def profile(self) -> Mapping[str, object] | None: ...


def serves_cohere(config: Config, checkpoint: str) -> bool:
    """Whether `checkpoint`'s ASR is Cohere: the box's own checkpoint on a box whose engine is Cohere (#5700).
    Core stamps its default `base` on every align job, so Cohere replaces what nobody chose; a job naming
    another checkpoint gets that whisper."""
    return config.asr_engine == ml.COHERE_MODEL and checkpoint == config.asr_model


def asr_reported(job: JobRef, config: Config, ran: str | None = None) -> str:
    """The `asrModel` a completion reports: the model the ASR tier named (`ran`: whisper's checkpoint where
    Cohere handed it the song, #5742), else `cohere` where Cohere serves the job, else its checkpoint."""
    if ran is not None:
        return ran
    checkpoint = asr_model_of(job, config.asr_model)
    return ml.COHERE_MODEL if serves_cohere(config, checkpoint) else checkpoint


def asr_off(config: Config, checkpoint: str) -> str | None:
    """Why ASR is off for `checkpoint`, or None. Offline, an uncached checkpoint fails every load against the
    Hub, and a failed align is retried: no transcriber completes the job with no lyrics, once (#1221). Cohere
    needs its whisper too, which detects the language it is asked in."""
    if not config.offline:
        return None
    gap = ml.asr_offline_gap(checkpoint)
    return gap or (ml.cohere_offline_gap() if serves_cohere(config, checkpoint) else None)


#: Worker labels are `provider` / `captions:authored` / `asr:vocals`-shaped; core's `LyricsTextSource` is a
#: closed set of four. Mapped explicitly rather than by splitting on ":", because an unmapped value would
#: reach core's contract as a string it does not accept and be dropped without a word.
_TEXT_SOURCES: dict[str, str] = {"captions": "captions", "asr": "asr", "manual": "manual"}


def _text_source_of(label: str) -> str:
    """Core's `LyricsTextSource` for one of this worker's labels.

    Everything that is not captions/asr/manual is a PROVIDER, and core spells that `lrclib` — the name is
    historical there (it predates lrcmux), so a provider label maps onto it rather than inventing a fifth
    value core would refuse.
    """
    head = label.split(":", 1)[0]
    return _TEXT_SOURCES.get(head, "lrclib")


def _annotation_artifacts(found: Identified) -> dict[str, Any] | None:
    """The `annotation` artifact — how core learns a song's canonical artist and title.

    Not the same as reporting it in `facts`, which records only what ran: these become a later align job's
    provider lookup keys. None when the song was not identified, core requiring both names and a
    half-annotation claiming a key that returns another song's words (docs/arch/05-worker.md §6).
    """
    if not found.confident:
        return None
    if found.source == "musicbrainz" and found.mbid:
        # `mbid` is required rather than optional: core accepts `source: "musicbrainz"` only with one, so
        # sending the source without the id is silently ignored — worse than the youtube floor below, because
        # it looks like it worked.
        return {
            "annotation": {
                "source": "musicbrainz",
                "mbid": found.mbid,
                "artist": found.artist or "",
                "title": found.track or "",
                # `high` ONLY when a duration corroborated the names; see `domain/metadata.confidence_for`.
                "confidence": found.confidence,
            }
        }
    # The YOUTUBE FLOOR: no MBID, which core requires only for a musicbrainz annotation. `medium` because this
    # is a parse of an uploader-typed title — never `high`, which core treats as a citation a later
    # medium-confidence answer may not overwrite.
    return {
        "annotation": {
            "source": "youtube",
            "artist": found.artist or "",
            "title": found.track or "",
            "confidence": "medium",
        }
    }


def _lyrics_artifacts(
    outcome: AlignOutcome,
    *,
    now_ms: int | None = None,
    withdrawn: Sequence[Superseded] = (),
    pinned: bool = False,
) -> dict[str, Any] | None:
    """The `artifacts` envelope for an align completion: every document this job wrote, and which one won.

    CANDIDATES ARE NOT OPTIONAL DECORATION: core's retention sweep builds its cleanup set from them, so an
    undeclared document is never evicted, and they are reported even when nothing was PUBLISHED. The four
    fields core ranks on, and what each replaced: docs/arch/04-alignment.md §11 (XA-13), docs/SERVER.md.
    """
    if not outcome.published and not outcome.candidates and not withdrawn:
        return None
    now = int(time.time() * 1000) if now_ms is None else now_ms
    chosen = outcome.published.ref if outcome.published else None
    candidates = [
        {
            "ref": doc.ref,
            "textSource": _text_source_of(doc.label),
            "timing": doc.timing,
            # A pinned job reports only the pin's own document (`workflows.align._publish`), so `pinned`
            # speaks for every candidate here; `withdrawn` below are earlier jobs' and keep their tier.
            "textConfidence": ("high" if pinned else doc.tier.text_confidence),
            # The WORDS' axis, only when a gate withheld them: absent is core's "vouched".
            **({} if doc.vouched else {"vouched": False}),
            "timingConfidence": doc.confidence,
            "selectable": doc.ref == chosen,
            "createdAt": now,
            **({"language": doc.language} if doc.language else {}),
        }
        for doc in outcome.candidates
    ]
    candidates += [
        {
            "ref": old.ref,
            "textSource": _text_source_of(old.label),
            "timing": old.timing,
            "textConfidence": tier_of_label(old.label).text_confidence,
            "selectable": False,
            "createdAt": now,
            **({"language": old.language} if old.language else {}),
        }
        for old in withdrawn
        if old.ref != chosen
    ]
    lyrics: dict[str, Any] = {"uri": outcome.published.ref if outcome.published else ""}
    if candidates:
        lyrics["candidates"] = candidates
    return {"lyrics": lyrics}


def aligner_of(job: JobRef, pinned: str | None) -> str | None:
    """The English bundle this job aligns on (D-15 B5), or None for the device default. A box's own
    `ENCORE_ALIGN_MODEL` (`pinned`) wins; else the job's `aligner` when calibrated, since an uncalibrated
    bundle would stand every emission gate down."""
    if pinned:
        return pinned
    asked = job.param_str("aligner")
    return asked if asked is not None and lexical.is_calibrated(asked) else None


def _align_facts(
    job: JobRef, config: Config, outcome: AlignOutcome, *, device: str | None = None, vad_threads: int = 0
) -> dict[str, Any]:
    """What an align job RAN, for core's attempt row (`ResolvedFacts`, `reportFacts`).

    `asrModel` and `syncMode` are the RESOLVED values, the ones `steps.api` resolved for the steps: core
    records the request at dispatch and lets these overwrite it, so a checkpoint this worker would not load,
    or a pin aligned under `lines`, is reported as what ran rather than as what was asked. No backend (hello
    sends it). `device` is the TRANSCRIBER's, overwriting the stamped torch one: `cpu` on a Mac's `mps`.
    """
    return {
        **({"device": ml.transcriber_device(device)} if device else {}),
        # The VAD's threads THIS job ran at: the boot measurement's pick once it has run, overwriting hello's.
        **({"vadThreads": vad_threads} if vad_threads else {}),
        "noLyrics": outcome.no_lyrics,
        "asrModel": asr_reported(job, config, outcome.asr_model),
        # The English bundle it aligned on (D-15 B5), when it was the job's or this box's own setting rather
        # than the device default; another language may route to its own bundle, which the trail notes.
        **({"aligner": bundle} if (bundle := aligner_of(job, config.align_model)) else {}),
        # What RAN: `lines` on a stemless song is aligned (`workflows.align._sync_mode_note`). A record
        # checkpointed before the field existed restores it as None (`restore_appended`): the job's param.
        "syncMode": outcome.sync_mode or sync_mode_of(job).value,
        # WHY there are none, when this box could not listen: core shows it on the song page (#1221).
        **({"lyricsNote": note} if (note := _lyrics_note(job, config, outcome)) else {}),
        # Only where a diarizer ran: how many voices it heard, and how many coloured parts were written.
        **(
            {"voices": published.voices, "voiceParts": published.parts}
            if (published := outcome.published) is not None and published.voices is not None
            else {}
        ),
    }


def _lyrics_note(job: JobRef, config: Config, outcome: AlignOutcome) -> str | None:
    if not outcome.no_lyrics:
        return None
    return "asr-offline" if _asr_off_for(job, config) else outcome.lyrics_note


def _asr_off_for(job: JobRef, config: Config) -> bool:
    return asr_off(config, asr_model_of(job, config.asr_model)) is not None


def _fetch_completion(job: JobRef, config: Config, fetched: _Fetched) -> f.Complete | f.Failed:
    """The terminal frame a fetch job sends."""
    if not fetched.published:
        # Empty ONLY when the publish was refused for ownership: as for stems and align, that is not a
        # completion, and sent as one core marked the fetch done and queued its follow-ups.
        return f.Failed(config.worker_id, job.job_id, fetched.why, retryable=True)
    artifacts = _annotation_artifacts(fetched.identified) or {}
    if keys.class_of(fetched.published) == "audio":
        # The kept file's size, which later stages check before trusting it over the watch URL.
        size = os.path.getsize(os.path.join(job.media_dir, fetched.published))
        artifacts["original"] = {"bytes": size}
    return f.Complete(
        worker_id=config.worker_id,
        job_id=job.job_id,
        media_uri=fetched.published,
        artifacts=artifacts or None,
        facts={
            "artist": fetched.identified.artist,
            "track": fetched.identified.track,
            "identifiedFrom": fetched.identified.source,
            "unidentified": fetched.unidentified,
        },
    )


def _stems_completion(
    job: JobRef, config: Config, separated: _Separated, separator: Any, *, video: str = ""
) -> f.Complete | f.Failed:
    """The terminal frame a stems job sends. `separator` is the startup one, the engine fact's fallback.
    `video` is the music video kept alongside (`steps.video`), declared like every other written key."""
    stems = separated.published
    if stems is None:
        # NOTHING was published, so this is not a completion: a `job:complete` here once made core mark
        # the song ready over a file never written. Retryable, because the refusal is about ownership,
        # not the audio; core ignores it when the job is already someone else's.
        return f.Failed(config.worker_id, job.job_id, separated.why, retryable=True)
    return f.Complete(
        worker_id=config.worker_id,
        job_id=job.job_id,
        media_uri=stems.instrumental,
        # EVERY ref, not just the instrumental: core serves, evicts and deletes per stem, so an
        # unreported ref is a file nothing will ever clean up and nothing can play.
        artifacts={
            # ALWAYS present when separation succeeded. Core's process gate reads a present profile as
            # "the analysis step ran"; an absent one leaves the song unsingable AND never reprocessed.
            "songProfile": dict(separated.profile or {}),
            "stems": {
                k: v
                for k, v in (
                    ("instrumental", stems.instrumental),
                    ("vocals", stems.vocals),
                    ("guideMix", stems.guide_mix),
                )
                if v
            },
            **({"video": {"uri": video, "bytes": _size(job, video)}} if video else {}),
        },
        # What RAN: a `stems-upgrade` builds its own separator per job, so the startup one is only the
        # fallback. An unknown model is OMITTED, so it cannot overwrite the requested one with null.
        facts={
            # `getattr`: a record checkpointed before these fields existed unpickles without them.
            "engine": getattr(stems, "engine", None) or getattr(separator, "name", None),
            **({"model": model} if (model := getattr(stems, "model", None)) else {}),
            # The per-job split, overwriting the boot profile core stamped at dispatch.
            **({"demucsJobs": j} if (j := getattr(stems, "demucs_jobs", None)) else {}),
            **({"threads": t} if (t := getattr(stems, "threads", None)) else {}),
            # What the separator ran on (#5052): absent, core kept hello's device, a GPU for a CPU run.
            **({"backend": b} if (b := getattr(stems, "backend", None)) else {}),
            **({"device": d} if (d := getattr(stems, "device", None)) else {}),
            "refused": False,
        },
    )


def _size(job: JobRef, ref: str) -> int:
    try:
        return os.path.getsize(os.path.join(job.media_dir, ref))
    except OSError:
        return 0


def _align_completion(
    job: JobRef,
    config: Config,
    outcome: AlignOutcome,
    *,
    now_ms: int | None = None,
    device: str | None = None,
    vad_threads: int = 0,
) -> f.Complete:
    """The `job:complete` an align job sends — the frame core's `setMediaLyrics` reads.

    One builder, so the cross-language contract fixture (`tests/test_core_contract.py`, parsed by core's
    `worker-align-contract.test.ts`) is written from the frame this worker actually sends, not a copy.
    """
    return f.Complete(
        worker_id=config.worker_id,
        job_id=job.job_id,
        media_uri=outcome.published.ref if outcome.published else "",
        # `uri`, NOT `ref`: `ref` is the field on a CANDIDATE, and core reads `artifacts?.lyrics?.uri`.
        artifacts=_lyrics_artifacts(
            outcome,
            now_ms=now_ms,
            withdrawn=superseded_candidates(
                job, outcome.refused, placed={doc.ref for doc in outcome.candidates}
            ),
            pinned=pin_of(job) is not None,
        ),
        facts=_align_facts(job, config, outcome, device=device, vad_threads=vad_threads),
        trail=tuple(dict(entry) for entry in outcome.trail),
    )
