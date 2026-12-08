// The reference parser's wording for the faults that the two procedures of specification 2.7.7 name.
const faultNames = new Map([
  ['duplicate grid header separator', 'second divider'], ['empty grid cell', 'empty slot'], ['ragged grid', 'width'],
  ['rowspan in first row', 'no slot above'], ['colspan in first column', 'no slot to the left'],
  ['non-rectangular grid span', 'no rectangle'],
]);

// A rejected parse as the references state it: the category of its one error, and the fault's name if it has one.
export function rejection(result) {
  const errors = result.diagnostics.filter(diagnostic => diagnostic.severity === 'error');
  if (result.status !== 'invalid' || errors.length !== 1) {
    throw new Error('expected one error: ' + JSON.stringify(result.diagnostics));
  }
  const [{ category, message }] = errors;
  return { error: category, ...(faultNames.has(message) && { fault: faultNames.get(message) }) };
}
