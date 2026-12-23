"""The model-zoo separator: any of ~135 checkpoints, with its stem roles MEASURED rather than trusted.

This is the plug-and-play path. `zoo.catalogue()` says what can run; this runs it, behind the same
`ports.Separator` contract demucs and bs-roformer satisfy, so nothing downstream knows the difference.

Three things it does that the hand-registered adapters do not, each because a zoo model is an unknown
quantity: it NAMES THE STEMS ITSELF from `domain/audio/roles` (XW-01), it REFUSES RATHER THAN GUESSES when the
output files cannot be sorted into roles, and it HEARTBEATS FROM A THREAD because the library's separate call
is blocking with no progress callback.

All three with their reasons: `docs/arch/05-worker.md` §2.3.
"""

from __future__ import annotations

import contextlib
import logging
import os
import sys
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from encore_worker.adapters import proc
from encore_worker.adapters.separate import SeparationRefused, Stems, UnknownModel
from encore_worker.domain.audio import roles

if TYPE_CHECKING:
    from encore_worker.adapters.zoo import ZooModel

#: How often the ticker reports while a blocking separation runs. Well inside the lease window; the point is
#: that SOMETHING arrives, not that it arrives often.
_HEARTBEAT_SEC = 5.0

#: The child one separation runs in (#3919). A list so a test can stand a fake in.
CHILD_ARGV = [sys.executable, "-m", "encore_worker.adapters.audiosep"]
#: The child logs at INFO, beside the library's per-chunk bar: that output is what the stall watch hears.
_CHILD_LOG = logging.INFO
#: How long a zoo child may print nothing before it is `Stalled`. Demucs's allowance: both print per chunk.
ZOO_IDLE_SEC = 300.0

#: Seconds: shorter inputs take the library's small segment, which it picks only under 10 s, so a roformer
#: chunk past 10 s crashed in between (#6018). shortcut: a checkpoint whose chunk exceeds this would still
#: crash; read the chunk from its config if one is ever added.
SHORT_INPUT_SEC = 30.0

#: Extensions `audio-separator` may write. It defaults to wav; flac appears when configured.
_AUDIO_SUFFIXES = (".wav", ".flac", ".mp3", ".m4a", ".ogg")


@dataclass(frozen=True, slots=True)
class ZooSeparation:
    """A completed zoo separation, with the evidence behind its stem roles."""

    stems: Stems
    instrumental_bass: float
    vocals_bass: float
    ratio: float


def _heartbeat(on_progress: object, stop: threading.Event) -> None:
    """Report liveness while a blocking call runs.

    DELIBERATELY NOT A PROGRESS ESTIMATE. There is no information about how far along the inference is, so
    inventing a percentage would be a lie that a UI would render as a progress bar. This creeps toward but
    never reaches 95%, which is honest about being a clock rather than a measurement, and it keeps the lease
    alive — the one thing that actually matters here.
    """
    if not callable(on_progress):
        return
    started = time.monotonic()
    while not stop.wait(_HEARTBEAT_SEC):
        # Asymptotic: 60 s -> ~48%, 300 s -> ~86%, never 100%.
        elapsed = time.monotonic() - started
        pct = 95.0 * (1.0 - 1.0 / (1.0 + elapsed / 65.0))
        try:
            on_progress(pct)
        except Exception:  # noqa: BLE001 - a reporting failure must never abort a separation
            return


def _snapshot(out_dir: str) -> dict[str, tuple[int, int, int]]:
    """Each audio file in `out_dir`, with what changes when it is written: inode, size, mtime.

    A same-size rewrite within one mtime tick would be missed; a separator writes a whole new file, so the
    size or the inode moves too. A file gone between the listing and the stat is skipped, not a failure."""
    found = {}
    for name in os.listdir(out_dir):
        if name.lower().endswith(_AUDIO_SUFFIXES):
            path = os.path.join(out_dir, name)
            try:
                st = os.stat(path)
            except FileNotFoundError:
                continue
            found[path] = (st.st_ino, st.st_size, st.st_mtime_ns)
    return found


def _outputs(out_dir: str, before: Mapping[str, tuple[int, int, int]]) -> list[str]:
    """Audio files written in `out_dir` during the run, newest-stable order.

    DIFFED AGAINST A SNAPSHOT rather than globbed outright: the scratch directory is reused across attempts
    within one job, so a previous attempt's stems could otherwise be mistaken for this one's — and with two
    stale files present the role detection would happily classify the wrong pair. By what each file IS, not
    its name: a rerun writes the same two names over the last attempt's, and those are this run's (#4554).
    """
    return sorted(path for path, sig in _snapshot(out_dir).items() if before.get(path) != sig)


