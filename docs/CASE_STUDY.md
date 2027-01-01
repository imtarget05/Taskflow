# Concurrent Kanban Ordering after Offline Reconnect

Implementation commit: `75018dd`.

## Result

The move endpoint now accepts `taskId`, `operationId`, and
`expectedRevision`. It serializes moves by locking the project row,
rejects stale revisions, deduplicates the same operation id, and assigns
gap-based ranks. Rank exhaustion triggers transactional compaction.

The existing integer task position remains compatible; the new gap is
`1024`. Equal ranks sort by task id, preserving deterministic board order.

## Verification

Raw local command:

```text
cd server && bun test src/modules/task/__tests__/task-order.test.ts
```

Raw result:

```text
2 pass
0 fail
2 expect() calls
```

Full PostgreSQL integration, using an isolated test database:

```text
7 passed suites
86 passed tests
0 failed
Time: 76.968 s
```

Server typecheck passed. Dependencies were installed from the committed
lockfile; no live application database was used.

Local full-stack smoke at `6081cc4`:

- Vite client root: HTTP 200
- Vite `/api/health`: HTTP 200, database `up`, LLM `unconfigured`
- Synthetic registration/project/task creation: HTTP 201
- Synthetic same-column reorder: HTTP 200, `orderRevision=3`
- Final board contained both tasks once, with the moved task first

## Security boundaries

The endpoint keeps the existing member-role check. Project and column
ownership is checked inside the transaction. Raw SQL uses Prisma bindings,
not string interpolation. Replay is scoped to project and operation id.
