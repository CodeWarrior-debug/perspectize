#!/usr/bin/env node
/**
 * THROWAWAY: capture each editor prototype (A/B/C × empty/filled × desktop/phone) from the
 * running dev server, and report any vite/compile error the page shows instead of the variant.
 * Delete before committing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CDP = 'http://127.0.0.1:9222';
const BASE = process.env.BASE_URL || 'http://localhost:5173';
const ROUTE = `${BASE}/prototype-perspective-editor`;
const OUT = process.env.OUT_DIR || path.join(os.homedir(), 'Downloads', 'screenshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

const tab = await (await fetch(`${CDP}/json/new?${encodeURIComponent(ROUTE)}`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res) => ws.addEventListener('open', res, { once: true }));
let id = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (ev) => {
	const m = JSON.parse(ev.data);
	if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
		logs.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`);
	}
	if (m.id && pending.has(m.id)) {
		const { resolve, reject } = pending.get(m.id);
		pending.delete(m.id);
		m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
	}
});
const send = (method, params = {}) =>
	new Promise((resolve, reject) => {
		const mid = ++id;
		pending.set(mid, { resolve, reject });
		ws.send(JSON.stringify({ id: mid, method, params }));
	});
const evaluate = async (expr) => {
	const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
	if (r.exceptionDetails) return { error: r.exceptionDetails.text };
	return r.result.value;
};
const viewport = (width, height) =>
	send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 600, screenWidth: width, screenHeight: height });

await send('Page.enable');
await send('Runtime.enable');
await viewport(1440, 1000);
await send('Page.navigate', { url: ROUTE });
await sleep(4000);

const out = { shots: [], problems: {} };
for (const variant of ['A', 'B', 'C']) {
	for (const mode of ['filled', 'empty']) {
		for (const frame of ['desktop', 'phone']) {
			const url = `${ROUTE}?v=${variant}&mode=${mode}&frame=${frame}`;
			await send('Page.navigate', { url });
			await sleep(2600);
			// A vite compile error renders its own overlay instead of the route.
			const broken = await evaluate(`(() => {
				const overlay = document.querySelector('vite-error-overlay');
				const text = overlay ? (overlay.shadowRoot?.textContent || '').slice(0, 400) : null;
				return { overlay: !!overlay, text, title: document.title, body: document.body.innerText.slice(0, 120) };
			})()`);
			const rect = await evaluate(`(() => {
				const box = [...document.querySelectorAll('div')].find((d) => d.getBoundingClientRect().width > 380 && d.className.includes('rounded-xl') && d.className.includes('overflow-hidden'));
				if (!box) return null;
				const r = box.getBoundingClientRect();
				return { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8), width: Math.min(2000, r.width + 16), height: Math.min(1200, r.height + 16) };
			})()`);
			const shot = path.join(OUT, `sv-proto-${variant}-${mode}-${frame}.png`);
			const data = await send('Page.captureScreenshot', { format: 'png', ...(rect ? { clip: { ...rect, scale: 1 } } : {}) });
			fs.writeFileSync(shot, Buffer.from(data.data, 'base64'));
			out.shots.push({ variant, mode, frame, shot, rect: !!rect });
			if (broken?.overlay) out.problems[`${variant}-${mode}-${frame}`] = broken.text;
		}
	}
}
out.console = logs.slice(-25);
fs.writeFileSync(path.join(OUT, 'sv-proto-report.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
ws.close();
await fetch(`${CDP}/json/close/${tab.id}`);
process.exit(0);
