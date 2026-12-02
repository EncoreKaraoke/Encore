"""Display-only romanisation: a second script BESIDE the original line, never instead of it.

Routed by the TEXT's language where there is one to route by — a kanji has to be read as Japanese rather
than as Chinese — and by its SCRIPT where `language.SCRIPT_LANGUAGES` can name no language for it, since
`detect` answers `en` for those. Every backend is an OPTIONAL package, so a box without one publishes
exactly the document it published before — the same degradation lingua's absence gets. A romanisation is
never an alignment target and never replaces the original text: invariant XA-19,
docs/arch/04-alignment.md §11.2.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from functools import cache
from typing import Any, Protocol

from encore_worker.domain.lyrics import korean, language

#: ISO-639-1 -> uroman's own ISO-639-3 code, which selects that language's rules. Every non-Latin language
#: `language.SCRIPT_LANGUAGES` can name except zh and ja, each of which has a better backend below; a test
#: pins the two tables equal, so a new script's language cannot be added there and silently go unromanised.
UROMAN_CODES: Mapping[str, str] = {
    "ko": "kor",
    "ru": "rus",
    "uk": "ukr",
    "el": "ell",
    "ar": "ara",
    "fa": "fas",
    "ur": "urd",
    "he": "heb",
    "hi": "hin",
    "te": "tel",
    "ml": "mal",
    "ka": "kat",
}

#: Which package romanises each language. LICENCES ARE THE CHOICE HERE, not accuracy: ja is cutlet (MIT)
#: and never pykakasi, which is GPL-3.0 and could not ship in this tree. The licence of each, and why
#: uroman is the fallback rather than a per-script library: docs/arch/04-alignment.md §11.2.
BACKENDS: Mapping[str, str] = {
    "zh": "pypinyin",
    "ja": "cutlet",
    **{code: "uroman" for code in UROMAN_CODES},
    "ko": "rr",  # Revised Romanization, stdlib (`korean.py`); the alignment target keeps uroman (XA-20)
}

_WHITESPACE = re.compile(r"\s+")

#: Sources whose per-item failure was already printed: a backend that breaks on every line, token or
#: character says so once per process, not once per item.
_WARNED: set[str] = set()


def warn_once(source: str, exc: Exception) -> None:
    """Print `source`'s first per-item failure; stay quiet for the rest of the process."""
    if source not in _WARNED:
        _WARNED.add(source)
        print(f"[worker] {source} failed, falling back ({type(exc).__name__}: {exc})", flush=True)


class Romanizer(Protocol):
    """A line of text -> the same line in Latin letters. A Protocol, so the real backends stay optional
    packages and a test can hand in a lambda."""

    def __call__(self, text: str) -> str: ...


def needs_romanization(text: str) -> bool:
    """Does `text` hold a letter a Latin reader cannot read?

    A Latin-only line must get NO second script: on a mixed-script sheet it would print a copy of itself
    under every English line.
    """
    return any(
        script is not None and script != language.LATIN for script in (language.script_of(ch) for ch in text)
    )


def romanization_of(text: str, romanizer: Romanizer | None) -> str | None:
    """`text`'s romanisation for display, or None when there is nothing worth showing: no backend, no
    non-Latin letter, or an answer that only repeats the line.

    NEVER RAISES. A second script is an extra on top of a published document, so a backend that chokes on
    one line costs that line its romanisation and nothing else.
    """
    if romanizer is None or not needs_romanization(text):
        return None
    try:
        said = _WHITESPACE.sub(" ", romanizer(text)).strip()
    except Exception as exc:
        warn_once("romanizer", exc)
        return None  # a display extra may not fail a publish
    return said if said and said != text.strip() else None


@cache
def build_romanizer(language_code: str, script: str = "") -> Romanizer | None:
    """The display backend for `language_code`, built ONCE per process (uroman loads for ~2 s), or None.

    `script` is the text's dominant non-Latin script, read by uroman's universal tables where no language
    can be named for it (docs/arch/04-alignment.md §11.2).
    """
    match BACKENDS.get(language_code):
        case "pypinyin":
            return _pypinyin()
        case "cutlet":
            return _with_counted_readings(_cutlet())
        case "rr":
            return korean.revised_romanization
        case "uroman":
            return _uroman(UROMAN_CODES[language_code])
        case _:
            return _uroman(None) if script and script != language.LATIN else None


