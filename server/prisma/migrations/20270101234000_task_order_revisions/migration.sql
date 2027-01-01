ALTER TABLE "projects"
ADD COLUMN "taskOrderRevision" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "task_move_operations" (
    "projectId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_move_operations_pkey" PRIMARY KEY ("projectId", "operationId"),
    CONSTRAINT "task_move_operations_projectId_fkey"
        FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "task_move_operations_projectId_revision_idx"
ON "task_move_operations"("projectId", "revision");
