# S10 Interview Evidence

- Main flow: `server/src/modules/column/column.controller.ts::moveTask`
- Revision lock: `server/src/modules/task/task-order.ts`
- Rank and compaction: `server/src/modules/task/task-rank.ts`
- Migration: `server/prisma/migrations/20270101234000_task_order_revisions/migration.sql`
- Test: `server/src/modules/task/__tests__/task-order.test.ts`

The implementation is local/mock evidence only. PostgreSQL integration,
live reconnect traffic, and client E2E were not executed in this session.

45-second answer: Taskflow assigns gap-based ranks and serializes moves with
a project lock, revision check, and operation id, so stale or duplicate
replays cannot reorder the board twice. The 2 focused rank tests pass; the
historical isolated PostgreSQL run recorded 86/86. The remaining interview
honesty point is that the 86 run and authoritative audit are not current
clean-HEAD proof.

Vietnamese 2-minute walkthrough: business invariant is one deterministic
board order under concurrent move/retry. The controller accepts task,
operation id and expected revision; the transaction locks the project,
rejects stale revisions, deduplicates replay, assigns a gap rank, and
compacts only when no integer gap remains. Rank tests cover midpoint and
exhaustion; isolated PostgreSQL evidence covers 86 tests. Offline
materialization now proves the patched lock runs in isolation, while
release remains blocked until S8/privacy/license/secret review and an
authoritative dependency audit.
