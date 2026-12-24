"""Script-aware units, and WHICH measured route times each non-Latin language.

A Chinese line carries no spaces, so `text.split()` makes the whole line one word with one syllable. Here a
word is one hanzi, one fugashi token or one spaced Korean token, and a syllable is one hanzi, one mora or one
Hangul block. Two arms that only ever touch a non-Latin text live here too: the Traditional->Simplified fold
the simplified-only zh-cn vocabulary needs, and the romanised target sequence MMS_FA reads (XA-20). `ROUTED`
says which of them ship for which language — a measurement per language, never one default (XA-21). PURE;
every backend is an optional package.
docs/arch/04-alignment.md §9.1, §9.2; LOG.md, "W10: the per-language stage-2 table".
"""

from __future__ import annotations

import statistics
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from functools import cache

from encore_worker.domain.lyrics import language, romanize
from encore_worker.host import log

#: Scripts written WITHOUT spaces, so every letter of one may open a unit. Korean is not here: Hangul is
#: dense typographically and spaced grammatically (docs/arch/04-alignment.md §11.2).
DENSE_SCRIPTS: dict[str, frozenset[str]] = {
    "zh": frozenset({language.HAN}),
    "ja": frozenset({language.HAN, language.KANA}),
    "ko": frozenset(),
}

#: Per language, the scripts a SYLLABLE is one character of — a mora, a hanzi or a Hangul block.
SYLLABLE_SCRIPTS: dict[str, frozenset[str]] = {
    "zh": frozenset({language.HAN}),
    "ja": frozenset({language.HAN, language.KANA}),
    "ko": frozenset({language.HANGUL}),
}

#: Characters that never START a unit, so they attach to the one before them: the small kana of a digraph
#: (`きょ` is one mora), the prolonged sound mark and the voicing marks, which have no onset of their own.
_TAILS = frozenset("ゃゅょぁぃぅぇぉゎゕゖャュョァィゥェォヮヵヶーゝゞヽヾ゛゜゙゚")

#: Languages whose romanisation is only sound for a WHOLE word: a Japanese kanji is read by the token it
#: sits in, so romanising one grapheme of it answers a different reading.
_READ_PER_WORD = frozenset({"ja"})

#: `Rules.chars` index for a target that belongs to the whole word and to no one grapheme of it, which is
#: what a `_READ_PER_WORD` language's word answers when its fragments do not read as it does. The word is
#: still timed; it publishes no syllables (XA-20, docs/arch/04-alignment.md §9.1).
WHOLE_WORD = -1


@dataclass(frozen=True, slots=True)
class Rules:
    """How one language's text becomes words, syllable fragments and vocabulary lookups.

    One object so every reader of a trellis — the decode, the lift, the margin — groups the same text the
    same way. `chars` answers `(index within the word, character to look up)`, which is how a romanised
    target still names the grapheme it came from (XA-20).
    """

    name: str
    words: Callable[[str], Sequence[str]]
    syllables: Callable[[str, str], list[str]]
    chars: Callable[[str], Sequence[tuple[int, str]]] | None = None
    #: A character the vocabulary lacks -> one it may have, tried before the NFKD fold.
    fold: Callable[[str], str] | None = None


def opens_unit(ch: str, previous: str | None, *, dense: frozenset[str]) -> bool:
    """Does `ch` start a new unit, `previous` being the script of the last character before it that has one?

    A character of a `dense` script always does. A letter of any other script does only where the script
    CHANGES, so a Latin run inside a Chinese line stays one word. Punctuation and digits never do, and do not
    count as a change: `don't` and `e-mail` stay whole, and an opening quote joins the letters after it.
    """
    if ch in _TAILS:
        return False
    here = language.script_of(ch)
    if here is None or previous is None:
        return False
    if here in dense:
        return True
    return here != previous


def grouped(token: str, dense: frozenset[str]) -> list[str]:
    """`token` split into units by `opens_unit`; the pieces concatenate to exactly `token`."""
    out: list[str] = []
    last: str | None = None
    for ch in token:
        if out and not opens_unit(ch, last, dense=dense):
            out[-1] += ch
        else:
            out.append(ch)
        last = language.script_of(ch) or last
    return out


