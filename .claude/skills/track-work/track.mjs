#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const USAGE = `usage: track.mjs <command>
  new TITLE [--goal TEXT]   claim the next phase number and add the phase to the roadmap
  plan PHASE                print where the phase's next plan goes
  status [--all]            list open plans and their tasks (--all: finished ones too)
  done PLAN [--pr N] [--force]
                            write the plan's summary, which marks it done once merged
  check                     say which of this branch's plans are finished`;

class UserError extends Error {}
const fail = (message) => {
	throw new UserError(message);
};

const git = (args, options = {}) =>
	execFileSync('git', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...options }).trimEnd();
const gitOrNull = (args) => {
	try {
		return git(args);
	} catch {
		return null;
	}
};

const root = gitOrNull(['rev-parse', '--show-toplevel']);
const inRepo = (...parts) => path.join(root, ...parts);
const PHASES = '.planning/phases';
const ROADMAP = '.planning/ROADMAP.md';

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const canonical = (phase) => phase.split('.').map(Number).join('.');
const padded = (phase) => phase.replace(/^\d+/, (digits) => digits.padStart(2, '0'));

function parseArgs(argv, { flags = [], values = [], words }) {
	const options = {};
	const positional = [];
	for (let i = 0; i < argv.length; i++) {
		const name = argv[i].replace(/^--/, '');
		if (!argv[i].startsWith('--')) positional.push(argv[i]);
		else if (flags.includes(name)) options[name] = true;
		else if (values.includes(name) && argv[i + 1] !== undefined) options[name] = argv[++i];
		else fail(USAGE);
	}
	if (positional.length !== words) fail(USAGE);
	return { options, positional };
}

function phaseFolders() {
	const dir = inRepo(PHASES);
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => ({ name: entry.name, phase: entry.name.match(/^(\d+(?:\.\d+)*)-/)?.[1] }))
		.filter((folder) => folder.phase);
}

function findFolder(phase) {
	if (!/^\d+(\.\d+)*$/.test(phase)) fail(`not a phase number: ${phase}`);
	const matches = phaseFolders().filter((folder) => canonical(folder.phase) === canonical(phase));
	if (matches.length === 0) fail(`no folder for phase ${phase} in ${PHASES}`);
	if (matches.length > 1) fail(`phase ${phase} has more than one folder: ${matches.map((folder) => folder.name).join(', ')}`);
	return matches[0];
}

function plansIn(folder) {
	return readdirSync(inRepo(PHASES, folder.name))
		.map((file) => file.match(/^(\d+(?:\.\d+)*)-(\d+)-PLAN\.md$/))
		.filter(Boolean)
		.map(([file, phase, number]) => ({ id: `${phase}-${number}`, folder: folder.name, file, number }))
		.sort((a, b) => a.number - b.number);
}

const allPlans = () =>
	phaseFolders()
		.sort((a, b) => a.phase.localeCompare(b.phase, 'en', { numeric: true }))
		.flatMap(plansIn);

function findPlan(id) {
	const parts = id.match(/^(\d+(?:\.\d+)*)-(\d+)$/);
	if (!parts) fail(`not a plan ID: ${id} (expected something like 26-01)`);
	const plan = plansIn(findFolder(parts[1])).find((candidate) => Number(candidate.number) === Number(parts[2]));
	return plan ?? fail(`no plan file for ${id}`);
}

const planPath = (plan) => path.posix.join(PHASES, plan.folder, plan.file);
const summaryPath = (plan) => planPath(plan).replace(/-PLAN\.md$/, '-SUMMARY.md');

function outsideCodeBlocks(text) {
	let fence = null;
	return text.split('\n').filter((line) => {
		const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
		if (fence) {
			if (mark?.startsWith(fence)) fence = null;
			return false;
		}
		fence = mark ?? null;
		return !fence;
	});
}

