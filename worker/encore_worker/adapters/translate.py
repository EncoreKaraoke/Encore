"""DISPLAY-ONLY English for a Chinese, Japanese or Korean lyric line (proposal 49).

The TV shows it only when the room turns Translation on, but it is made for every CJK song when the song is
made, so the switch works at once on any song already made. Like `romanization`, it is never an alignment
target and never touches a word, a time or the text (XA-19, XA-20).

opus-mt (Helsinki-NLP, one Marian model per language) through CTranslate2 at int8, tokenized by SentencePiece
from the model's own `.spm` files, which is CTranslate2's documented path for these models. The weights are
fetched at a pinned revision and converted once per box into the user cache, the way MMS_FA's weights are
fetched at runtime. zh-en is CC-BY-4.0, ja-en and ko-en Apache-2.0. See docs/arch/04-alignment.md §11.4.
"""

from __future__ import annotations

import contextlib
import os
import shutil
import tempfile
import threading
from collections.abc import Iterator, Sequence
from functools import lru_cache

from encore_worker.adapters import ports
from encore_worker.domain.lyrics import romanize

#: language -> (Hugging Face repo, the revision measured for proposal 49). Pinned: a model that changed its
#: English between two releases would change every song made after it.
MODELS: dict[str, tuple[str, str]] = {
    "zh": ("Helsinki-NLP/opus-mt-zh-en", "cf109095479db38d6df799875e34039d4938aaa6"),
    "ja": ("Helsinki-NLP/opus-mt-ja-en", "0770961a39ba6bd66305b149c3f4110bcafca2e6"),
    "ko": ("Helsinki-NLP/opus-mt-ko-en", "e42d1f41b66194e6d10512f8a27bebc1f4f5097e"),
}
#: What the conversion reads, and nothing else: a repo also carries TF and Rust weights.
FILES = [
    "config.json",
    "generation_config.json",
    "pytorch_model.bin",
    "source.spm",
    "target.spm",
    "tokenizer_config.json",
    "vocab.json",
]
#: Four threads: proposal 49 measured 32 on a busy 32-core box at 15x the time of 4.
THREADS = 4
BEAM = 4
#: A runaway decode is the failure to bound; a lyric line is far shorter.
MAX_TOKENS = 128
#: A long, repetitive ASR line made opus-mt loop ("how much I love you" eight times); barring a repeated
#: 3-gram stops it and changed 1 of the 50 sample lines (proposal 49's PR).
NO_REPEAT_NGRAM = 3
#: Lines remembered per loaded model, across a song's attempts. Bounded, since a worker runs for days.
MEMO_LINES = 4096


def build_translator(language_code: str, *, cache_dir: str) -> ports.Translator | None:
    """The translator for `language_code`, or None: no model for the language, the `translate` extra absent,
    or the model could not be fetched, converted or loaded. NEVER RAISES: a translation is an extra on top of
    a published document, so a box that cannot make one publishes what it always did.

    ONE language resident at a time (maxsize=1): a model holds ~0.8 GB, so a Japanese song after a Chinese one
    swaps rather than holds both. A failure is cached the same way, so an offline box asks once per run of
    one language rather than once per document. A language with no model never reaches the cache, so an
    English song between two Chinese ones keeps the model, and the lock loads it once for two jobs (#4674)."""
    if language_code not in MODELS:
        return None
    with _RESIDENT_LOCK:
        return _resident(language_code, cache_dir=cache_dir)


_RESIDENT_LOCK = threading.Lock()


@lru_cache(maxsize=1)
def _resident(language_code: str, *, cache_dir: str) -> ports.Translator | None:
    try:
        return _load(*MODELS[language_code], cache_dir=cache_dir)
    except Exception as exc:
        print(f"[worker] no {language_code} translator ({type(exc).__name__}: {exc})", flush=True)
        return None