def words(text: str, language_code: str) -> list[str]:
    """`text`'s words under `language_code`'s script rule, whitespace always separating.

    Japanese goes through fugashi where it is installed, a morphological token being a word in a way a
    character is not; without it a Japanese word is its mora, which publishes the same text either way.
    """
    dense = DENSE_SCRIPTS.get(language_code)
    if dense is None:
        return text.split()
    tokenize = _fugashi() if language_code == "ja" else None
    out: list[str] = []
    for token in text.split():
        out.extend(tokenize(token) if tokenize is not None else grouped(token, dense))
    return out


def syllables(word: str, language_code: str) -> list[str]:
    """`word`'s syllable fragments: one per hanzi, mora or Hangul block, else the Latin syllabifier's.

    Contiguous fragments concatenating to exactly `word`, which is `syllabify.syllables`' contract and what
    `generate` regroups character spans by.
    """
    dense = SYLLABLE_SCRIPTS.get(language_code)
    if dense is None or not any(language.script_of(ch) in dense for ch in word):
        return _latin_syllables()(word, language_code)
    return grouped(word, dense)


def plain() -> Rules:
    """The whitespace rule every recorded row was measured on: `text.split()` and the Latin syllabifier."""
    return Rules(name="plain", words=str.split, syllables=_latin_syllables())


def rules(language_code: str, *, script_units: bool, simplify: bool, transliterate: bool) -> Rules:
    """The unit rules for `language_code` under the three unit arms; `plain` where none of them applies.

    `transliterate` IMPLIES `script_units`: a romanised target is built per syllable fragment, and the
    fragments of a whole unsplit line would hand one span back for the line.
    """
    script_units = script_units or transliterate
    if language_code not in DENSE_SCRIPTS:
        script_units = False
    fold = simplified if simplify and language_code == "zh" else None
    chars = _transliterated(language_code) if transliterate else None
    if not script_units and fold is None and chars is None:
        return plain()
    named = ",".join(
        name
        for name, on in (("units", script_units), ("t2s", fold is not None), ("roman", chars is not None))
        if on
    )
    return Rules(
        name=named,
        words=(lambda text: words(text, language_code)) if script_units else str.split,
        syllables=syllables if script_units else _latin_syllables(),
        chars=chars,
        fold=fold,
    )


#: THE ARM NAMES, spelled once so the step layer, the composition root and the bench cannot differ.
SCRIPT_UNITS, SIMPLIFY, TRANSLITERATE = "nonlatin-units", "zh-simplify", "mms-roman"

#: The control that puts every non-Latin language back on the whitespace rule and whisperx's own table — the
#: configuration every row recorded before the per-language table shipped was measured on.
UNROUTED = "nonlatin-unrouted"

#: `Stage2.bundle` for "keep whisperx's own per-language table".
OWN_BUNDLE = ""

#: MMS_FA's name, restated because `domain/` may not import `adapters/` (a test pins the copies equal).
#: CC-BY-NC weights, fetched at runtime and never redistributed (docs/arch/04-alignment.md §14.2).
MMS_BUNDLE = "MMS_FA"


#: `Stage2.metric`: syllable onsets within 300 ms on syllable-timed AMLL truth, or, for a language with only
#: line-timed truth (no syllable truth yet), line onsets within 500 ms on synced sheets.
SYLLABLE_PCO300 = "syllable-pco300"
LINE_W500 = "line-w500"


@dataclass(frozen=True, slots=True)
class Stage2:
    """ONE non-Latin language's measured route: the arms that time it, and the bundle those arms need."""

    language: str
    arms: frozenset[str]
    bundle: str
    #: The percentage this route read on its truth, the number it was chosen on, and which one (`metric`).
    measured_pct: float
    metric: str = SYLLABLE_PCO300
    #: Words are timed only on a text carrying its own line times: untimed, this route wrecked songs that are
    #: an honest "no lyrics" without it (docs/arch/04-alignment.md §9.2).
    synced_only: bool = False
    #: ...and, where False, not on a transcript either (whisper's Thai repeats lines it never heard).
    transcripts: bool = True


#: EVERY ROUTED NON-LATIN LANGUAGE: a language absent from it is NOT routed and keeps the whitespace rule
#: (XA-21). Alternatives, and why MMS stays REJECTED for ja: docs/arch/04-alignment.md §9.2.
ROUTED: dict[str, Stage2] = {
    "zh": Stage2(language="zh", arms=frozenset({TRANSLITERATE}), bundle=MMS_BUNDLE, measured_pct=97.03),
    "ja": Stage2(language="ja", arms=frozenset({SCRIPT_UNITS}), bundle=OWN_BUNDLE, measured_pct=81.95),
    "ko": Stage2(
        language="ko",
        arms=frozenset({TRANSLITERATE}),
        bundle=MMS_BUNDLE,
        measured_pct=92.52,
        synced_only=True,
    ),
    "th": Stage2(
        language="th",
        arms=frozenset({TRANSLITERATE}),
        bundle=MMS_BUNDLE,
        measured_pct=66.17,
        metric=LINE_W500,
        synced_only=True,
        transcripts=False,
    ),
}


