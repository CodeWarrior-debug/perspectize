#!/usr/bin/env bash
# Tests deadcode-check.sh against canned tool output, in a throwaway copy without origin/main.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/backend/scripts"
cp "$here/deadcode-check.sh" "$tmp/backend/scripts/"
git -C "$tmp" init -q
out="$tmp/out"
fail=0

expect() { # name, wanted exit, args...
	local name="$1" want="$2" got
	shift 2
	DEADCODE_OUTPUT="$out" bash "$tmp/backend/scripts/deadcode-check.sh" "$@" >"$tmp/log" 2>&1
	got=$?
	if [ "$got" -eq "$want" ]; then echo "ok   $name"; else echo "FAIL $name (exit $got, wanted $want)"; cat "$tmp/log"; fail=1; fi
}

echo 'a.go:1:6: unreachable func: Old' >"$out"
expect "missing baseline fails" 2
expect "update writes the baseline" 0 --update
expect "known finding passes" 0
echo 'a.go:90:6: unreachable func: Old' >"$out"
expect "a moved line is the same finding" 0
printf 'a.go:1:6: unreachable func: Old\na.go:9:6: unreachable func: Planted\n' >"$out"
expect "new dead function fails" 1
: >"$out"
expect "stale baseline entry fails" 1
echo 'panic: boom' >"$out"
expect "unreadable output fails" 2

allow="$tmp/backend/.deadcode-allow.txt"
: >"$out"
expect "update empties the baseline" 0 --update
expect "empty baseline and no findings passes" 0
echo 'a.go:1:6: unreachable func: Seam' >"$out"
printf '# seams\na.go | Seam | tests inject the clock\n' >"$allow"
expect "allowed function passes" 0
echo 'a.go | Seam' >"$allow"
expect "allow entry without a reason fails" 2
echo 'a.go | Seam | tests inject the clock' >"$allow"
: >"$out"
expect "stale allow entry fails" 1
rm "$allow"
echo 'a.go:1:6: unreachable func: Old' >"$out"
expect "update restores the baseline" 0 --update

# With a baseline on origin/main, a line added to it fails even when it matches the code.
git -C "$tmp" add -A
git -C "$tmp" -c user.name=t -c user.email=t@example.com commit -qm base
git -C "$tmp" update-ref refs/remotes/origin/main HEAD
printf 'a.go:1:6: unreachable func: Old\na.go:9:6: unreachable func: Planted\n' >"$out"
expect "update still rewrites" 0 --update
expect "a grown baseline fails" 1

exit "$fail"
