.PHONY: build run dev test docker-up docker-down clean migrate-up migrate-up-n migrate-down migrate-down-n migrate-create graphql-gen fmt lint deadcode test-coverage test-duplication install-hooks mutate mutate-diff

# Load .env file if it exists, except for the mutation targets: their tests must see defaults, and no database
ifeq (,$(filter mutate mutate-diff,$(MAKECMDGOALS)))
ifneq (,$(wildcard .env))
    include .env
    export
endif
endif

# Database connection: prefer DATABASE_URL from .env, fall back to local default
DB_URL ?= $(or $(DATABASE_URL),postgres://testuser:testpass@localhost:5432/testdb?sslmode=disable)

build:
	go build -o bin/perspectize-server cmd/server/main.go

run:
	go run cmd/server/main.go

dev:
	go tool air

test:
	go test -v -cover -coverpkg=./internal/...,./pkg/... ./...

docker-up:
	docker-compose up -d
	@echo "Waiting for PostgreSQL to be ready..."
	@sleep 3

docker-down:
	docker-compose down

docker-logs:
	docker-compose logs -f postgres

# Migration commands
migrate-up:
	# Usage: make migrate-up
	@echo "Running all pending migrations..."
	migrate -path migrations -database "$(DB_URL)" up

migrate-up-n:
	# Usage: make migrate-up-n N=1
	@echo "Running $(N) migration(s)..."
	migrate -path migrations -database "$(DB_URL)" up $(N)

migrate-down:
	# Usage: make migrate-down
	@echo "Rolling back last migration..."
	migrate -path migrations -database "$(DB_URL)" down 1

migrate-down-n:
	# Usage: make migrate-down-n N=2
	@echo "Rolling back $(N) migration(s)..."
	migrate -path migrations -database "$(DB_URL)" down $(N)

migrate-create:
	@read -p "Enter migration name: " name; \
	migrate create -ext sql -dir migrations -seq $$name

migrate-version:
	migrate -path migrations -database "$(DB_URL)" version

migrate-force:
	@read -p "Enter version to force: " version; \
	migrate -path migrations -database "$(DB_URL)" force $$version

clean:
	rm -rf bin/
	docker-compose down -v

# GraphQL code generation
graphql-gen:
	@echo "Generating GraphQL code..."
	go run github.com/99designs/gqlgen generate

# Code formatting
fmt:
	go fmt ./...

# Linting (requires golangci-lint)
lint:
	golangci-lint run ./...

# Dead-code report (report-only, not gating). Pinned via the `tool` directive in go.mod.
# Reachability from main packages with tests excluded, so a test calling a function does not
# keep it live: the project rule is "live only with a non-test caller". Do not pass -test.
deadcode:
	go tool deadcode ./...

# Install git hooks (shared hooks in repo root .hooks/)
install-hooks:
	git config core.hooksPath .hooks
	@echo "Git hooks installed (.hooks/pre-commit, .hooks/pre-push)"

# Test duplication detection (requires jscpd: npm install -g jscpd)
test-duplication:
	jscpd .

# Test with coverage report
test-coverage:
	go test -v -coverpkg=./internal/...,./pkg/... -coverprofile=coverage.out ./...
	go tool cover -html=coverage.out -o coverage.html

# Mutation testing. Config lives in .gremlins.yaml, shared with CI; keep the version in step with
# .github/workflows/mutation.yml. Gremlins runs the unmutated suite first and stops if it is red.
# DATABASE_URL is unset so the DB-backed tests skip: they must never run many at once, against
# mutated code, on whatever database the shell names.
GREMLINS = env -u DATABASE_URL go run github.com/go-gremlins/gremlins/cmd/gremlins@v0.10.2
MUTATE_BASE ?= origin/main
GREMLINS_ARGS ?=

# Every mutant in the backend: make mutate
mutate:
	$(GREMLINS) unleash $(GREMLINS_ARGS)

# Only lines changed vs $(MUTATE_BASE), as CI does on PRs: make mutate-diff
mutate-diff:
	$(GREMLINS) unleash --diff $(MUTATE_BASE) $(GREMLINS_ARGS)
