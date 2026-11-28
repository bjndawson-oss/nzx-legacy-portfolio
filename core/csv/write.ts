/**
 * CSV writer matching docs/03-data-model.md §1: UTF-8, LF line endings,
 * a "# schema=<name> v<n>" first line, then a header row, RFC 4180 quoting.
 */

function quote(value: string): string {
  return /[",\n\r]/.test(value) || value !== value.trim() ? `"${value.replace(/"/g, '""')}"` : value;
}

export function writeCsv(schema: string, version: number, header: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [`# schema=${schema} v${version}`, header.map(quote).join(",")];
  for (const row of rows) lines.push(row.map(quote).join(","));
  return lines.join("\n") + "\n";
}

/** Splits off the "# schema=<name> v<n>" line, if present. */
export function readSchemaLine(text: string): { schema: string; version: number; rest: string } | null {
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  const m = /^#\s*schema=([a-z0-9-]+)\s+v(\d+)[^\n]*\n?/i.exec(src);
  if (!m || m[1] === undefined || m[2] === undefined) return null;
  return { schema: m[1].toLowerCase(), version: Number(m[2]), rest: src.slice(m[0].length) };
}
