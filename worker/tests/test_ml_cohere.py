"""Cohere Transcribe against the REAL model and real speech (#5700): the pinned safetensors load with no
remote code, words that were said come back, and a song with no language is detected by whisper first.

MARKED `ml`, and heavy: a 4.3 GB download on first use and about 13 GiB resident, so it skips on a box with
less RAM than the boot pick asks of Cohere (`hardware.COHERE_RAM_GB`).
"""

from __future__ import annotations

from pathlib import Path

import pytest

from encore_worker.adapters.ml import COHERE_MODEL, build_cohere_transcriber, build_transcriber
from encore_worker.host import hardware
from tests.audio_fixture import Spoken, speak

pytestmark = pytest.mark.ml


@pytest.fixture(scope="module")
def spoken(tmp_path_factory: pytest.TempPathFactory) -> Spoken:
    ram, _free = hardware.memory_gb()
    if ram is None or ram < hardware.ONE_JOB_RAM_GB + hardware.COHERE_RAM_GB:
        pytest.skip(
            f"Cohere needs {hardware.ONE_JOB_RAM_GB + hardware.COHERE_RAM_GB:.1f} GiB RAM, this box has {ram}"
        )
    if not hardware.module_available(hardware.COHERE_MODULE):
        pytest.skip("this transformers has no Cohere Transcribe")
    return speak(Path(tmp_path_factory.mktemp("audio")) / "spoken")


def test_cohere_transcribes_the_words_that_were_spoken_in_the_language_whisper_heard(spoken: Spoken) -> None:
    transcriber = build_cohere_transcriber(build_transcriber(device="cpu", checkpoint="tiny"))
    assert transcriber is not None
    heard = transcriber.transcribe(spoken.path)
    assert (heard.language, heard.model) == ("en", COHERE_MODEL), "whisper detects, then Cohere decodes"
    said = " ".join(str(s.get("text") or "") for s in heard.segments).lower()
    for word in ("morning", "river", "valley"):
        assert word in said, f"expected {word!r} in Cohere's transcript, got: {said[:160]}"
    ends = [end for s in heard.segments if isinstance(end := s.get("end"), float)]
    assert len(ends) == len(heard.segments), "every window carries its end"
    assert all(end <= spoken.duration_sec + 0.5 for end in ends), "the windows end with the audio"
