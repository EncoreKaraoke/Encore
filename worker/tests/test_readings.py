"""Each word's slice of its line's reading (proposal 49): exact per hanzi, per eojeol and at every MeCab token
edge, and absent whenever it could fill out of step. The real backends where installed (`romanize` extra),
and the pure slicing on hand-built pieces everywhere."""

from __future__ import annotations

import pytest

from encore_worker.domain.lyrics import readings, romanize
from encore_worker.steps.align_lines import _with_readings


def cut(reading: str, spans: list[list[int]]) -> list[str]:
    return [reading[a:b] for a, b in spans]


def test_pieces_owned_whole_slice_exactly_and_shared_ones_by_characters() -> None:
    # 夜明け is one piece over three characters, timed one character at a time.
    units: list[romanize.Unit] = [(0, 3, "Yoake", True), (3, 4, "no", True), (4, 5, "sora", True)]
    reading = "Yoake no sora"
    spans = readings.slices("夜明けの空", ["夜", "明", "け", "の", "空"], reading, units)
    assert spans is not None
    assert cut(reading, spans) == ["Yo", "a", "ke", "no", "sora"]
    assert [a for a, _b in spans] == sorted(a for a, _b in spans), "in order"


def test_a_reading_the_pieces_do_not_rebuild_or_a_word_not_in_the_line_gets_none() -> None:
    units: list[romanize.Unit] = [(0, 1, "yuè", True), (1, 2, "liàng", True)]
    assert readings.slices("月亮", ["月", "亮"], "yuè liàng", units) == [[0, 3], [4, 9]]
    assert readings.slices("月亮", ["月", "亮"], "yue liang", units) is None, "the published reading differs"
    assert readings.slices("月亮", ["月", "光"], "yuè liàng", units) is None, "a word the line lacks"
    assert readings.slices("月亮", [], "yuè liàng", units) is None


def test_a_word_no_piece_reads_gets_an_empty_slice_where_it_sits() -> None:
    units: list[romanize.Unit] = [(0, 1, "nǐ", True), (1, 2, "，", True), (2, 3, "hǎo", True)]
    spans = readings.slices("你，好", ["你", "，", "好"], "nǐ ， hǎo", units)
    assert spans is not None and cut("nǐ ， hǎo", spans) == ["nǐ", "，", "hǎo"]


pypinyin = pytest.importorskip("pypinyin")


def test_chinese_reads_one_syllable_per_hanzi_with_the_lines_own_heteronyms() -> None:
    text = "月亮照着我们的窗"
    reading = romanize.romanization_of(text, romanize.build_romanizer("zh"))
    assert reading == "yuè liàng zhào zhe wǒ men de chuāng"
    units = romanize.reading_units(text, "zh")
    assert units is not None
    spans = readings.slices(text, list(text), reading, units)
    assert spans is not None
    assert cut(reading, spans) == reading.split()


@pytest.mark.parametrize(
    ("text", "words", "said"),
    [
        (
            "我爱你 baby 不要走",
            ["我", "爱", "你", "baby", "不", "要", "走"],
            ["wǒ", "ài", "nǐ", "baby", "bú", "yào", "zǒu"],  # 不 before a fourth tone: bú, as pypinyin reads
        ),
        ("oh yeah 我想你", ["oh", "yeah", "我", "想", "你"], ["oh", "yeah", "wǒ", "xiǎng", "nǐ"]),
        ("你好 oh", ["你", "好", "oh"], ["nǐ", "hǎo", "oh"]),
    ],
)
def test_a_latin_word_in_a_chinese_line_gets_its_own_letters_not_the_spaces_round_it(
    text: str, words: list[str], said: list[str]
) -> None:
    reading = romanize.romanization_of(text, romanize.build_romanizer("zh"))
    units = romanize.reading_units(text, "zh")
    assert reading is not None and units is not None
    spans = readings.slices(text, words, reading, units)
    assert spans is not None and cut(reading, spans) == said


def test_korean_reads_one_word_per_eojeol() -> None:
    text = "끝까지 같이 가볼까"
    reading = romanize.romanization_of(text, romanize.build_romanizer("ko"))
    assert reading is not None
    units = romanize.reading_units(text, "ko")
    assert units is not None
    spans = readings.slices(text, text.split(), reading, units)
    assert spans is not None and cut(reading, spans) == reading.split()


def test_japanese_is_exact_at_every_token_edge() -> None:
    pytest.importorskip("cutlet")
    text = "夜明けの空に君の名前を呼んだ"
    reading = romanize.romanization_of(text, romanize.build_romanizer("ja"))
    units = romanize.reading_units(text, "ja")
    if reading is None or units is None:
        pytest.skip("cutlet without its MeCab dictionary")
    spans = readings.slices(text, list(text), reading, units)
    assert spans is not None
    assert "".join(cut(reading, spans)).replace(" ", "") == reading.replace(" ", "")
    # 夜明け (one token, three characters): its slices rebuild "Yoake" exactly.
    assert "".join(cut(reading, spans[:3])) == "Yoake"


def test_a_word_document_gains_readings_and_a_line_document_does_not() -> None:
    def word(c: str, t: float) -> dict[str, object]:
        return {"word": c, "start": t, "end": t + 0.2}

    doc: dict[str, object] = {
        "lines": [
            {"text": "月亮", "words": [word("月", 0), word("亮", 0.2)]},
            {"text": "照着"},
        ]
    }
    _with_readings(doc, romanize.build_romanizer("zh"), "zh")
    lines = doc["lines"]
    assert isinstance(lines, list)
    assert lines[0]["readings"] == [[0, 3], [4, 9]]
    assert "readings" not in lines[1] and lines[1]["romanization"] == "zhào zhe"