class ZooSeparator:
    """`Separator` over `audio-separator`, for any model in `zoo.catalogue()`."""

    def __init__(
        self,
        *,
        token: str,
        model_file_dir: str,
        device: str = "cpu",
        model: ZooModel | None = None,
    ) -> None:
        from encore_worker.adapters import zoo  # noqa: PLC0415 - avoids importing the zoo on non-zoo boxes

        # `model`: an entry known without the listing, whose weights the caller placed (`melband_torch`).
        model = model or zoo.by_token(token)
        if model is None:
            raise UnknownModel(
                f"unknown zoo model {token!r}. `zoo.catalogue()` lists what this box can run; a token that "
                "was valid on another box means a different audio-separator version is installed there."
            )
        self._model = model
        self._model_file_dir = model_file_dir
        self._device = device

    @property
    def name(self) -> str:
        """What RAN, never what was asked — so a completion fact identifies the actual checkpoint."""
        return f"audiosep:{self._model.token}"

    @property
    def model(self) -> str:
        return self._model.token

    @property
    def device(self) -> str:
        """What its child runs on, for the stems completion (#5052)."""
        return self._device

    def separate(self, input_wav: str, out_dir: str, *, on_progress: object = None) -> Stems:
        return self.separate_verbosely(input_wav, out_dir, on_progress=on_progress).stems

    def separate_verbosely(
        self, input_wav: str, out_dir: str, *, on_progress: object = None
    ) -> ZooSeparation:
        """The full result including the role evidence. `separate` is the port-shaped wrapper over this."""
        os.makedirs(out_dir, exist_ok=True)
        before = _snapshot(out_dir)

        # The model loads and runs in a CHILD (#3919): `proc.run`'s deadline, stall watch and cancel kill it,
        # where an in-process call could only be waited out. Its log lines are what the stall watch hears.
        # No `ML_LOCK`, like every child separator: on CPU it stalled every alignment on the box behind this,
        # and on a card the step's `accelerator_lock` already keeps two checkpoints off it.
        argv = [*CHILD_ARGV, self._model_file_dir, self._model.filename, out_dir, input_wav, str(_CHILD_LOG)]
        argv.append(self._device)
        # The library picks a card by itself, and on CPU no lock keeps it off one: hide it (#3990 review).
        env = {"CUDA_VISIBLE_DEVICES": ""} if self._device == "cpu" else None
        stop = threading.Event()
        ticker = threading.Thread(
            target=_heartbeat, args=(on_progress, stop), name="zoo-heartbeat", daemon=True
        )
        ticker.start()
        try:
            proc.run(argv, idle_sec=ZOO_IDLE_SEC, env=env)
        finally:
            stop.set()
            ticker.join(timeout=_HEARTBEAT_SEC * 2)

        produced = _outputs(out_dir, before)
        if len(produced) != 2:
            raise SeparationRefused(
                f"{self.name} wrote {len(produced)} audio files, expected exactly 2 "
                f"({[os.path.basename(p) for p in produced]}). This worker publishes a two-stem karaoke "
                "master; a model emitting a different number is not one it can use."
            )

        verdict = self._roles_of(produced)
        return ZooSeparation(
            stems=Stems(
                instrumental_path=verdict.instrumental_path,
                vocals_path=verdict.vocals_path,
                engine=self.name,
            ),
            instrumental_bass=verdict.instrumental_bass,
            vocals_bass=verdict.vocals_bass,
            ratio=verdict.ratio,
        )

    def _roles_of(self, produced: list[str]) -> roles.Roles:
        """Measure which file is the backing track, or fail the job saying why it could not be decided."""
        from encore_worker.domain.audio.wav import read_wav_mono  # noqa: PLC0415

        loaded = []
        for path in produced:
            signal, rate = read_wav_mono(path)
            loaded.append((path, signal, rate))

        verdict = roles.classify(loaded[0], loaded[1])
        if verdict is None:
            raise SeparationRefused(
                f"{self.name} produced two stems whose low-frequency content is too similar to tell apart "
                f"({[os.path.basename(p) for p in produced]}). Either this checkpoint does not separate "
                "vocals from a backing track, or it returned its input twice. Refusing rather than guessing: "
                "publishing the vocals as the karaoke master is silent, and nothing downstream could catch "
                "it. See domain/audio/roles.py."
            )
        return verdict


def _whole_or_none(download: Callable[[Any, str, str], None]) -> Callable[[Any, str, str], None]:
    """The library's download, written to a side file and renamed whole (#3990 review): it writes the
    checkpoint's own path as it streams, so a kill mid-download left a half file every later run loaded.
    shortcut: a SIGKILLed download leaves its `.partial-<pid>` behind; sweep them if a box collects many."""

    def fetch(self: Any, url: str, output_path: str) -> None:
        if os.path.isfile(output_path):
            return
        partial = f"{output_path}.partial-{os.getpid()}"
        try:
            download(self, url, partial)
            os.replace(partial, output_path)
        finally:
            with contextlib.suppress(FileNotFoundError):
                os.remove(partial)

    return fetch


def _child(argv: Sequence[str]) -> None:
    """The child's whole life: load one checkpoint, separate one file into `out_dir`, exit (#3919).

    Loaded per song, as the in-process path did: nothing is kept warm. A failure is a traceback and a non-zero
    exit, which `proc.failure` classifies as it does every other tool's.
    """
    model_file_dir, filename, out_dir, input_wav, log_level, device = argv
    from audio_separator.separator import Separator  # noqa: PLC0415 - an extra, absent on non-zoo boxes

    if device == "cpu":  # the parent hid CUDA; MPS has no such switch
        with contextlib.suppress(ImportError):
            import torch  # noqa: PLC0415

            # lru_cache-typed in torch 2.8; unused where torch is absent (CI's mypy env).
            torch.backends.mps.is_available = lambda: False  # type: ignore[assignment, unused-ignore]
    import soundfile as sf  # noqa: PLC0415 - audio-separator's own dependency, present wherever it is

    Separator.download_file_if_not_exists = _whole_or_none(Separator.download_file_if_not_exists)
    # The library's MDXC defaults, with its short-input segment taken below `SHORT_INPUT_SEC` instead of 10 s.
    short = sf.info(input_wav).duration < SHORT_INPUT_SEC
    mdxc = {
        "segment_size": 256,
        "override_model_segment_size": short,
        "batch_size": 1,
        "overlap": 8,
        "pitch_shift": 0,
    }
    separator = Separator(
        output_dir=out_dir, model_file_dir=model_file_dir, log_level=int(log_level), mdxc_params=mdxc
    )
    separator.load_model(model_filename=filename)
    separator.separate(input_wav)


if __name__ == "__main__":
    _child(sys.argv[1:])