def route(language_code: str, experiments: Collection[str]) -> Stage2 | None:
    """`language_code`'s measured stage-2 route, or None where this build has none — a decline and never a
    default (XA-21). `UNROUTED` stands every row down."""
    if UNROUTED in experiments:
        return None
    return ROUTED.get(language_code)


def synced_only(language_code: str, experiments: Collection[str], *, transcript: bool = False) -> bool:
    """Whether `language_code`'s route refuses to time an UNTIMED text's words (`Stage2.synced_only`), a
    `transcript` of this audio included only where the row says so (`Stage2.transcripts`)."""
    routed = route(language_code, experiments)
    if routed is None or not routed.synced_only:
        return False
    return not (transcript and routed.transcripts)


def untimed_decline(
    language_code: str, experiments: Collection[str], *, timed: bool, transcript: bool
) -> str | None:
    """Why this route declines a text with no line times of its own (`synced_only`), or None."""
    if timed or not synced_only(language_code, experiments, transcript=transcript):
        return None
    return (
        f"{language_code!r} words are timed only against a synced sheet's own line times: untimed, "
        "this route wrecked songs (docs/arch/04-alignment.md §9.2)"
    )


#: A synced-only route's words may not move more than `OFF_SHEET_SHARE` of a sheet's lines more than
#: `OFF_SHEET_SEC` from the sheet's own times: that is a wrecked song by the #6113 bar (thangfun, 21 of 34).
OFF_SHEET_SEC, OFF_SHEET_SHARE = 2.0, 0.10


def off_sheet(
    language_code: str,
    experiments: Collection[str],
    segments: Sequence[Mapping[str, object]],
    placed: Sequence[float | None],
) -> str | None:
    """Why a synced-only route's timed lines left their sheet's own times, or None; paired by index."""
    if not synced_only(language_code, experiments):
        return None
    claimed = [float(c) if isinstance(c := s.get("start"), int | float) else None for s in segments]
    moved = [p - c for c, p in zip(claimed, placed, strict=False) if c is not None and p is not None]
    # Against the sheet's own clock: one offset for the whole sheet is a correction (geojitmal's −2.2 s).
    shift = statistics.median(moved) if moved else 0.0
    far = sum(1 for d in moved if abs(d - shift) > OFF_SHEET_SEC)
    if not moved or far <= OFF_SHEET_SHARE * len(moved):
        return None
    return f"{far} of {len(moved)} lines moved more than {OFF_SHEET_SEC:.0f} s off the sheet's clock: refused"


def arms_for(language_code: str, experiments: Collection[str]) -> frozenset[str]:
    """Every stage-2 arm in force for `language_code`: its routed row's, plus any an operator NAMED — so a
    named arm reaches a language no row names, the route being the measured default and not a ceiling."""
    routed = route(language_code, experiments)
    asked = {name for name in (SCRIPT_UNITS, SIMPLIFY, TRANSLITERATE) if name in experiments}
    return frozenset(asked | (set() if routed is None else set(routed.arms)))


def rules_for(language_code: str, experiments: Collection[str]) -> Rules:
    """`rules` under every arm `arms_for` puts in force for `language_code`."""
    arms = arms_for(language_code, experiments)
    return rules(
        language_code,
        script_units=SCRIPT_UNITS in arms,
        simplify=SIMPLIFY in arms,
        transliterate=TRANSLITERATE in arms,
    )


def stage2_bundle(language_code: str, experiments: Collection[str]) -> str:
    """The bundle `language_code`'s arms need, or `OWN_BUNDLE` for whisperx's own per-language table.

    `OWN_BUNDLE` TOO WHERE THIS BOX CANNOT HONOUR THE ARM (`unhonoured`), so the bundle and the target
    sequence can never disagree: MMS_FA's 26 Latin letters would otherwise be aimed at raw Han.
    """
    if TRANSLITERATE not in arms_for(language_code, experiments):
        return OWN_BUNDLE
    if not language_code or language_code in language.LATIN_LANGUAGES:
        return OWN_BUNDLE
    if unhonoured(language_code, experiments):
        return OWN_BUNDLE
    return MMS_BUNDLE


