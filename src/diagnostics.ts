/**
 * Warnings (spec §1.2, §7.3). A reading has no syntax errors: every source reads as a tree, and a warning reports
 * what §1.2 rule 2 names, with a code and the source range §7.3 gives for that code.
 */

import type { Range } from './source/position.ts';

/** The warning codes of a reading; the last two occur in strict mode only. */
export type WarningCode =
  | 'encoding/ill-formed'
  | 'definition/unused'
  | 'definition/duplicate'
  | 'footnote/unused'
  | 'footnote/duplicate'
  | 'footnote/undefined'
  | 'table/extra-cells'
  | 'code/unclosed'
  | 'html/unclosed'
  | 'block-id/malformed'
  | 'block-id/unattached'
  | 'block-id/extra'
  | 'block-id/duplicate'
  | 'container/attributes'
  | 'container/unclosed'
  | 'metadata/unpaired'
  | 'metadata/attributes'
  | 'resource/content'
  | 'canonical/differs'
  | 'writing/differs';

export interface Warning {
  /** Stable within a compatibility line; the machine-facing part of a warning. */
  readonly code: WarningCode;
  /** Implementation text for people. */
  readonly message: string;
  readonly range: Range;
}
