#!/usr/bin/env bash
# The model-survey bench arms (docs/benchmarks/MODEL-SURVEY.md §7). One arm a command, from the repo root:
#
#   bash docs/benchmarks/model-survey/bench-models.sh asr        # Whisper base vs turbo, Qwen3-ASR, Parakeet, Cohere
#   bash docs/benchmarks/model-survey/bench-models.sh asr-sizes  # the worker's whisper at base/small/medium x batch 4/8/16 (#4679)
#   bash docs/benchmarks/model-survey/bench-models.sh asr-beam   # the worker's whisper base, batch 8, at beam 1/2/5 (#5738)
#   bash docs/benchmarks/model-survey/bench-models.sh vad       # pyannote vs Silero v6 vs RMS, ASR fallback
#   bash docs/benchmarks/model-survey/bench-models.sh align-ja   # ja alignment: shipped vs reazon wav2vec2
#   bash docs/benchmarks/model-survey/bench-models.sh align-en-xl  # en alignment: HUBERT_ASR_LARGE vs XLARGE
#   bash docs/benchmarks/model-survey/bench-models.sh sep-duality  # melband/htdemucs vs the Duality students
#   bash docs/benchmarks/model-survey/bench-models.sh shift      # Rubber Band: shipped R2 vs formant vs R3
#
# Or several in one go, `bench-models.sh align-ja shift`, or every runnable arm in the order above with
# `bench-models.sh all`. An arm whose dataset is not on this machine is SKIPPED with one line saying what is
# missing and how to fetch it, and the next arm runs; the run ends with a summary of the arms that ran, were
# skipped, refused or failed, and exits 0 unless one failed.
#
# 1. Sets up the worker as dev.sh does (`dev.sh --no-start`), unless BENCH_SETUP=0.
# 2. Fetches the 3 fixed songs' stems (docs/benchmarks/fetch.py) and builds their references (prepare.py).
# 3. Runs the arm (bench_models.py): every model it downloads passes the trust rule first (official org,
#    safetensors or ONNX only, no remote code; torchaudio's own bundles load as the worker loads them); it
#    prints the metrics and writes results-<arm>.md and a results.jsonl row per model into BENCH_OUT.
#
# The corpus arms also read the alignment bench root (ENCORE_BENCH_ROOT, default ~/encore-bench): asr and vad
# (and asr-sizes, asr-beam) add every Jamendo, caption and AMLL song with a vocals stem there; align-ja needs the AMLL ja songs and
# align-en-xl the recorded English set (each skipped without it, unless BENCH_CLIP makes it a loading check).
# sep-cpu and sep-ceiling are refused: no candidate passes the trust rule (asked for alone, the run exits 2).
#
# Environment (all optional):
#   BENCH_OUT      results folder (default ~/encore-bench-models); results.jsonl accumulates across runs
#   BENCH_CLIP     seconds: cut each input to one window from its first line, one song (a dry run)
#   BENCH_DEVICE   torch device for the candidates (default: cuda, else mps, else cpu)
#   BENCH_SETUP    0 skips dev.sh (a venv that is already set up)
#   BENCH_PYTHON   the interpreter (default worker/.venv/bin/python)
#   BENCH_COHERE_PYTHON  asr: an interpreter with transformers >= 5.27 (default: BENCH_OUT/venv-cohere, built once)
#
# Times on an M5 Pro, full corpus (MODEL-SURVEY.md §7): asr ~2 h, vad ~0.5 h, align-ja ~0.5 h,
# align-en-xl ~0.7 h, sep-duality ~1.5 h, shift ~0.3 h.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
HERE="$ROOT/docs/benchmarks/model-survey"
PY="${BENCH_PYTHON:-$ROOT/worker/.venv/bin/python}"
RUNNABLE="asr asr-sizes asr-beam vad align-ja align-en-xl sep-duality shift"

die() {
	echo "bench-models: $*" >&2
	exit 1
}
say() { printf '\n=== %s ===\n' "$*"; }

ARMS=""
for arg in "$@"; do
	case "$arg" in
	all) ARMS="$ARMS $RUNNABLE" ;;
	asr | asr-sizes | asr-beam | vad | align-ja | align-en-xl | sep-duality | shift | sep-cpu | sep-ceiling) ARMS="$ARMS $arg" ;;
	*) ARMS="" && break ;;
	esac
