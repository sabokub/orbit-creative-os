import "server-only";
import { getRedisClient } from "./redisClient";
import { createItem, listItems, pushActivity, updateItem } from "./studioBrain";
import type { ItemStatus, StudioItem } from "./types";

const MARKER = "orbit-hub:migrations:launch-checklist-2026-12-08-v1";
const LOCK = MARKER + ":lock";
const NOTE = "Checklist 24March du 8 décembre 2026";

type TaskSpec = {
  title: string;
  description: string;
  status: "done" | "backlog";
  category: string;
  estimateMinutes: number;
  urgency: number;
  impact: number;
  launchCritical: boolean;
  dependsOnTitles?: string[];
};

/** Complements, rather than replaces, the existing Studio Brain launch tasks. */
const TASKS: TaskSpec[] = [
  {
    title: "Vérifier la cohérence graphique V7",
    description: "Audit des couleurs, polices, boutons et composants effectué. Point explicitement coché par la fondatrice le 8 décembre. La vérification visuelle responsive des derniers visuels reste une autre tâche.",
    status: "done", category: "Site web", estimateMinutes: 0,
    urgency: 2, impact: 4, launchCritical: true,
  },
  {
    title: "Réunir les correctifs de polices et les visuels en prévisualisation",
    description: "Branches GitHub réunies sur une branche de prévisualisation ; déploiement Vercel READY, sans modification de la production du site. Ne vaut pas validation visuelle finale ni publication.",
    status: "done", category: "Site web", estimateMinutes: 0,
    urgency: 2, impact: 4, launchCritical: true,
  },
  {
    title: "Contrôler le responsive final sur ordinateur, tablette et mobile",
    description: "Vérifier réellement les pages et les derniers visuels sur les trois formats, puis corriger les anomalies. À réaliser après remplacement et sélection des derniers visuels.",
    status: "backlog", category: "Site web", estimateMinutes: 90,
    urgency: 5, impact: 5, launchCritical: true,
    dependsOnTitles: ["Produire les visuels landing finaux"],
  },
  {
    title: "Valider les illustrations du guide visuel",
    description: "Faire valider les visuels du guide illustré avant de les intégrer au document final. Ne pas confondre avec le guide client minimum viable.",
    status: "backlog", category: "Brand", estimateMinutes: 45,
    urgency: 3, impact: 3, launchCritical: false,
  },
  {
    title: "Publier la version finale du site après validation",
    description: "Ne publier sur le domaine public qu'après validation des visuels, du responsive, des contenus et des pages légales. Ne jamais rétablir l'ancienne waitlist. La création de cette tâche n'autorise aucun changement immédiat du site.",
    status: "backlog", category: "Site web", estimateMinutes: 45,
    urgency: 5, impact: 5, launchCritical: true,
    dependsOnTitles: ["Validation visuelle finale", "Finaliser la biographie de la fondatrice", "Finaliser mentions légales, CGV et confidentialité"],
  },
  {
    title: "Activer Stripe au dernier moment avant l'ouverture",
    description: "Conserver le branchement existant. Tester le paiement sans transaction réelle dans la revue pré-production. N'activer les paiements réels qu'à la toute fin, après vérification du parcours et des documents légaux.",
    status: "backlog", category: "Paiement", estimateMinutes: 30,
    urgency: 4, impact: 5, launchCritical: true,
    dependsOnTitles: ["Revue pré-production complète"],
  },
  {
    title: "Finaliser le modèle de reconnaissance du goût après lancement",
    description: "Travail de prédiction/Taste Lab reporté après le lancement commercial. Ne pas en faire un bloqueur du MVP ni engager de dépense sans autorisation.",
    status: "backlog", category: "R&D", estimateMinutes: 120,
    urgency: 1, impact: 3, launchCritical: false,
    dependsOnTitles: ["Lancement public — date à fixer après validation"],
  },
];

function findTask(items: StudioItem[], title: string): StudioItem | undefined {
  return items.find((item) => item.kind === "task" && item.title === title);
}

function appendNote(original: string, addition: string): string {
  return original.includes(addition) ? original : original + "\n\n" + NOTE + " — " + addition;
}

export async function getLaunchChecklist20261208Status() {
  const result = await getRedisClient().get(MARKER);
  return { applied: Boolean(result), result };
}

/**
 * Idempotent and strictly additive where possible. Retains all historic items,
 * IDs, user notes, and statuses; fixes only identified obsolete dependencies.
 */
