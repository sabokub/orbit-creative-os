import "server-only";
import { getRedisClient } from "./redisClient";
import { createItem, listItems, pushActivity, updateItem } from "./studioBrain";
import type { StudioItem, UpdateItemPatch } from "./types";

const MARKER = "orbit-hub:migrations:studio-state-2026-11-29-v1";
const LOCK = MARKER + ":lock";
const DATE = "29 novembre 2026";
const SNAPSHOT_CUTOFF = "2026-09-02T19:44:43.000Z";

type Spec = { title: string; patch: UpdateItemPatch; fact: string };
const UPDATES: Spec[] = [
  { title: "Domaine officiel : 24march.fr", patch: { title: "Domaine public : 24marchstudio.fr", status: "done" }, fact: "Le domaine 24marchstudio.fr et sa page /waitlist répondent. La référence antérieure à 24march.fr reste historique." },
  { title: "Produire les visuels landing finaux", patch: { status: "in_progress", dueDate: "" }, fact: "Production de visuels éditoriaux en cours. Sélection et intégration des images finales non vérifiées ; aucun nouveau délai arbitraire." },
  { title: "Finaliser homepage et responsive", patch: { status: "in_progress", dueDate: "" }, fact: "Déploiement 24march-studio-site READY (19 novembre). Valider la homepage réelle, les visuels intégrés et le responsive ; READY ne vaut pas validation visuelle." },
  { title: "Vérifier waitlist et capture", patch: { status: "in_progress", dueDate: "" }, fact: "Page /waitlist accessible en HTTP 200. Reste à vérifier capture, confirmation et réception réelle, sans créer de faux inscrits." },
  { title: "Finaliser guide client minimum viable", patch: { dueDate: "" }, fact: "Vérifier le livrable minimum client avant l'ouverture des ventes ; aucune validation finale constatée." },
  { title: "Finaliser mentions légales et CGV", patch: { dueDate: "" }, fact: "Vérifier les documents réellement publiés avant l'ouverture commerciale ; état final non vérifié." },
  { title: "Préparer kit lancement minimum viable", patch: { dueDate: "" }, fact: "Préparer message de conversion waitlist, email, Reel et carousel cohérents avec l'offre validée. Social Media Analyst est déployé ; aucun contenu n'a été publié." },
  { title: "Revue pré-production complète", patch: { dueDate: "" }, fact: "Validation du parcours de vente, brief, paiement en mode test, livraison et expérience mobile requise. La plateforme client est déployée READY le 29 novembre ; aucun parcours complet validé." },
  { title: "Lancement public — 10 septembre 2026", patch: { title: "Lancement public — date à fixer après validation", dueDate: "" }, fact: "La date du 10 septembre est passée. Ne fixer aucune nouvelle date avant validation des critères de lancement." },
  { title: "Formaliser le parcours client automatisé", patch: { dueDate: "", status: "in_progress" }, fact: "24march-client-platform : déploiement READY le 29 novembre. Vérifier parcours DEFINE → LOCK → ROUTE → PRODUCE → VERIFY de bout en bout." },
  { title: "Finaliser ORBIT Automation Hub v2", patch: { dueDate: "", status: "in_progress" }, fact: "Redis rétabli, historique récupéré (1 projet, 82 éléments et 95 décisions avant cette mise à jour). L'automatisation complète reste à vérifier." },
  { title: "Contenu social : vendre l’aventure sans posture anti-Pinterest", patch: { status: "in_progress" }, fact: "Social Media Analyst READY le 29 novembre. Vérifier l'intégration de la méthode de création de contenu dans cet outil existant, sans ajouter de plateforme parallèle." },
];

