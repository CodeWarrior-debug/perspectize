// Checks that the Library timing event is absent from (or present in) a built output.
// `--expect absent` is the CI check on the normal build: the timing code must be gone when
// VITE_RUM_TIMINGS is unset. `--expect present` is the other half of the pair run
// (scripts/check-rum-pair.mjs), so an absent result cannot pass by searching the wrong place.
// Only .js and .mjs files count: a source map quotes the source, so it would match too.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const EVENT = 'library_list_timing';
const USAGE = 'usage: node scripts/check-rum-build.mjs <buildDir> --expect absent|present';

const args = process.argv.slice(2);
const expectAt = args.indexOf('--expect');
const expect = expectAt === -1 ? undefined : args[expectAt + 1];
const buildArg = args.find((_arg, index) => index !== expectAt && index !== expectAt + 1);

if (!buildArg || (expect !== 'absent' && expect !== 'present')) {
	console.error(USAGE);
	process.exit(2);
}

const build = resolve(buildArg);

function scriptsUnder(dir) {
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch (error) {
		throw new Error(`cannot read ${dir}: ${error.code ?? error.message}`);
	}
	return entries.flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return scriptsUnder(path);
		return entry.isFile() && /\.m?js$/.test(entry.name) ? [path] : [];
	});
}

let files;
try {
	files = scriptsUnder(build);
} catch (error) {
	console.error(`rum build check: ${error.message}`);
	process.exit(1);
}

if (files.length === 0) {
	console.error(`rum build check: no .js or .mjs files under ${build}; run the build first`);
	process.exit(1);
}

const matches = files.filter((file) => readFileSync(file, 'utf8').includes(EVENT));
const name = (file) => relative(build, file);

if (expect === 'absent' && matches.length > 0) {
	console.error(`rum build check: ${EVENT} is in the build, but VITE_RUM_TIMINGS is unset. Files:`);
	for (const file of matches) console.error(`  ${name(file)}`);
	process.exit(1);
}

if (expect === 'present' && matches.length === 0) {
	console.error(
		`rum build check: ${EVENT} is in none of the files scanned. ` +
			'The build was expected to include it (VITE_RUM_TIMINGS=library-list with VITE_FARO_URL). Files:',
	);
	for (const file of files) console.error(`  ${name(file)}`);
	process.exit(1);
}

console.log(
	`rum build check: ${expect} OK, ${files.length} files scanned, ${matches.length} contain ${EVENT} (${build})`,
);
