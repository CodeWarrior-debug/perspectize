#!/usr/bin/env node
/**
 * measure-table-payload.cjs — response bytes, time to first rows and request count for the
 * Library and Plan tables, measured in the signed-in Chrome.
 *
 * PURPOSE
 *   Records the load cost of each table view so a change to the fields the tables fetch can be
 *   compared before and after (column-driven field selection, spec §9). For every view it does
 *   `--runs` cold loads and writes one JSON record per view:
 *     { view, runs: [{ bytes, firstRowsMs, graphqlRequests }], median: { bytes, firstRowsMs, graphqlRequests } }
 *   - bytes:           summed encodedDataLength (wire bytes, headers included) of the GraphQL
 *                      responses whose request operationName is ListContent or UserTodos, over the
 *                      whole load (the run waits for the network to go quiet after first rows).
 *   - graphqlRequests: POSTs to /graphql sent up to the moment the first rows showed.
 *   - firstRowsMs:     performance.now() when the first `.ag-row` (grid) or first card-list item
 *                      exists (Library: `[data-testid="activity-card-list"] > div`, Plan:
 *                      `[data-testid="plan-card-list"] li`), i.e. ms since navigation start.
 *   Runs are paced (6 s apart) to stay under the backend's per-IP rate limit; a run that saw a
 *   429 or failed to show rows is discarded and redone after 30 s (up to 4 attempts). A full
 *   6-view x 5-run pass takes about 5 minutes. A run with no finished response for the view's
 *   table operation (Library: ListContent, Plan: UserTodos) stops the script with an error
 *   instead of reporting 0 bytes. `require()`-ing the file exports the pure helpers and runs nothing.
 *
 * INPUTS
 *   --base <url>   frontend origin, e.g. http://localhost:5173 (required)
 *   --runs <n>     loads per view, default 5; medians are over these
 *   --out <file>   JSON output path (required)
 *   --views <a,b>  optional subset of view names
 *   CDP_URL env    Chrome debugging endpoint, default http://127.0.0.1:9222
 *   MEASURE_DEBUG=1  log console errors, failed requests and HTTP >= 400 to stderr
 *
 * PREREQUISITES
 *   The verification slot is held and this checkout is served on it (pr-verification skill), and
 *   the signed-in sv-chrome is running on :9222. Node 22+ (global WebSocket). If the first load
 *   shows no rows, the session has probably lapsed: the script stops and says so; never sign in
 *   by hand.
 *
 * READ-ONLY
 *   Only navigates and reads. It opens its own tab (PUT /json/new) and closes only that tab. It
 *   saves the localStorage keys perspectize:activityColumns:v1 and perspectize:planColumns:v1,
 *   removes them so every view uses the default columns, and restores them at the end, also on
 *   error. It clears the browser HTTP cache before each run (cached files only; cookies and
 *   storage are untouched).
 */
const fs = require('fs');

