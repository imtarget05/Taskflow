import { rankTaskInsertion, TASK_ORDER_GAP } from '../task-rank';

describe('rankTaskInsertion', () => {
  it('allocates a deterministic midpoint without rewriting neighboring ranks', () => {
    const result = rankTaskInsertion(
      [{ id: 'a', position: 0 }, { id: 'moving', position: 4096 }, { id: 'b', position: 1024 }],
      1
    );
    expect(result).toEqual({ position: 512, compact: false });
  });

  it('requests transactional compaction when no integer rank remains', () => {
    const result = rankTaskInsertion(
      [{ id: 'a', position: 10 }, { id: 'moving', position: 900 }, { id: 'b', position: 11 }],
      1
    );
    expect(result).toEqual({ position: TASK_ORDER_GAP, compact: true });
  });
});
