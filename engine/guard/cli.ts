/**
 * Runs the personal-data guard over every file git would commit
 * (tracked + staged + untracked-but-not-ignored). Exits 1 on any violation.
 * Usage: npm run guard
 */
import { execFileSync } from "node:child_process";
import { openSync, readSync, closeSync } from "node:fs";
import { findPersonalData, type CandidateFile } from "./guard.ts";

function gitFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    encoding: "utf8",
  });
  return out.split("\0").filter((p) => p.length > 0);
}

function readFirstLine(path: string): string {
  try {
    const fd = openSync(path, "r");
    try {
      const buf = Buffer.alloc(256);
      const n = readSync(fd, buf, 0, buf.length, 0);
      return buf.subarray(0, n).toString("utf8").split(/\r?\n/)[0] ?? "";
    } finally {
      closeSync(fd);
    }
  } catch {
    return "";
  }
}

const files: CandidateFile[] = gitFiles().map((path) => ({ path, firstLine: readFirstLine(path) }));
const violations = findPersonalData(files);

if (violations.length > 0) {
  console.error("Personal-data guard FAILED. These files must not be committed:");
  for (const v of violations) console.error(`  - ${v.path}  (${v.reason})`);
  process.exit(1);
}
console.log(`Personal-data guard OK (${files.length} files checked).`);
