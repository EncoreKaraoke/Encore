"""Song colours (proposal 31, PR 1): the energy envelope, onsets and palette the TV's backdrop reads.

Pure functions against synthesised signals, plus publication for real (ffmpeg), where the record lands at
`derived/visual/{id}.json` and a failure to measure it never costs the song its stems.
"""

from __future__ import annotations

import asyncio
import gc
import json
import shutil
import subprocess
import time
from pathlib import Path

import numpy as np
import pytest

from encore_worker.adapters import cli
from encore_worker.artifacts import keys
from encore_worker.domain.audio import visual
from encore_worker.steps import separate_steps
from encore_worker.steps.records import JobRef
from tests.fakes import Reporter
from tests.test_publish_integration import MEDIA_ID, job, separated, steps_for

WATCH = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"

RATE = 22050


def _clicks(times_ms: list[int], seconds: float = 6.0) -> np.ndarray:
    """Quiet noise with a 20 ms burst at each of `times_ms`: a drum track with nothing but its hits."""
    rng = np.random.default_rng(7)
    signal = 0.01 * rng.standard_normal(int(RATE * seconds))
    burst = int(RATE * 0.02)
    for at in times_ms:
        start = int(RATE * at / 1000)
        signal[start : start + burst] += 0.8 * rng.standard_normal(burst) * np.hanning(burst)
    return signal


# ── energy ───────────────────────────────────────────────────────────────────────────────────────


def test_energy_is_a_bin_every_50_ms_and_loud_passages_read_high() -> None:
    quiet = 0.02 * np.sin(np.linspace(0, 2 * np.pi * 220 * 2, RATE * 2))
    loud = 0.5 * np.sin(np.linspace(0, 2 * np.pi * 220 * 2, RATE * 2))
    env = visual.energy(np.concatenate([quiet, loud]), RATE)
    assert len(env) == 80  # 4 s / 50 ms
    assert max(env[:40]) < 30 and min(env[45:]) > 200


def test_silence_has_no_energy_rather_than_noise_scaled_up() -> None:
    assert visual.energy(np.zeros(RATE), RATE) == [0] * 20
    assert visual.energy(np.zeros(10), RATE) == []


# ── onsets ───────────────────────────────────────────────────────────────────────────────────────


def test_every_hit_is_an_onset_within_one_bin_and_nothing_else_is() -> None:
    """Proposal 31's beat check, on a signal whose hits are known: each within one 50 ms bin."""
    hits = [500, 1000, 1480, 2010, 2500, 2990, 3600, 4000, 4300, 5200]
    found = visual.onsets(_clicks(hits), RATE)
    assert len(found) == len(hits)
    assert all(abs(f - h) <= visual.BIN_MS for f, h in zip(found, hits, strict=True))


def test_a_steady_tone_has_no_onsets_after_it_starts() -> None:
    tone = 0.5 * np.sin(np.linspace(0, 2 * np.pi * 440 * 3, RATE * 3))
    assert len(visual.onsets(tone, RATE)) <= 1
    assert visual.onsets(np.zeros(100), RATE) == []


# ── palette ──────────────────────────────────────────────────────────────────────────────────────


def _oklch(hex_colour: str) -> tuple[float, float, float]:
    rgb = np.array([[int(hex_colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]])
    lab = visual._to_oklab(rgb)[0]
    return float(lab[0]), float(np.hypot(lab[1], lab[2])), float(np.degrees(np.arctan2(lab[2], lab[1])) % 360)


def test_the_palette_keeps_each_colours_hue_in_the_dark_stage_tier() -> None:
    """A red, a blue and a smaller green: three colours, biggest first, each dark and never loud."""
    image = np.zeros((36, 64, 3), dtype=np.uint8)
    image[:, :30] = (230, 30, 40)
    image[:, 30:56] = (30, 60, 220)
    image[:, 56:] = (40, 200, 60)
    colours = visual.palette(image)
    assert len(colours) == 3 and colours == visual.palette(image)  # the same image, the same colours
    hues = [_oklch(c)[2] for c in colours]
    sources = [_oklch(h)[2] for h in ("#e61e28", "#1e3cdc", "#28c83c")]
    assert [round(h / 30) for h in hues] == [round(h / 30) for h in sources]
    for c in colours:
        lightness, chroma, _ = _oklch(c)
        assert lightness == pytest.approx(visual.STAGE_L, abs=0.01) and chroma <= visual.STAGE_C_MAX + 0.005


def test_a_grey_thumbnail_gives_grey_stage_colours_not_a_made_up_hue() -> None:
    image = np.full((36, 64, 3), 128, dtype=np.uint8)
    for c in visual.palette(image):
        assert _oklch(c)[1] < 0.005


def test_the_record_has_no_palette_without_a_thumbnail() -> None:
    record = visual.build(np.zeros(RATE), RATE, None, cli.THUMB_W, cli.THUMB_H)
    assert record["binMs"] == 50 and record["palette"] is None and len(record["energy"]) == 20  # type: ignore[arg-type]
    short = visual.build(np.zeros(RATE), RATE, b"\x00" * 10, cli.THUMB_W, cli.THUMB_H)
    assert short["palette"] is None  # a truncated decode is no thumbnail


# ── the thumbnail ────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("watch", "want"),
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://music.youtube.com/watch?list=x&v=dQw4w9WgXcQ&t=3", "dQw4w9WgXcQ"),
        ("https://youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
    ],
)
def test_the_thumbnail_is_built_from_the_video_id_alone(watch: str, want: str) -> None:
    assert cli.thumbnail_url(watch) == f"https://i.ytimg.com/vi/{want}/mqdefault.jpg"


