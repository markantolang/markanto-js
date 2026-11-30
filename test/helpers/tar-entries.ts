/** Archive member names from tar -tzf, which can use CRLF on Windows. */
export function tarEntries(listing: string): string[] {
  return listing.split(/\r?\n/u).filter(Boolean);
}
