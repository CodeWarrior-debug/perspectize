// Injected by vite.config.ts's `define` from VITE_RUM_TIMINGS and VITE_FARO_URL at build
// time (see parseRumTimings in lib/utils/rumTimings.ts). Read at build, not at runtime.
// It is false in every build and test context that does not set the switch, so code
// guarded by it can be dropped by the minifier.
declare global {
	const __RUM_TIMING_LIBRARY_LIST__: boolean;
}

export {};
