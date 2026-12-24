"""Is a transcript words at all? Whisper can decode a song into runs of two letters (#1288).

The rule and the corpus it was measured on: docs/arch/04-alignment.md §5.6.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence

from encore_worker.domain.lyrics import language

#: Where a run ends: a space, or a hyphen, which sung chains like `la-la-la-la` are written with.
_BREAK = re.compile(r"[\s\-‐-―]+")
#: A run of at least this many letters, with no break in it...
RUN_LETTERS = 20
#: ...drawn from this few distinct letters, is babble or an unspaced chant (`啦啦啦…`, `Nooooo…`).
RUN_DISTINCT = 4
#: The share at which a transcript is withheld. Real songs stay under it; one dominated by chants is withheld
#: on purpose, and the host can still paste.
BABBLE_SHARE = 0.5


def babble_share(texts: Iterable[str]) -> float:
    """The share of the letters in `texts` that sit in long runs of very few distinct letters."""
    letters = babbled = 0
    for text in texts:
        for token in _BREAK.split(text):
            run = [ch.casefold() for ch in token if ch.isalpha()]
            letters += len(run)
            if len(run) >= RUN_LETTERS and len(set(run)) <= RUN_DISTINCT:
                babbled += len(run)
    return babbled / letters if letters else 0.0


#: Below this share of the sheets' letters, a script is not one the song is written in (a quoted word, a
#: credit line).
FOREIGN_SHARE = 0.05
#: A transcript this much one script, against sheets mostly in another, must share at least
#: `QUOTED_WORDS` of its words with them: a chorus the sheets quote, not a mistranscript in that script.
ONE_SCRIPT_SHARE = 0.9
QUOTED_WORDS = 0.5
#: Scripts whose songs' sheets are often written romanised (romaji, pinyin, romaja, Thai karaoke, Hinglish),
#: so an all-Latin sheet does not say such a transcript is foreign.
ROMANISED = frozenset({language.HAN, language.KANA, language.HANGUL, "Thai", "Devanagari"})


def foreign_script(heard: Iterable[str], sheets: Iterable[str], languages: Iterable[str] = ()) -> str | None:
    """Why a transcript is not this song's words — it is in a script none of its sheets uses — or None.

    Whisper names a language for every recording and transcribes into it whether or not it is the one sung:
    on #6113's set a Thai song came back as English words and a Hindi one was heard as Urdu. The sheets say
    what the song is written in even when they could not be timed; with no sheet there is nothing to compare.
    Where the sheets quote the transcript's script (an English chorus), its words must be theirs (#6148). A
    Latin sheet passes a transcript in a script songs are romanised from only when one of `languages` (the
    sheets' and the job's) is written in that script: an English song heard as Chinese stays withheld.
    """
    said, written_lines = list(heard), list(sheets)
    heard_script, heard_share = language.dominant_of(language.script_histogram(said))
    counts = language.script_histogram(written_lines)
    total = sum(counts.values())
    if not heard_script or not total:
        return None
    written, written_share = language.dominant_of(counts)
    named = set(language.SCRIPT_LANGUAGES.get(heard_script, ()))
    if written == language.LATIN and heard_script in ROMANISED and named & set(languages):
        # shortcut: compares no words, so another language in that script passes too
        return None
    share = counts[heard_script] / total
    if share < FOREIGN_SHARE:
        return (
            f"it is in {heard_script} script, and the song's lyrics are {written} "
            f"({share:.0%} {heard_script})"
        )
    if written == heard_script or heard_share < ONE_SCRIPT_SHARE or written_share < 0.5:
        return None
    quoted = set(_words(written_lines, heard_script))
    words = _words(said, heard_script)
    found = sum(1 for word in words if word in quoted) / len(words) if words else 1.0
    if found >= QUOTED_WORDS:
        return None
    return (
        f"it is all {heard_script} script, the song's lyrics are mostly {written}, and {found:.0%} of its "
        f"words are in them"
    )


def _words(texts: Sequence[str], script: str) -> list[str]:
    """The casefolded words of `texts` written in `script`."""
    return [
        word.casefold()
        for text in texts
        for word in re.findall(r"\w+", text)
        if language.dominant_of(language.script_histogram([word]))[0] == script
    ]


def babble(texts: Iterable[str]) -> str | None:
    """Why `texts` is not lyrics, or None when it may be."""
    share = babble_share(texts)
    if share < BABBLE_SHARE:
        return None
    return (
        f"{share:.0%} of its letters are runs of {RUN_LETTERS}+ letters drawn from {RUN_DISTINCT} or fewer, "
        "so it is babble or a chant rather than lyrics"
    )
