# Go Version Management

- `go.mod` pins the exact patch (no `toolchain` line); CI's setup-go reads it via `go-version-file`, so bumping the patch there moves CI. **Never hardcode Go versions in CI or deployment configs**; reference `go.mod`.
- **The module path stays `github.com/CodeWarrior-debug/perspectize/backend`.** Don't shorten it: it lets anyone `go install …/backend/cmd/server@latest` without cloning.
- Dockerfiles pin the base image (`golang:1.27-alpine`).
- **Upgrading Go:** `go mod edit -go=<ver>` → `go mod tidy` → bump both Dockerfiles (`Dockerfile`, `Dockerfile.demo`) → README prerequisites.
- Cloud containers ship an older Go; `GOTOOLCHAIN=auto` downloads the go.mod version on first use. Prefix `GOTOOLCHAIN=go1.X.Y` to run a specific one.
