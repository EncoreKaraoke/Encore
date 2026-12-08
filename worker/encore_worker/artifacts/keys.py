"""Store KEYS — a byte-for-byte mirror of core's `core/src/lib/server/media/paths.ts`.

Pure string templates: no I/O, no env, no config. `local.py` turns a key into a path and is the only thing
that knows where a class root lives. Why this is a mirror and not a derivation, why extensions are parameters
rather than constants, and what each key shape here is deciding: docs/arch/05-worker.md §4.
"""

from __future__ import annotations

import os
import re


class UnsafeSegment(ValueError):
    """An id from the wire that is not one plain path segment. Sending it again will not fix it."""

    retryable = False


def segment(value: str, what: str = "media id") -> str:
    """`value` when it is one plain path segment, so a key or scratch path built from it stays in place:
    never empty, `.` or `..`, and no separator, NUL, absolute path or drive (#3849)."""
    if (
        value in ("", ".", "..")
        or any(c in value for c in "/\\\0")
        or os.path.isabs(value)
        or os.path.splitdrive(value)[0]
    ):
        raise UnsafeSegment(f"{what} {value!r} is not a single path segment")
    return value


#: Newest-served first; mirrors core's `KNOWN_AUDIO_EXTS`. A consumer must ENUMERATE these — the reason, and
#: why `wav` is in the list, are in docs/arch/05-worker.md §4.
KNOWN_AUDIO_EXTS: tuple[str, ...] = ("webm", "opus", "m4a", "mp4", "mp3", "wav")


def audio_key(media_id: str, ext: str = "wav") -> str:
    """Raw original audio. The one unrecoverable asset — never regenerable from anything else."""
    return f"audio/{segment(media_id)}.{ext.lstrip('.')}"


#: Core's default publish format, lossless for a SYNC reason (docs/arch/05-worker.md §4). Core announces the
#: live value at handshake; this is only the fallback for a worker that was told nothing.
INSTRUMENTAL_EXT = "flac"
VOCALS_EXT = "flac"
GUIDE_MIX_EXT = "flac"

#: Newest first; mirrors core's `KNOWN_VOCALS_EXTS`. A row's on-disk ext is whichever format was live when it
#: was processed, so enumerating is the only safe check (docs/arch/05-worker.md §4).
KNOWN_STEM_EXTS: tuple[str, ...] = ("flac", "m4a", "wav")


_TAG = re.compile(r"[0-9a-z]{1,40}")


def output_tag(raw: str | None) -> str | None:
    """A re-separation's name segment (core's `stemOutputTag`), or None for anything that is not one: the
    stems it replaces are cached a day by name, so its own must differ (docs/arch/05-worker.md §4)."""
    return raw if raw is not None and _TAG.fullmatch(raw) else None


class BadOutputTag(RuntimeError):
    """A malformed `outputTag`. Not retryable: core sends the same one again."""

    retryable = False


def checked_output_tag(raw: object) -> str | None:
    """A job's `outputTag` param, or None when it sends none. A malformed one raises rather than falling back
    to the untagged names, which are the live files that screens cache a day (docs/arch/05-worker.md §4)."""
    if raw is None:
        return None
    tag = output_tag(raw) if isinstance(raw, str) else None
    if tag is None:
        raise BadOutputTag(f"refusing outputTag {raw!r}: not a [0-9a-z] name segment")
    return tag


def _stem_base(media_id: str, tag: str | None) -> str:
    media_id = segment(media_id)
    return f"derived/stems/{media_id}-{tag}" if output_tag(tag) else f"derived/stems/{media_id}"


def instrumental_key(media_id: str, ext: str = INSTRUMENTAL_EXT, tag: str | None = None) -> str:
    """What actually PLAYS. The one stem whose fidelity is user-facing."""
    return f"{_stem_base(media_id, tag)}-instrumental.{ext.lstrip('.')}"