@cache
def build_transliterator(language_code: str) -> Romanizer | None:
    """`build_romanizer`'s TARGET-side twin, for the sequence MMS_FA reads (XA-20): untouched by any
    display-only reading. The published `romanization` field never comes from here (XA-19)."""
    if BACKENDS.get(language_code) == "pypinyin":
        return _pypinyin(toned=False)
    if BACKENDS.get(language_code) == "cutlet":  # plain cutlet: the kanji-numeral reading is display-only
        return _cutlet()
    if BACKENDS.get(language_code) == "rr":  # the target and every recorded bench row read uroman's Korean
        return _uroman(UROMAN_CODES[language_code])
    return build_romanizer(language_code)


def _pypinyin(*, toned: bool = True) -> Romanizer | None:
    """Mandarin pinyin: `山水风` -> `shān shuǐ fēng`, or `shan shui feng` untoned. MIT, pure Python."""
    try:
        from pypinyin import Style, lazy_pinyin  # noqa: PLC0415
    except ImportError:
        return None
    style = Style.TONE if toned else Style.NORMAL

    def romanize(text: str) -> str:
        return " ".join(lazy_pinyin(text, style=style))

    return romanize


def _cutlet() -> Romanizer | None:
    """Japanese, as Hepburn romaji: `雲が流れる` -> `Kumo ga nagareru`. MIT, over fugashi + unidic-lite."""
    katsu = _katsu()
    if katsu is None:
        return None

    def romanize(text: str) -> str:
        return str(katsu.romaji(text))

    return romanize


@cache
def _katsu() -> Any:
    """One cutlet per process (it loads a MeCab dictionary), shared by the reading and its word slices."""
    try:
        import cutlet  # noqa: PLC0415
    except ImportError:
        return None
    try:
        return cutlet.Cutlet()
    except Exception as exc:
        print(f"[worker] no Japanese romanisation: cutlet failed ({type(exc).__name__}: {exc})", flush=True)
        return None  # cutlet without a MeCab dictionary installed


#: One piece of a reading: the `[start, end)` characters of the line it reads, the piece, and whether a space
#: follows it in the reading.
Unit = tuple[int, int, str, bool]


def reading_units(text: str, language_code: str) -> list[Unit] | None:
    """`text`'s reading as pieces tied to the characters they read, or None where the backend gives no such
    map (proposal 49; `readings.slices` lines them up with the words):

    * zh: one toned pinyin syllable per hanzi, from pypinyin's own items for the whole line, so a heteronym
      reads as it does in the line (着 -> zhe), and a run of anything else is one piece;
    * ja: one piece per MeCab token, from cutlet's own tokens, which carry its spacing;
    * ko: one Revised Romanization word per eojeol.
    NEVER RAISES, for `romanization_of`'s reason."""
    try:
        match BACKENDS.get(language_code):
            case "pypinyin":
                return _pinyin_units(text)
            case "cutlet":
                return _cutlet_units(text)
            case "rr":
                eojeols = [(m.start(), m.end()) for m in re.finditer(r"\S+", text)]
                return [(a, b, korean.revised_romanization(text[a:b]), True) for a, b in eojeols]
            case _:
                return None
    except Exception:
        return None


def _pinyin_units(text: str) -> list[Unit] | None:
    from pypinyin import Style, lazy_pinyin  # noqa: PLC0415

    items = lazy_pinyin(text, style=Style.TONE)
    units: list[Unit] = []
    at = 0
    while at < len(text):
        end = at + 1
        start, stop = at, end
        if language.script_of(text[at]) != language.HAN:
            while end < len(text) and language.script_of(text[end]) != language.HAN:
                end += 1
            # The run's own characters, without the spaces around it: `我爱你 baby 不要走` reads " baby " as
            # one item, and its letters belong to `baby` alone (#1628).
            run = text[at:end]
            start = at + len(run) - len(run.lstrip())
            stop = max(start, end - (len(run) - len(run.rstrip())))
        units.append((start, stop, "", True))
        at = end
    if len(units) != len(items):
        return None
    return [(a, b, item, True) for (a, b, _p, _s), item in zip(units, items, strict=True)]


def _cutlet_units(text: str) -> list[Unit] | None:
    katsu = _katsu()
    if katsu is None:
        return None
    nodes = list(katsu.tagger(text))
    tokens = katsu.romaji_tokens(nodes)
    if len(tokens) != len(nodes):
        return None
    units: list[Unit] = []
    at = 0
    for node, token in zip(nodes, tokens, strict=True):
        start = text.find(node.surface, at)
        if start < 0:
            return None
        at = start + len(node.surface)
        units.append((start, at, str(token.surface), bool(token.space)))
    return units


