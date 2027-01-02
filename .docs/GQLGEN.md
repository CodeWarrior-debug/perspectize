# gqlgen and JSON gotchas

Paths are relative to `backend/`.

**JSON scalar:** use `graphql.Map` (bound as `JSON` in `gqlgen.yml`) for JSONB.

**gqlgen test client (`gqlgen/client`)** rejects response keys with no matching struct field (`'x' has invalid keys`). Spell out every selected field in the decode target, or decode into `map[string]json.RawMessage`.

**Non-schema model fields:** `extraFields` under a type in `gqlgen.yml` (e.g. `Content.PrimaryCategoryID`) carries data (like an FK) onto a generated model for a resolver; then `go run github.com/99designs/gqlgen generate` and populate it in `domainToModel`.

**Directive arg introspection:** `graphql.GetFieldContext(ctx).Args["input"]` is the *typed* input struct (e.g. `model.UpdatePerspectiveInput`), not a map. Read it by `json` tag via reflection; a map-only type assertion silently fails for every real request. See `directives/auth.go` `extractResourceID`/`fieldByJSONTag`.

**`encoding/json` runs on the v2 engine (Go 1.27):** Unmarshal is ~35% faster, but each small `json.Marshal` costs +2 allocs (~20–40% slower). A reused `jsontext.Encoder` is slower still; only hand appenders (`jsontext.AppendQuote`) win, and aren't worth it at DB-bound µs scale. Benches: `go test -run '^$' -bench . ./internal/adapters/{repositories/postgres,realtime,tmdb}/`; A/B the old engine with `GOEXPERIMENT=nojsonv2`.
