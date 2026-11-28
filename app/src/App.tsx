import { useState } from "react";
import { Disclaimer, DISCLAIMER_TEXT, hasAcknowledged } from "./pages/Disclaimer.tsx";
import { VaultConnect } from "./pages/VaultConnect.tsx";
import { WatchlistPage } from "./pages/WatchlistPage.tsx";
import { ImportPage } from "./pages/ImportPage.tsx";
import { DataStatusPage } from "./pages/DataStatusPage.tsx";
import { CompaniesPage } from "./pages/CompaniesPage.tsx";
import { ScoringSettingsPage } from "./pages/ScoringSettingsPage.tsx";
import type { FolderVault } from "./vault/folder-vault.ts";

type Tab = "companies" | "watchlist" | "import" | "status" | "settings";

export function App() {
  const [acknowledged, setAcknowledged] = useState(hasAcknowledged);
  const [vault, setVault] = useState<FolderVault | null>(null);
  const [tab, setTab] = useState<Tab>("companies");

  let body;
  if (!acknowledged) body = <Disclaimer onAccept={() => setAcknowledged(true)} />;
  else if (!vault) body = <VaultConnect onConnected={setVault} />;
  else
    body = (
      <>
        <nav className="tabs" aria-label="Sections">
          {(
            [
              ["companies", "Companies"],
              ["watchlist", "Watchlist"],
              ["import", "Import data"],
              ["status", "Data status"],
              ["settings", "Score settings"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={tab === id ? "tab active" : "tab"} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
        {tab === "companies" && <CompaniesPage vault={vault} />}
        {tab === "watchlist" && <WatchlistPage vault={vault} />}
        {tab === "import" && <ImportPage vault={vault} />}
        {tab === "status" && <DataStatusPage vault={vault} />}
        {tab === "settings" && <ScoringSettingsPage vault={vault} />}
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

