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

Full Jest/Prisma integration tests were not runnable because this checkout
has no `node_modules`; no install or heavy build was run.

## Security boundaries

The endpoint keeps the existing member-role check. Project and column
ownership is checked inside the transaction. Raw SQL uses Prisma bindings,
not string interpolation. Replay is scoped to project and operation id.
