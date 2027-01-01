# S10 Interview Evidence

- Main flow: `server/src/modules/column/column.controller.ts::moveTask`
- Revision lock: `server/src/modules/task/task-order.ts`
- Rank and compaction: `server/src/modules/task/task-rank.ts`
- Migration: `server/prisma/migrations/20270101234000_task_order_revisions/migration.sql`
- Test: `server/src/modules/task/__tests__/task-order.test.ts`

The implementation is local/mock evidence only. PostgreSQL integration,
live reconnect traffic, and client E2E were not executed in this session.
