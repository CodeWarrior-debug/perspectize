// node --test .claude/scripts/omp-agents.test.mjs
import assert from "node:assert/strict";
import { appendFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { problems, translate, write } from "./omp-agents.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SOURCE = "---\nname: a\ndescription: Does a: then b.\nmodel: haiku\ncolor: red\ntools:\n  - Read\n  - Bash\n---\n\n# Body\n";

function fixture(t) {
	const root = mkdtempSync(join(tmpdir(), "omp-agents-"));
	t.after(() => rmSync(root, { recursive: true }));
	mkdirSync(join(root, ".claude/agents"), { recursive: true });
	writeFileSync(join(root, ".claude/agents/a.md"), SOURCE);
	return root;
}

test("the omp copies in this repo are up to date", () => {
	assert.deepEqual(problems(REPO), []);
});

test("every CLAUDE.md is a link to the AGENTS.md beside it", () => {
	for (const dir of [".", "backend", "frontend", "evals", "tools/content-type-designer"]) {
		const link = join(REPO, dir, "CLAUDE.md");
		assert.ok(lstatSync(link).isSymbolicLink(), `${link} is not a link`);
		assert.equal(readlinkSync(link), "AGENTS.md");
	}
	assert.equal(readlinkSync(join(REPO, ".claude/rules")), "../.agents/rules");
	assert.equal(readlinkSync(join(REPO, ".agents/skills")), "../.claude/skills");
});

test("translates the frontmatter and keeps the body", () => {
	const out = translate(SOURCE, "a.md");
	assert.match(out, /^description: "Does a: then b\."$/m);
	assert.match(out, /^tools: read, bash$/m);
	assert.match(out, /^model: "@task"$/m);
	assert.ok(out.endsWith("---\n\n# Body\n"));
	assert.doesNotMatch(translate(SOURCE.replace("haiku", "inherit"), "a.md"), /^model:/m);
});

test("refuses a tool it has no omp name for", () => {
	assert.throws(() => translate(SOURCE.replace("- Bash", "- mcp__x__y"), "a.md"), /no omp name for tool mcp__x__y/);
});

test("reports a missing, a stale and an orphaned copy", (t) => {
	const root = fixture(t);
	assert.deepEqual(problems(root), ["missing: .omp/agents/a.md"]);
	write(root);
	assert.deepEqual(problems(root), []);
	appendFileSync(join(root, ".claude/agents/a.md"), "More.\n");
	assert.deepEqual(problems(root), ["stale: .omp/agents/a.md"]);
	writeFileSync(join(root, ".omp/agents/old.md"), "x");
	write(root);
	assert.deepEqual(problems(root), []);
	assert.match(readFileSync(join(root, ".omp/agents/a.md"), "utf8"), /More\./);
});