#: A counted 1-10's reading, for these counters only: counter readings are irregular (`4月` is shigatsu,
#: `6つ` muttsu), no spelling cutlet reads gets all of them, and a wrong one is worse than a digit.
COUNTED_READINGS: Mapping[str, list[str]] = {
    "つ": "hitotsu futatsu mittsu yottsu itsutsu muttsu nanatsu yattsu kokonotsu too".split(),
    "人": "hitori futari sannin yonin gonin rokunin shichinin hachinin kyuunin juunin".split(),
    "月": (
        "ichigatsu nigatsu sangatsu shigatsu gogatsu rokugatsu shichigatsu hachigatsu kugatsu juugatsu"
    ).split(),
}
_COUNTED = re.compile(r"(?<![0-9０-９])(10|１０|[1-9１-９])(?![0-9０-９])([つ人月])(目)?")
#: A day of the month's reading (#1592): 2-10 and the three irregular days past them; every other day stays as
#: before. `1日` is "tsuitachi" only as a date, right after a month (`1月1日`); alone it may be "ichinichi"
#: (one day, `1日だけ`), which the table cannot tell apart, so it reads as before.
DAY_READINGS: Mapping[int, str] = {
    1: "tsuitachi",
    2: "futsuka",
    3: "mikka",
    4: "yokka",
    5: "itsuka",
    6: "muika",
    7: "nanoka",
    8: "youka",
    9: "kokonoka",
    10: "tooka",
    14: "juuyokka",
    20: "hatsuka",
    24: "nijuuyokka",
}
_DAY = re.compile(r"(?<![0-9０-９])([0-9０-９]{1,2})(?![0-9０-９])日(目)?")
_ASCII_DIGITS = str.maketrans("０１２３４５６７８９", "0123456789")
_HOLD = "ZQX"  # + A..Z: a placeholder cutlet carries through as written; a lyric holding it reads as before


def _with_counted_readings(romanizer: Romanizer | None) -> Romanizer | None:
    """`romanizer`, reading each `COUNTED_READINGS` form from the table and the rest of the line as before."""
    if romanizer is None:
        return None
    inner = romanizer

    def romanize(text: str) -> str:
        # The whole line goes to cutlet ONCE, each table form held by a spaced ASCII placeholder cutlet
        # passes through, so proper nouns keep their capital and neighbours stay apart (#1559).
        readings: list[str] = []

        def held_as(reading: str) -> str:
            readings.append(reading)
            return f" {_HOLD}{chr(ord('A') + len(readings) - 1)} "

        def hold(m: re.Match[str]) -> str:
            reading = COUNTED_READINGS[m[2]][int(m[1].translate(_ASCII_DIGITS)) - 1]
            return held_as(reading + ("me" if m[3] else ""))

        def hold_day(m: re.Match[str]) -> str:
            n = int(m[1].translate(_ASCII_DIGITS))
            # The day pass runs first, on the raw line, so a month before it is still the character 月.
            if n not in DAY_READINGS or (n == 1 and text[m.start() - 1 : m.start()] != "月"):
                return m[0]
            return held_as(DAY_READINGS[n] + ("me" if m[2] else ""))

        held = _COUNTED.sub(hold, _DAY.sub(hold_day, text, count=26), count=26)
        if not readings or len(readings) > 26 or _HOLD in text:
            return inner(text)
        said = inner(held)
        for i, reading in enumerate(readings):
            marker = f"{_HOLD}{chr(ord('A') + i)}"
            if marker not in said:
                return inner(text)  # cutlet changed a marker: the plain reading, never a half-filled one
            said = said.replace(marker, f" {reading} ", 1)  # cutlet can glue a particle on: 2人とも
        said = re.sub(r" +([,.!?])", r"\1", re.sub(r"\s+", " ", said).strip())
        return said[:1].upper() + said[1:]

    return romanize


def _uroman(code: str | None) -> Romanizer | None:
    """Every other non-Latin script, through uroman (Apache-2.0); `code` None reads the universal tables."""
    try:
        import uroman  # noqa: PLC0415
    except ImportError:
        return None
    try:
        engine = uroman.Uroman()
    except Exception:
        return None  # its data tables are a package resource; a broken install is not a failed publish

    def romanize(text: str) -> str:
        return str(engine.romanize_string(text) if code is None else engine.romanize_string(text, lcode=code))

    return romanize
