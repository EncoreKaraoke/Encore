"""Korean in Revised Romanization (RR), for the published `romanization` line only (proposal 46, #1479).

Stdlib only. A Hangul syllable is arithmetic: `0xAC00 + (initial * 21 + vowel) * 28 + final`. RR spells the
PRONUNCIATION, so each word's syllables pass through the standard sound changes before they are spelled:
linking into a vowel, aspiration with ㅎ, palatalisation (같이 gachi), nasal assimilation (합니다 hamnida)
and the ㄹ rules (신라 silla, 종로 jongno). Tensing is not written in RR, so it is not modelled.

shortcut: words are taken as the sheet spaces them and no rule crosses a space, and rules that need to know
where a compound's parts meet are not modelled: ㄴ insertion (꽃잎 kkonnip, 한여름 hannyeoreum), a final
before a vowel-initial word (끝없이 kkeudeopsi), and lexical exceptions (밟다 bapda). Each needs a
dictionary; upgrade if a measured sheet shows they matter.
"""

from __future__ import annotations

import re

_CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"
_JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"
_JONG = ("", *"ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ")

_INITIAL = dict(zip(_CHO, "g kk n d tt r m b pp s ss - j jj ch k t p h".split(), strict=True))
_INITIAL["ㅇ"] = ""
_VOWEL = dict(zip(_JUNG, "a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i".split(), strict=True))
#: The one sound a final makes before a consonant or at the end of a word.
_FINAL = {
    **dict.fromkeys("ㄱㄲㅋㄳㄺ", "k"),
    **dict.fromkeys("ㄴㄵㄶ", "n"),
    **dict.fromkeys("ㄷㅅㅆㅈㅊㅌㅎ", "t"),
    **dict.fromkeys("ㄹㄼㄽㄾㅀ", "l"),
    **dict.fromkeys("ㅁㄻ", "m"),
    **dict.fromkeys("ㅂㅍㅄㄿ", "p"),
    "ㅇ": "ng",
    "": "",
}
#: A double final's two halves: the first stays, the second links into a following vowel.
_SPLIT = {
    "ㄳ": ("ㄱ", "ㅅ"),
    "ㄵ": ("ㄴ", "ㅈ"),
    "ㄶ": ("ㄴ", "ㅎ"),
    "ㄺ": ("ㄹ", "ㄱ"),
    "ㄻ": ("ㄹ", "ㅁ"),
    "ㄼ": ("ㄹ", "ㅂ"),
    "ㄽ": ("ㄹ", "ㅅ"),
    "ㄾ": ("ㄹ", "ㅌ"),
    "ㄿ": ("ㄹ", "ㅍ"),
    "ㅀ": ("ㄹ", "ㅎ"),
    "ㅄ": ("ㅂ", "ㅅ"),
}
_ASPIRATED = {"ㄱ": "ㅋ", "ㄷ": "ㅌ", "ㅂ": "ㅍ", "ㅈ": "ㅊ"}
_BY_SOUND = {"k": "ㅋ", "t": "ㅌ", "p": "ㅍ"}  # an obstruent final meeting ㅎ
_NASAL = {"k": "ㅇ", "t": "ㄴ", "p": "ㅁ"}  # an obstruent final before ㄴ, ㅁ or a ㄹ turned ㄴ

_HANGUL_WORD = re.compile(r"[가-힣]+")


def _boundary(final: str, initial: str, vowel: str) -> tuple[str, str]:
    """One syllable boundary's sound changes: (this final, next initial) -> what is said."""
    if not final:
        return final, initial
    first, second = _SPLIT.get(final, ("", final))
    if initial == "ㅇ":  # a vowel follows: the final links into it
        if final == "ㅇ":
            return final, initial
        if second == "ㅎ":  # 좋아 joa, 많이 mani, 싫어 sireo
            return ("", first) if first else ("", initial)
        if vowel == "ㅣ" and second in ("ㄷ", "ㅌ"):  # 같이 gachi, 굳이 guji
            second = "ㅈ" if second == "ㄷ" else "ㅊ"
        return first, second
    if second == "ㅎ":  # ㅎ, ㄶ, ㅀ before a consonant
        if initial in _ASPIRATED:  # 좋다 jota, 많고 manko
            return first, _ASPIRATED[initial]
        if initial == "ㅅ":
            return first, "ㅆ"
        if initial == "ㄴ":  # 놓는 nonneun, 뚫는 ttulleun
            return (first or "ㄴ"), ("ㄹ" if first == "ㄹ" else "ㄴ")
        return first, initial
    if initial == "ㅎ":  # aspiration: 축하 chuka, 밝히다 balkida
        if final in _SPLIT and second in _ASPIRATED:
            return first, _ASPIRATED[second]
        sound = _FINAL[final]
        return ("", _BY_SOUND[sound]) if sound in _BY_SOUND else (final, initial)
    sound = _FINAL[final]
    if initial in ("ㄴ", "ㅁ"):
        if sound in _NASAL:  # 합니다 hamnida, 국물 gungmul, 있는 inneun
            return _NASAL[sound], initial
        if sound == "l" and initial == "ㄴ":  # 설날 seollal
            return final, "ㄹ"
        return final, initial
    if initial == "ㄹ":
        if sound == "n":  # 신라 silla
            return "ㄹ", initial
        if sound in ("m", "ng"):  # 심리 simni, 종로 jongno
            return final, "ㄴ"
        if sound in _NASAL:  # 협력 hyeomnyeok, 백리 baengni
            return _NASAL[sound], "ㄴ"
    return final, initial


def _word(word: str) -> str:
    syllables = []
    for ch in word:
        n = ord(ch) - 0xAC00
        syllables.append([_CHO[n // 588], _JUNG[n % 588 // 28], _JONG[n % 28]])
    for here, after in zip(syllables, syllables[1:], strict=False):
        here[2], after[0] = _boundary(here[2], after[0], after[1])
    out = []
    before = ""
    for initial, vowel, final in syllables:
        out.append("l" if initial == "ㄹ" and before == "l" else _INITIAL[initial])
        out.append(_VOWEL[vowel])
        before = _FINAL[final]
        out.append(before)
    return "".join(out)


def revised_romanization(text: str) -> str:
    """`text` with each run of Hangul syllables in RR, lowercase; everything else kept as it is."""
    return _HANGUL_WORD.sub(lambda m: _word(m.group()), text)
