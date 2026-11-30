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


def test_the_published_korean_line_is_rr_and_the_alignment_target_stays_uroman() -> None:
    """XA-19/XA-20: only the display line changes; the MMS_FA target and recorded bench rows keep uroman."""
    assert romanize.BACKENDS["ko"] == "rr"
    rr = romanize.build_romanizer("ko")
    assert rr is not None and romanize.romanization_of("오빤 강남스타일", rr) == "oppan gangnamseutail"
    if find_spec("uroman") is None:
        pytest.skip("uroman is not installed: the `romanize` extra is optional by design")
    target = romanize.build_transliterator("ko")
    assert target is not None and target("오빠") == "obba", "uroman's letter-by-letter Korean, not RR"
