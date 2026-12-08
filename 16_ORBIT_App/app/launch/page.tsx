"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import CommandIcon from "@/components/CommandIcon";
import ConnectedTools from "@/components/ConnectedTools";
import StudioItemCard from "@/components/StudioItemCard";
import TaskCheckbox from "@/components/TaskCheckbox";
import { useStudioBrain } from "@/contexts/StudioBrainContext";
import { formatShortDate } from "@/lib/format";
import {
  buildPilotBoard,
  pruneObsoleteDependenciesPatch,
  reorderPatches,
  requalifyPatch,
  RequalifyAction,
  toggleDonePatch,
} from "@/lib/pilotBoard";
import { scoreAll } from "@/lib/priority";
import { ItemStatus, StudioItem } from "@/lib/types";

const DONE_PREVIEW = 8;

function ReorderButtons({ index, length, onMove, title }: { index: number; length: number; onMove: (d: -1 | 1) => void; title: string }) {
  return (
    <div className="flex shrink-0 flex-col gap-1 pt-4">
      <button type="button" onClick={() => onMove(-1)} disabled={index === 0} className="pilot-arrow" aria-label={`Monter « ${title} »`}>
        ↑
      </button>
      <button type="button" onClick={() => onMove(1)} disabled={index === length - 1} className="pilot-arrow" aria-label={`Descendre « ${title} »`}>
        ↓
      </button>
    </div>
  );
}

