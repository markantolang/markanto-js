import type { Document, ResourceBudget } from '../ast.ts';
import type { CanonicalFormatResult } from '../parser-contract.ts';
import { checkSpelling } from '../validator/validate.ts';

export function format(document: Document, budget?: ResourceBudget): CanonicalFormatResult {
  const result = checkSpelling(document, budget === undefined ? {} : { resourceBudget: budget });
  return result.status === 'ok' ? { ...result, diagnostics: [] } : result;
}
