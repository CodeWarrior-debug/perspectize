#!/usr/bin/env bash
# Tests deadcode-check.sh against canned knip reports, in a throwaway copy without origin/main.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/frontend/scripts"
cp "$here/deadcode-check.sh" "$tmp/frontend/scripts/"
git -C "$tmp" init -q
out="$tmp/out"
fail=0

report() { # export names...
	local list="" n
	for n in "$@"; do list="$list{\"name\":\"$n\",\"line\":$RANDOM},"; done
	echo "{\"issues\":[{\"file\":\"src/a.ts\",\"files\":[],\"exports\":[${list%,}]}]}" >"$out"
}
expect() { # name, wanted exit, args...
	local name="$1" want="$2" got
	shift 2
	KNIP_OUTPUT="$out" bash "$tmp/frontend/scripts/deadcode-check.sh" "$@" >"$tmp/log" 2>&1
	got=$?
	if [ "$got" -eq "$want" ]; then echo "ok   $name"; else echo "FAIL $name (exit $got, wanted $want)"; cat "$tmp/log"; fail=1; fi
}

report old
expect "missing baseline fails" 2
expect "update writes the baseline" 0 --update
report old
expect "known finding passes, whatever its line" 0
report old planted
expect "new unused export fails" 1
report
expect "stale baseline entry fails" 1
echo 'Error: boom' >"$out"
expect "unreadable report fails" 2

# With a baseline on origin/main, a line added to it fails even when it matches the code.
git -C "$tmp" add -A
git -C "$tmp" -c user.name=t -c user.email=t@example.com commit -qm base
git -C "$tmp" update-ref refs/remotes/origin/main HEAD
report old planted
expect "update still rewrites" 0 --update
expect "a grown baseline fails" 1

exit "$fail"