const NEW_TASKS = [
  { title: "Vérifier l’offre, les tarifs et le paiement avant ouverture", description: "Comparer offre actuelle, tarifs codés, parcours de commande et paiement en mode test ; ne pas effectuer de paiement réel. Le plafond de 399 € reste une décision historique validée, sans présumer du prix affiché actuel.", category: "Produit", estimateMinutes: 60, urgency: 5, impact: 5, launchCritical: true },
  { title: "Tester le parcours client de bout en bout", description: "Plateforme client READY le 29 novembre. Tester le brief, la validation, la reprise de session, les transitions, la production et le livrable final sur un cas de test. Ne pas lancer de génération payante sans autorisation.", category: "Produit client", estimateMinutes: 120, urgency: 5, impact: 5, launchCritical: true },
  { title: "Sélectionner un cas démonstrateur de 24March", description: "Choisir un cas crédible et personnel. Contrôler cohérence des visuels et livrables, faisabilité et droits ; ne pas présenter une image concept comme un projet client réalisé.", category: "Images", estimateMinutes: 90, urgency: 4, impact: 5, launchCritical: true },
  { title: "Rétablir la connexion Redis d’Orbit", description: "Base restaurée et correctif fusionné ; production HTTP 200. Vérification avant mise à jour : 1 projet, 82 missions/contenus, 95 décisions récupérés. Aucun historique supprimé.", category: "Automatisation", estimateMinutes: 0, urgency: 1, impact: 5, launchCritical: false, status: "done" as const },
];

export async function getStudioState20261129Status() {
  const marker = await getRedisClient().get(MARKER);
  return { applied: Boolean(marker), result: marker };
}

export async function applyStudioState20261129() {
  const redis = getRedisClient();
  const marker = await redis.get(MARKER);
  if (marker) return { applied: false, reason: "already_applied", result: marker };
  // Only one browser tab can apply this fixed pack at a time.
  const acquired = await redis.set(LOCK, "1", { nx: true, ex: 180 });
  if (!acquired) return { applied: false, reason: "in_progress" };
  try {
    let items = await listItems();
    // Never import a recovery update into an empty or unrelated database.
    if (!items.some((item) => item.title === "Brand Brain : positionnement B2C créatif verrouillé")) {
      throw new Error("Historique studio attendu introuvable ; aucune modification.");
    }
    const updated: string[] = [];
    const skipped: string[] = [];
    const created: string[] = [];
    for (const spec of UPDATES) {
      const current = items.find((item) => item.kind === "task" && item.title === spec.title);
      if (!current || current.updatedAt > SNAPSHOT_CUTOFF) {
        skipped.push(spec.title);
        continue;
      }
      // Preserve historical description, notes and dependencies. Append verified state.
      await updateItem(current.id, {
        ...spec.patch,
        description: current.description + "\n\nActualisation du " + DATE + " — " + spec.fact,
      }, current.updatedAt);
      updated.push(spec.patch.title || spec.title);
    }
    items = await listItems();
    const added: StudioItem[] = [];
    for (const spec of NEW_TASKS) {
      const existing = items.find((item) => item.kind === "task" && item.title === spec.title);
      if (existing) { added.push(existing); continue; }
      const item = await createItem({ kind: "task", ...spec, dependsOn: [], status: "status" in spec ? spec.status : "backlog" });
      added.push(item);
      items.push(item);
      created.push(item.title);
    }
    // Link new launch blockers only to the same review we just updated, without dropping prior dependencies.
    const review = (await listItems()).find((item) => item.title === "Revue pré-production complète");
    if (review && updated.includes(review.title)) {
      const dependencies = [...new Set([...review.dependsOn, ...added.filter((item) => item.launchCritical).map((item) => item.id)])];
      await updateItem(review.id, { dependsOn: dependencies }, review.updatedAt);
    }
    const result = { date: DATE, updated, created, skipped };
    await pushActivity("note", "Actualisation du 29 novembre : " + updated.length + " missions actualisées, " + created.length + " créées. Ancienne échéance de lancement retirée des missions prioritaires, historique conservé.");
    await redis.set(MARKER, result);
    return { applied: true, ...result };
  } finally {
    await redis.del(LOCK);
  }
}
