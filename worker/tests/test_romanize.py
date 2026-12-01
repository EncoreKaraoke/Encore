"""Display-only romanisation (non-Latin stage 0): a second script BESIDE the line, never instead of it.

Two halves. The RULE — which languages have a backend, when a line gets a romanisation at all, and that
nothing raises — runs with a lambda, so it holds on a box that never installed the `romanize` extra. The
REAL backends then prove the rule is wired to something: those tests SKIP where the package is absent, the
honest reading on a box without it, because asserting around them would leave the wiring untested.
Invariant XA-19; docs/arch/04-alignment.md §11.2.
"""

from __future__ import annotations

from importlib.util import find_spec

import pytest

from encore_worker.domain.lyrics import language, romanize

#: One SYNTHETIC line per backend, in the script that backend is for — never a sheet's words
#: (docs/benchmarks/forced-alignment/LOG.md, "Why no fixture holds a lyric").
LINES = {
    "zh": "山水风云雨雪",
    "ja": "山の上に雲が流れる",
    "ko": "바다 하늘 구름들",
    "ru": "Привет мир",
    "ar": "مرحبا بالعالم",
}


def shouting(text: str) -> str:
    """A romaniser with no package behind it: the rule under test is never the backend's accuracy."""
    return text.upper()


# ── which language has a backend ──────────────────────────────────────────────────────────────────────


def test_every_non_latin_language_the_router_can_name_has_a_backend() -> None:
    """`language.SCRIPT_LANGUAGES` is what routes a script to a bundle, so it is also the population that
    reaches the TV in a script a Latin reader cannot read. A new entry there with no backend here would
    publish an unreadable line silently; this is the test that fails instead."""
    routed = sorted({code for codes in language.SCRIPT_LANGUAGES.values() for code in codes})
    assert sorted(romanize.BACKENDS) == routed
    assert romanize.BACKENDS["zh"] == "pypinyin" and romanize.BACKENDS["ja"] == "cutlet"
    assert romanize.BACKENDS["ko"] == "rr", "Revised Romanization for display; the target keeps uroman"
    assert all(romanize.BACKENDS[code] == "uroman" for code in romanize.UROMAN_CODES if code != "ko")
    assert "pykakasi" not in set(romanize.BACKENDS.values()), "GPL-3.0; the licences are in pyproject.toml"


def test_a_latin_language_gets_no_romaniser_at_all() -> None:
    for code in sorted(language.LATIN_LANGUAGES):
        assert romanize.build_romanizer(code) is None, code
    assert romanize.build_romanizer("en", language.LATIN) is None, "a Latin script routes nothing either"


def test_an_unknown_language_code_is_not_an_error() -> None:
    assert romanize.build_romanizer("qqq") is None


# ── when a line gets one ──────────────────────────────────────────────────────────────────────────────


def test_a_latin_only_line_is_never_romanised() -> None:
    """A mixed-script sheet's English lines would otherwise each print a shouted copy of themselves."""
    assert not romanize.needs_romanization("oh my friend")
    assert romanize.romanization_of("oh my friend", shouting) is None


def test_a_line_with_one_non_latin_letter_is_romanised() -> None:
    assert romanize.needs_romanization("山水风云 a latin chorus")
    assert romanize.romanization_of("山水风云 a latin chorus", shouting) == "山水风云 A LATIN CHORUS"


def test_punctuation_and_digits_are_not_a_script() -> None:
    """`♪`, `[Chorus]`-style brackets and numbers belong to no writing system, so a decorative row gets
    no second script — the same reading `language.script_histogram` takes."""
    for text in ("♪♪♪", "1 2 3 4", "[ ... ]", ""):
        assert not romanize.needs_romanization(text), text
        assert romanize.romanization_of(text, shouting) is None, text


def test_no_backend_means_no_field() -> None:
    assert romanize.romanization_of(LINES["zh"], None) is None


def test_an_answer_that_only_repeats_the_line_is_dropped() -> None:
    """A backend that cannot read a script tends to hand the text straight back; printing it under itself
    is noise, and the TV's `romanization` field is meant to be absent in that case."""
    assert romanize.romanization_of(LINES["zh"], lambda text: text) is None
    assert romanize.romanization_of(LINES["zh"], lambda text: " " * len(text)) is None


def test_whitespace_is_collapsed() -> None:
    """pypinyin returns a Latin run as one element, so the naive join doubles the space beside it."""

    def padded(text: str) -> str:
        return "  cheng   shi\n" if text else ""

    assert romanize.romanization_of("城市", padded) == "cheng shi"


def test_a_backend_that_raises_costs_that_line_its_romanisation_and_nothing_else() -> None:
    def explode(text: str) -> str:
        raise RuntimeError(f"no dictionary for {text!r}")

    assert romanize.romanization_of(LINES["zh"], explode) is None


