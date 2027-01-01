import { Prisma, Role } from '@prisma/client';
import { createHash } from 'node:crypto';
import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { asyncHandler, AppError, validationError } from '../../utils/errors';
import { emitToProject, SOCKET_EVENTS } from '../../lib/socket';
import { assertRole } from '../project/project.service';
import { prisma } from '../../lib/prisma';
import { createActivity } from '../activity/activity.service';
import { lockProjectTaskOrder, rankTaskInsertion, TASK_ORDER_GAP } from '../task/task-order';
import { createColumn, deleteColumn, renameColumn } from './column.service';

const createSchema = z.object({
  name: z.string().min(1).max(80),
});

const updateSchema = z.object({
  name: z.string().min(1).max(80),
});

const moveSchema = z.object({
  taskId: z.string().min(1),
  sourceColumnId: z.string().min(1),
  targetColumnId: z.string().min(1),
  sourceIndex: z.number().int().min(0),
  targetIndex: z.number().int().min(0),
  operationId: z.string().uuid(),
  expectedRevision: z.number().int().min(0),
});

const idParam = z.object({ projectId: z.string().min(1), columnId: z.string().min(1) });

export const create = asyncHandler(async (req: Request, res: Response) => {
  const params = idParam.omit({ columnId: true }).safeParse(req.params);
  const body = createSchema.safeParse(req.body);
  if (!params.success) throw validationError(params.error, 'Invalid ids');
  if (!body.success) throw validationError(body.error, 'Invalid column data');

  await assertRole(params.data.projectId, req.user!.id, Role.MEMBER);

  const column = await createColumn(params.data.projectId, body.data.name);

  emitToProject(column.projectId, SOCKET_EVENTS.COLUMN_CREATED, column);
  createActivity(params.data.projectId, req.user!.id, null, 'COLUMN_CREATED', {
    columnId: column.id,
    name: column.name,
  });
  res.status(StatusCodes.CREATED).json({ success: true, data: column });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const params = idParam.safeParse(req.params);
  const body = updateSchema.safeParse(req.body);
  if (!params.success) throw validationError(params.error, 'Invalid ids');
  if (!body.success) throw validationError(body.error, 'Invalid column data');

  await assertRole(params.data.projectId, req.user!.id, Role.MEMBER);
  const updatedColumn = await renameColumn(params.data.projectId, params.data.columnId, body.data.name);
  emitToProject(params.data.projectId, SOCKET_EVENTS.COLUMN_UPDATED, updatedColumn);
  createActivity(params.data.projectId, req.user!.id, null, 'COLUMN_RENAMED', {
    columnId: updatedColumn.id,
    name: updatedColumn.name,
  });
  res.status(StatusCodes.OK).json({ success: true, data: updatedColumn });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  const params = idParam.safeParse(req.params);
  if (!params.success) throw validationError(params.error, 'Invalid ids');

  // Owner of project is required to delete a column (destructive).
  await assertRole(params.data.projectId, req.user!.id, Role.OWNER);

  await deleteColumn(params.data.projectId, params.data.columnId);
  emitToProject(params.data.projectId, SOCKET_EVENTS.COLUMN_DELETED, {
    id: params.data.columnId,
  });
  createActivity(params.data.projectId, req.user!.id, null, 'COLUMN_DELETED', {
    columnId: params.data.columnId,
  });
  res.status(StatusCodes.OK).json({ success: true, message: 'Column deleted' });
});

/**
 * Reorder: move task from sourceColumnId -> targetColumnId at targetIndex.
 * Used by the drag-and-drop interaction (both intra and inter column).
 * Emits a realtime update to the project room.
 */