def _load(repo: str, revision: str, *, cache_dir: str) -> ports.Translator:
    import ctranslate2  # noqa: PLC0415
    import sentencepiece  # noqa: PLC0415

    directory = _converted(repo, revision, cache_dir=cache_dir)
    engine = ctranslate2.Translator(directory, device="cpu", intra_threads=THREADS, inter_threads=1)
    source = sentencepiece.SentencePieceProcessor(model_file=os.path.join(directory, "source.spm"))
    target = sentencepiece.SentencePieceProcessor(model_file=os.path.join(directory, "target.spm"))
    memo: dict[str, str | None] = {}

    def translate(lines: Sequence[str]) -> list[str | None]:
        # A song is timed more than once and every attempt publishes, so the memo makes a repeat free.
        todo = [line for line in dict.fromkeys(lines) if line not in memo]
        if todo:
            if len(memo) + len(todo) > MEMO_LINES:
                memo.clear()
            pieces = [source.encode(line, out_type=str) + ["</s>"] for line in todo]
            results = engine.translate_batch(
                pieces,
                beam_size=BEAM,
                max_decoding_length=MAX_TOKENS,
                no_repeat_ngram_size=NO_REPEAT_NGRAM,
            )
            said = [str(target.decode(r.hypotheses[0])) for r in results]
            memo.update({line: cleaned(line, out) for line, out in zip(todo, said, strict=True)})
        return [memo.get(line) for line in lines]

    return translate


def cleaned(line: str, said: str) -> str | None:
    """`said`, or None when it is nothing worth showing: empty, the line again, or still not Latin."""
    said = " ".join(said.split())
    if not said or said == line.strip() or romanize.needs_romanization(said):
        return None
    return said


def _converted(repo: str, revision: str, *, cache_dir: str) -> str:
    """The CTranslate2 int8 conversion of `repo` at `revision`, made once into the user cache: ~80 MB a
    language, the CTranslate2 model and its two `.spm` files and nothing else, under `Config.cache_dir`.

    UNDER A LOCK, so two jobs (or two workers on one cache) never convert the same model at once; the second
    finds the first's result. The raw download (`pytorch_model.bin` and its siblings, ~300 MB) goes to a
    temporary sibling and is DELETED after the conversion, and the conversion is renamed into place whole, so
    a box killed part-way never loads half a model. The download is a PICKLE (`pytorch_model.bin`), which is
    why the revision is a pinned commit: the bytes converted are the ones measured for proposal 49."""
    out = os.path.join(cache_dir, "encore", "mt", f"{repo.split('/')[-1]}-{revision[:12]}-int8")
    if os.path.isfile(os.path.join(out, "model.bin")):
        return out
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with _locked(out + ".lock"):
        if os.path.isfile(os.path.join(out, "model.bin")):
            return out  # converted while this one waited
        from ctranslate2.converters import TransformersConverter  # noqa: PLC0415
        from huggingface_hub import snapshot_download  # noqa: PLC0415

        raw = tempfile.mkdtemp(prefix=".download-", dir=os.path.dirname(out))
        staging = tempfile.mkdtemp(prefix=".converting-", dir=os.path.dirname(out))
        try:
            snapshot_download(repo, revision=revision, allow_patterns=FILES, local_dir=raw)
            TransformersConverter(raw).convert(staging, quantization="int8", force=True)
            for name in ("source.spm", "target.spm"):
                shutil.copyfile(os.path.join(raw, name), os.path.join(staging, name))
            os.replace(staging, out)
        finally:
            shutil.rmtree(staging, ignore_errors=True)
            shutil.rmtree(raw, ignore_errors=True)
    return out


@contextlib.contextmanager
def _locked(path: str) -> Iterator[None]:
    """An exclusive advisory lock on `path`, across threads and processes. shortcut: no lock where `fcntl`
    is absent (Windows), where two first uses of a language at once each convert; add `msvcrt` if that
    box ships."""
    try:
        import fcntl  # noqa: PLC0415
    except ImportError:
        yield
        return
    with open(path, "a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)
