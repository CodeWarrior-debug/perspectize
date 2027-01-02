#!/bin/sh
# Self-test for .hooks/no-new-comments.mjs. Run: sh .hooks/test-no-new-comments.sh
# Needs frontend/node_modules (pnpm --dir frontend install).

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
WORK=$(mktemp -d)
FAILURES=0
trap 'rm -rf "$WORK"' EXIT

cd "$WORK" || exit 1
git init -q -b main .
git config user.email t@example.com
git config user.name Test
mkdir -p backend/migrations frontend/src .hooks
cp "$SCRIPT_DIR/no-new-comments.mjs" .hooks/
printf '{}\n' > frontend/package.json
ln -s "$REPO_ROOT/frontend/node_modules" frontend/node_modules
printf 'package a\n\n// Old stays.\nfunc A() {}\n' > backend/a.go
git add backend frontend/package.json
git commit -q -m init

expect() { # <exit code> <name> <file> <content> [extra flag]
    want=$1 name=$2 file=$3
    mkdir -p "$(dirname "$file")"
    printf '%b' "$4" > "$file" || exit 1
    git add "$file" || exit 1
    node .hooks/no-new-comments.mjs ${5:-} --staged >/dev/null 2>&1
    got=$?
    if [ "$got" = "$want" ]; then echo "ok   $name"; else echo "FAIL $name (want $want, got $got)"; FAILURES=$((FAILURES + 1)); fi
    git reset -q --hard
}

A='package a\n\n// Old stays.\nfunc A() {}\n'
expect 1 "new Go comment" backend/a.go "$A// narrates\nfunc B() {}\n"
expect 1 "trailing Go comment" backend/a.go "$A\nvar x = 1 // one\n"
expect 0 "moving a comment" backend/a.go 'package a\n\nfunc B() {}\n\n// Old stays.\nfunc A() {}\n'
expect 1 "duplicating a comment" backend/a.go "$A\n// Old stays.\nfunc B() {}\n"
expect 0 "slashes inside strings" backend/a.go "$A\nvar u = \"//x\"\nvar r = \`\n// not a comment\n\`\n"
expect 0 "go directive" backend/a.go "$A\n//go:generate echo\n"
expect 0 "URL covers its block" backend/a.go "$A\n// Upstream bug:\n// https://example.com/1\nfunc B() {}\n"
expect 0 "why-ok marker" backend/a.go "$A\n// why-ok: lock order\nfunc B() {}\n"
expect 0 "TEMP at commit" backend/a.go "$A\n// *TEMP* defer\n"
expect 1 "TEMP when strict" backend/a.go "$A\n// *TEMP* defer\n" --strict
expect 1 "TS comment" frontend/src/x.ts 'const a = 1; // one\n'
expect 0 "TS template literal" frontend/src/x.ts 'const a = `\n// text\n`;\n'
expect 0 "TS directive" frontend/src/x.ts '// @ts-expect-error -- untyped\nfoo();\n'
expect 1 "Svelte markup comment" frontend/src/x.svelte '<!-- header -->\n<p>hi</p>\n'
expect 1 "Svelte style comment" frontend/src/x.svelte '<style>\n/* red */\np { color: red; }\n</style>\n'
expect 0 "svelte-ignore" frontend/src/x.svelte '<!-- svelte-ignore a11y_autofocus -->\n<input autofocus />\n'
expect 0 "Svelte text with slashes" frontend/src/x.svelte "<p>don't // stop</p>\n"
expect 1 "SQL comment" backend/migrations/1.up.sql 'SELECT 1;\n-- later\n'
expect 0 "migration header" backend/migrations/1.up.sql '-- Apply after 000045.\nSELECT 1;\n'

check() { # <exit code> <name> <args...>
    want=$1 name=$2
    shift 2
    node .hooks/no-new-comments.mjs "$@" >/dev/null 2>&1
    got=$?
    if [ "$got" = "$want" ]; then echo "ok   $name"; else echo "FAIL $name (want $want, got $got)"; FAILURES=$((FAILURES + 1)); fi
}

commit() { # <content> <message>
    printf '%b' "$1" > backend/a.go
    git commit -q -am "$2"
}

base=$(git rev-parse HEAD)
commit "$A\nvar x = 1\n" "feat: add x"
check 1 "old comment left in a touched file" --touched "$base" HEAD
commit 'package a\n\nfunc A() {}\n\nvar x = 1\n' "chore(comments): trim a.go"
check 0 "trimmed file passes" --touched "$base" HEAD
check 0 "trim commit is comments only" --comments-only HEAD
commit 'package a\n\nfunc A() {}\n\nvar x = 2\n' "chore(comments): sneaks code"
check 1 "code change in a trim commit" --comments-only HEAD
git reset -q --hard "$base"
commit 'package a\n\n// Old stays.\nfunc Renamed() {}\n' "refactor(names): A"
check 0 "rename commit pulls in no trimming" --touched "$base" HEAD

[ "$FAILURES" = 0 ] && echo "all passed" || { echo "$FAILURES failed"; exit 1; }
