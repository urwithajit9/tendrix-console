import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Api } from "./api/client";
import { History } from "./pages/History";
import { Login } from "./pages/Login";
import { Members } from "./pages/Members";
import { Profiles } from "./pages/Profiles";
import { SiteOverview } from "./pages/SiteOverview";
import { Sites } from "./pages/Sites";
import { Zones } from "./pages/Zones";
import type { Seed } from "./seed";

type View =
  | { page: "sites" }
  | { page: "site"; id: string }
  | { page: "zones"; id: string }
  | { page: "plants"; id: string }
  | { page: "history"; id: string }
  | { page: "members"; id: string };

export function App({ api, loadSeed }: { api: Api; loadSeed: () => Promise<Seed> }) {
  const [signedIn, setSignedIn] = useState(api.signedIn());
  const [view, setView] = useState<View>({ page: "sites" });
  const qc = useQueryClient();

  if (!signedIn) return <Login api={api} onSignedIn={() => setSignedIn(true)} />;

  async function logout() {
    await api.logout();
    qc.clear();
    setView({ page: "sites" });
    setSignedIn(false);
  }

  return (
    <main>
      <nav>
        <button onClick={() => setView({ page: "sites" })}>Sites</button>
        {view.page !== "sites" && (
          <>
            <button onClick={() => setView({ page: "site", id: view.id })}>Overview</button>
            <button onClick={() => setView({ page: "zones", id: view.id })}>Zones</button>
            <button onClick={() => setView({ page: "plants", id: view.id })}>Plants</button>
            <button onClick={() => setView({ page: "history", id: view.id })}>History</button>
            <button onClick={() => setView({ page: "members", id: view.id })}>Members</button>
          </>
        )}
        <button onClick={logout}>Sign out</button>
      </nav>
      {view.page === "sites" && <Sites api={api} onOpen={(id) => setView({ page: "site", id })} />}
      {view.page === "site" && <SiteOverview api={api} siteId={view.id} />}
      {view.page === "zones" && <Zones api={api} siteId={view.id} loadSeed={loadSeed} />}
      {view.page === "plants" && <Profiles api={api} siteId={view.id} />}
      {view.page === "history" && <History api={api} siteId={view.id} />}
      {view.page === "members" && <Members api={api} siteId={view.id} />}
    </main>
  );
}