def test_a_script_no_language_can_be_named_for_is_routed_by_the_SCRIPT(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """`language.detect` answers `en` for Thai, Bengali, Armenian and ten other
    scripts `SCRIPT_LANGUAGES` cannot name — a FALLBACK, not a script decision — and `en` has no backend, so
    those lines reached the TV unreadable though uroman's universal tables read them. The router is the
    text's own script where its language has no backend (docs/arch/04-alignment.md §11.2).
    """
    asked: list[str | None] = []

    def built(code: str | None) -> romanize.Romanizer:
        asked.append(code)
        return lambda text: f"u:{text}"

    monkeypatch.setattr(romanize, "_uroman", built)
    romanize.build_romanizer.cache_clear()
    try:
        assert romanize.build_romanizer("en", "Thai") is not None
        assert asked == [None], "uroman's UNIVERSAL tables: no language code to pass, and none invented"
        assert romanize.build_romanizer("en") is None, "no script, no routing: the pre-W8 answer"
    finally:
        romanize.build_romanizer.cache_clear()


def test_a_script_routed_romanisation_reads_the_line_the_language_router_could_not() -> None:
    """The same path through the REAL backend, which is what makes the routing worth having: a Thai line has
    no `SCRIPT_LANGUAGES` entry, so before this it got no second script at all."""
    if find_spec("uroman") is None:
        pytest.skip("uroman is not installed: the `romanize` extra is optional by design")
    thai = "กขคงจ"
    assert language.detect([thai]).language == language.ENGLISH, "the fallback the router had to work around"
    said = romanize.romanization_of(thai, romanize.build_romanizer("en", language.nonlatin_script([thai])))
    assert said is not None and said.isascii() and said.strip(), said


def test_the_factory_builds_each_language_once() -> None:
    """uroman spends ~2 s loading its tables, so a per-line build would cost more than the alignment."""
    assert romanize.build_romanizer("fr") is romanize.build_romanizer("fr")
    assert romanize.build_romanizer("zh") is romanize.build_romanizer("zh")


# ── the real backends ─────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("code", "package", "expected"),
    [
        ("zh", "pypinyin", "shān shuǐ fēng yún yǔ xuě"),
        ("ja", "cutlet", "Yama no ue ni kumo ga nagareru"),
        ("ko", "encore_worker", "bada haneul gureumdeul"),
    ],
)
def test_the_shipped_backend_reads_its_own_script(code: str, package: str, expected: str) -> None:
    if find_spec(package) is None:
        pytest.skip(f"{package} is not installed: the `romanize` extra is optional by design")
    assert romanize.romanization_of(LINES[code], romanize.build_romanizer(code)) == expected


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("2つの星が光る", "Futatsu no hoshi ga hikaru"),
        ("2人で歩いた道", "Futari de aruita michi"),
        ("1人きりの夜", "Hitori kiri no yoru"),
        ("２人の夢", "Futari no yume"),  # full-width digits too
    ],
)
def test_japanese_counted_digits_are_read_as_words(line: str, expected: str) -> None:
    if find_spec("cutlet") is None:
        pytest.skip("cutlet is not installed: the `romanize` extra is optional by design")
    assert romanize.romanization_of(line, romanize.build_romanizer("ja")) == expected


#: The spoken reading of each table counter at 1-10, written here independently of the module's table.
SPOKEN = {
    "つ": "hitotsu futatsu mittsu yottsu itsutsu muttsu nanatsu yattsu kokonotsu too",
    "人": "hitori futari sannin yonin gonin rokunin shichinin hachinin kyuunin juunin",
    "月": "ichigatsu nigatsu sangatsu shigatsu gogatsu rokugatsu shichigatsu hachigatsu kugatsu juugatsu",
}


@pytest.mark.parametrize(("counter", "n"), [(c, n) for c in SPOKEN for n in range(1, 11)])
def test_every_table_counter_reads_right_from_one_to_ten(counter: str, n: int) -> None:
    if find_spec("cutlet") is None:
        pytest.skip("cutlet is not installed: the `romanize` extra is optional by design")
    said = romanize.romanization_of(f"{n}{counter}の夢", romanize.build_romanizer("ja"))
    assert said == SPOKEN[counter].split()[n - 1].capitalize() + " no yume"


@pytest.mark.parametrize(
    ("line", "as_on_main"),
    [
        # Irregular counters outside the table, numbers past 10: the plain digit main read, never a guess.
        ("3本の花", "3pon no hana"),
        ("12月の雪", "12 gatsu no yuki"),
        ("2の夢", "2 no yume"),
    ],
)
def test_a_digit_outside_the_table_reads_as_it_did_on_main(line: str, as_on_main: str) -> None:
    if find_spec("cutlet") is None:
        pytest.skip("cutlet is not installed: the `romanize` extra is optional by design")
    assert romanize.romanization_of(line, romanize.build_romanizer("ja")) == as_on_main


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("1月東京は雪", "Ichigatsu Tokyo wa yuki"),  # a proper noun keeps its capital
        ("3人目の夢", "Sanninme no yume"),  # a suffix stays on its word
        ("2つが絡まる 2人が滅びる", "Futatsu ga karamaru futari ga horobiru"),  # two forms, one line
        ("ZQXA 2つ", "ZQXA 2tsu"),  # a lyric already holding the placeholder reads as main did
        # Neighbours stay apart: another counted digit, a plain digit, a particle cutlet would glue on.
        ("3月9日", "Sangatsu kokonoka"),
        ("10月10日", "Juugatsu tooka"),
        ("1つ2つ3つ", "Hitotsu futatsu mittsu"),
        ("1人1人", "Hitori hitori"),
        ("2人とも", "Futari tomo"),
        ("2つ、3つ", "Futatsu, mittsu"),
    ],
)
def test_a_line_with_a_table_form_is_read_whole(line: str, expected: str) -> None:
    if find_spec("cutlet") is None:
        pytest.skip("cutlet is not installed: the `romanize` extra is optional by design")
    assert romanize.romanization_of(line, romanize.build_romanizer("ja")) == expected


