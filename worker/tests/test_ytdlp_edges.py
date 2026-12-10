"""yt-dlp at its edges: a source it can never fetch, the caption files ahead of the audio, a source that
looks like an option, and a scratch path that looks like a pattern (#4735, #4737)."""

from __future__ import annotations

import pickle
import shlex
from pathlib import Path

import pytest

from encore_worker.adapters import cli

WATCH = "https://www.youtube.com/watch?v=abc"


def _fake_ytdlp(tmp: Path, body: str) -> str:
    """A yt-dlp that finds its `-o` template's folder as `$dir`, then runs `body`."""
    script = tmp / "yt-dlp"
    script.write_text(
        f'#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = "-o" ] && dir="$(dirname "$2")"; shift; done\n{body}\n'
    )
    script.chmod(0o755)
    return str(script)


# -- a source yt-dlp can never fetch (#4735) ------------------------------------------------------------

PERMANENT = [
    "ERROR: [youtube] abc: Video unavailable. This video has been removed by the uploader",
    "ERROR: [youtube] abc: Private video. Sign in if you've been granted access to this video",
    "ERROR: [youtube] abc: The uploader has not made this video available in your country",
    "ERROR: [youtube] abc: Sign in to confirm your age. This video may be inappropriate for some users.",
    "ERROR: [youtube] abc: Premieres in 2 hours",
]


@pytest.mark.parametrize("says", PERMANENT)
def test_a_source_that_can_never_be_fetched_is_not_retried(tmp_path: Path, says: str) -> None:
    """A plain `ToolFailed` carries no `retryable`, which the transport and DBOS both read as "yes": one
    removed video cost up to nine yt-dlp runs before the room was told."""
    out = tmp_path / "out"
    out.mkdir()
    ytdlp = _fake_ytdlp(tmp_path, f"echo {shlex.quote(says)}; exit 1")
    with pytest.raises(cli.ToolFailed) as raised:
        cli.YtDlpAudio(ytdlp).fetch(WATCH, str(out), with_captions=True)
    assert getattr(raised.value, "retryable", True) is False
    assert says in str(raised.value)
    # DBOS pickles a step's exception: the classification and the message survive it.
    again = pickle.loads(pickle.dumps(raised.value))
    assert getattr(again, "retryable", True) is False and says in str(again)


@pytest.mark.parametrize(
    "says",
    [
        "ERROR: [youtube] abc: HTTP Error 429: Too Many Requests",
        "ERROR: [youtube] abc: Unable to download webpage: <urlopen error [Errno -3] Temporary failure>",
        # YouTube's rate limit reads as an unavailable video, and says to come back: it is not the source.
        "ERROR: [youtube] abc: Video unavailable. This content isn't available, try again later.",
        # The bot check passes once the box is let back in, or with cookies.
        "ERROR: [youtube] abc: Sign in to confirm you're not a bot. "
        "Use --cookies-from-browser or --cookies for the authentication.",
        # A title is printed, not an error: it says nothing about the source.
        "[youtube] abc: Downloading webpage for Video unavailable (Official Video)",
    ],
)
def test_a_busy_or_unreachable_source_is_still_retried(tmp_path: Path, says: str) -> None:
    out = tmp_path / "out"
    out.mkdir()
    ytdlp = _fake_ytdlp(tmp_path, f"echo {shlex.quote(says)}; exit 1")
    with pytest.raises(cli.ToolFailed) as raised:
        cli.YtDlpAudio(ytdlp).fetch(WATCH, str(out), with_captions=True)
    assert getattr(raised.value, "retryable", True) is True


# -- the figure is the audio's, not the caption files' (#4737) ------------------------------------------