const CDP_URL = process.env.CDP_URL || 'http://127.0.0.1:9222';
const COLUMN_KEYS = ['perspectize:activityColumns:v1', 'perspectize:planColumns:v1'];
const MEASURED_OPS = new Set(['ListContent', 'UserTodos']);
const ROW_SELECTOR = '.ag-row, [data-testid="activity-card-list"] > div, [data-testid="plan-card-list"] li';
const DESKTOP = { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false };
const PHONE = { width: 375, height: 812, deviceScaleFactor: 3, mobile: true };
// `op` is the table's GraphQL operation. A run where no response for it finished fails, so a
// renamed or unnamed operation can't show up as `bytes: 0` (a false 100% saving).
const VIEWS = [
	{ view: 'library-youtube', path: '/content-library?f.type=youtube', op: 'ListContent' },
	{ view: 'library-book', path: '/content-library?f.type=book', op: 'ListContent' },
	{ view: 'library-all', path: '/content-library', op: 'ListContent' },
	{ view: 'plan', path: '/plan', op: 'UserTodos' },
	{ view: 'library-youtube-phone', path: '/content-library?f.type=youtube', op: 'ListContent', phone: true },
	{ view: 'plan-phone', path: '/plan', op: 'UserTodos', phone: true },
];
const DEBUG = process.env.MEASURE_DEBUG === '1';
const COMMAND_TIMEOUT_MS = 45000;
const FIRST_ROWS_TIMEOUT_MS = 30000;
const QUIET_MS = 1500;
// The backend rate-limits per IP (RATE_LIMIT_PER_MIN, default 100 a minute, sliding window), and
// one signed-in load sends ~7 POSTs. Back-to-back loads hit 429s, and TanStack's 1 s retry then
// inflates firstRowsMs, the request count and (for UserTodos) bytes. So runs are spaced out, and a
// run that saw any 429 is discarded and redone after a pause.
const RUN_GAP_MS = 6000;
const RETRY_PAUSE_MS = 30000;
const MAX_ATTEMPTS = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
	const args = { runs: 5 };
	for (let i = 2; i < argv.length; i += 2) {
		const key = argv[i].replace(/^--/, '');
		args[key] = argv[i + 1];
	}
	if (!args.base || !args.out) {
		console.error('usage: measure-table-payload.cjs --base <url> --out <file.json> [--runs 5] [--views a,b]');
		process.exit(2);
	}
	args.runs = Number(args.runs);
	args.base = args.base.replace(/\/$/, '');
	return args;
}

/** Minimal CDP client over one page target's WebSocket. */
function connect(wsUrl) {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(wsUrl);
		let nextId = 1;
		const pending = new Map();
		const listeners = new Set();
		let socketFailure;
		function failSocket(message) {
			socketFailure = Object.assign(new Error(message), { fatal: true });
			reject(socketFailure);
			for (const [id, { rej, timer }] of pending) {
				clearTimeout(timer);
				pending.delete(id);
				rej(socketFailure);
			}
		}
		ws.onmessage = (ev) => {
			const msg = JSON.parse(ev.data);
			if (msg.id && pending.has(msg.id)) {
				const { res, rej, timer } = pending.get(msg.id);
				clearTimeout(timer);
				pending.delete(msg.id);
				if (msg.error) rej(new Error(`${msg.error.message}`));
				else res(msg.result);
			} else if (msg.method) {
				for (const fn of listeners) fn(msg.method, msg.params);
			}
		};
		ws.onerror = () => failSocket(`CDP socket error: ${wsUrl}`);
		ws.onclose = () => failSocket(`CDP socket closed: ${wsUrl}`);
		ws.onopen = () =>
			resolve({
				send(method, params = {}) {
					if (socketFailure) return Promise.reject(socketFailure);
					const id = nextId++;
					return new Promise((res, rej) => {
						const timer = setTimeout(() => {
							pending.delete(id);
							rej(Object.assign(new Error(`CDP command timed out: ${method}`), { fatal: true }));
						}, COMMAND_TIMEOUT_MS);
						pending.set(id, { res, rej, timer });
						try {
							ws.send(JSON.stringify({ id, method, params }));
						} catch (error) {
							clearTimeout(timer);
							pending.delete(id);
							rej(error);
						}
					});
				},
				on(fn) {
					listeners.add(fn);
					return () => listeners.delete(fn);
				},
				close() {
					ws.close();
				},
			});
	});
}

async function evaluate(cdp, expression) {
	const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
	if (r.exceptionDetails) throw new Error(`page eval failed: ${r.exceptionDetails.text}`);
	return r.result.value;
}

function operationName(postData) {
	if (!postData) return null;
	try {
		const body = JSON.parse(postData);
		if (body.operationName) return body.operationName;
		const m = /\b(?:query|mutation)\s+(\w+)/.exec(body.query || '');
		return m ? m[1] : null;
	} catch {
		return null;
	}
}

// Installed before any page script runs: records performance.now() when the first row appears.
const FIRST_ROWS_PROBE = `(() => {
	window.__firstRowsMs = null;
	const sel = ${JSON.stringify(ROW_SELECTOR)};
	const check = () => {
		if (window.__firstRowsMs === null && document.querySelector(sel)) {
			window.__firstRowsMs = performance.now();
			obs.disconnect();
		}
	};
	const obs = new MutationObserver(check);
	obs.observe(document, { childList: true, subtree: true });
})();`;

