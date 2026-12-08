# Architecture Decision Records

Short records of decisions that are costly to rediscover, especially decisions **not** to build something, and why. One file per decision: `NNNN-kebab-title.md`, numbered in order and never reused.

Each record has **Status** (Proposed / Accepted / Superseded by NNNN), **Date**, **Context**, **Decision**, **Consequences**, and, for deferrals, **Revisit when**. To change a decision, add a new ADR that supersedes the old one rather than rewriting it.

| ADR                                               | Decision                                                                                  | Status   |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------- |
| [0001](0001-defer-facebook-video-content-type.md) | Defer the Facebook video / Reel content type                                              | Accepted |
| [0002](0002-sharing-model.md)                     | Long-term sharing model: two slots, private audiences (direction, not scheduled)          | Accepted |
| [0003](0003-term-definitions-table.md)            | Definitions live in their own table under a Defined term, not as content                  | Accepted |
| [0004](0004-operation-tags-and-timing-header.md)  | GraphQL requests carry an operation tag (`?op=`), and the API sends `Timing-Allow-Origin` | Accepted |