done
[ -n "$ARMS" ] || die "usage: bench-models.sh ARM... or all; ARM: $RUNNABLE sep-cpu sep-ceiling (MODEL-SURVEY.md §7)"
cd "$ROOT"

if [ "${BENCH_SETUP:-1}" != 0 ]; then
	for tool in git uv bun curl; do
		command -v "$tool" >/dev/null 2>&1 || die "missing $tool on PATH (the README's setup installs it)"
	done
	say "worker deps, as dev.sh sets them up"
	bash dev.sh --no-start || die "dev.sh --no-start failed; its output is above"
fi
[ -x "$PY" ] || die "no worker venv at $PY (run without BENCH_SETUP=0, or set BENCH_PYTHON)"
command -v ffmpeg >/dev/null 2>&1 || die "missing ffmpeg on PATH (the worker needs it too)"

# Cohere Transcribe 2 needs a newer transformers than the worker pins, so it gets a venv of its own under
# BENCH_OUT; the worker's venv is never touched. BENCH_COHERE_PYTHON names a ready one instead.
case " $ARMS " in *" asr "*) wants_asr=1 ;; *) wants_asr=0 ;; esac
if [ "$wants_asr" = 1 ] && [ -z "${BENCH_COHERE_PYTHON:-}" ]; then
	COHERE_VENV="${BENCH_OUT:-$HOME/encore-bench-models}/venv-cohere"
	if ! "$COHERE_VENV/bin/python" -c "import transformers, torch, soundfile" >/dev/null 2>&1; then
		command -v uv >/dev/null 2>&1 || die "missing uv on PATH (needed for Cohere Transcribe's own venv)"
		say "Cohere Transcribe's own venv (transformers 5.27.1), apart from the worker's"
		uv venv -q --allow-existing --python 3.12 "$COHERE_VENV" || die "could not create $COHERE_VENV"
		uv pip install -q --python "$COHERE_VENV/bin/python" \
			"transformers==5.27.1" "torch==2.15.0" "numpy==2.5.5" "soundfile==0.14.0" ||
			die "could not install Cohere Transcribe's venv"
	fi
	export BENCH_COHERE_PYTHON="$COHERE_VENV/bin/python"
fi

say "bench songs: the artist's stems, then each song's references"
"$PY" docs/benchmarks/fetch.py || die "could not fetch the bench stems (docs/benchmarks/README.md)"
(cd docs/benchmarks/stem-separation/scripts && "$PY" prepare.py --skip-download tfr-chosen tfr-flyaway tfr-mayday) ||
	die "prepare.py could not build the references"

clip=()
[ -n "${BENCH_CLIP:-}" ] && clip=(--clip "$BENCH_CLIP")
# Each arm runs on its own: one whose dataset is not on this machine prints a SKIPPED line saying what to
# fetch and how (exit 4), a refused one exits 2, and whatever happens the next arm runs.
BENCH_SKIP_LOG="$(mktemp)"
export BENCH_SKIP_LOG
trap 'rm -f "$BENCH_SKIP_LOG"' EXIT
ran="" skipped="" refused="" failed=""
cd worker
for arm in $ARMS; do
	say "arm: $arm${BENCH_CLIP:+ (dry run: ${BENCH_CLIP} s clips)}"
	code=0
	# ${clip[@]+...}: macOS's bash 3.2 calls an empty array unbound under `set -u`.
	"$PY" "$HERE/bench_models.py" "$arm" ${clip[@]+"${clip[@]}"} || code=$?
	# Only the refused arms count as refused on exit 2; a runnable arm's 2 (a refused download, a bad
	# BENCH_CLIP) is a failure.
	case "$code:$arm" in
	0:*) ran="$ran $arm" ;;
	4:*) skipped="$skipped $arm" ;;
	2:sep-cpu | 2:sep-ceiling) refused="$refused $arm" ;;
	*) failed="$failed $arm(exit $code)" ;;
	esac
done

say "summary"
echo "ran:${ran:- none}"
echo "skipped:${skipped:- none}"
[ -s "$BENCH_SKIP_LOG" ] && sed 's/^bench-models: SKIPPED /  /' "$BENCH_SKIP_LOG"
echo "refused:${refused:- none}"
echo "failed:${failed:- none}"
[ -z "$failed" ] || exit 1
# Asked only for refused arms: exit 2, so a refusal is never read as a pass.
[ -n "$ran$skipped" ] || [ -z "$refused" ] || exit 2
exit 0
