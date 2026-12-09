import type { InlineWork } from './inline/work.ts';
import type { BlockFault, RecoveryPart } from './blocks.ts';

/** The first separator gives the slot Grid scope (§5.3). The closer gives it ordinary
 * body scope. Keep the first fault for each reading. Only recovery needs the intervening blocks. */
export class FirstFencedSlot {
  private cellFault?: BlockFault;
  private bodyFault?: BlockFault;
  private readonly readings?: { cell: RecoveryPart; body?: RecoveryPart }[];
  private hasBlockError = false;

  constructor(recover: boolean) {
    if (recover) this.readings = [];
  }

  get hasId(): boolean { return this.cellFault !== undefined; }

  recordId(fault: BlockFault, ordinary: 'valid' | 'invalid'): void {
    this.record(fault, ordinary === 'invalid' ? { ...fault, category: 'syntax' } : undefined);
  }

  recordError(fault: BlockFault): void {
    this.hasBlockError = true;
    this.record(fault, fault);
  }

  private record(cell: BlockFault, body: BlockFault | undefined): void {
    this.cellFault ??= cell;
    if (body) this.bodyFault ??= body;
    this.readings?.push(body ? { cell, body } : { cell });
  }

  recordBlock({ node, start, nodeCount }: Extract<RecoveryPart, { status: 'ok' }>, end: number): void {
    if (!this.readings) return;
    const block = { status: 'ok', node, start, end, nodeCount } as const;
    this.readings.push({ cell: block, body: block });
  }

  resolve(grid: boolean, consumedEnd: number, work: InlineWork): (BlockFault & { following?: RecoveryPart[] }) | undefined {
    const first = grid ? this.cellFault : this.bodyFault;
    if (!first || !this.readings) return first;

    let ownedEnd = first.recoveryEnd ?? first.safeEnd;
    const following: RecoveryPart[] = [];
    let faults = 0;
    work.step(this.readings.length);
    for (const reading of this.readings) {
      const part = grid ? reading.cell : reading.body;
      if (!part) continue;
      if (part.status === 'ok') {
        // A block with a forbidden ID is already in the ID's error block.
        if (faults && part.start >= ownedEnd) following.push(part);
      } else {
        // An error block reaches back over the block that its ID line follows. Where an earlier error block
        // holds that block, the later one starts at the ID line, so that the two share no line.
        const from = part.from !== undefined && part.from >= ownedEnd ? part.from : part.start;
        if (faults) following.push({ ...part, from });
        faults += 1;
        ownedEnd = part.recoveryEnd ?? part.safeEnd;
      }
    }
    if (faults === 1 && !this.hasBlockError) return { ...first, recoveryEnd: consumedEnd };
    return { ...first, following };
  }
}