def vocals_key(media_id: str, ext: str = VOCALS_EXT, tag: str | None = None) -> str:
    """Reference vocals — used for alignment and for the guide mix, not normally played."""
    return f"{_stem_base(media_id, tag)}-vocals.{ext.lstrip('.')}"


def guide_mix_key(media_id: str, ext: str = GUIDE_MIX_EXT, tag: str | None = None) -> str:
    """Both stems in ONE 4-channel file (0/1 instrumental, 2/3 vocals); docs/arch/05-worker.md §4."""
    return f"{_stem_base(media_id, tag)}-guidemix.{ext.lstrip('.')}"


def sibling_vocals_ref(instrumental_ref: str) -> str:
    """The vocals ref beside an instrumental one. Returns the input unchanged when it carries no marker."""
    return instrumental_ref.replace("-instrumental.", "-vocals.")


def lyrics_key(media_id: str) -> str:
    """The CANONICAL timed-lyrics document — what `artifacts.lyrics.uri` points at."""
    return f"derived/lyrics/{segment(media_id)}.json"


def lyrics_candidate_key(media_id: str, label: str, timing: str) -> str:
    """One CANDIDATE document, per text source and timing mode; docs/arch/05-worker.md §4."""
    return f"derived/lyrics/{segment(media_id)}-{label.replace(':', '-')}-{timing}.json"


def lyrics_store_ref(media_id: str, name: str, tag: str | None = None) -> str:
    """Where a lyrics attempt `name` (`<id>-<label>-<timing>.json`) is published. A remake's carries its tag
    after the id, as re-separated stems do (docs/arch/05-worker.md §4)."""
    prefix = f"{segment(media_id)}-"
    if output_tag(tag) and name.startswith(prefix):
        name = f"{prefix}{tag}-{name[len(prefix) :]}"
    return f"derived/lyrics/{name}"


def manual_lyrics_key(media_id: str) -> str:
    """Where a paste sent with no `pinnedRef` is published. Core always sends one (`editLyricsRef`, a new
    name per fix), so this is only the fallback (docs/arch/05-worker.md §4)."""
    return lyrics_candidate_key(media_id, "manual", "word")


#: STRUCTURAL as a directory segment, yt-dlp naming both tracks identically (docs/arch/05-worker.md §4).
CAPTION_KINDS: tuple[str, ...] = ("captions", "auto-captions")

#: Not stored on the media row — evidence, not a candidate — so retention enumerates the whole matrix.
KNOWN_CAPTION_EXTS: tuple[str, ...] = ("vtt", "srt")


def raw_caption_key(media_id: str, kind: str, ext: str = "vtt") -> str:
    """The caption track exactly as fetched, retained for diagnosing the parser."""
    return f"derived/captions/{kind}/{segment(media_id)}.captions.{ext.lstrip('.')}"


def video_key(media_id: str) -> str:
    """The muted music video behind the lyrics (proposal 31): derived, so retention evicts it."""
    return f"derived/video/{segment(media_id)}.mp4"


def video_luma_key(media_id: str) -> str:
    """The video's measured brightness, which the TV's dim is set from."""
    return f"derived/video/{segment(media_id)}.json"


def visual_key(media_id: str) -> str:
    """Song colours (proposal 31): the energy envelope, onsets and palette the TV's backdrop reads."""
    return f"derived/visual/{segment(media_id)}.json"


def meta_key(media_id: str) -> str:
    """The sidecar record. AUTHORITATIVE — the library rebuilds from these, not from the database."""
    return f"meta/{segment(media_id)}.json"


#: The storage classes, split by REPLACEABILITY and named by a key's first segment: `audio/` is what to back
#: up, `derived/` is recomputable, `meta/` is the authoritative library, `work/` is transient job scratch.
CLASSES: tuple[str, ...] = ("audio", "derived", "meta", "work")


def class_of(ref: str) -> str:
    """The storage class a key names, or `root` for one that names none. Mirrors core's `classOf`."""
    head = ref.lstrip("/").split("/", 1)[0]
    return head if head in CLASSES else "root"
