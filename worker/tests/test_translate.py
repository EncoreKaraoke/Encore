"""The opus-mt adapter (proposal 49): what it publishes, that it never raises, and that a song's later
attempts are free. Hermetic: CTranslate2, SentencePiece and the model fetch are faked; the real model's
English is measured in docs/proposals/49.md, not here."""

from __future__ import annotations

import sys
import threading
import time
import types
from collections.abc import Iterator, Sequence
from pathlib import Path

import pytest

from encore_worker.adapters import translate


@pytest.fixture(autouse=True)
def fresh() -> Iterator[None]:
    translate._resident.cache_clear()
    yield
    translate._resident.cache_clear()


def test_a_language_with_no_model_gets_no_translator() -> None:
    assert translate.build_translator("en", cache_dir="") is None
    assert translate.build_translator("vi", cache_dir="") is None
    assert set(translate.MODELS) == {"zh", "ja", "ko"}


def test_a_failed_fetch_or_load_answers_none_and_is_not_retried_per_document(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    def broken(repo: str, _revision: str, *, cache_dir: str) -> object:
        calls.append(repo)
        raise OSError("no network")

    monkeypatch.setattr(translate, "_load", broken)
    assert translate.build_translator("zh", cache_dir="") is None
    assert translate.build_translator("zh", cache_dir="") is None
    assert calls == ["Helsinki-NLP/opus-mt-zh-en"], "a failure is cached for the language run"


def test_an_english_song_between_two_chinese_ones_keeps_the_model(monkeypatch: pytest.MonkeyPatch) -> None:
    """#4674: `en` has no model, yet its None took the cache's one slot, so zh, en, zh loaded zh twice."""
    loads: list[str] = []

    def load(repo: str, _rev: str, *, cache_dir: str) -> object:
        loads.append(repo)
        return object()

    monkeypatch.setattr(translate, "_load", load)
    for code in ("zh", "en", "zh"):
        translate.build_translator(code, cache_dir="")
    assert loads == ["Helsinki-NLP/opus-mt-zh-en"]


def test_two_jobs_starting_together_load_the_model_once(monkeypatch: pytest.MonkeyPatch) -> None:
    """#4674: `lru_cache` holds no lock while the function runs, so two first calls each loaded ~0.8 GB."""
    loads: list[str] = []
    started = threading.Barrier(2)

    def slow(repo: str, _rev: str, *, cache_dir: str) -> object:
        loads.append(repo)
        time.sleep(0.2)  # a load takes seconds; the second caller arrives during it
        return object()

    monkeypatch.setattr(translate, "_load", slow)

    def first_job() -> None:
        started.wait(timeout=5)
        translate.build_translator("ja", cache_dir="")

    jobs = [threading.Thread(target=first_job) for _ in range(2)]
    for job in jobs:
        job.start()
    for job in jobs:
        job.join(timeout=10)
    assert not any(job.is_alive() for job in jobs)
    assert loads == ["Helsinki-NLP/opus-mt-ja-en"]


@pytest.mark.parametrize(
    ("said", "shown"),
    [
        ("  The moon is   my heart. ", "The moon is my heart."),
        ("", None),
        ("月亮代表我的心", None),  # the line again
        ("The 月亮", None),  # still not Latin
    ],
)
def test_only_latin_english_worth_showing_is_kept(said: str, shown: str | None) -> None:
    assert translate.cleaned("月亮代表我的心", said) == shown


def test_the_model_is_asked_once_per_line_across_a_songs_attempts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    batches: list[list[list[str]]] = []

    class Result:
        def __init__(self, tokens: list[str]) -> None:
            self.hypotheses = [["▁EN", *tokens[:-1]]]

    class Engine:
        def __init__(self, directory: str, **_kw: object) -> None:
            assert directory == str(tmp_path)

        def translate_batch(self, pieces: list[list[str]], **kw: object) -> list[Result]:
            assert kw["no_repeat_ngram_size"] == 3, "the guard that stops a long line looping"
            batches.append(pieces)
            return [Result(p) for p in pieces]

    class Pieces:
        def __init__(self, model_file: str) -> None:
            self.model_file = model_file

        def encode(self, line: str, out_type: type) -> list[str]:
            assert out_type is str
            return [f"<{line}>"]

        def decode(self, tokens: Sequence[str]) -> str:
            return " ".join(t.lstrip("▁").replace("<", "").replace(">", "") for t in tokens if t)

    monkeypatch.setitem(sys.modules, "ctranslate2", types.SimpleNamespace(Translator=Engine))
    monkeypatch.setitem(sys.modules, "sentencepiece", types.SimpleNamespace(SentencePieceProcessor=Pieces))
    monkeypatch.setattr(translate, "_converted", lambda _repo, _revision, cache_dir: str(tmp_path))

    model = translate.build_translator("ja", cache_dir="")
    assert model is not None
    assert model(["一", "二", "一"]) == [None, None, None], "decoded back to CJK: nothing worth showing"
    assert batches == [[["<一>", "</s>"], ["<二>", "</s>"]]], "one batch, each line once, with the source EOS"


def test_the_cache_keeps_the_conversion_alone_and_converts_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The raw download (a ~300 MB pickle) is deleted once converted; a second use reads the cache."""
    downloads: list[str] = []

    def snapshot_download(repo: str, *, revision: str, allow_patterns: list[str], local_dir: str) -> str:
        downloads.append(revision)
        for name in allow_patterns:
            (Path(local_dir) / name).write_bytes(b"x" * 10)
        return local_dir

    class Converter:
        def __init__(self, model_dir: str) -> None:
            assert (Path(model_dir) / "pytorch_model.bin").is_file()

        def convert(self, output_dir: str, **_kw: object) -> None:
            (Path(output_dir) / "model.bin").write_bytes(b"int8")

    hub = types.SimpleNamespace(snapshot_download=snapshot_download)
    monkeypatch.setitem(sys.modules, "huggingface_hub", hub)
    monkeypatch.setitem(sys.modules, "ctranslate2", types.SimpleNamespace())
    monkeypatch.setitem(
        sys.modules, "ctranslate2.converters", types.SimpleNamespace(TransformersConverter=Converter)
    )
    repo, revision = translate.MODELS["ko"]
    out = Path(translate._converted(repo, revision, cache_dir=str(tmp_path)))
    assert sorted(p.name for p in out.iterdir()) == ["model.bin", "source.spm", "target.spm"]
    assert sorted(p.name for p in out.parent.iterdir()) == [out.name, out.name + ".lock"], "no download left"
    assert translate._converted(repo, revision, cache_dir=str(tmp_path)) == str(out)
    assert downloads == [revision], "converted once"


def test_one_language_is_resident_at_a_time(monkeypatch: pytest.MonkeyPatch) -> None:
    loaded: list[str] = []

    def load(repo: str, _revision: str, *, cache_dir: str) -> object:
        loaded.append(repo)
        return lambda lines: [None for _ in lines]

    monkeypatch.setattr(translate, "_load", load)
    for lang in ("zh", "zh", "ja", "zh"):
        assert translate.build_translator(lang, cache_dir="") is not None
    assert [r.split("-")[-2] for r in loaded] == ["zh", "ja", "zh"], "a swap reloads; a repeat does not"