/**
 * Throws when no response for the view's expected operation finished during the run.
 * `finishedOps` is the operation names (null when unparseable) of the GraphQL POSTs that finished.
 * The error is marked `fatal`: a missing operation is not transient, so it is not retried.
 */
function assertExpectedOp(finishedOps, expectedOp, url) {
	if (finishedOps.includes(expectedOp)) return;
	const seen = finishedOps.map((op) => op ?? '<unnamed>').join(', ') || 'none';
	const err = new Error(
		`no finished ${expectedOp} response at ${url}; GraphQL operations seen: ${seen}. ` +
			'The table query was renamed, split or sent without an operation name: fix the query or the script, bytes would read 0.',
	);
	err.fatal = true;
	throw err;
}

async function measureOnce(cdp, url, expectedOp) {
	const finishedOps = [];
	const requests = new Map(); // requestId -> { op, ts }
	let docTs = null;
	let bytes = 0;
	let rateLimited = 0;
	let lastActivity = Date.now();
	const off = cdp.on((method, p) => {
		if (DEBUG) {
			if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(p.type)) {
				console.error(`  [console.${p.type}] ${p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`);
			} else if (method === 'Network.loadingFailed') {
				console.error(`  [failed] ${p.errorText} ${p.requestId}`);
			} else if (method === 'Network.responseReceived' && p.response.status >= 400) {
				console.error(`  [http ${p.response.status}] ${p.response.url.slice(0, 160)}`);
			}
		}
		if (method === 'Network.requestWillBeSent') {
			lastActivity = Date.now();
			if (p.type === 'Document' && docTs === null) docTs = p.timestamp;
			if (p.request.method === 'POST' && /\/graphql(\?|$)/.test(p.request.url)) {
				requests.set(p.requestId, { op: operationName(p.request.postData), ts: p.timestamp });
			}
		} else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
			lastActivity = Date.now();
			const r = requests.get(p.requestId);
			if (DEBUG && r) console.error(`  [graphql] ${r.op} ${method === 'Network.loadingFinished' ? `${p.encodedDataLength} B` : p.errorText} at ${Math.round((p.timestamp - docTs) * 1000)} ms`);
			if (r && method === 'Network.loadingFinished') finishedOps.push(r.op);
			if (r && method === 'Network.loadingFinished' && MEASURED_OPS.has(r.op)) bytes += p.encodedDataLength;
		} else if (method === 'Network.responseReceived' || method === 'Network.dataReceived') {
			lastActivity = Date.now();
			if (method === 'Network.responseReceived' && p.response.status === 429 && requests.has(p.requestId)) rateLimited++;
		}
	});
	try {
		await cdp.send('Network.clearBrowserCache');
		// Mark the outgoing document, so the poll never reads the previous page's value.
		await evaluate(cdp, 'window.__staleDocument = true').catch(() => {});
		await cdp.send('Page.navigate', { url });
		const deadline = Date.now() + FIRST_ROWS_TIMEOUT_MS;
		let firstRowsMs = null;
		while (Date.now() < deadline) {
			firstRowsMs = await evaluate(cdp, 'window.__staleDocument ? null : (window.__firstRowsMs ?? null)').catch(() => null);
			if (firstRowsMs !== null) break;
			await sleep(100);
		}
		if (firstRowsMs === null) {
			const seen = await evaluate(cdp, 'location.href + " | " + document.body.innerText.slice(0, 160).replace(/\\s+/g, " ")').catch(() => '?');
			throw new Error(`no rows within ${FIRST_ROWS_TIMEOUT_MS / 1000}s at ${url} (signed out, or the page failed). Page: ${seen}`);
		}
		// Let trailing requests finish so their bytes count.
		while (Date.now() - lastActivity < QUIET_MS) await sleep(200);
		// Requests sent by the time rows showed: CDP timestamps are seconds on a monotonic clock,
		// aligned to navigation start via the document request.
		const cutoff = docTs + firstRowsMs / 1000;
		const graphqlRequests = [...requests.values()].filter((r) => r.ts <= cutoff).length;
		if (rateLimited) throw new Error(`${rateLimited} GraphQL request(s) got 429 (backend rate limit)`);
		assertExpectedOp(finishedOps, expectedOp, url);
		return { bytes, firstRowsMs: Math.round(firstRowsMs), graphqlRequests };
	} finally {
		off();
	}
}

