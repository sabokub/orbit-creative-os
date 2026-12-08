"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import CommandIcon, { CommandIconName } from "./CommandIcon";
import type { IntegrationStatus, IntegrationSyncState } from "@/lib/types";

/** Orbit views that read/write the same Studio Brain as the pilot board. */
const TOOLS: Array<{ href: string; label: string; note: string; icon: CommandIconName }> = [
  { href: "/execution", label: "Exécution SMART", note: "Focus et 3 actions du jour", icon: "target" },
  { href: "/dependencies", label: "Dépendances", note: "Graphe et ordre recommandé", icon: "link" },
  { href: "/timeline", label: "Timeline", note: "Échéances datées", icon: "calendar" },
  { href: "/studio/archive", label: "Archive", note: "Historique conservé", icon: "library" },
];

const STATUS_LABEL: Record<IntegrationStatus, string> = { connected: "connecté", not_connected: "à connecter", error: "erreur" };
const STATUS_DOT: Record<IntegrationStatus, string> = {
  connected: "bg-[#5f7a3a]",
  not_connected: "bg-black/25",
  error: "bg-[#b23b3b]",
};

/**
 * Last *stored* integration states (GET only: no sync is triggered from the
 * board). The Sync Center at /integrations remains the place to re-check.
 */
export default function ConnectedTools() {
  const [states, setStates] = useState<IntegrationSyncState[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/studio/integrations", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as IntegrationSyncState[];
      })
      .then((payload) => !cancelled && setStates(payload))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="glass p-5 sm:p-6" aria-labelledby="tools-title">
      <div className="pilot-section-head">
        <div>
          <p className="command-label">Outils connectés</p>
          <h2 id="tools-title" className="mt-1 font-display text-2xl">Même source de vérité, plusieurs vues</h2>
        </div>
        <Link href="/integrations" className="command-pill">Sync Center →</Link>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" aria-live="polite">
        {states?.map((state) => (
          <span key={state.id} className="command-pill" title={state.detail}>
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${STATUS_DOT[state.status]}`} />
            {state.label} · {STATUS_LABEL[state.status]}
          </span>
        ))}
        {!states && !failed && <span className="command-label">Lecture de l&apos;état des intégrations…</span>}
        {failed && <span className="command-label">État des intégrations indisponible — vérifie sur le Sync Center.</span>}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {TOOLS.map((tool) => (
          <Link key={tool.href} href={tool.href} className="pilot-tile">
            <CommandIcon name={tool.icon} className="h-4 w-4" strokeWidth={1.5} />
            <span className="mt-3 block text-[15px] font-medium">{tool.label}</span>
            <span className="mt-0.5 block text-[11px] leading-snug text-[#66686d]">{tool.note}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
