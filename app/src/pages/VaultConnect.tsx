import { useEffect, useState } from "react";
import { FolderVault, folderAccessSupported, recallVaultHandle, rememberVaultHandle } from "../vault/folder-vault.ts";

/** Folders the owner may already have created inside the vault (DECISIONS D-24). */
const EXPECTED_FOLDERS = ["Backups", "Market_Data_Files", "watchlist.csv"];

type Step =
  | { kind: "idle" }
  | { kind: "reconnect"; handle: FileSystemDirectoryHandle }
  | { kind: "confirm-new"; vault: FolderVault; contents: string[] }
  | { kind: "error"; message: string };

export function VaultConnect({ onConnected }: { onConnected: (v: FolderVault) => void }) {
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void recallVaultHandle().then((handle) => {
      if (handle) setStep({ kind: "reconnect", handle });
    });
  }, []);

  const open = async (handle: FileSystemDirectoryHandle) => {
    setBusy(true);
    try {
      if ((await handle.queryPermission({ mode: "readwrite" })) !== "granted") {
        if ((await handle.requestPermission({ mode: "readwrite" })) !== "granted") {
          setStep({ kind: "error", message: "Permission to use the folder was not given. Click again and choose “Allow”." });
          return;
        }
      }
      const vault = new FolderVault(handle);
      const info = await vault.readInfo();
      if (info) {
        await rememberVaultHandle(handle);
        onConnected(vault);
        return;
      }
      const contents = (await vault.list()).map((e) => e.name);
      setStep({ kind: "confirm-new", vault, contents });
    } catch (e) {
      const message =
        e instanceof DOMException && e.name === "NotFoundError"
          ? "That folder can't be found. Is the USB drive plugged in? Its drive letter may have changed — choose the folder again."
          : (e as Error).message;
      setStep({ kind: "error", message });
    } finally {
      setBusy(false);
    }
  };

  const choose = async () => {
    try {
      const handle = await window.showDirectoryPicker?.({ id: "nzxlp-vault", mode: "readwrite" });
      if (handle) await open(handle);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // user cancelled
      setStep({ kind: "error", message: (e as Error).message });
    }
  };

  const setUp = async (vault: FolderVault) => {
    setBusy(true);
    try {
      await vault.initialise();
      await rememberVaultHandle(vault.root);
      onConnected(vault);
    } catch (e) {
      setStep({ kind: "error", message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  if (!folderAccessSupported()) {
    return (
      <section className="card narrow">
        <h2>Please use Microsoft Edge or Google Chrome</h2>
        <p>This browser can't save to a folder on your computer, which the app needs for your private data.</p>
      </section>
    );
  }

  return (
    <section className="card narrow">
      <h2>Your private data folder</h2>
      <p>
        Choose the folder that holds your records, e.g. <code>E:\Vault</code> on your USB drive. Everything stays in that folder.
        Nothing is uploaded.
      </p>

      {step.kind === "reconnect" && (
        <p>
          <button className="primary" disabled={busy} onClick={() => void open(step.handle)}>
            Reconnect to “{step.handle.name}”
          </button>{" "}
          <button disabled={busy} onClick={() => void choose()}>
            Choose a different folder
          </button>
        </p>
      )}

      {(step.kind === "idle" || step.kind === "error") && (
        <p>
          <button className="primary" disabled={busy} onClick={() => void choose()}>
            Choose folder…
          </button>
        </p>
      )}

      {step.kind === "confirm-new" && (
        <div className="notice">
          <p>
            <strong>“{step.vault.name}”</strong> isn't set up as a vault yet.
          </p>
          {step.contents.filter((n) => !EXPECTED_FOLDERS.includes(n)).length > 0 ? (
            <p className="warn">
              It already contains other items: {step.contents.filter((n) => !EXPECTED_FOLDERS.includes(n)).join(", ")}. The app
              won't change them, but a dedicated folder is tidier.
            </p>
          ) : (
            <p className="muted">It contains: {step.contents.length ? step.contents.join(", ") : "nothing yet"}.</p>
          )}
          <button className="primary" disabled={busy} onClick={() => void setUp(step.vault)}>
            Set up this folder as my vault
          </button>{" "}
          <button disabled={busy} onClick={() => setStep({ kind: "idle" })}>
            Cancel
          </button>
        </div>
      )}

      {step.kind === "error" && <p className="error">{step.message}</p>}
    </section>
  );
}