function median(values) {
	const s = [...values].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

// Loaded with require() (checks of the pure helpers), it exports them and runs nothing.
if (require.main !== module) {
	module.exports = { assertExpectedOp, operationName, median, VIEWS };
	return;
}

(async () => {
	const args = parseArgs(process.argv);
	const views = args.views ? VIEWS.filter((v) => args.views.split(',').includes(v.view)) : VIEWS;
	const target = await (await fetch(`${CDP_URL}/json/new?about:blank`, { method: 'PUT' })).json();
	let cdp;
	let saved = null;
	const results = [];
	let failed = null;
	try {
		cdp = await connect(target.webSocketDebuggerUrl);
		await cdp.send('Page.enable');
		await cdp.send('Runtime.enable');
		await cdp.send('Network.enable', { maxPostDataSize: 65536 });
		await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: FIRST_ROWS_PROBE });

		// Save and clear the column layouts on the app origin, so every view is the default layout.
		await cdp.send('Page.navigate', { url: `${args.base}/` });
		await sleep(1500);
		saved = await evaluate(
			cdp,
			`(() => { const keys = ${JSON.stringify(COLUMN_KEYS)}; const out = {};
			  for (const k of keys) { out[k] = localStorage.getItem(k); localStorage.removeItem(k); }
			  return out; })()`,
		);

		for (const v of views) {
			await cdp.send('Emulation.setDeviceMetricsOverride', v.phone ? PHONE : DESKTOP);
			const runs = [];
			for (let i = 0; i < args.runs; i++) {
				let run;
				for (let attempt = 1; !run; attempt++) {
					await sleep(RUN_GAP_MS);
					try {
						run = await measureOnce(cdp, `${args.base}${v.path}`, v.op);
					} catch (e) {
						if (e.fatal) throw e;
						// A rate-limited run, or a page that showed its load error (seen when
						// UserTodos got a 429), is redone after a pause; repeated failure is real.
						if (attempt >= MAX_ATTEMPTS) throw e;
						console.error(`${v.view} run ${i + 1} attempt ${attempt} discarded, retrying after ${RETRY_PAUSE_MS / 1000}s: ${e.message}`);
						await sleep(RETRY_PAUSE_MS);
					}
				}
				runs.push(run);
				console.error(`${v.view} run ${i + 1}: ${JSON.stringify(run)}`);
			}
			results.push({
				view: v.view,
				runs,
				median: {
					bytes: median(runs.map((r) => r.bytes)),
					firstRowsMs: median(runs.map((r) => r.firstRowsMs)),
					graphqlRequests: median(runs.map((r) => r.graphqlRequests)),
				},
			});
		}
	} catch (e) {
		failed = e;
	} finally {
		if (cdp && saved) {
			try {
				await cdp.send('Page.navigate', { url: `${args.base}/` });
				await sleep(1000);
				await evaluate(
					cdp,
					`(() => { const saved = ${JSON.stringify(saved)};
					  for (const [k, v] of Object.entries(saved)) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
					  return true; })()`,
				);
			} catch (e) {
				console.error(`WARNING: could not restore column layouts: ${e.message}`);
				failed = failed || e;
			}
		}
		if (cdp) cdp.close();
		await fetch(`${CDP_URL}/json/close/${target.id}`).catch(() => {}); // only our own tab
	}
	if (results.length) fs.writeFileSync(args.out, JSON.stringify(results, null, 2) + '\n');
	if (failed) {
		console.error(`FAILED: ${failed.message}`);
		process.exit(1);
	}
	console.log(JSON.stringify(results.map((r) => ({ view: r.view, ...r.median })), null, 2));
})();
