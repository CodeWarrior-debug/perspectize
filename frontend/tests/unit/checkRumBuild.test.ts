// Runs scripts/check-rum-build.mjs as a child process against fixture build directories,
// so the exit codes and messages are what CI and `pnpm run check:rum-build` see.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Vitest runs from frontend/ (the `pnpm --dir frontend` and CI working directories).
const SCRIPT = resolve('scripts/check-rum-build.mjs');
const EVENT = 'library_list_timing';

let root: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'check-rum-build-'));
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function write(dir: string, file: string, content: string) {
	const path = join(root, dir, file);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

// Returns the exit code and combined output of one run.
function run(dir: string, expect: 'absent' | 'present') {
	try {
		const stdout = execFileSync(process.execPath, [SCRIPT, join(root, dir), '--expect', expect], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		return { code: 0, output: stdout };
	} catch (error) {
		const failure = error as { status: number; stdout: string; stderr: string };
		return { code: failure.status, output: `${failure.stdout}${failure.stderr}` };
	}
}

describe('check-rum-build', () => {
	describe('fixture build with the event name in one chunk', () => {
		beforeEach(() => {
			write('with', 'index-abc.js', `export const x = "${EVENT}";`);
			write('without', 'index-abc.js', 'export const x = "plain";');
		});

		it('absent passes on the clean build', () => {
			expect(run('without', 'absent').code).toBe(0);
		});

		it('absent fails on the build that has the event name, naming the file', () => {
			const result = run('with', 'absent');
			expect(result.code).toBe(1);
			expect(result.output).toContain('index-abc.js');
		});

		it('present passes on the build that has the event name', () => {
			expect(run('with', 'present').code).toBe(0);
		});

		it('present fails on the clean build', () => {
			const result = run('without', 'present');
			expect(result.code).toBe(1);
			expect(result.output).toContain('index-abc.js');
		});
	});

	it('scans nested directories for .js and .mjs files', () => {
		write('nested', 'assets/deep/chunk.mjs', `const e = "${EVENT}";`);
		const result = run('nested', 'absent');
		expect(result.code).toBe(1);
		expect(result.output).toContain('chunk.mjs');
	});

	it('ignores non-JavaScript files that contain the event name', () => {
		write('sourcemap', 'index-abc.js', 'export const x = "plain";');
		write('sourcemap', 'index-abc.js.map', JSON.stringify({ sourcesContent: [`"${EVENT}"`] }));
		write('sourcemap', 'page.html', `<p>${EVENT}</p>`);
		expect(run('sourcemap', 'absent').code).toBe(0);
	});

	it('fails on an empty build directory, so absent cannot pass on a build that produced nothing', () => {
		mkdirSync(join(root, 'empty'), { recursive: true });
		const result = run('empty', 'absent');
		expect(result.code).toBe(1);
		expect(result.output).toContain('no .js or .mjs files');
	});

	it('fails when the build holds only source maps and HTML, which are not scanned', () => {
		write('no-js', 'index-abc.js.map', JSON.stringify({ sourcesContent: [`"${EVENT}"`] }));
		write('no-js', 'index.html', '<p>plain</p>');
		const result = run('no-js', 'absent');
		expect(result.code).toBe(1);
		expect(result.output).toContain('no .js or .mjs files');
	});

	it('fails with a clear message when the directory is missing', () => {
		const result = run('does-not-exist', 'absent');
		expect(result.code).toBe(1);
		expect(result.output).toContain('does-not-exist');
		expect(result.output).toContain('rum build check:');
	});
});
