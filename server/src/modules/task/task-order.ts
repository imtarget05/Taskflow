import { Prisma } from '@prisma/client';
import { StatusCodes } from 'http-status-codes';
import { AppError } from '../../utils/errors';

export { rankTaskInsertion, TASK_ORDER_GAP } from './task-rank';

export async function lockProjectTaskOrder(tx: Prisma.TransactionClient, projectId: string) {
  await tx.$queryRaw(
    Prisma.sql`SELECT "id" FROM "projects" WHERE "id" = ${projectId} FOR UPDATE`
  );
  const project = await tx.project.findUnique({
    where: { id: projectId },
    select: { taskOrderRevision: true },
  });
  if (!project) throw new AppError('Project not found', StatusCodes.NOT_FOUND);
  return project.taskOrderRevision;
}

export async function advanceProjectTaskOrder(tx: Prisma.TransactionClient, projectId: string) {
  const project = await tx.project.update({
    where: { id: projectId },
    data: { taskOrderRevision: { increment: 1 } },
    select: { taskOrderRevision: true },
  });
  return project.taskOrderRevision;
}