@pytest.mark.parametrize(
    "watch", ["", "audio/m1.webm", "https://example.com/watch?v=dQw4w9WgXcQ0", "https://vimeo.com/123"]
)
def test_anything_not_a_youtube_video_has_no_thumbnail(watch: str) -> None:
    assert cli.thumbnail_url(watch) is None


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not on PATH")
def test_a_thumbnail_decodes_to_a_small_rgb_image(tmp_path: Path) -> None:
    jpg = tmp_path / "t.jpg"
    red = ["-f", "lavfi", "-i", "color=red:s=320x180", "-frames:v", "1"]
    subprocess.run(["ffmpeg", "-loglevel", "error", *red, str(jpg)], check=True)  # noqa: S603
    rgb = cli.thumbnail_rgb(jpg.as_uri())  # fetched by Python, decoded by ffmpeg from a pipe
    assert rgb is not None and len(rgb) == cli.THUMB_W * cli.THUMB_H * 3
    assert rgb[:3] == bytes([254, 0, 0]) or rgb[0] > 200  # red, give or take JPEG
    assert cli.thumbnail_rgb((tmp_path / "missing.jpg").as_uri()) is None
    (tmp_path / "junk.jpg").write_bytes(b"not an image")
    assert cli.thumbnail_rgb((tmp_path / "junk.jpg").as_uri()) is None


# ── publication ──────────────────────────────────────────────────────────────────────────────────


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not on PATH")
async def test_song_colours_land_beside_the_stems(tmp_path: Path) -> None:
    media = tmp_path / "media"
    await steps_for(media, Reporter()).publish_stems(job(media), separated(media))
    record = json.loads((media / keys.visual_key(MEDIA_ID)).read_text())
    assert keys.visual_key(MEDIA_ID) == f"derived/visual/{MEDIA_ID}.json"
    assert record["binMs"] == 50 and len(record["energy"]) == 20 and record["palette"] is None


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not on PATH")
async def test_a_stalled_thumbnail_host_never_holds_ready(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#1683: a black-holed i.ytimg.com costs the song its colours, not its turn."""

    def hangs(*_a: object, **_k: object) -> bytes | None:
        time.sleep(2.5)  # past the cap below; the thread finishes on its own and is discarded
        return None

    monkeypatch.setattr(cli, "thumbnail_rgb", hangs)
    monkeypatch.setattr(separate_steps, "VISUAL_WAIT_SEC", 0.3)
    media, reporter = tmp_path / "media", Reporter()
    watched = JobRef(job_id="j1", media_id=MEDIA_ID, media_dir=str(media), source_uri=WATCH)
    started = time.perf_counter()
    published = await steps_for(media, reporter).publish_stems(watched, separated(media))
    assert time.perf_counter() - started < 2.0
    assert (media / published.instrumental).is_file()
    assert not (media / keys.visual_key(MEDIA_ID)).exists()
    assert ("visual", "failed", "not measured in time") in reporter.notes


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not on PATH")
async def test_a_measure_that_fails_after_the_wait_logs_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The measurement left running past the wait is retrieved when it ends: asyncio reports no lost error."""

    def hangs_then_fails(*_a: object, **_k: object) -> bytes | None:
        time.sleep(0.6)
        raise OSError("thumbnail host reset")

    monkeypatch.setattr(cli, "thumbnail_rgb", hangs_then_fails)
    monkeypatch.setattr(separate_steps, "VISUAL_WAIT_SEC", 0.1)
    loop = asyncio.get_running_loop()
    reported: list[dict[str, object]] = []
    loop.set_exception_handler(lambda _loop, context: reported.append(context))
    media, reporter = tmp_path / "media", Reporter()
    steps = steps_for(media, reporter)
    watched = JobRef(job_id="j1", media_id=MEDIA_ID, media_dir=str(media), source_uri=WATCH)
    await steps.publish_stems(watched, separated(media))
    leftover = steps._visual
    assert leftover is not None
    await asyncio.wait({leftover})
    del leftover, steps
    gc.collect()
    await asyncio.sleep(0)
    assert reported == []


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not on PATH")
async def test_a_store_that_times_out_is_not_called_unmeasured(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    media, reporter = tmp_path / "media", Reporter()
    steps = steps_for(media, reporter)
    real_put = steps._store.put

    async def put(ref: str, path: str) -> None:
        if ref == keys.visual_key(MEDIA_ID):
            raise TimeoutError
        await real_put(ref, path)

    monkeypatch.setattr(steps._store, "put", put)
    await steps.publish_stems(job(media), separated(media))
    assert ("visual", "failed", "store timed out") in reporter.notes


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not on PATH")
async def test_a_failed_measure_costs_the_song_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_a: object, **_k: object) -> dict[str, object]:
        raise MemoryError("out of memory")

    monkeypatch.setattr(visual, "build", broken)
    media, reporter = tmp_path / "media", Reporter()
    published = await steps_for(media, reporter).publish_stems(job(media), separated(media))
    assert (media / published.instrumental).is_file()
    assert not (media / keys.visual_key(MEDIA_ID)).exists()
    assert ("visual", "failed", "MemoryError: out of memory") in reporter.notes
