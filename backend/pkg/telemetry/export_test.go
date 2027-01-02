package telemetry

import "go.opentelemetry.io/otel/sdk/resource"

// ShutdownAll exposes shutdownAll to the external telemetry tests.
var ShutdownAll = shutdownAll

// Resource returns the resource built by the most recent Setup call, or nil
// when telemetry is disabled. Test-only: the external telemetry tests read the
// resource attributes Setup builds; production code has no caller for it.
func Resource() *resource.Resource {
	mu.Lock()
	defer mu.Unlock()
	return currentResource
}
