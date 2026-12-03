import { ResourceExceeded } from '../../shared/resource.ts';

// Implementation policy (§7.5), in scanner steps per UTF-16 source unit.
export function inlineWorkLimit(length: number): number {
  return 128 * length + 4096;
}

export class InlineWorkExceeded extends ResourceExceeded {
  constructor() { super('inline work budget exceeded'); }
}

export class InlineWork {
  steps = 0;
  readonly limit: number;

  constructor(limit: number) { this.limit = limit; }

  observeReader?: (origin?: Uint32Array) => (cursor: number, opener?: string) => void;

  step(count = 1): void {
    this.steps += count;
    if (this.steps > this.limit) throw new InlineWorkExceeded();
  }
}