export async function applyLaunchChecklist20261208() {
  const redis = getRedisClient();
  const prior = await redis.get(MARKER);
  if (prior) return { applied: false, reason: "already_applied", result: prior };

  const acquired = await redis.set(LOCK, "1", { nx: true, ex: 180 });
  if (!acquired) return { applied: false, reason: "in_progress" };

  try {
    let items = await listItems();
    if (!findTask(items, "Brand Brain : positionnement B2C créatif verrouillé")) {
      throw new Error("Historique 24March attendu absent : aucune insertion.");
    }

    const updated: string[] = [];
    const created: string[] = [];
    const reused: string[] = [];

    // Retain the existing About task and unblock its obsolete archived-homepage edge.
    const bio = findTask(items, "Rédiger la page À propos");
    if (bio) {
      await updateItem(bio.id, {
        title: "Finaliser la biographie de la fondatrice",
        description: appendNote(bio.description, "Compléter et vérifier le parcours réel de la fondatrice sur le site ; ne pas inventer de biographie."),
        dependsOn: [],
        dueDate: "",
        status: bio.status === "done" ? "done" : "backlog",
        launchCritical: true,
      }, bio.updatedAt);
      updated.push("Finaliser la biographie de la fondatrice");
    }

    const legal = findTask(items, "Finaliser mentions légales et CGV");
    if (legal) {
      await updateItem(legal.id, {
        title: "Finaliser mentions légales, CGV et confidentialité",
        description: appendNote(legal.description, "Vérifier séparément mentions légales, CGV et politique de confidentialité avant l'ouverture commerciale."),
        dueDate: "",
      }, legal.updatedAt);
      updated.push("Finaliser mentions légales, CGV et confidentialité");
    }

    items = await listItems();
    for (const spec of TASKS) {
      const current = findTask(items, spec.title);
      if (current) {
        // Never reset a task the user may have checked or edited.
        if (spec.status === "done" && current.status !== "done" && current.status !== "archived") {
          await updateItem(current.id, { status: "done" }, current.updatedAt);
          updated.push(current.title);
        } else {
          reused.push(spec.title);
        }
        items = await listItems();
        continue;
      }

      const dependsOn = (spec.dependsOnTitles || []).map((title) => {
        const dependency = findTask(items, title);
        if (!dependency) throw new Error("Dépendance du lancement absente : " + title);
        return dependency.id;
      });
      const item = await createItem({
        kind: "task", title: spec.title, description: spec.description,
        status: "backlog", category: spec.category,
        estimateMinutes: spec.estimateMinutes, urgency: spec.urgency,
        impact: spec.impact, launchCritical: spec.launchCritical,
        dependsOn,
      });
      if (spec.status === "done") {
        await updateItem(item.id, { status: "done" });
      }
      created.push(item.title);
      items = await listItems();
    }

    const visuals = findTask(items, "Produire les visuels landing finaux");
    const responsive = findTask(items, "Contrôler le responsive final sur ordinateur, tablette et mobile");
    const bioTask = findTask(items, "Finaliser la biographie de la fondatrice");
    const legalTask = findTask(items, "Finaliser mentions légales, CGV et confidentialité");
    const qa = findTask(items, "Validation visuelle finale");
    const review = findTask(items, "Revue pré-production complète");
    const publication = findTask(items, "Publier la version finale du site après validation");
    const stripe = findTask(items, "Activer Stripe au dernier moment avant l'ouverture");
    const launch = findTask(items, "Lancement public — date à fixer après validation");

    if (!visuals || !responsive || !bioTask || !legalTask || !qa || !review || !publication || !stripe || !launch) {
      throw new Error("Une tâche historique du lancement est introuvable ; vérifie la migration.");
    }

    // QA is still pending. Its old dependency on an archived homepage was obsolete.
    if (qa.updatedAt <= "2026-09-02T19:44:43.000Z") {
      const deps = [...new Set([bioTask.id, visuals.id, responsive.id])];
      await updateItem(qa.id, {
        dependsOn: deps, dueDate: "", launchCritical: true,
        description: appendNote(qa.description, "Contrôle visuel final distinct de l'audit graphique V7 déjà coché ; attendre les derniers visuels et le responsive."),
        status: qa.status === "done" ? "done" : "backlog",
      }, qa.updatedAt);
      updated.push(qa.title);
    }

    // Preserve all existing pre-production checks and extend with genuine blockers.
    const freshReview = await listItems().then((all) => findTask(all, review.title));
    if (freshReview) {
      const deps = [...new Set([...freshReview.dependsOn, bioTask.id, qa.id, responsive.id])];
      if (deps.length !== freshReview.dependsOn.length) {
        await updateItem(freshReview.id, { dependsOn: deps }, freshReview.updatedAt);
        updated.push(freshReview.title);
      }
    }

    // Stripe activation and final publication are the only new launch gates.
    const freshLaunch = await listItems().then((all) => findTask(all, launch.title));
    if (freshLaunch) {
      const deps = [...new Set([...freshLaunch.dependsOn, publication.id, stripe.id])];
      await updateItem(freshLaunch.id, {
        dependsOn: deps, dueDate: "", launchCritical: true,
        description: appendNote(freshLaunch.description, "Stripe s'active seulement après la revue pré-production ; le modèle de goût est reporté après lancement."),
      }, freshLaunch.updatedAt);
      updated.push(freshLaunch.title);
    }

    const result = { date: "2026-12-08", created, updated, reused };
    await pushActivity("note", "Checklist lancement 24March intégrée : " + created.length + " tâches ajoutées, " + updated.length + " tâches existantes ajustées ; historique préservé.");
    await redis.set(MARKER, result);
    return { applied: true, ...result };
  } finally {
    await redis.del(LOCK);
  }
}
