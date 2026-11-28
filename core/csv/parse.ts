/**
 * Minimal RFC 4180 CSV parser (docs/03-data-model.md §1).
 * Handles quoted fields, "" escapes, commas/newlines inside quotes, CRLF or LF,
 * and a leading UTF-8 BOM. Returns rows with their 1-based line numbers so
 * every import problem can be reported against the exact line.
 */

export interface CsvRow {
  /** 1-based line number where the row starts */
  line: number;
  fields: string[];
}

export interface CsvResult {
  rows: CsvRow[];
  /** Problems such as an unterminated quote. */
  errors: { line: number; message: string }[];
}

export function parseCsv(text: string): CsvResult {
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  const rows: CsvRow[] = [];
  const errors: CsvResult["errors"] = [];

  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let rowStartLine = 1;
  let rowHasContent = false;

  const endField = () => {
    fields.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    // Skip completely blank lines.
    if (rowHasContent || fields.length > 1 || fields[0] !== "") {
      rows.push({ line: rowStartLine, fields });
    }
    fields = [];
    rowHasContent = false;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      rowHasContent = true;
    } else if (ch === ",") {
      endField();
      rowHasContent = true;
    } else if (ch === "\r") {
      // Ignore; the following \n ends the row.
    } else if (ch === "\n") {
      endRow();
      line++;
      rowStartLine = line;
    } else {
      field += ch;
      rowHasContent = true;
    }
  }
  if (inQuotes) {
    errors.push({ line: rowStartLine, message: "Unterminated quoted field" });
  }
  if (field !== "" || fields.length > 0 || rowHasContent) endRow();

  return { rows, errors };
}