export const moveTask = asyncHandler(async (req: Request, res: Response) => {
  const params = idParam.safeParse(req.params);
  const body = moveSchema.safeParse(req.body);
  if (!params.success) throw validationError(params.error, 'Invalid ids');
  if (!body.success) throw validationError(body.error, 'Invalid move data');

  await assertRole(params.data.projectId, req.user!.id, Role.MEMBER);
  if (params.data.columnId !== body.data.sourceColumnId) {
    throw new AppError('Route column does not match source column', StatusCodes.BAD_REQUEST);
  }
  const requestHash = createHash('sha256')
    .update(JSON.stringify([
      body.data.taskId,
      body.data.sourceColumnId,
      body.data.targetColumnId,
      body.data.targetIndex,
      body.data.expectedRevision,
    ]))
    .digest('hex');

  const move = await prisma.$transaction(async (tx) => {
    const currentRevision = await lockProjectTaskOrder(tx, params.data.projectId);

    const prior = await tx.taskMoveOperation.findUnique({
      where: {
        projectId_operationId: {
          projectId: params.data.projectId,
          operationId: body.data.operationId,
        },
      },
    });
    if (prior) {
      if (prior.requestHash !== requestHash) {
        throw new AppError('Operation id was already used for a different move', StatusCodes.CONFLICT);
      }
      const replayTask = await tx.task.findUnique({ where: { id: prior.taskId } });
      return { task: replayTask, revision: prior.revision, replay: true };
    }

    if (currentRevision !== body.data.expectedRevision) {
      throw new AppError('Board order changed; reload and retry the move', StatusCodes.CONFLICT);
    }

    const [sourceColumn, targetColumn] = await Promise.all([
      tx.column.findUnique({ where: { id: body.data.sourceColumnId }, select: { projectId: true } }),
      tx.column.findUnique({ where: { id: body.data.targetColumnId }, select: { projectId: true } }),
    ]);
    if (
      !sourceColumn ||
      !targetColumn ||
      sourceColumn.projectId !== params.data.projectId ||
      targetColumn.projectId !== params.data.projectId
    ) {
      throw new AppError('Columns do not belong to project', StatusCodes.BAD_REQUEST);
    }

    const task = await tx.task.findFirst({
      where: {
        id: body.data.taskId,
        projectId: params.data.projectId,
        columnId: body.data.sourceColumnId,
      },
    });
    if (!task) throw new AppError('Task is not at the expected source column', StatusCodes.CONFLICT);

    const orderByPosition = [{ position: 'asc' as const }, { id: 'asc' as const }];
    const sourceTasks = await tx.task.findMany({
      where: { columnId: body.data.sourceColumnId, id: { not: task.id } },
      orderBy: orderByPosition,
    });
    const targetTasks = body.data.sourceColumnId === body.data.targetColumnId
      ? sourceTasks
      : await tx.task.findMany({
        where: { columnId: body.data.targetColumnId },
        orderBy: orderByPosition,
      });
    const destination = [...targetTasks];
    const targetIndex = Math.min(body.data.targetIndex, destination.length);
    destination.splice(targetIndex, 0, task);
    const rank = rankTaskInsertion(destination, targetIndex);

    if (rank.compact) {
      for (const [index, item] of destination.entries()) {
        await tx.task.update({
          where: { id: item.id },
          data: {
            position: index * TASK_ORDER_GAP,
            ...(body.data.sourceColumnId !== body.data.targetColumnId
              ? { columnId: body.data.targetColumnId }
              : {}),
          },
        });
      }
    } else {
      await tx.task.update({
        where: { id: task.id },
        data: {
          position: rank.position,
          ...(body.data.sourceColumnId !== body.data.targetColumnId
            ? { columnId: body.data.targetColumnId }
            : {}),
        },
      });
    }
    if (body.data.sourceColumnId !== body.data.targetColumnId) {
      for (const [index, item] of sourceTasks.entries()) {
        await tx.task.update({
          where: { id: item.id },
          data: { position: index * TASK_ORDER_GAP },
        });
      }
    }

    const revision = currentRevision + 1;
    await tx.project.update({
      where: { id: params.data.projectId },
      data: { taskOrderRevision: revision },
    });
    await tx.taskMoveOperation.create({
      data: {
        projectId: params.data.projectId,
        operationId: body.data.operationId,
        taskId: task.id,
        requestHash,
        revision,
      },
    });
    return {
      task: await tx.task.findUnique({ where: { id: task.id } }),
      revision,
      replay: false,
    };
  });

  if (move.replay) {
    res.status(StatusCodes.OK).json({
      success: true,
      data: move.task,
      orderRevision: move.revision,
      replay: true,
    });
    return;
  }

  emitToProject(params.data.projectId, SOCKET_EVENTS.TASK_MOVED, {
    taskId: body.data.taskId,
    sourceColumnId: body.data.sourceColumnId,
    targetColumnId: body.data.targetColumnId,
    targetIndex: body.data.targetIndex,
    orderRevision: move.revision,
  });
  createActivity(params.data.projectId, req.user!.id, body.data.taskId, 'TASK_MOVED', {
    sourceColumnId: body.data.sourceColumnId,
    targetColumnId: body.data.targetColumnId,
    operationId: body.data.operationId,
    orderRevision: move.revision,
  });
  res.status(StatusCodes.OK).json({
    success: true,
    data: move.task,
    orderRevision: move.revision,
    replay: false,
  });
});
