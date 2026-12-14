#!/usr/bin/env bash
# #4679: the 3 fixed songs queued at once through core + worker, once per worker setting, timed to all ready,
# with peak memory and swap. One command, from the repo root after a `git pull` on main:
#
#   bash docs/benchmarks/model-survey/bench-queue.sh
#
# By default it runs ENCORE_WORKER_CONCURRENCY=1 then =2: on a Mac that settles whether mps should run two
# jobs at once (whisper and alignment are on the CPU there, only separation is on the GPU). Each setting is
# one word of BENCH_SETTINGS, its variables joined by commas, e.g. on a CUDA box:
#
#   BENCH_SETTINGS="ENCORE_ASR_BATCH=4 ENCORE_ASR_BATCH=8 ENCORE_ASR_BATCH=16" bash .../bench-queue.sh
#
# 1. Sets up the worker as dev.sh does (`dev.sh --no-start`), unless BENCH_SETUP=0.
# 2. Fetches the 3 fixed songs' stems (docs/benchmarks/fetch.py) and builds their reference mixes.
# 3. Per setting: core + worker via dev.sh on a fresh state folder, all 3 songs requested together.
# 4. Writes results-queue.md into the results folder, to paste on #4679.
#
# Environment (all optional):
#   BENCH_OUT       results folder (default ~/encore-bench-queue); each run replaces its files
#   BENCH_SETTINGS  the settings, as above (default "ENCORE_WORKER_CONCURRENCY=1 ENCORE_WORKER_CONCURRENCY=2")
#   BENCH_PORT      core's port (default 4679)
#   BENCH_TIMEOUT   seconds the 3 songs may take (default 5400)
#   BENCH_SETUP     0 skips dev.sh's setup (a venv and core build that are already there)
#
# About 30-40 min a setting on an M-series Mac. Exits non-zero if a song is not ready.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
HERE="$ROOT/docs/benchmarks/model-survey"
SEP="$ROOT/docs/benchmarks/stem-separation/scripts"
OUT="${BENCH_OUT:-$HOME/encore-bench-queue}"
SETTINGS="${BENCH_SETTINGS:-ENCORE_WORKER_CONCURRENCY=1 ENCORE_WORKER_CONCURRENCY=2}"
PORT="${BENCH_PORT:-4679}"
TIMEOUT="${BENCH_TIMEOUT:-5400}"
PY="$ROOT/worker/.venv/bin/python"
DEV_PID=""

die() {
	echo "bench-queue: $*" >&2
	exit 1
}
say() { printf '\n=== %s ===\n' "$*"; }

# dev.sh traps TERM and takes its core and worker down with it.
stop_dev() {
	[ -n "$DEV_PID" ] || return 0
	kill -TERM "$DEV_PID" 2>/dev/null || true
	wait "$DEV_PID" 2>/dev/null || true
	DEV_PID=""
}
trap stop_dev EXIT

cd "$ROOT"
if [ "${BENCH_SETUP:-1}" != 0 ]; then
	for tool in git uv bun curl; do
		command -v "$tool" >/dev/null 2>&1 || die "missing $tool on PATH (the README's setup installs it)"
	done
	say "worker deps, deno and core build, as dev.sh sets them up"
	bash dev.sh --no-start || die "dev.sh --no-start failed; its output is above"
fi
[ -x "$PY" ] || die "no worker venv at $PY (run without BENCH_SETUP=0)"
command -v lsof >/dev/null 2>&1 && [ -n "$(lsof -ti:"$PORT" -sTCP:LISTEN 2>/dev/null)" ] &&
	die "port $PORT is taken; stop what holds it or set BENCH_PORT"

say "bench songs: the artist's stems, then each song's reference mix"
"$PY" docs/benchmarks/fetch.py || die "could not fetch the bench stems (docs/benchmarks/README.md)"
(cd "$SEP" && "$PY" prepare.py --skip-download tfr-chosen tfr-flyaway tfr-mayday) ||
	die "prepare.py could not build the reference mixes"

mkdir -p "$OUT"
rm -f "$OUT"/pick-*.json "$OUT/results-queue.md"
n=0
for setting in $SETTINGS; do
	n=$((n + 1))
	say "setting $n: $setting (log: $OUT/dev-$n.log)"
	home="$OUT/home-$n"
	rm -rf "$home"
	(cd "$SEP" && "$PY" bench_3955.py stage --out "$home/media")
	BENCH_KEY="$("$PY" -c 'import secrets; print(secrets.token_urlsafe(24))')"
	export BENCH_KEY
	# shellcheck disable=SC2046 # one NAME=value word per variable of the setting
	env PORT="$PORT" ENCORE_ADMIN_TOKEN="$BENCH_KEY" $(echo "$setting" | tr ',' ' ') \
		bash dev.sh --home "$home" >"$OUT/dev-$n.log" 2>&1 &
	DEV_PID=$!
	"$PY" "$HERE/bench_queue.py" pick --label "$setting" --base "http://127.0.0.1:$PORT" \
		--timeout "$TIMEOUT" --root "$DEV_PID" --out "$OUT" ||
		die "the $setting run failed; see above and $OUT/dev-$n.log"
	stop_dev
done

say "results"
"$PY" "$HERE/bench_queue.py" report --out "$OUT"
echo
echo "Saved to $OUT/results-queue.md: paste it on #4679."