#: Each day the table reads, as a speaker says it, written here independently of the module's table (#1592).
SPOKEN_DAYS = {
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


@pytest.mark.parametrize("n", sorted(SPOKEN_DAYS))
def test_a_day_count_reads_as_its_day(n: int) -> None:
    if find_spec("cutlet") is None:
        pytest.skip("cutlet is not installed: the `romanize` extra is optional by design")
    said = romanize.romanization_of(f"{n}日の朝", romanize.build_romanizer("ja"))
    assert said == SPOKEN_DAYS[n].capitalize() + " no asa"


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("3月9日", "Sangatsu kokonoka"),  # the song title the issue names
        ("１０月２０日", "Juugatsu hatsuka"),  # full-width digits
        ("1月1日の朝", "Ichigatsu tsuitachi no asa"),  # the 1st as a date, after a month
        ("3日目の夜", "Mikkame no yoru"),  # a suffix stays on its word
    ],
)
def test_a_date_reads_whole(line: str, expected: str) -> None:
    if find_spec("cutlet") is None:
        pytest.skip("cutlet is not installed: the `romanize` extra is optional by design")
    assert romanize.romanization_of(line, romanize.build_romanizer("ja")) == expected


@pytest.mark.parametrize("line", ["1日だけ", "11日の朝", "31日の夜", "100日"])
def test_a_day_the_table_cannot_read_safely_is_left_to_cutlet(line: str) -> None:
    """`1日` alone may be "one day" (ichinichi) or "the 1st" (tsuitachi), and 11-31 bar three are regular
    readings the table does not carry: each reads exactly as the plain romanizer reads it."""
    if find_spec("cutlet") is None:
        pytest.skip("cutlet is not installed: the `romanize` extra is optional by design")
    import cutlet  # noqa: PLC0415

    plain = romanize.romanization_of(line, lambda text: str(cutlet.Cutlet().romaji(text)))
    assert romanize.romanization_of(line, romanize.build_romanizer("ja")) == plain


def test_a_marker_the_romanizer_loses_falls_back_to_the_plain_reading() -> None:
    plain = romanize._with_counted_readings(lambda text: text.replace("ZQXA", "lost"))
    assert plain is not None and plain("2つの夢") == "2つの夢"


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("苦いレモンの匂い", "Nigai remon no nioi"),  # a loanword as sung, not its English spelling
        ("紡ぐアイデア", "Tsumugu aidea"),
        ("ギター持ってる", "Gitaa motteru"),
        ("Up and downなテンション", "Up and down na tenshon"),  # Latin text stays as written
        ("何かを見つめる", "Nani ka wo mitsumeru"),  # 何 before a particle is sung "nani"
        ("何もかも", "Nani mo ka mo"),
        ("何のために", "Nan no tame ni"),  # and stays "nan" before の
        ("2人で何をしよう", "Futari de nani wo shiyou"),  # with a counted form on the same line
    ],
)
def test_the_japanese_display_reads_a_line_as_it_is_sung(line: str, expected: str) -> None:
    if find_spec("cutlet") is None:
        pytest.skip("cutlet is not installed: the `romanize` extra is optional by design")
    assert romanize.romanization_of(line, romanize.build_romanizer("ja")) == expected


def test_uroman_covers_the_scripts_no_dedicated_backend_does() -> None:
    """Cyrillic and Arabic reach the TV through the same routing CJK does, and uroman is why they are
    readable at all — no measurement claims the transliteration is the one a speaker would write."""
    if find_spec("uroman") is None:
        pytest.skip("uroman is not installed: the `romanize` extra is optional by design")
    assert romanize.romanization_of(LINES["ru"], romanize.build_romanizer("ru")) == "Privet mir"
    said = romanize.romanization_of(LINES["ar"], romanize.build_romanizer("ar"))
    assert said is not None and said.isascii() and "mrhba" in said


def test_a_shipped_backend_leaves_a_latin_line_alone() -> None:
    """The gate is `needs_romanization`, but the backends agree with it, which is what makes a mixed sheet
    safe if a later change moves that gate."""
    if find_spec("pypinyin") is None:
        pytest.skip("pypinyin is not installed: the `romanize` extra is optional by design")
    assert romanize.romanization_of("oh my friend", romanize.build_romanizer("zh")) is None
