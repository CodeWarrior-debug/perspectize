#!/usr/bin/env node
// Writes .omp/agents/*.md from .claude/agents/*.md. omp doesn't read
// .claude/agents, and its frontmatter differs: lowercase tool names, and model
// roles instead of Claude model names. The body is copied as is.
//
//   node .claude/scripts/omp-agents.mjs           write the omp copies
//   node .claude/scripts/omp-agents.mjs --check   exit 1 if any copy is stale
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Claude-only. The ops agents each need their own MCP connection, which an omp
// agent file can't declare. The gsd-* agents serve legacy commands.
const CLAUDE_ONLY = new Set(["figma-designer", "neon-mcp-ops", "sevalla-mcp-ops"]);
const isClaudeOnly = (name) => CLAUDE_ONLY.has(name) || name.startsWith("gsd-");

const TOOLS = { Read: "read", Write: "write", Edit: "edit", Bash: "bash", Grep: "grep", Glob: "glob" };

export function translate(source, file) {
	const match = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
	if (!match) throw new Error(`${file}: no frontmatter`);
	const [, front, body] = match;
	const field = (name) => front.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1];
	const name = field("name");
	const description = field("description");
	if (!name || !description) throw new Error(`${file}: name or description missing`);
	const list = front.match(/^tools:\n((?: {2}- .+\n?)+)/m)?.[1];
	if (!list) throw new Error(`${file}: no tools list`);
	const tools = list
		.trim()
		.split("\n")
		.map((line) => line.replace(/^\s*- /, ""))
		.map((tool) => {
			if (!TOOLS[tool]) throw new Error(`${file}: no omp name for tool ${tool}`);
			return TOOLS[tool];
		});
	const lines = [
		"---",
		`# Generated from .claude/agents/${file} by .claude/scripts/omp-agents.mjs. Edit that file.`,
		`name: ${name}`,
		`description: ${/^["']/.test(description) ? description : JSON.stringify(description)}`,
		`tools: ${tools.join(", ")}`,
	];
	// "inherit" is omp's default: the parent session's model.
	if (field("model") !== "inherit") lines.push('model: "@task"');
	return `${lines.join("\n")}\n---\n${body}`;
}

export function plan(root) {
	const from = join(root, ".claude/agents");
	const wanted = new Map();
	for (const file of readdirSync(from).sort()) {
		if (!file.endsWith(".md") || isClaudeOnly(file.slice(0, -3))) continue;
		wanted.set(file, translate(readFileSync(join(from, file), "utf8"), file));
	}
	return wanted;
}

const list = (dir) => {
	try {
		return readdirSync(dir).filter((file) => file.endsWith(".md"));
	} catch {
		return [];
	}
};

export function problems(root) {
	const to = join(root, ".omp/agents");
	const wanted = plan(root);
	const have = new Set(list(to));
	const found = [];
	for (const [file, text] of wanted) {
		if (!have.has(file)) found.push(`missing: .omp/agents/${file}`);
		else if (readFileSync(join(to, file), "utf8") !== text) found.push(`stale: .omp/agents/${file}`);
	}
	for (const file of have) if (!wanted.has(file)) found.push(`no source: .omp/agents/${file}`);
	return found;
}

export function write(root) {
	const to = join(root, ".omp/agents");
	const wanted = plan(root);
	mkdirSync(to, { recursive: true });
	for (const file of list(to)) if (!wanted.has(file)) rmSync(join(to, file));
	for (const [file, text] of wanted) writeFileSync(join(to, file), text);
	return wanted.size;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
	if (process.argv.includes("--check")) {
		const found = problems(root);
		for (const line of found) console.error(line);
		if (found.length) {
			console.error("Run: node .claude/scripts/omp-agents.mjs");
			process.exit(1);
		}
		console.log("omp agents match .claude/agents");
	} else {
		console.log(`wrote ${write(root)} omp agents`);
	}
}
