export const TASK_ORDER_GAP = 1024;

export function rankTaskInsertion<T extends { id: string; position: number }>(
  orderedTasks: T[],
  insertionIndex: number
): { position: number; compact: boolean } {
  if (orderedTasks.length === 1) return { position: 0, compact: false };

  const left = orderedTasks[insertionIndex - 1];
  const right = orderedTasks[insertionIndex + 1];
  const lower = left ? left.position : right!.position - TASK_ORDER_GAP;
  const upper = right ? right.position : left!.position + TASK_ORDER_GAP;
  if (upper - lower <= 1) {
    return { position: insertionIndex * TASK_ORDER_GAP, compact: true };
  }
  return { position: Math.floor((lower + upper) / 2), compact: false };
}
