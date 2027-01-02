package roundtrips

import (
	"context"
	"strings"
	"sync"

	"github.com/jackc/pgx/v5"
)

// statementCounter is a pgx tracer that records every statement sent to
// Postgres — including the BEGIN/COMMIT/ROLLBACK that database/sql and GORM
// issue for transactions — in order. Each one is a network round trip, which
// is the cost the round-trip tests pin down per operation.
//
// It deliberately doesn't count the Parse/Describe that pgx's statement cache
// sends the first time a query text runs on a connection: whether that
// happens depends on which pooled connection a request lands on, so it would
// make the counts flaky. Those are recorded separately in Prepares.
type statementCounter struct {
	mu         sync.Mutex
	statements []string
	prepares   int
}

var (
	_ pgx.QueryTracer   = (*statementCounter)(nil)
	_ pgx.PrepareTracer = (*statementCounter)(nil)
)

// TraceQueryStart implements pgx.QueryTracer.
func (c *statementCounter) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	c.mu.Lock()
	c.statements = append(c.statements, strings.Join(strings.Fields(data.SQL), " "))
	c.mu.Unlock()
	return ctx
}

// TraceQueryEnd implements pgx.QueryTracer.
func (c *statementCounter) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

// TracePrepareStart implements pgx.PrepareTracer.
func (c *statementCounter) TracePrepareStart(ctx context.Context, _ *pgx.Conn, _ pgx.TracePrepareStartData) context.Context {
	c.mu.Lock()
	c.prepares++
	c.mu.Unlock()
	return ctx
}

// TracePrepareEnd implements pgx.PrepareTracer.
func (c *statementCounter) TracePrepareEnd(context.Context, *pgx.Conn, pgx.TracePrepareEndData) {}

// Reset forgets everything recorded so far.
func (c *statementCounter) Reset() {
	c.mu.Lock()
	c.statements = nil
	c.prepares = 0
	c.mu.Unlock()
}

// Statements returns the statements recorded since the last Reset, in order,
// with whitespace collapsed.
func (c *statementCounter) Statements() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]string(nil), c.statements...)
}

// Prepares returns how many statement-cache prepares happened since Reset.
func (c *statementCounter) Prepares() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.prepares
}
