#!/usr/bin/env node
// Comment gate. Moving an existing comment is not adding one.
//   no-new-comments.mjs --staged                   block new comments in the index (pre-commit)
//   no-new-comments.mjs --range <base> <tip>       block new comments between two commits (pre-push)
//   no-new-comments.mjs --touched <base> <tip>     block old comments left in files the work touches
//   no-new-comments.mjs --comments-only <commit>   fail if the commit changes anything but comments
//   --strict                                       also block *TEMP* learning comments
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const argv = process.argv.slice(2);
const strict = argv.includes('--strict');
const args = argv.filter((a) => a !== '--strict');

const git = (...a) =>
	execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

const root = git('rev-parse', '--show-toplevel').trim();
process.chdir(root);

const [mode, ...revs] = args;
const arity = { '--staged': 0, '--range': 2, '--touched': 2, '--comments-only': 1 };
if (arity[mode] !== revs.length) {
	console.error('usage: no-new-comments.mjs [--strict] --staged | --range <b> <t> | --touched <b> <t> | --comments-only <c>');
	process.exit(2);
}

function inScope(f) {
	if (/(^|\/)(node_modules|generated|vendor)\//.test(f)) return false;
	if (/models_gen\.go$|\.gen\.(go|ts)$/.test(f)) return false;
	if (f.startsWith('frontend/src/lib/components/ui/')) return false;
	return /^backend\/.*\.(go|sql)$/.test(f) || /^frontend\/(src|tests)\/.*\.(ts|js|mjs|cjs|svelte|css)$/.test(f);
}

// Comments for languages whose strings are simple enough to scan directly.
function lex(src, lang) {
	const out = [];
	let i = 0;
	let line = 1;
	const advance = (to) => {
		for (; i < to; i++) if (src[i] === '\n') line++;
	};
	const until = (needle, from) => {
		const at = src.indexOf(needle, from);
		return at < 0 ? src.length : at + needle.length;
	};
	const push = (end) => {
		const start = i;
		const startLine = line;
		advance(end);
		out.push({ raw: src.slice(start, end), start, line: startLine });
	};
	while (i < src.length) {
		const c = src[i];
		const two = src.substr(i, 2);
		if (two === '/*') push(until('*/', i + 2));
		else if ((lang === 'go' && two === '//') || (lang === 'sql' && two === '--')) {
			const nl = src.indexOf('\n', i);
			push(nl < 0 ? src.length : nl);
		} else if (lang === 'go' && c === '`') advance(until('`', i + 1));
		else if (c === '"' || c === "'") {
			let j = i + 1;
			while (j < src.length && src[j] !== c) j += lang !== 'sql' && src[j] === '\\' ? 2 : 1;
			advance(j + 1);
		} else if (lang === 'sql' && c === '$') {
			const tag = /^\$[A-Za-z_]*\$/.exec(src.slice(i, i + 64));
			advance(tag ? until(tag[0], i + tag[0].length) : i + 1);
		} else advance(i + 1);
	}
	return out;
}

let frontendRequire;
function fe(name) {
	frontendRequire ??= createRequire(path.join(root, 'frontend/package.json'));
	try {
		return frontendRequire(name);
	} catch {
		console.error(`no-new-comments: cannot load ${name}. Run: pnpm --dir frontend install`);
		process.exit(2);
	}
}

function parsed(src, file) {
	const tsParser = fe('@typescript-eslint/parser');
	const out = [];
	const add = (n) => out.push({ raw: src.slice(n.range[0], n.range[1]), start: n.range[0], line: n.loc.start.line });
	if (!file.endsWith('.svelte')) {
		tsParser.parse(src, { comment: true, loc: true, range: true, filePath: file }).comments.forEach(add);
		return out;
	}
	const { ast } = fe('svelte-eslint-parser').parseForESLint(src, { parser: tsParser, filePath: file });
	ast.comments.forEach(add);
	const seen = new Set();
	(function walk(n) {
		if (!n || typeof n.type !== 'string' || seen.has(n)) return;
		seen.add(n);
		if (n.type === 'SvelteHTMLComment') add(n);
		if (n.type === 'SvelteStyleElement') {
			const text = src.slice(n.range[0], n.range[1]);
			for (const m of text.matchAll(/\/\*[\s\S]*?\*\//g)) {
				const start = n.range[0] + m.index;
				out.push({ raw: m[0], start, line: src.slice(0, start).split('\n').length });
			}
		}
		for (const [key, value] of Object.entries(n)) {
			if (key === 'parent' || key === 'comments' || key === 'tokens') continue;
			for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === 'object') walk(child);
		}
	})(ast);
	return out.sort((a, b) => a.start - b.start);
}

function comments(src, file) {
	if (file.endsWith('.go')) return lex(src, 'go');
	if (file.endsWith('.sql')) return lex(src, 'sql');
	if (file.endsWith('.css')) return lex(src, 'css');
	return parsed(src, file);
}

const body = (s) =>
	s
		.replace(/^\s*(<!--|\/\*+|\/\/+|--|\*(?!\/))/, '')
		.replace(/(-->|\*+\/)\s*$/, '')
		.trim()
		.replace(/\s+/g, ' ');

const JS_DIRECTIVE =
	/^(eslint\b|eslint-|@ts-(expect-error|ignore|check|nocheck)|svelte-ignore|prettier-ignore|(v8|c8|istanbul) ignore|@vite-ignore|@vitest-environment|vitest-environment|Stryker (disable|restore)|jscpd:ignore|[#@]__PURE__|webpackIgnore)/;

function isDirective(c, file) {
	if (file.endsWith('.go')) return /^\/\/(go:|nolint|export |line |lint:| \+build)/.test(c.raw);
	if (file.endsWith('.sql')) return false;
	if (/^\/\/\/\s*<reference/.test(c.raw)) return true;
	if (/\.(js|mjs|cjs)$/.test(file) && c.raw.startsWith('/**') && /@(type|typedef|param|returns)\b/.test(c.raw)) return true;
	return JS_DIRECTIVE.test(body(c.raw));
}

// A run of comments on consecutive lines of their own is one block, so one marker covers it.
function blocks(list, src) {
	const out = [];
	let prevEnd = -2;
	let prevOwn = false;
	for (const c of list) {
		const own = src.slice(src.lastIndexOf('\n', c.start - 1) + 1, c.start).trim() === '';
		if (own && prevOwn && c.line <= prevEnd + 1) out.at(-1).push(c);
		else out.push([c]);
		prevEnd = c.line + c.raw.split('\n').length - 1;
		prevOwn = own;
	}
	return out;
}

function blockExempt(block, file) {
	const text = block.map((c) => c.raw).join('\n');
	if (/https?:\/\/[^\s)]+/.test(text)) return true; // a constraint outside this repo
	if (/\b(why-ok|history-ok|hex-ok):\s*\S/.test(text)) return true;
	if (!strict && text.includes('*TEMP*')) return true;
	if (file.endsWith('_test.go') && /^\/\/\s*(Unordered )?[Oo]utput:/.test(block[0].raw)) return true;
	// Migrations are applied by hand, so the operator header at the top of one stays.
	if (file.startsWith('backend/migrations/') && block[0].line === 1) return true;
	return false;
}

const show = (rev, file) => {
	try {
		return git('show', `${rev}:${file}`);
	} catch {
		return null;
	}
};

const generated = (src) => /^\/\/ Code generated .* DO NOT EDIT\.$/m.test(src);

function addedLines(file) {
	const set = new Set();
	for (const m of git('diff', '-U0', '--no-renames', ...diffArgs, '--', file).matchAll(/^@@ [^+]*\+(\d+)(?:,(\d+))? @@/gm)) {
		const from = Number(m[1]);
		const count = m[2] === undefined ? 1 : Number(m[2]);
		for (let n = from; n < from + count; n++) set.add(n);
	}
	return set;
}

function cannotParse(file, err) {
	console.error(`no-new-comments: cannot parse ${file}: ${err.message}`);
	process.exit(2);
}

const names = (...a) => git(...a, '-z').split('\0').filter(Boolean);

// A directive counts as code, so dropping one is not a comment-only change.
function codeOnly(src, file) {
	let out = '';
	let at = 0;
	for (const c of comments(src, file)) {
		if (isDirective(c, file)) continue;
		out += src.slice(at, c.start);
		at = c.start + c.raw.length;
	}
	return (out + src.slice(at))
		.split('\n')
		.map((l) => l.trim().replace(/\s+/g, ' '))
		.filter((l) => l && l !== '{}')
		.join('\n');
}

function commentsOnly(commit) {
	const bad = names('diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-r', commit).filter((file) => {
		const before = show(`${commit}^`, file);
		const after = show(commit, file);
		if (!inScope(file) || before === null || after === null) return true;
		try {
			return codeOnly(before, file) !== codeOnly(after, file);
		} catch (err) {
			cannotParse(file, err);
		}
	});
	if (bad.length === 0) return 0;
	console.error(`\n${commit.slice(0, 9)} is a comment-trim commit but changes more than comments:`);
	for (const f of bad) console.error(`  ${f}`);
	return 1;
}

// Files changed by ordinary commits. Trim, rename and docs commits do not pull more files in,
// so one rename across many callers does not become a repo-wide trim.
function touched(base, tip) {
	const files = new Set();
	for (const line of git('log', '--no-merges', '--format=%H%x09%s', `${base}..${tip}`).split('\n').filter(Boolean)) {
		const [sha, subject] = line.split('\t');
		if (/^(chore\(comments\)|refactor\(names\)|docs\b)/.test(subject)) continue;
		for (const f of names('diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-r', sha)) files.add(f);
	}

	const left = [];
	for (const file of [...files].sort()) {
		const src = inScope(file) ? show(tip, file) : null;
		if (src === null || generated(src)) continue;
		try {
			for (const block of blocks(comments(src, file), src)) {
				if (blockExempt(block, file)) continue;
				const own = block.filter((c) => !isDirective(c, file) && body(c.raw));
				if (own.length) left.push(`  ${file}:${own[0].line}  ${body(own[0].raw.split('\n').find(body)).slice(0, 90)}`);
			}
		} catch (err) {
			cannotParse(file, err);
		}
	}
	if (left.length === 0) return 0;
	console.error(`\nTouched files still hold ${left.length} untrimmed comment block(s):\n`);
	console.error(left.join('\n'));
	console.error(`
Run the comment-trim skill (.claude/skills/comment-trim/SKILL.md). It commits the
trim, any renames and any docs separately. Push a hotfix without trimming with
SKIP_COMMENT_TRIM=1 git push.`);
	return 1;
}

function added(base, tip) {
	const diffArgs = tip ? [base, tip] : ['--cached', base];
	const addedLines = (file) => {
		const set = new Set();
		for (const m of git('diff', '-U0', '--no-renames', ...diffArgs, '--', file).matchAll(/^@@ [^+]*\+(\d+)(?:,(\d+))? @@/gm)) {
			const from = Number(m[1]);
			const count = m[2] === undefined ? 1 : Number(m[2]);
			for (let n = from; n < from + count; n++) set.add(n);
		}
		return set;
	};

	const existing = new Map();
	const candidates = [];
	for (const file of names('diff', '--name-only', '--no-renames', ...diffArgs)) {
		if (!inScope(file)) continue;
		try {
			const before = show(base, file);
			if (before !== null) {
				for (const c of comments(before, file)) {
					for (const l of c.raw.split('\n').map(body).filter(Boolean)) existing.set(l, (existing.get(l) ?? 0) + 1);
				}
			}
			const after = show(tip, file);
			if (after === null || generated(after)) continue;
			const fresh = addedLines(file);
			for (const block of blocks(comments(after, file), after)) {
				const exempt = blockExempt(block, file);
				for (const c of block) {
					const skip = exempt || isDirective(c, file);
					c.raw.split('\n').forEach((l, n) => {
						const text = body(l);
						if (text) candidates.push({ file, line: c.line + n, text, skip, added: fresh.has(c.line + n) });
					});
				}
			}
		} catch (err) {
			cannotParse(file, err);
		}
	}

	// Untouched lines claim their old comment first, so the report points at the new ones.
	const hits = [];
	for (const c of candidates.sort((a, b) => a.added - b.added)) {
		const left = existing.get(c.text) ?? 0;
		if (left > 0) existing.set(c.text, left - 1);
		else if (!c.skip) hits.push(c);
	}
	if (hits.length === 0) return 0;

	hits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
	console.error('\nNew comments are blocked:\n');
	for (const h of hits.slice(0, 40)) console.error(`  ${h.file}:${h.line}  ${h.text.slice(0, 90)}`);
	if (hits.length > 40) console.error(`  ... and ${hits.length - 40} more`);
	console.error(`
Delete each one, or move the reason into a name, type, test or lint rule, or into
the commit message. A constraint outside this repo keeps its comment if it links a
URL. Anything else that must stay needs 'why-ok: <reason>' in the comment.`);
	return 1;
}

function stagedBase() {
	try {
		return git('rev-parse', '--verify', '-q', 'HEAD').trim();
	} catch {
		return git('hash-object', '-t', 'tree', '/dev/null').trim();
	}
}

const run = {
	'--staged': () => added(stagedBase(), ''),
	'--range': added,
	'--touched': touched,
	'--comments-only': commentsOnly,
};
process.exitCode = run[mode](...revs);
