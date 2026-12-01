"""Korean Revised Romanization (`korean.revised_romanization`, proposal 46, #1479).

The set below is common words and short phrases of the kind lyrics are made of, never a sheet's lines
(docs/benchmarks/forced-alignment/LOG.md, "Why no fixture holds a lyric"). Each expected spelling is RR of
the PRONUNCIATION, the way the National Institute of Korean Language's own examples spell it.
"""

from __future__ import annotations

from importlib.util import find_spec

import pytest

from encore_worker.domain.lyrics import korean, romanize

#: (Hangul, RR). Grouped by the rule each one leans on; the plain ones guard the tables themselves.
RR_SET: tuple[tuple[str, str], ...] = (
    # plain syllables and the tables
    ("사랑", "sarang"),
    ("하늘", "haneul"),
    ("바람", "baram"),
    ("노래", "norae"),
    ("우리", "uri"),
    ("너무", "neomu"),
    ("마음", "maeum"),
    ("여기", "yeogi"),
    ("의사", "uisa"),
    ("흰 눈", "huin nun"),
    ("뭐", "mwo"),
    ("내 사랑", "nae sarang"),
    ("안녕", "annyeong"),
    ("기억", "gieok"),
    ("눈물", "nunmul"),
    ("숨", "sum"),
    # tense consonants: kk, tt, pp, ss, jj
    ("꿈", "kkum"),
    ("꽃", "kkot"),
    ("오빠", "oppa"),
    ("또", "tto"),
    ("짜증", "jjajeung"),
    ("함께", "hamkke"),
    ("오빤 강남스타일", "oppan gangnamseutail"),
    # finals at the end of a word or before a consonant
    ("빛", "bit"),
    ("별빛", "byeolbit"),
    ("닭", "dak"),
    ("값", "gap"),
    ("학교", "hakgyo"),
    ("밤하늘", "bamhaneul"),
    # linking into a vowel
    ("웃어", "useo"),
    ("있어", "isseo"),
    ("밖에", "bakke"),
    ("한국어", "hangugeo"),
    ("물을", "mureul"),
    ("춤을 춰", "chumeul chwo"),
    ("빛이 나", "bichi na"),
    ("읽어", "ilgeo"),
    ("앉아", "anja"),
    ("맑은", "malgeun"),
    ("젊은", "jeolmeun"),
    ("없어", "eopseo"),
    ("강아지", "gangaji"),
    # palatalisation
    ("같이", "gachi"),
    ("굳이", "guji"),
    ("해돋이", "haedoji"),
    ("끝이", "kkeuchi"),
    ("꽃이", "kkochi"),
    # ㅎ: dropped before a vowel, aspirating next to ㄱ ㄷ ㅂ ㅈ
    ("좋아", "joa"),
    ("많이", "mani"),
    ("싫어", "sireo"),
    ("괜찮아", "gwaenchana"),
    ("좋다", "jota"),
    ("좋고", "joko"),
    ("어떻게", "eotteoke"),
    ("축하해", "chukahae"),
    ("행복해", "haengbokae"),
    ("생각해", "saenggakae"),
    ("못해", "motae"),
    ("영원히", "yeongwonhi"),
    ("놓는", "nonneun"),
    # nasal assimilation
    ("합니다", "hamnida"),
    ("감사합니다", "gamsahamnida"),
    ("국물", "gungmul"),
    ("있는", "inneun"),
    ("없는", "eomneun"),
    ("첫눈", "cheonnun"),
    ("빛나", "binna"),
    ("백마", "baengma"),
    # the ㄹ rules
    ("신라", "silla"),
    ("설날", "seollal"),
    ("별로", "byeollo"),
    ("심리", "simni"),
    ("종로", "jongno"),
    ("협력", "hyeomnyeok"),
    ("왕십리", "wangsimni"),
)


@pytest.mark.parametrize(("hangul", "expected"), RR_SET)
def test_revised_romanization(hangul: str, expected: str) -> None:
    assert korean.revised_romanization(hangul) == expected


def test_what_is_not_hangul_is_left_as_it_is() -> None:
    assert korean.revised_romanization("Oh 사랑해, baby!") == "Oh saranghae, baby!"
    assert korean.revised_romanization("") == ""


def test_the_published_korean_line_is_rr() -> None:
    assert romanize.BACKENDS["ko"] == "rr"
    rr = romanize.build_romanizer("ko")
    assert rr is not None and romanize.romanization_of("오빤 강남스타일", rr) == "oppan gangnamseutail"


#: `build_transliterator`'s output on main before RR, recorded by running main and this branch on the same
#: lines in the worker image. XA-20: the MMS_FA target and every recorded bench row read exactly these.
MAIN_TARGETS: tuple[tuple[str, str, str], ...] = (
    ("ko", "오빤 강남스타일", "obban gangnamseutail"),
    ("ko", "같이 빛나는 밤", "gati bicnaneun bam"),
    ("ko", "꿈을 꾸는 오빠", "ggumeul gguneun obba"),
    ("ko", "합니다 신라 종로", "habnida sinra jongro"),
    ("ko", "좋아 많이 싫어", "joha manhi silheo"),
    ("ja", "山の上に雲が流れる", "Yama no ue ni kumo ga nagareru"),
    ("ja", "君の名前を呼ぶ", "Kimi no namae wo yobu"),
    # The display reads these digits as words (proposal 46); the target must not.
    ("ja", "2つの星が光る", "2tsu no hoshi ga hikaru"),
    ("ja", "2人で歩いた道", "2nin de aruita michi"),
    # The display reads loanwords as sung and 何か as nanika (#1479); the target keeps cutlet's default.
    ("ja", "苦いレモンの匂い", "Nigai lemon no nioi"),
    ("ja", "何かを見つめる", "Nan ka wo mitsumeru"),
    ("zh", "你好不好", "ni hao bu hao"),
    ("zh", "月亮代表我的心", "yue liang dai biao wo de xin"),
)


@pytest.mark.parametrize(("code", "line", "target"), MAIN_TARGETS)
def test_the_alignment_target_is_unchanged_from_main(code: str, line: str, target: str) -> None:
    """RR is display-only: Korean alignment keeps uroman, Japanese plain cutlet, Chinese untoned pinyin."""
    package = {"ko": "uroman", "ja": "cutlet", "zh": "pypinyin"}[code]
    if find_spec(package) is None:
        pytest.skip(f"{package} is not installed: the `romanize` extra is optional by design")
    transliterate = romanize.build_transliterator(code)
    assert transliterate is not None and transliterate(line) == target