function readPlan(plan) {
	const lines = outsideCodeBlocks(read(inRepo(planPath(plan))));
	const first = lines.join('\n').replace(/^---\n[\s\S]*?\n---\n/, '').trimStart().split('\n')[0];
	const title = first.startsWith('# ') ? first.slice(2).replace(/ Implementation Plan$/, '').trim() : plan.folder.replace(/^[\d.]+-/, '').replaceAll('-', ' ');
	const tasks = lines
		.map((line) => line.match(/^#{2,4} Task (\d+):\s*(.+)$/))
		.filter(Boolean)
		.map(([, number, name]) => ({ number, name: name.trim() }));
	return { title, tasks };
}

function readLedger(plan) {
	const text = read(inRepo('.superpowers/sdd', plan.file.replace(/\.md$/, ''), 'progress.md'));
	const lines = text.split('\n');
	const commits = new Map();
	for (const line of lines) {
		const found = line.match(/^Task (\d+): complete\b(?:.*?\bcommits ([0-9a-f]+\.\.[0-9a-f]+))?/);
		if (found) commits.set(found[1], found[2] ?? '');
	}
	return { exists: text !== '', commits, notes: lines.filter((line) => /Ruling:|minor \(deferred\)/.test(line)) };
}

const currentMilestone = () =>
	read(inRepo('.planning/STATE.md'))
		.match(/^---\n([\s\S]*?)\n---/)?.[1]
		.match(/^milestone:\s*(\S+)/m)?.[1];

const mainBranch = () => {
	const head = gitOrNull(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
	if (head && gitOrNull(['rev-parse', '--verify', '--quiet', head])) return head;
	const remote = gitOrNull(['ls-remote', '--symref', 'origin', 'HEAD'])?.match(/^ref: refs\/heads\/(\S+)/)?.[1];
	return `origin/${remote ?? 'main'}`;
};
const phaseNumbers = (text, pattern) => [...text.matchAll(pattern)].map((match) => Number(match[1]));

function claimedNumbers() {
	try {
		return phaseNumbers(git(['ls-remote', 'origin', 'refs/phases/*']), /refs\/phases\/(\d+)$/gm);
	} catch (error) {
		return fail(`could not reach origin: ${String(error.stderr ?? error.message).trim()}`);
	}
}

function claim(number, title) {
	const tree = git(['mktree'], { input: '' });
	const commit = git(['commit-tree', tree, '-m', `Phase ${number}: ${title}`, '-m', randomUUID()]);
	const ref = `refs/phases/${number}`;
	git(['push', '--quiet', `--force-with-lease=${ref}:`, 'origin', `${commit}:${ref}`]);
}

function claimNextNumber(title) {
	const main = mainBranch();
	try {
		const branch = main.replace(/^origin\//, '');
		git(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
	} catch (error) {
		fail(`could not reach origin: ${String(error.stderr ?? error.message).trim()}`);
	}
	const roadmaps = read(inRepo(ROADMAP)) + '\n' + (gitOrNull(['show', `${main}:${ROADMAP}`]) ?? '');
	const folders = (gitOrNull(['ls-tree', '--name-only', main, `${PHASES}/`]) ?? '').replaceAll(`${PHASES}/`, '');
	const known = [
		...phaseNumbers(roadmaps, /^#{2,4}\s*Phase\s+(\d+)/gm),
		...phaseNumbers(folders, /^(\d+)[.-]/gm),
		...phaseFolders().map((folder) => parseInt(folder.phase, 10)),
	];
	for (let attempt = 0; attempt < 20; attempt++) {
		const claimed = claimedNumbers();
		const number = Math.max(0, ...known, ...claimed) + 1;
		try {
			claim(number, title);
			return number;
		} catch (error) {
			if (!claimedNumbers().includes(number)) fail(`could not claim phase ${number} on origin: ${String(error.stderr ?? error.message).trim()}`);
		}
	}
	return fail('could not claim a phase number: too many others are claiming at once');
}

function newPhase(argv) {
	const { options, positional } = parseArgs(argv, { values: ['goal'], words: 1 });
	const title = positional[0].replace(/[\r\n]+/g, ' ').trim();
	const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
	if (!slug) fail('the title needs at least one letter or digit');
	if (!existsSync(inRepo(ROADMAP))) fail(`no ${ROADMAP} here: start one with /gsd-new-milestone`);

	const number = claimNextNumber(title);
	const milestone = currentMilestone();
	const section = [
		`### Phase ${number}: ${title}`,
		'',
		...(options.goal ? [`**Goal:** ${options.goal.replace(/[\r\n]+/g, ' ')}`] : []),
		...(milestone ? [`**Milestone:** ${milestone}`] : []),
		'**Plans:** 0 plans',
		'',
	].join('\n');
	const roadmap = read(inRepo(ROADMAP));
	const progress = roadmap.search(/^## Progress\b/m);
	const updated = progress < 0 ? `${roadmap.trimEnd()}\n\n${section}` : `${roadmap.slice(0, progress)}${section}\n${roadmap.slice(progress)}`;
	const folder = `${padded(String(number))}-${slug}`;
	mkdirSync(inRepo(PHASES, folder), { recursive: true });
	writeFileSync(inRepo(ROADMAP), updated);
	console.log(`Phase ${number} claimed. Save its first plan as ${PHASES}/${folder}/${padded(String(number))}-01-PLAN.md`);
}

function nextPlan(argv) {
	const { positional } = parseArgs(argv, { words: 1 });
	const folder = findFolder(positional[0]);
	const number = Math.max(0, ...plansIn(folder).map((plan) => Number(plan.number))) + 1;
	console.log(`${PHASES}/${folder.name}/${folder.phase}-${String(number).padStart(2, '0')}-PLAN.md`);
}

function describe(plan) {
	const { title, tasks } = readPlan(plan);
	const summary = read(inRepo(summaryPath(plan)));
	if (summary) {
		const rows = [...summary.matchAll(/^\| \d[\d.]*-\d+-T\d+ \|.*\| (done|not recorded) \|/gm)];
		const count = rows.length ? `${rows.filter((row) => row[1] === 'done').length}/${rows.length}` : '-';
		return { id: plan.id, state: 'done', count, title };
	}
	const { commits } = readLedger(plan);
	const finished = tasks.filter((task) => commits.has(task.number)).length;
	return { id: plan.id, state: finished ? 'in progress' : 'planned', count: tasks.length ? `${finished}/${tasks.length}` : '-', title };
}

function status(argv) {
	const { options } = parseArgs(argv, { flags: ['all'], words: 0 });
	const rows = allPlans().map(describe);
	const shown = options.all ? rows : rows.filter((row) => row.state !== 'done');
	for (const row of shown) console.log(`${row.id.padEnd(11)} ${row.state.padEnd(12)} ${row.count.padEnd(6)} ${row.title}`);
	const open = rows.filter((row) => row.state !== 'done').length;
	console.log(`${open} open, ${rows.length - open} done`);
}

function done(argv) {
	const { options, positional } = parseArgs(argv, { flags: ['force'], values: ['pr'], words: 1 });
	if (options.pr && !/^\d+$/.test(options.pr)) fail(`not a PR number: ${options.pr}`);
	const plan = findPlan(positional[0]);
	const target = summaryPath(plan);
	if (existsSync(inRepo(target))) fail(`${target} already exists`);
	const { title, tasks } = readPlan(plan);
	const ledger = readLedger(plan);
	const open = tasks.filter((task) => !ledger.commits.has(task.number));
	if (!options.force) {
		if (!ledger.exists) fail(`no Superpowers ledger for ${plan.id}: check the work yourself, then add --force`);
		if (open.length) fail(`still open: ${open.map((task) => `${plan.id}-T${task.number} ${task.name}`).join('; ')}`);
	}
	const milestone = currentMilestone();
	const cell = (text) => text.replaceAll('|', '\\|');
	const lines = [
		'---',
		`phase: ${plan.folder}`,
		`plan: ${plan.number}`,
		...(milestone ? [`milestone: ${milestone}`] : []),
		'status: complete',
		`completed: ${new Date().toISOString().slice(0, 10)}`,
		...(options.pr ? [`pr: ${options.pr}`] : []),
		'---',
		'',
		`# ${plan.id}: ${title}`,
		'',
		'| ID | Task | Status | Commits |',
		'|---|---|---|---|',
		...tasks.map((task) => {
			const state = ledger.commits.has(task.number) ? 'done' : 'not recorded';
			return `| ${plan.id}-T${task.number} | ${cell(task.name)} | ${state} | ${ledger.commits.get(task.number) || '-'} |`;
		}),
		...(ledger.notes.length ? ['', '## Rulings and deferred items', '', ...ledger.notes.map((note) => `- ${note}`)] : []),
		'',
	];
	writeFileSync(inRepo(target), lines.join('\n'));
	console.log(`Wrote ${target}. Commit it in the PR that finishes this plan.`);
}

function check(argv) {
	parseArgs(argv, { words: 0 });
	const main = mainBranch();
	const subjects = gitOrNull(['log', '--format=%s', `${main}..HEAD`]) ?? fail(`cannot compare with ${main}`);
	const ids = new Set([...subjects.matchAll(/^\w+\((\d+(?:\.\d+)*-\d+)\)!?:/gm)].map((match) => match[1]));
	const changed = gitOrNull(['diff', '--name-only', `${main}...HEAD`, '--', PHASES]) ?? '';
	for (const file of changed.split('\n')) {
		const id = file.match(/\/(\d+(?:\.\d+)*-\d+)-PLAN\.md$/)?.[1];
		if (id && existsSync(inRepo(file))) ids.add(id);
	}
	const unknown = [];
	for (const id of ids) {
		try {
			const plan = findPlan(id);
			console.log(existsSync(inRepo(summaryPath(plan))) ? `${id}: done when this merges` : `${id}: open. If this PR finishes it, run: track.mjs done ${id}`);
		} catch (error) {
			if (!(error instanceof UserError)) throw error;
			unknown.push(`${id}: ${error.message}`);
		}
	}
	if (unknown.length) fail(unknown.join('\n'));
	if (!ids.size) console.log('No plan IDs on this branch.');
}

const commands = { new: newPhase, plan: nextPlan, status, done, check };
try {
	const command = Object.hasOwn(commands, process.argv[2] ?? '') ? commands[process.argv[2]] : fail(USAGE);
	if (!root) fail('not in a git repository');
	command(process.argv.slice(3));
} catch (error) {
	if (!(error instanceof UserError)) throw error;
	console.error(error.message);
	process.exitCode = 1;
}
