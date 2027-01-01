import { csvFilename, downloadCsv, type CsvCell } from './csv';

/** Downloads CSV rows with Bloom's naming convention. Returns false if the browser blocked it. */
export function exportCsv(name: string, rows: CsvCell[][]): boolean {
  return downloadCsv(csvFilename(name), rows);
}

export function csvErrorMessage(): string {
  return 'Your browser blocked the download. Allow downloads for this site and try again.';
}