def test_the_fetch_progress_is_the_audio_s_never_a_caption_file_s(tmp_path: Path) -> None:
    """The caption tracks download first and each prints `100%`; a sink that only rises then held 100% for
    the whole audio download."""
    out = tmp_path / "out"
    out.mkdir()
    ytdlp = _fake_ytdlp(
        tmp_path,
        'echo "[download] Destination: $dir/original.en.vtt"\n'
        'echo "[download] 100.0% of    35.00B in 00:00:00"\n'
        'echo "[download] Destination: $dir/original.en-orig.vtt"\n'
        'echo "[download] 100% of    35.00B in 00:00:00"\n'
        'echo "[download] Destination: $dir/original.m4a"\n'
        'echo "[download]   0.6% of  173.30KiB"\n'
        'echo "[download]  50.0% of  173.30KiB"\n'
        'printf audio > "$dir/original.m4a"\n'
        'echo "[download] 100% of  173.30KiB"',
    )
    seen: list[int] = []

    def sink(pct: int) -> None:
        seen.append(pct)

    cli.YtDlpAudio(ytdlp).fetch(WATCH, str(out), on_progress=sink, with_captions=True)
    assert seen == [0, 50, 100]


# -- a stop, and a failure with nothing written ---------------------------------------------------------


def test_a_stopped_fetch_is_stopped_even_with_its_audio_written(tmp_path: Path) -> None:
    """The audio kept after a caption failure is for yt-dlp's own exit, not for a job core took back."""
    out = tmp_path / "out"
    out.mkdir()
    (out / "original.m4a").write_bytes(b"audio")
    token = cli.CancelToken()
    token.cancel()
    bound = cli.current_token.set(token)
    try:
        with pytest.raises(cli.ToolFailed) as raised:
            cli.YtDlpAudio(_fake_ytdlp(tmp_path, "exit 0")).fetch(WATCH, str(out), with_captions=True)
    finally:
        cli.current_token.reset(bound)
    assert raised.value.output == "cancelled"


def test_a_caption_call_that_wrote_nothing_says_why(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """A miss to the aligner either way, but the log said nothing, so a 429 read as a song with no track."""
    out = tmp_path / "out"
    out.mkdir()
    says = "ERROR: [youtube] abc: Unable to download video subtitles for 'en': HTTP Error 429"
    ytdlp = _fake_ytdlp(tmp_path, f"echo {shlex.quote(says)}; exit 1")
    assert cli.YtDlpCaptions(ytdlp).fetch(WATCH, str(out), automatic=False) == ()
    logged = capsys.readouterr().out
    assert "exited 1 with no authored track" in logged and "HTTP Error 429" in logged


# -- a source is never an option (nit 9) ----------------------------------------------------------------


@pytest.mark.parametrize(
    "argv",
    [
        cli.audio_argv("--exec=x", "/out"),
        cli.fetch_argv("--exec=x", "/out"),
        cli.video_argv("--exec=x", "/out"),
        cli.caption_argv("--exec=x", "/out/c.%(ext)s", automatic=False),
    ],
    ids=["audio", "fetch", "video", "captions"],
)
def test_a_source_that_starts_with_a_dash_is_read_as_a_url_not_an_option(argv: list[str]) -> None:
    assert argv[-2:] == ["--", "--exec=x"]


def test_a_search_that_starts_with_a_dash_is_a_search() -> None:
    assert cli.search_argv("--exec=x")[-2:] == ["--", "ytsearch5:--exec=x"]


# -- a scratch path is a name, not a pattern (nit 10) ---------------------------------------------------


def test_a_scratch_path_with_glob_characters_still_finds_its_files(tmp_path: Path) -> None:
    out = tmp_path / "job[1]*"
    out.mkdir()
    (out / "original.m4a").write_bytes(b"audio")
    (out / "original.en.vtt").write_text("WEBVTT\n")
    (out / "original.info.json").write_text('{"subtitles": {"en": []}}')
    assert cli.original_audio(str(out)) == str(out / "original.m4a")
    assert cli.fetched_captions(str(out)) == {"authored": str(out / "original.en.vtt")}
    assert cli.find_caption_file(str(out)) == str(out / "original.en.vtt")
