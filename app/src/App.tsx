import { useState } from "react";
import { Disclaimer, DISCLAIMER_TEXT, hasAcknowledged } from "./pages/Disclaimer.tsx";
import { VaultConnect } from "./pages/VaultConnect.tsx";
import { WatchlistPage } from "./pages/WatchlistPage.tsx";
import type { FolderVault } from "./vault/folder-vault.ts";

type Tab = "watchlist" | "import" | "status";

export function App() {
  const [acknowledged, setAcknowledged] = useState(hasAcknowledged);
  const [vault, setVault] = useState<FolderVault | null>(null);
  const [tab, setTab] = useState<Tab>("watchlist");

  let body;
  if (!acknowledged) body = <Disclaimer onAccept={() => setAcknowledged(true)} />;
  else if (!vault) body = <VaultConnect onConnected={setVault} />;
  else
    body = (
      <>
        <nav className="tabs" aria-label="Sections">
          {(
            [
              ["watchlist", "Watchlist"],
              ["import", "Import data"],
              ["status", "Data status"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={tab === id ? "tab active" : "tab"} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
        {tab === "watchlist" && <WatchlistPage vault={vault} />}
        {tab === "import" && <ComingSoon what="Import price files and dividend tables" />}
        {tab === "status" && <ComingSoon what="Data status" />}
      </>
    );

  return (
    <div className="app">
      <header className="header">
        <h1>NZX Legacy Portfolio</h1>
        {vault && (
          <span className="vault-badge" title="Your private data folder">
            Vault: <strong>{vault.name}</strong>
          </span>
        )}
      </header>
      <main>{body}</main>
      <footer className="footer">{DISCLAIMER_TEXT}</footer>
    </div>
  );
}

function ComingSoon({ what }: { what: string }) {
  return (
    <section className="card">
      <h2>{what}</h2>
      <p className="muted">Coming next in Phase 1.</p>
    </section>
  );
}
