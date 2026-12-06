// Builds the frontend twice, once with the Library timing unset and once with it on, and
// runs scripts/check-rum-build.mjs on each. The unset build must not contain the event
// name; the flagged build must, which proves the first check is not passing by accident.
// Both builds go to scratch directories (never build/), one after the other, because they
// share .svelte-kit/output. Both directories are removed when the run ends.
// Run from frontend/: `pnpm run check:rum-build`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Placeholder public values, so the build does not depend on a developer's env files. The
// event depends only on the flag and Faro, not on these values.
const PLACEHOLDERS = {
	VITE_GRAPHQL_URL: 'http://localhost:8080/graphql',
};

// Keys this script decides, plus the Faro source-map upload keys: a developer's shell must not
// change what the pair builds, and must not upload source maps.
function baseEnv() {
	const env = { ...process.env, ...PLACEHOLDERS };
	for (const key of Object.keys(env)) {
		if (key.startsWith('FARO_') || key === 'VITE_RUM_TIMINGS' || key === 'VITE_FARO_URL') delete env[key];
	}
	return env;
}

const SCENARIOS = [
	{
		name: 'unset',
		expect: 'absent',
		env: { VITE_RUM_TIMINGS: '', VITE_FARO_URL: '' },
	},
	{
		name: 'flagged',
		expect: 'present',
		env: { VITE_FARO_URL: 'https://faro.test/collect', VITE_RUM_TIMINGS: 'library-list' },
	},
];

const outDirs = [];
let failed = false;

try {
	for (const scenario of SCENARIOS) {
		const outDir = mkdtempSync(join(tmpdir(), `rum-build-${scenario.name}-`));
		outDirs.push(outDir);

		const started = Date.now();
		const build = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
			env: { ...baseEnv(), ...scenario.env, FRONTEND_BUILD_DIR: outDir },
			stdio: ['ignore', 'pipe', 'pipe'],
			encoding: 'utf8',
		});
		const seconds = ((Date.now() - started) / 1000).toFixed(1);

		if (build.status !== 0) {
			console.error(`rum build check: ${scenario.name} build failed after ${seconds}s`);
			console.error(build.stdout + build.stderr);
			failed = true;
			break;
		}
		console.log(`rum build check: ${scenario.name} build done in ${seconds}s`);

		const check = spawnSync(process.execPath, ['scripts/check-rum-build.mjs', outDir, '--expect', scenario.expect], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		process.stdout.write(check.stdout);
		process.stderr.write(check.stderr);
		if (check.status !== 0) {
			failed = true;
			break;
		}
	}
} finally {
	for (const dir of outDirs) rmSync(dir, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);