def unhonoured(language_code: str, experiments: Collection[str]) -> frozenset[str]:
    """The arm names in force for `language_code` this box cannot apply, its backend not being installed —
    which is why `stage2_bundle` reads this function (docs/arch/04-alignment.md §9.1)."""
    arms = arms_for(language_code, experiments)
    out = set()
    nonlatin = bool(language_code) and language_code not in language.LATIN_LANGUAGES
    if TRANSLITERATE in arms and nonlatin and _transliterated(language_code) is None:
        out.add(TRANSLITERATE)
    if SIMPLIFY in arms and language_code == "zh" and _opencc() is None:
        out.add(SIMPLIFY)
    return frozenset(out)


def _latin_syllables() -> Callable[[str, str], list[str]]:
    """`syllabify.syllables`, imported lazily so this module is free to import before its Moby table."""
    from encore_worker.domain.lyrics.syllabify import syllables as latin  # noqa: PLC0415

    return latin


@cache
def _fugashi() -> Callable[[str], list[str]] | None:
    """Japanese morphological tokens, or None without fugashi (MIT, `nonlatin` extra).

    Built once: a MeCab dictionary load is ~0.2 s against microseconds a line afterwards. Surface forms
    only, so the tokens still concatenate to the input.
    """
    try:
        import fugashi  # noqa: PLC0415
    except ImportError:
        return None
    try:
        tagger = fugashi.Tagger()
    except Exception as exc:
        log.dropped("no Japanese word split: fugashi failed", exc)
        return None  # fugashi without a dictionary installed

    def tokenize(token: str) -> list[str]:
        try:
            out = [str(word.surface) for word in tagger(token)]
        except Exception as exc:
            log.dropped_once("fugashi", exc)
            return [token]
        return out if "".join(out) == token else [token]

    return tokenize


@cache
def _opencc() -> Callable[[str], str] | None:
    """OpenCC's Traditional->Simplified conversion, or None without the package (Apache-2.0)."""
    try:
        from opencc import OpenCC  # noqa: PLC0415
    except ImportError:
        return None
    try:
        converter = OpenCC("t2s")
    except Exception as exc:
        log.dropped("no Traditional->Simplified: OpenCC failed", exc)
        return None  # its conversion tables are package data; a broken install is not a failed decode

    def convert(text: str) -> str:
        return str(converter.convert(text))

    return convert


def simplified(ch: str) -> str:
    """`ch` in Simplified Chinese, or `ch` unchanged where nothing converts it.

    Reached only for a character the vocabulary does NOT hold, so a Simplified sheet never pays for it and
    a one-to-many conversion cannot overrule a character the model already knows.
    """
    convert = _opencc()
    if convert is None:
        return ch
    try:
        return convert(ch) or ch
    except Exception as exc:
        log.dropped_once("OpenCC", exc)
        return ch


def _transliterated(language_code: str) -> Callable[[str], Sequence[tuple[int, str]]] | None:
    """`word` -> the LATIN characters to align it as, each tagged with the index in `word` it came from.

    Per syllable fragment, so every target belongs to one grapheme run and a span maps straight back
    (XA-20) — except for a `_READ_PER_WORD` language whose fragments do not rebuild the word's own reading,
    where the word's reading is the target sequence and `WHOLE_WORD` says no fragment owns it. None without
    a backend, which leaves the original characters as the targets.
    """
    say = romanize.build_transliterator(language_code)
    if say is None:
        return None

    def read(text: str) -> str:
        # `or text`: an ALREADY-LATIN fragment gets no romanisation, and dropping it would decode a Chinese
        # sheet's English chorus as nothing at all.
        said = romanize.romanization_of(text, say) or text
        return "".join(ch for ch in said.lower() if ch.isalpha() or ch == "'")

    def chars(word: str) -> Sequence[tuple[int, str]]:
        fragments = syllables(word, language_code)
        per_fragment = [read(fragment) for fragment in fragments]
        if language_code in _READ_PER_WORD and (whole := read(word)) != "".join(per_fragment):
            return [(WHOLE_WORD, ch) for ch in whole]
        out: list[tuple[int, str]] = []
        at = 0
        for fragment, said in zip(fragments, per_fragment, strict=True):
            out.extend((at, ch) for ch in said)
            at += len(fragment)
        return out

    return chars
