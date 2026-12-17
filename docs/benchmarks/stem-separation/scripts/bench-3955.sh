#!/usr/bin/env bash
# #3955: MLX melband-kim-vocal-2 against bs-roformer-1297 on the 3 fixed songs, with the correctness checks.
# One command on an Apple Silicon Mac, from the repo root after a `git pull` on main:
#
#   bash docs/benchmarks/stem-separation/scripts/bench-3955.sh
#
# 1. Sets up the worker exactly as dev.sh does (`dev.sh --no-start`: uv sync with the mlx extra, deno, core build).
# 2. Fetches the artist's stems (docs/benchmarks/fetch.py) and builds each song's reference mix (prepare.py).
# 3. Separation: the worker's own separator per engine on each song, warm, timed, checked, SI-SDR scored.
# 4. Alignment: per engine, the worker's own lyric alignment on those vocals (the forced-alignment harness at
#    --level run_align), scored against each song's truth line starts; melband must be equal or better.
# 5. Pick-to-ready: per engine, core + worker via dev.sh on a fresh state folder; each song picked alone.
# 6. Writes results-3955.md (tables + GO/NO-GO) into the results folder, to paste on #3955.
#
# Environment (all optional):
#   BENCH_OUT              results folder (default ~/encore-bench-3955); each run replaces its files
#   BENCH_ENGINES          "roformer melband" (default); "roformer" alone runs off a Mac too
#   BENCH_PHASES           "separate align pick" (default); align reads the separate phase's stems
#   BENCH_ROFORMER_DEVICE  torch device for roformer (default cpu: bs-roformer-infer on MPS is pathological,
#                          see the stem-separation README); the roformer pick's worker runs with ENCORE_DEVICE set to it
#   BENCH_PORT             core's port for the pick phase (default 3955)
#   BENCH_PICK_TIMEOUT     seconds one song may take to reach ready (default 3600)
#
# Takes about 1.5 h on an M1 Pro, most of it roformer on CPU; alignment adds minutes (its first run downloads
# the alignment and ASR models). Exits non-zero on NO-GO or on any failure.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
HERE="$ROOT/docs/benchmarks/stem-separation/scripts"
OUT="${BENCH_OUT:-$HOME/encore-bench-3955}"
ENGINES="${BENCH_ENGINES:-roformer melband}"
PHASES="${BENCH_PHASES:-separate align pick}"
ROFORMER_DEVICE="${BENCH_ROFORMER_DEVICE:-cpu}"
PORT="${BENCH_PORT:-3955}"
PICK_TIMEOUT="${BENCH_PICK_TIMEOUT:-3600}"
PY="$ROOT/worker/.venv/bin/python"
SONGS=(tfr-chosen tfr-flyaway tfr-mayday)
DEV_PID=""

die() {
	echo "bench-3955: $*" >&2
	exit 1
}
say() { printf '\n=== %s ===\n' "$*"; }
bench() { "$PY" "$HERE/bench_3955.py" "$@"; }

# dev.sh traps TERM and takes its core and worker down with it.
stop_dev() {
	[ -n "$DEV_PID" ] || return 0
	kill -TERM "$DEV_PID" 2>/dev/null || true
	wait "$DEV_PID" 2>/dev/null || true
	DEV_PID=""
}
trap stop_dev EXIT

case " $ENGINES " in
*" melband "*)
	[ "$(uname -s)/$(uname -m)" = Darwin/arm64 ] ||
		die "melband runs on MLX, so this needs an Apple Silicon Mac (BENCH_ENGINES=roformer runs the other half)"
	;;
esac
for engine in $ENGINES; do
	case "$engine" in roformer | melband) ;; *) die "unknown engine in BENCH_ENGINES: $engine" ;; esac
done
for tool in git uv bun curl; do
	command -v "$tool" >/dev/null 2>&1 || die "missing $tool on PATH (the README's setup installs it)"
done
cd "$ROOT"

say "worker deps, deno and core build, as dev.sh sets them up"
bash dev.sh --no-start || die "dev.sh --no-start failed; its output is above"
[ -x "$PY" ] || die "dev.sh made no worker venv at worker/.venv"
case " $ENGINES " in
*" melband "*) "$PY" -c 'import mlx_audio' 2>/dev/null || die "mlx_audio does not import in worker/.venv" ;;
esac

say "bench songs: the artist's stems, then each song's reference mix"
"$PY" docs/benchmarks/fetch.py || die "could not fetch the bench stems (docs/benchmarks/README.md)"
(cd "$HERE" && "$PY" prepare.py --skip-download "${SONGS[@]}") || die "prepare.py could not build the reference mixes"

mkdir -p "$OUT"
# Only the phases that run lose their old results, so BENCH_PHASES=align re-aligns the last run's stems.
# New stems make the old alignment stale, so separate clears both.
for phase in $PHASES; do
	case "$phase" in
	separate) rm -f "$OUT"/sep-*.json "$OUT"/align-*.json ;;
	align | pick) rm -f "$OUT/$phase"-*.json ;;
	*) die "unknown phase in BENCH_PHASES: $phase" ;;
	esac
done
rm -f "$OUT/results-3955.md"
bench machine --out "$OUT"

case " $PHASES " in
*" separate "*)
	for engine in $ENGINES; do
		say "separation: $engine on ${SONGS[*]}"
		bench separate --engine "$engine" --device "$ROFORMER_DEVICE" --out "$OUT" ||
			die "the $engine separation run failed; its output is above"
	done
	;;
esac

case " $PHASES " in
*" align "*)
	for engine in $ENGINES; do
		say "alignment: the shipped lyric alignment on $engine's vocals"
		bench align --engine "$engine" --out "$OUT" || die "the $engine alignment run failed; its output is above"
	done
	;;
esac

case " $PHASES " in
*" pick "*)
	command -v lsof >/dev/null 2>&1 && [ -n "$(lsof -ti:"$PORT" -sTCP:LISTEN 2>/dev/null)" ] &&
		die "port $PORT is taken; stop what holds it or set BENCH_PORT"
	for engine in $ENGINES; do
		say "pick-to-ready: $engine, each song picked alone (log: $OUT/dev-$engine.log)"
		home="$OUT/home-$engine"
		rm -rf "$home"
		bench stage --out "$home/media" --songs "${SONGS[@]}"
		BENCH_KEY="$("$PY" -c 'import secrets; print(secrets.token_urlsafe(24))')"
		export BENCH_KEY
		# Not an array: macOS's bash 3.2 calls an empty one unbound under `set -u`.
		device=""
		[ "$engine" = roformer ] && device="ENCORE_DEVICE=$ROFORMER_DEVICE"
		# shellcheck disable=SC2086 # $device is one NAME=value word, or nothing
		env PORT="$PORT" ENCORE_ADMIN_TOKEN="$BENCH_KEY" $device \
			bash dev.sh --home "$home" >"$OUT/dev-$engine.log" 2>&1 &
		DEV_PID=$!
		bench pick --engine "$engine" --base "http://127.0.0.1:$PORT" --timeout "$PICK_TIMEOUT" --out "$OUT" ||
			die "the $engine pick run failed; see above and $OUT/dev-$engine.log"
		stop_dev
	done
	;;
esac

say "results"
status=0
bench report --out "$OUT" || status=$?
echo
echo "Saved to $OUT/results-3955.md: paste it on #3955."
exit "$status"
