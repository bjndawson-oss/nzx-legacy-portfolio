import { nowStamp } from "../clock.ts";

/**
 * FolderVault: your private data as plain files in a folder you choose, e.g. on your USB stick
 * (docs/02-architecture.md §6.3, §8; DECISIONS D-24). Nothing here ever leaves your computer.
 */

export interface VaultInfo {
  schema: "vault";
  schema_version: 1;
  created_at: string;
  note: string;
}

export const VAULT_INFO_FILE = "vault.json";

export class VaultError extends Error {}

export class FolderVault {
  readonly root: FileSystemDirectoryHandle;
  constructor(root: FileSystemDirectoryHandle) {
    this.root = root;
  }

  get name(): string {
    return this.root.name;
  }

  private async dirFor(path: string, create: boolean): Promise<{ dir: FileSystemDirectoryHandle; file: string }> {
    const parts = path.split("/").filter((p) => p !== "");
    const file = parts.pop();
    if (!file) throw new VaultError(`Invalid vault path "${path}"`);
    let dir = this.root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
    return { dir, file };
  }

  /** File contents, or null if the file doesn't exist. Other problems are thrown, never hidden. */
  async read(path: string): Promise<string | null> {
    try {
      const { dir, file } = await this.dirFor(path, false);
      const handle = await dir.getFileHandle(file);
      return await (await handle.getFile()).text();
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotFoundError") return null;
      throw e;
    }
  }

  /**
   * Save a file safely. The browser writes to a temporary copy and only replaces the real file
   * when the write finishes (so pulling the USB stick mid-save leaves the old file intact).
   * We then read it back and check it matches, so a bad write is reported, not ignored.
   */
  async writeAtomic(path: string, content: string): Promise<void> {
    const { dir, file } = await this.dirFor(path, true);
    const handle = await dir.getFileHandle(file, { create: true });
    const writable = await handle.createWritable();
    try {
      await writable.write(content);
      await writable.close();
    } catch (e) {
      await writable.abort().catch(() => undefined);
      throw new VaultError(`Couldn't save ${path}: ${(e as Error).message}. The previous version is unchanged.`);
    }
    const check = await (await handle.getFile()).text();
    if (check !== content) throw new VaultError(`Saved ${path} but reading it back didn't match. Please check the drive.`);
  }

  async list(): Promise<{ name: string; kind: "file" | "directory" }[]> {
    const out: { name: string; kind: "file" | "directory" }[] = [];
    for await (const h of this.root.values()) out.push({ name: h.name, kind: h.kind });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Files in a subfolder with size and modified time (folder is created if missing). */
  async listFiles(folder: string): Promise<{ name: string; size: number; lastModified: number }[]> {
    let dir = this.root;
    for (const part of folder.split("/").filter((p) => p !== "")) dir = await dir.getDirectoryHandle(part, { create: true });
    const out: { name: string; size: number; lastModified: number }[] = [];
    for await (const h of dir.values()) {
      if (h.kind !== "file") continue;
      const f = await (h as FileSystemFileHandle).getFile();
      out.push({ name: h.name, size: f.size, lastModified: f.lastModified });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async readInfo(): Promise<VaultInfo | null> {
    const text = await this.read(VAULT_INFO_FILE);
    if (text === null) return null;
    let info: unknown;
    try {
      info = JSON.parse(text);
    } catch {
      throw new VaultError(`${VAULT_INFO_FILE} is damaged (not valid JSON). Restore it from a backup.`);
    }
    if ((info as VaultInfo)?.schema !== "vault") throw new VaultError(`${VAULT_INFO_FILE} isn't a vault file.`);
    return info as VaultInfo;
  }

  async initialise(): Promise<VaultInfo> {
    const info: VaultInfo = {
      schema: "vault",
      schema_version: 1,
      created_at: nowStamp(),
      note: "Private data for NZX Legacy Portfolio. Plain CSV/JSON files. Never upload this folder anywhere public.",
    };
    await this.writeAtomic(VAULT_INFO_FILE, JSON.stringify(info, null, 2) + "\n");
    return info;
  }
}

// ---- Remembering the chosen folder between visits (browser storage; permission is re-asked each session) ----

const DB = "nzx-legacy";
const STORE = "handles";
const KEY = "vault";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function rememberVaultHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(handle, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Not fatal: you'll just pick the folder again next time.
  }
}

export async function recallVaultHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export function folderAccessSupported(): boolean {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}
