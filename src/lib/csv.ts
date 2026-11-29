/** Serialize rows as UTF-8 CSV with spreadsheet-formula injection protection. */
export type CsvCell = string | number | boolean | null | undefined;

export function toCsv(rows: CsvCell[][]): string {
  const escapeCell = (value: CsvCell) => {
    let text = String(value ?? "");
    if (typeof value === "string" && /^[\\t\\r\\n ]*[=+\\-@]/.test(value)) {
      text = "'" + text;
    }
    return '"' + text.replace(/"/g, '""') + '"';
  };

  return "\\uFEFF" + rows.map((row) => row.map(escapeCell).join(",")).join("\\r\\n");
}