export default function PilotBoardPage() {
  const { items, decisions, loaded, error, updateItem, archiveItem, resolveDecision } = useStudioBrain();
  const [showAllDone, setShowAllDone] = useState(false);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const board = useMemo(() => buildPilotBoard(items), [items]);
  const scores = useMemo(() => scoreAll(items), [items]);
  const byId = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const pendingDecisions = decisions.filter((d) => d.status === "pending");
  const nextAction = board.launch.ready[0];

  const dependencyTitles = (item: StudioItem) =>
    item.dependsOn
      .map((id) => byId.get(id))
      .filter((dep): dep is StudioItem => Boolean(dep) && dep!.status !== "archived" && dep!.status !== "done")
      .map((dep) => dep.title);

  const toggleDone = (item: StudioItem) => updateItem(item.id, toggleDonePatch(item));
  const handleStatusChange = (id: string, status: ItemStatus) => void updateItem(id, { status }).catch(() => {});
  const handleArchive = (id: string) => void archiveItem(id).catch(() => {});

  async function move(list: StudioItem[], id: string, direction: -1 | 1) {
    const patches = reorderPatches(list, id, direction);
    if (!patches.length || busy) return;
    setBusy(true);
    try {
      await Promise.all(patches.map((p) => updateItem(p.id, { order: p.order })));
    } catch {
      // Error surfaced by the Studio Brain context; server state restored on refresh.
    } finally {
      setBusy(false);
    }
  }

  async function requalify(item: StudioItem, action: RequalifyAction) {
    await updateItem(item.id, requalifyPatch(action)).catch(() => {});
  }

  const doneList = showAllDone ? board.done : board.done.slice(0, DONE_PREVIEW);

  const lanes = [
    { href: "#launch", label: "Lancement", count: board.counts.launch, note: "ouvertes" },
    { href: "#done", label: "Terminées", count: board.counts.done, note: "cochées" },
    { href: "#dependencies", label: "Dépendances réelles", count: board.counts.dependencies, note: "en attente" },
    { href: "#post-launch", label: "Post-lancement", count: board.counts.postLaunch, note: "reportées" },
  ];

  return (
    <div className="space-y-4 pb-36 lg:pb-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="command-label inline-flex items-center gap-1.5">
            <CommandIcon name="launch" className="h-3.5 w-3.5" /> Tableau de pilotage · 24March Studio
          </span>
          <h1 className="mt-2 text-3xl sm:text-4xl">Ce qui compte maintenant</h1>
          <p className="mt-1 max-w-2xl text-sm text-[#4c4e53]">
            Quatre priorités : le lancement, ce qui est fait, ce qui attend réellement une autre tâche, et ce qui viendra après. Chaque case se coche
            et se décoche ; tout est enregistré dans le Studio Brain.
          </p>
        </div>
        <Link href="/execution" className="command-button">
          <CommandIcon name="target" className="h-4 w-4" /> Plan d&apos;exécution
        </Link>
      </header>

      {error && (
        <div role="alert" className="rounded-[12px] border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      <nav aria-label="Priorités actuelles" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {lanes.map((lane, index) => (
          <a key={lane.href} href={lane.href} className="pilot-tile">
            <span className="command-label">0{index + 1} · {lane.label}</span>
            <span className="mt-2 block text-4xl font-medium tabular-nums">{loaded ? lane.count : "–"}</span>
            <span className="text-[11px] text-[#66686d]">{lane.note}</span>
          </a>
        ))}
      </nav>

      {loaded && board.counts.requalify > 0 && (
        <a href="#requalify" className="pilot-alert">
          <span>
            <strong>{board.counts.requalify}</strong> échéance{board.counts.requalify > 1 ? "s" : ""} dépassée{board.counts.requalify > 1 ? "s" : ""} de plus de 14 jours, hors
            des priorités actives.
          </span>
          <span className="font-medium underline underline-offset-4">Requalifier →</span>
        </a>
      )}

      <section className="grid gap-3 lg:grid-cols-[1.15fr_0.85fr]">
        <article className="command-card p-5">
          <p className="command-label">Progression du lancement</p>
          <div className="mt-3 flex items-end gap-3">
            <span className="text-6xl font-medium tabular-nums sm:text-7xl">{board.launchProgress.percent}</span>
            <span className="mb-2 text-sm leading-tight text-[#4c4e53]">
              % terminé
              <br />
              {board.launchProgress.done} / {board.launchProgress.total} éléments critiques
            </span>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-black/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={board.launchProgress.percent} aria-label="Progression du lancement">
            <div className="h-full rounded-full bg-[#15161a] transition-[width] duration-500" style={{ width: `${board.launchProgress.percent}%` }} />
          </div>
          <p className="mt-3 text-xs text-[#66686d]">Pas de date de lancement public tant que le parcours n&apos;est pas validé.</p>
        </article>
        <article className="command-card p-5">
          <p className="command-label">Prochaine action réalisable</p>
          <h2 className="mt-2 text-2xl">{nextAction?.title || (loaded ? "Aucune action de lancement libre" : "Chargement…")}</h2>
          <p className="mt-2 text-sm text-[#4c4e53]">
            {nextAction?.description ||
              (loaded ? "Tout ce qui reste attend une dépendance, ou une échéance doit être requalifiée." : "")}
          </p>
          {nextAction && (
            <div className="mt-4 flex items-center gap-3">
              <TaskCheckbox checked={false} label={nextAction.title} onToggle={() => toggleDone(nextAction)} />
              <span className="text-sm text-[#4c4e53]">Cocher quand c&apos;est fait</span>
            </div>
          )}
        </article>
      </section>

      {/* 01 — Lancement */}
      <section id="launch" className="command-card p-4 sm:p-5" aria-labelledby="launch-title">
        <div className="pilot-section-head">
          <div>
            <p className="command-label">01 · Lancement</p>
            <h2 id="launch-title" className="mt-1 text-xl">Tâches critiques pour ouvrir la vente</h2>
          </div>
          <span className="command-pill">{board.launch.ready.length} réalisables · {board.launch.waiting.length} en attente</span>
        </div>
        <p className="mt-2 text-xs text-[#66686d]">L&apos;ordre est le tien : utilise ↑ ↓ pour le réorganiser, il est enregistré.</p>
        <div className="mt-4 space-y-3">
          {loaded &&
            board.launch.ready.map((item, index) => (
              <div key={item.id} className="flex items-start gap-2">
                <ReorderButtons index={index} length={board.launch.ready.length} title={item.title} onMove={(d) => void move(board.launch.ready, item.id, d)} />
                <div className="min-w-0 flex-1">
                  <StudioItemCard
                    item={item}
                    priority={scores.get(item.id)!}
                    dependencyTitles={dependencyTitles(item)}
                    onStatusChange={handleStatusChange}
                    onArchive={handleArchive}
                    onToggleDone={toggleDone}
                  >
                    <div className="mt-3 flex justify-end">
                      <button type="button" className="pilot-link" onClick={() => void requalify(item, { type: "post-launch" })}>
                        Reporter après le lancement
                      </button>
                    </div>
                  </StudioItemCard>
                </div>
              </div>
            ))}
          {loaded && board.launch.waiting.length > 0 && (
            <>
              <p className="command-label pt-2">En attente d&apos;une dépendance</p>
              {board.launch.waiting.map((item) => (
                <StudioItemCard
                  key={item.id}
                  item={item}
                  priority={scores.get(item.id)!}
                  dependencyTitles={dependencyTitles(item)}
                  onStatusChange={handleStatusChange}
                  onArchive={handleArchive}
                  onToggleDone={toggleDone}
                />
              ))}
            </>
          )}
          {loaded && !board.counts.launch && <p className="pilot-empty">Aucune tâche de lancement ouverte.</p>}
          {!loaded && <p className="pilot-empty">Chargement du Studio Brain…</p>}
        </div>
      </section>

      {/* 02 — Terminées */}
      <section id="done" className="command-card p-4 sm:p-5" aria-labelledby="done-title">
        <div className="pilot-section-head">
          <div>
            <p className="command-label">02 · Terminées</p>
            <h2 id="done-title" className="mt-1 text-xl">Ce qui est coché</h2>
          </div>
          <span className="command-pill">{board.counts.done} terminées</span>
        </div>
        <p className="mt-2 text-xs text-[#66686d]">Décocher rouvre la tâche ; ce qui en dépend redevient bloqué automatiquement.</p>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {doneList.map((item) => (
            <li key={item.id} className="pilot-row">
              <TaskCheckbox checked label={item.title} onToggle={() => toggleDone(item)} />
              <Link href={`/studio/items/${encodeURIComponent(item.id)}`} className="min-w-0 flex-1">
                <span className="block truncate text-sm text-[#4c4e53] line-through decoration-black/20">{item.title}</span>
                <span className="block text-[11px] text-[#66686d]">
                  {item.launchCritical ? "Lancement" : "Post-lancement"}
                  {item.doneAt ? ` · terminé le ${formatShortDate(item.doneAt.slice(0, 10))}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {loaded && !board.done.length && <p className="pilot-empty mt-4">Rien de coché pour l&apos;instant.</p>}
        {board.done.length > DONE_PREVIEW && (
          <button type="button" className="pilot-link mt-3" onClick={() => setShowAllDone((v) => !v)} aria-expanded={showAllDone}>
            {showAllDone ? "Réduire" : `Afficher les ${board.done.length} tâches terminées`}
          </button>
        )}
      </section>

      {/* 03 — Dépendances réelles */}
      <section id="dependencies" className="command-card p-4 sm:p-5" aria-labelledby="deps-title">
        <div className="pilot-section-head">
          <div>
            <p className="command-label">03 · Dépendances réelles</p>
            <h2 id="deps-title" className="mt-1 text-xl">Ce qui attend vraiment autre chose</h2>
          </div>
          <Link href="/dependencies" className="command-pill">Graphe complet →</Link>
        </div>
        <p className="mt-2 text-xs text-[#66686d]">
          Seuls les liens vers des tâches existantes, non archivées et non terminées comptent. Coche un prérequis ici pour débloquer la suite.
        </p>
        <div className="mt-4 space-y-2">
          {board.dependencies.map(({ item, waitingOn }) => (
            <article key={item.id} className="pilot-row flex-col items-stretch">
              <div className="flex items-start justify-between gap-3">
                <Link href={`/studio/items/${encodeURIComponent(item.id)}`} className="text-sm font-medium underline-offset-4 hover:underline">
                  {item.title}
                </Link>
                <span className="command-label shrink-0">{item.launchCritical ? "Lancement" : "Post-lancement"}</span>
              </div>
              <p className="command-label mt-2">Attend :</p>
              <ul className="mt-1 space-y-1.5">
                {waitingOn.map((dep) => (
                  <li key={dep.id} className="flex items-center gap-2.5 text-sm text-[#4c4e53]">
                    <TaskCheckbox checked={false} label={dep.title} onToggle={() => toggleDone(dep)} />
                    <span>{dep.title}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
          {loaded && !board.dependencies.length && <p className="pilot-empty">Aucune tâche n&apos;attend une autre tâche.</p>}
        </div>
        {board.obsoleteLinks.length > 0 && (
          <div className="mt-4 rounded-[9px] border border-black/10 bg-white/50 p-3">
            <p className="text-sm font-medium">
              {board.obsoleteLinks.length} lien{board.obsoleteLinks.length > 1 ? "s" : ""} vers des tâches archivées ou supprimées
            </p>
            <p className="mt-1 text-xs text-[#66686d]">Ils ne bloquent plus rien. Tu peux les retirer pour garder un graphe lisible.</p>
            <ul className="mt-2 space-y-1.5">
              {board.obsoleteLinks.map((view) => (
                <li key={view.item.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{view.item.title}</span>
                  <button type="button" className="pilot-link" onClick={() => void updateItem(view.item.id, pruneObsoleteDependenciesPatch(view)).catch(() => {})}>
                    Retirer {view.obsoleteIds.length} lien{view.obsoleteIds.length > 1 ? "s" : ""} obsolète{view.obsoleteIds.length > 1 ? "s" : ""}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 04 — Post-lancement */}
      <section id="post-launch" className="command-card p-4 sm:p-5" aria-labelledby="post-title">
        <div className="pilot-section-head">
          <div>
            <p className="command-label">04 · Post-lancement</p>
            <h2 id="post-title" className="mt-1 text-xl">Ce qui viendra après l&apos;ouverture</h2>
          </div>
          <span className="command-pill">{board.counts.postLaunch} reportées</span>
        </div>
        <p className="mt-2 text-xs text-[#66686d]">Ne bloque pas le lancement. Remonte une tâche si elle redevient nécessaire à l&apos;ouverture.</p>
        <div className="mt-4 space-y-3">
          {board.postLaunch.map((item, index) => (
            <div key={item.id} className="flex items-start gap-2">
              <ReorderButtons index={index} length={board.postLaunch.length} title={item.title} onMove={(d) => void move(board.postLaunch, item.id, d)} />
              <div className="min-w-0 flex-1">
                <StudioItemCard
                  item={item}
                  priority={scores.get(item.id)!}
                  dependencyTitles={dependencyTitles(item)}
                  onStatusChange={handleStatusChange}
                  onArchive={handleArchive}
                  onToggleDone={toggleDone}
                >
                  <div className="mt-3 flex justify-end">
                    <button type="button" className="pilot-link" onClick={() => void requalify(item, { type: "launch" })}>
                      Remonter dans le lancement
                    </button>
                  </div>
                </StudioItemCard>
              </div>
            </div>
          ))}
          {loaded && !board.postLaunch.length && <p className="pilot-empty">Aucun travail post-lancement en attente.</p>}
        </div>
      </section>

      {/* Requalification des anciennes échéances */}
      {board.requalify.length > 0 && (
        <section id="requalify" className="command-card p-4 sm:p-5" aria-labelledby="requalify-title">
          <div className="pilot-section-head">
            <div>
              <p className="command-label">À requalifier · anciennes échéances</p>
              <h2 id="requalify-title" className="mt-1 text-xl">{board.requalify.length} tâche{board.requalify.length > 1 ? "s" : ""} hors des priorités actives</h2>
            </div>
          </div>
          <p className="mt-2 text-xs text-[#66686d]">
            Rien n&apos;est supprimé. Pour chacune : une nouvelle date, aucune date, un report après le lancement, ou l&apos;archive si elle n&apos;a plus de sens.
          </p>
          <ul className="mt-4 space-y-2">
            {board.requalify.map((item) => {
              const draft = dates[item.id] ?? "";
              return (
                <li key={item.id} className="pilot-row flex-col items-stretch">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <Link href={`/studio/items/${encodeURIComponent(item.id)}`} className="text-sm font-medium underline-offset-4 hover:underline">
                      {item.title}
                    </Link>
                    <span className="command-label">
                      Échéance d&apos;origine {formatShortDate(item.dueDate)} · {item.launchCritical ? "Lancement" : "Post-lancement"}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label className="sr-only" htmlFor={`date-${item.id}`}>Nouvelle échéance pour {item.title}</label>
                    <input
                      id={`date-${item.id}`}
                      type="date"
                      value={draft}
                      onChange={(event) => setDates((prev) => ({ ...prev, [item.id]: event.target.value }))}
                      className="!w-auto"
                    />
                    <button type="button" className="command-button" disabled={!draft} onClick={() => void requalify(item, { type: "reschedule", dueDate: draft })}>
                      Replanifier
                    </button>
                    <button type="button" className="command-button command-button-soft" onClick={() => void requalify(item, { type: "clear-date" })}>
                      Sans date
                    </button>
                    {item.launchCritical && (
                      <button type="button" className="command-button command-button-soft" onClick={() => void requalify(item, { type: "post-launch" })}>
                        Après le lancement
                      </button>
                    )}
                    <button type="button" className="command-button command-button-soft" onClick={() => handleArchive(item.id)}>
                      Archiver
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section id="decisions" className="command-card p-5" aria-labelledby="decisions-title">
        <div className="pilot-section-head">
          <div>
            <p className="command-label">Studio Brain</p>
            <h2 id="decisions-title" className="mt-1 text-xl">Décisions en attente</h2>
          </div>
          <span className="command-pill">{pendingDecisions.length}</span>
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {pendingDecisions.map((decision) => (
            <article key={decision.id} className="pilot-row flex-col items-stretch">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{decision.question}</p>
                {decision.source && <span className="command-label">{decision.source}</span>}
              </div>
              {decision.context && <p className="mt-1 text-xs text-[#66686d]">{decision.context}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {decision.options.map((option) => (
                  <button key={option} type="button" onClick={() => void resolveDecision(decision.id, option).catch(() => {})} className="command-button command-button-soft !min-h-8 !px-3 !text-xs">
                    {option}
                  </button>
                ))}
              </div>
            </article>
          ))}
          {!pendingDecisions.length && <p className="pilot-empty">Aucune décision en attente.</p>}
        </div>
      </section>

      <ConnectedTools />
    </div>
  );
}
