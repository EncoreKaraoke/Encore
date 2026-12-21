#!/usr/bin/env bash
# #4679: Cohere Transcribe in float16 on an NVIDIA card against whisper base, to set the worker's VRAM gate.
# One command on the Linux (or WSL2) box with the card, from the repo root after a `git pull` on main:
#
#   bash docs/benchmarks/asr-cuda/bench-cohere-cuda.sh
#
# 1. Sets up the worker as dev.sh does (`dev.sh --no-start`: the CUDA wheels when nvidia-smi sees the card).
# 2. Fetches the 3 fixed songs' stems (docs/benchmarks/fetch.py, prepare.py) and the Jamendo 20 (a git clone
#    of f90/jamendolyrics, jamendo.py, then each song's vocals separated by htdemucs on the card).
# 3. vram: the worker's Cohere alone on the 3 songs' vocals at batch 1, 2 and 4, the card's peak and the time.
# 4. Per engine (whisper, then Cohere at the batch that fits beside the whisper worker): the Jamendo 20 WER,
#    then pick-to-ready through core + worker (dev.sh on a fresh state folder), each song picked alone, the
#    card's peak read throughout and the published lyrics scored against each song's truth lines.
# 5. Writes results-cohere-cuda.md with the GO/NO-GO line and, on GO, the two numbers to set in
#    worker/encore_worker/host/hardware.py. Paste it on #4679.
#
# Environment (all optional):
#   BENCH_OUT           results folder (default ~/encore-bench-cohere-cuda); each run replaces its files
#   ENCORE_BENCH_ROOT   where the Jamendo corpus lives (default $BENCH_OUT/bench-root)
#   BENCH_PORT          core's port for the pick phase (default 4679)
#   BENCH_PICK_TIMEOUT  seconds one song may take to reach ready (default 3600)
#
# Takes about 30-45 min on an RTX 3080, most of it the first model downloads (Cohere is 4.3 GB). Exits
# non-zero on NO-GO or on any failure.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
HERE="$ROOT/docs/benchmarks/asr-cuda"
OUT="${BENCH_OUT:-$HOME/encore-bench-cohere-cuda}"
export ENCORE_BENCH_ROOT="${ENCORE_BENCH_ROOT:-$OUT/bench-root}"
PORT="${BENCH_PORT:-4679}"
PICK_TIMEOUT="${BENCH_PICK_TIMEOUT:-3600}"
PY="$ROOT/worker/.venv/bin/python"
SONGS=(tfr-chosen tfr-flyaway tfr-mayday)
DEV_PID=""

die() {
	echo "bench-cohere-cuda: $*" >&2
	exit 1
}
say() { printf '\n=== %s ===\n' "$*"; }
bench() { (cd "$ROOT/worker" && "$PY" "$HERE/bench_cohere_cuda.py" "$@"); }

stop_dev() {
	[ -n "$DEV_PID" ] || return 0
	kill -TERM "$DEV_PID" 2>/dev/null || true
	wait "$DEV_PID" 2>/dev/null || true
	DEV_PID=""
}
trap stop_dev EXIT

[ "$(uname -s)" = Linux ] || die "this needs Linux or WSL2 with the NVIDIA card"
timeout 10 nvidia-smi -L >/dev/null 2>&1 || die "nvidia-smi sees no card"
for tool in git uv bun curl ffmpeg; do
	command -v "$tool" >/dev/null 2>&1 || die "missing $tool on PATH (the README's setup installs it)"
done
cd "$ROOT"

say "worker deps (CUDA wheels), deno and core build, as dev.sh sets them up"
bash dev.sh --no-start || die "dev.sh --no-start failed; its output is above"
"$PY" -c 'import torch, sys; sys.exit(0 if torch.cuda.is_available() else 1)' ||
	die "torch in worker/.venv sees no CUDA card: check ENCORE_TORCH_EXTRA (cu128) and the driver"

say "bench songs: the 3 fixed songs' stems and reference mixes"
"$PY" docs/benchmarks/fetch.py || die "could not fetch the bench stems (docs/benchmarks/README.md)"
(cd docs/benchmarks/stem-separation/scripts && "$PY" prepare.py --skip-download "${SONGS[@]}") ||
	die "prepare.py could not build the reference mixes"

say "Jamendo 20: truth from f90/jamendolyrics, vocals separated by htdemucs on the card"
mkdir -p "$ENCORE_BENCH_ROOT"
[ -d "$ENCORE_BENCH_ROOT/jamendolyrics" ] ||
	git clone --depth 1 https://github.com/f90/jamendolyrics "$ENCORE_BENCH_ROOT/jamendolyrics"
(cd worker && "$PY" ../docs/benchmarks/forced-alignment/scripts/jamendo.py)
for dir in "$ENCORE_BENCH_ROOT"/jamendo/*/; do
	[ -f "$dir/mix/vocals.wav" ] && continue
	sep="$(mktemp -d)"
	"$PY" -m demucs.separate -n htdemucs --two-stems=vocals -d cuda -o "$sep" "$dir/mix.mp3"
	mkdir -p "$dir/mix"
	mv "$sep"/htdemucs/*/vocals.wav "$dir/mix/vocals.wav"
	rm -rf "$sep"
done

mkdir -p "$OUT"
rm -f "$OUT"/machine.json "$OUT"/vram.json "$OUT"/wer-*.json "$OUT"/pick-*.json "$OUT/results-cohere-cuda.md"
bench machine --out "$OUT"

say "vram: Cohere alone at batch 1, 2 and 4"
bench vram --out "$OUT" || die "the vram run failed; its output is above"

for engine in whisper cohere; do
	batch=1
	[ "$engine" = cohere ] && batch="$(bench batch --out "$OUT")"
	say "$engine (Cohere batch $batch): the Jamendo 20 WER"
	bench wer --engine "$engine" --batch "$batch" --out "$OUT" || die "the $engine WER run failed"

	say "$engine: pick-to-ready, each song picked alone (log: $OUT/dev-$engine.log)"
	command -v lsof >/dev/null 2>&1 && [ -n "$(lsof -ti:"$PORT" -sTCP:LISTEN 2>/dev/null)" ] &&
		die "port $PORT is taken; stop what holds it or set BENCH_PORT"
	home="$OUT/home-$engine"
	rm -rf "$home"
	(cd docs/benchmarks/stem-separation/scripts && "$PY" bench_3955.py stage --out "$home/media" --songs "${SONGS[@]}")
	BENCH_KEY="$("$PY" -c 'import secrets; print(secrets.token_urlsafe(24))')"
	export BENCH_KEY
	# What the card holds before the worker starts, so the pick's peak is the worker's alone.
	idle="$(bench card --out "$OUT")"
	# Core on loopback only: the bench needs no phone on the Wi-Fi.
	env HOST=127.0.0.1 PORT="$PORT" ENCORE_ADMIN_TOKEN="$BENCH_KEY" ENCORE_DEVICE=cuda \
		ENCORE_ASR_ENGINE="$engine" ENCORE_COHERE_BATCH="$batch" \
		bash dev.sh --home "$home" >"$OUT/dev-$engine.log" 2>&1 &
	DEV_PID=$!
	bench pick --engine "$engine" --batch "$batch" --base "http://127.0.0.1:$PORT" --home "$home" \
		--idle "$idle" --timeout "$PICK_TIMEOUT" --out "$OUT" ||
		die "the $engine pick run failed; see above and $OUT/dev-$engine.log"
	stop_dev
done

say "results"
status=0
bench report --out "$OUT" || status=$?
echo
echo "Saved to $OUT/results-cohere-cuda.md: paste it on #4679."
exit "$status"
