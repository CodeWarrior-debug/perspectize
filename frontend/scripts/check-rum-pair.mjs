// Builds the frontend twice with Faro configured, once with the Library timing flag on and
// once with it unset, and runs scripts/check-rum-build.mjs on each. Faro being configured in
// both builds means the only difference between them is the flag, which is the deployed state
// after merge (the flag unset, Faro on). The flagged build must contain the event name; the
// unset build must not. The unset build runs last, so .svelte-kit/output is left in the state
// a normal build produces. Both builds go to scratch directories (never build/), one after the
// other, because they share .svelte-kit/output. Both directories are removed when the run ends.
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

const FARO_URL = 'https://faro.test/collect';

// Both scenarios configure Faro, so the flag is the only difference between them.
const SCENARIOS = [
	{
		name: 'faro-flag-on',
		expect: 'present',
		env: { VITE_FARO_URL: FARO_URL, VITE_RUM_TIMINGS: 'library-list' },
	},
	{
		name: 'faro-flag-unset',
		expect: 'absent',
		env: { VITE_FARO_URL: FARO_URL, VITE_RUM_TIMINGS: '' },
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
