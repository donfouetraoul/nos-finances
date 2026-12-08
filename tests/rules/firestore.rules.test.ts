import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, getDocs, collection, deleteDoc, query, where } from "firebase/firestore";
import { readFileSync } from "node:fs";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "chantier-rules-test",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const u = (role: string, name: string, active = true) => ({ email: `${name}@x.fr`, displayName: name, role, active });
    await setDoc(doc(db, "users/admin1"), u("admin", "Admin"));
    await setDoc(doc(db, "users/mgr1"), u("manager", "Chef"));
    await setDoc(doc(db, "users/w1"), u("worker", "Ouvrier1"));
    await setDoc(doc(db, "users/w2"), u("worker", "Ouvrier2"));
    await setDoc(doc(db, "users/off"), u("worker", "Parti", false));
    await setDoc(doc(db, "userRates/w1"), { hourlyRate: 30 });
    await setDoc(doc(db, "settings/app"), { maintenancePercent: 2 });
    await setDoc(doc(db, "clients/c1"), { name: "Client" });
    await setDoc(doc(db, "projects/p1"), { name: "P1", status: "in_progress", memberIds: ["w1"] });
    await setDoc(doc(db, "projects/p2"), { name: "P2", status: "in_progress", memberIds: ["w2"] });
    await setDoc(doc(db, "projectFinance/p1"), { billed: 10000 });
    await setDoc(doc(db, "rooms/r1"), { projectId: "p1", status: "in_progress" });
    await setDoc(doc(db, "tasks/t1"), { projectId: "p1", assigneeIds: ["w1"], status: "todo", name: "Tâche" });
    await setDoc(doc(db, "tasks/t2"), { projectId: "p1", assigneeIds: ["w2"], status: "todo", name: "Autre" });
    await setDoc(doc(db, "tasks/t3"), { projectId: "p2", assigneeIds: ["w2"], status: "todo", name: "Hors projet" });
  });
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

describe("Accès général", () => {
  it("anonyme : tout est refusé", async () => {
    await assertFails(getDoc(doc(anon(), "clients/c1")));
    await assertFails(getDoc(doc(anon(), "users/admin1")));
  });
  it("utilisateur Auth sans profil : refus partout (sauf lecture de son propre doc inexistant)", async () => {
    await assertFails(getDoc(doc(as("ghost"), "clients/c1")));
    await assertFails(getDoc(doc(as("ghost"), "projects/p1")));
  });
  it("compte désactivé : plus aucun accès", async () => {
    await assertFails(getDoc(doc(as("off"), "projects/p1")));
    await assertFails(getDocs(collection(as("off"), "users")));
  });
  it("collection inconnue : refusée même à l'admin", async () => {
    await assertFails(setDoc(doc(as("admin1"), "autre/x"), { a: 1 }));
  });
});

describe("Utilisateurs", () => {
  it("l'admin crée un utilisateur valide", async () => {
    await assertSucceeds(setDoc(doc(as("admin1"), "users/new"), { email: "n@x.fr", displayName: "N", role: "worker", active: true }));
  });
  it("refuse rôle invalide / champ inconnu", async () => {
    await assertFails(setDoc(doc(as("admin1"), "users/new"), { email: "n@x.fr", displayName: "N", role: "root", active: true }));
    await assertFails(setDoc(doc(as("admin1"), "users/new"), { email: "n@x.fr", displayName: "N", role: "worker", active: true, hack: 1 }));
  });
  it("chef et intervenant ne peuvent pas créer d'utilisateur", async () => {
    const data = { email: "n@x.fr", displayName: "N", role: "admin", active: true };
    await assertFails(setDoc(doc(as("mgr1"), "users/new"), data));
    await assertFails(setDoc(doc(as("w1"), "users/new"), data));
  });
  it("auto-promotion impossible : un intervenant ne peut pas changer son rôle", async () => {
    await assertFails(updateDoc(doc(as("w1"), "users/w1"), { role: "admin" }));
    await assertFails(updateDoc(doc(as("w1"), "users/w1"), { active: true, role: "manager" }));
  });
  it("un intervenant modifie son nom/téléphone", async () => {
    await assertSucceeds(updateDoc(doc(as("w1"), "users/w1"), { displayName: "Nouveau", phone: "0600000000" }));
  });
  it("l'admin ne peut pas se rétrograder ni se désactiver (anti-verrouillage)", async () => {
    await assertFails(updateDoc(doc(as("admin1"), "users/admin1"), { role: "worker" }));
    await assertFails(updateDoc(doc(as("admin1"), "users/admin1"), { active: false }));
  });
  it("l'admin peut désactiver un autre compte ; suppression interdite", async () => {
    await assertSucceeds(updateDoc(doc(as("admin1"), "users/w1"), { active: false }));
    await assertFails(deleteDoc(doc(as("admin1"), "users/w1")));
  });
  it("un compte lit son profil même si 'inactif' (pour afficher le message)", async () => {
    await assertSucceeds(getDoc(doc(as("off"), "users/off")));
  });
});

describe("Connexion Google : propriétaire et demandes d'accès", () => {
  const owner = (uid: string, email: string, verified = true) =>
    env.authenticatedContext(uid, { email, email_verified: verified }).firestore();
  const adminDoc = (email: string) => ({ email, displayName: "Djince", role: "admin", active: true });

  it("le propriétaire (e-mail des règles) crée son profil admin", async () => {
    await assertSucceeds(setDoc(doc(owner("own", "remplacer-par-votre-email@gmail.com"), "users/own"), adminDoc("x")));
  });
  it("un autre compte Google ne peut pas s'auto-créer admin", async () => {
    await assertFails(setDoc(doc(owner("evil", "pirate@gmail.com"), "users/evil"), adminDoc("pirate@gmail.com")));
  });
  it("e-mail propriétaire non vérifié : refusé", async () => {
    await assertFails(setDoc(doc(owner("own", "remplacer-par-votre-email@gmail.com", false), "users/own"), adminDoc("x")));
  });
  it("le propriétaire ne peut créer que SON profil, et uniquement admin", async () => {
    await assertFails(setDoc(doc(owner("own", "remplacer-par-votre-email@gmail.com"), "users/autre"), adminDoc("x")));
    await assertFails(setDoc(doc(owner("own", "remplacer-par-votre-email@gmail.com"), "users/own"), { ...adminDoc("x"), role: "worker" }));
  });
  it("demande d'accès : on peut créer la sienne avec son e-mail, pas celle d'un autre", async () => {
    const db = owner("new1", "nouveau@gmail.com");
    await assertSucceeds(setDoc(doc(db, "accessRequests/new1"), { email: "nouveau@gmail.com", displayName: "N" }));
    await assertFails(setDoc(doc(db, "accessRequests/new2"), { email: "nouveau@gmail.com", displayName: "N" }));
    await assertFails(setDoc(doc(db, "accessRequests/new1"), { email: "autre@gmail.com", displayName: "N" }));
  });
  it("demandes : lisibles par l'admin et leur auteur seulement ; l'admin supprime", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "accessRequests/new1"), { email: "nouveau@gmail.com", displayName: "N" });
    });
    await assertSucceeds(getDocs(collection(as("admin1"), "accessRequests")));
    await assertFails(getDocs(collection(owner("new1", "nouveau@gmail.com"), "accessRequests")));
    await assertSucceeds(getDoc(doc(owner("new1", "nouveau@gmail.com"), "accessRequests/new1")));
    await assertFails(getDoc(doc(as("w1"), "accessRequests/new1")));
    await assertSucceeds(deleteDoc(doc(as("admin1"), "accessRequests/new1")));
  });
});

describe("Phase 2 : invitations, profil, taux horaire", () => {
  const google = (uid: string, email: string) =>
    env.authenticatedContext(uid, { email, email_verified: true }).firestore();
  const seedInvite = async (email: string, role: string) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `invitations/${email}`), { email, role, invitedBy: "admin1" });
    });

  it("l'admin invite une adresse ; un chef ou intervenant non", async () => {
    const inv = { email: "nouveau@gmail.com", role: "worker", invitedBy: "admin1" };
    await assertSucceeds(setDoc(doc(as("admin1"), "invitations/nouveau@gmail.com"), inv));
    await assertFails(setDoc(doc(as("mgr1"), "invitations/nouveau@gmail.com"), inv));
    await assertFails(setDoc(doc(as("admin1"), "invitations/autre@gmail.com"), inv)); // id ≠ e-mail
    await assertFails(setDoc(doc(as("admin1"), "invitations/nouveau@gmail.com"), { ...inv, role: "root" }));
  });
  it("la personne invitée crée son profil avec LE rôle de l'invitation, pas un autre", async () => {
    await seedInvite("inv@gmail.com", "manager");
    const db = google("inv1", "inv@gmail.com");
    await assertSucceeds(setDoc(doc(db, "users/inv1"), { email: "inv@gmail.com", displayName: "Inv", role: "manager", active: true }));
  });
  it("invité : élévation de rôle impossible", async () => {
    await seedInvite("inv@gmail.com", "worker");
    await assertFails(setDoc(doc(google("inv1", "inv@gmail.com"), "users/inv1"), { email: "inv@gmail.com", displayName: "Inv", role: "admin", active: true }));
  });
  it("sans invitation, ou avec l'invitation d'un autre : refusé", async () => {
    await seedInvite("inv@gmail.com", "worker");
    await assertFails(setDoc(doc(google("x", "inconnu@gmail.com"), "users/x"), { email: "inconnu@gmail.com", displayName: "X", role: "worker", active: true }));
    await assertFails(setDoc(doc(google("x", "inconnu@gmail.com"), "users/x"), { email: "inv@gmail.com", displayName: "X", role: "worker", active: true }));
  });
  it("l'invité peut lire et supprimer SA propre invitation seulement", async () => {
    await seedInvite("inv@gmail.com", "worker");
    await assertSucceeds(getDoc(doc(google("inv1", "inv@gmail.com"), "invitations/inv@gmail.com")));
    await assertFails(getDoc(doc(google("x", "autre@gmail.com"), "invitations/inv@gmail.com")));
    await assertSucceeds(deleteDoc(doc(google("inv1", "inv@gmail.com"), "invitations/inv@gmail.com")));
  });
  it("profil : champs validés (nom non vide, téléphone ≤ 30), rôle intouchable", async () => {
    await assertSucceeds(updateDoc(doc(as("w1"), "users/w1"), { displayName: "Nom", phone: "06 12 34 56 78" }));
    await assertFails(updateDoc(doc(as("w1"), "users/w1"), { displayName: "" }));
    await assertFails(updateDoc(doc(as("w1"), "users/w1"), { phone: "0".repeat(31) }));
  });
  it("l'admin modifie nom/téléphone/rôle d'un autre, mais pas d'autres champs", async () => {
    await assertSucceeds(updateDoc(doc(as("admin1"), "users/w1"), { displayName: "Renommé", phone: "0600", role: "manager" }));
    await assertFails(updateDoc(doc(as("admin1"), "users/w1"), { email: "autre@x.fr" }));
  });
  it("taux horaire : admin seul, nombre entre 0 et 100000", async () => {
    await assertSucceeds(setDoc(doc(as("admin1"), "userRates/w2"), { hourlyRate: 3500 }));
    await assertFails(setDoc(doc(as("admin1"), "userRates/w2"), { hourlyRate: -1 }));
    await assertFails(setDoc(doc(as("admin1"), "userRates/w2"), { hourlyRate: "30" }));
    await assertFails(setDoc(doc(as("mgr1"), "userRates/w2"), { hourlyRate: 3500 }));
    await assertFails(getDoc(doc(as("w1"), "userRates/w1")));
  });
});

describe("Phase 3 : clients", () => {
  const ok = { name: "Dupont", kind: "individual", phone: "0600000000", archived: false };
  it("chef et admin créent/modifient un client valide ; l'intervenant non", async () => {
    await assertSucceeds(setDoc(doc(as("mgr1"), "clients/c2"), ok));
    await assertSucceeds(setDoc(doc(as("admin1"), "clients/c3"), ok));
    await assertFails(setDoc(doc(as("w1"), "clients/c4"), ok));
    await assertSucceeds(updateDoc(doc(as("mgr1"), "clients/c1"), { archived: true }));
  });
  it("refuse nom vide, type inconnu, champ inconnu, notes trop longues", async () => {
    await assertFails(setDoc(doc(as("mgr1"), "clients/x"), { ...ok, name: "" }));
    await assertFails(setDoc(doc(as("mgr1"), "clients/x"), { ...ok, kind: "alien" }));
    await assertFails(setDoc(doc(as("mgr1"), "clients/x"), { ...ok, vip: true }));
    await assertFails(setDoc(doc(as("mgr1"), "clients/x"), { ...ok, notes: "a".repeat(2001) }));
  });
  it("suppression définitive : admin seulement (le chef archive)", async () => {
    await assertFails(deleteDoc(doc(as("mgr1"), "clients/c1")));
    await assertSucceeds(deleteDoc(doc(as("admin1"), "clients/c1")));
  });
  it("le chef lit les projets d'un client (historique)", async () => {
    await assertSucceeds(getDocs(collection(as("mgr1"), "projects")));
  });
});

describe("Phase 4 : projets", () => {
  const proj = { name: "Rénovation", clientId: "c1", status: "draft", materialIncluded: true, archived: false, memberIds: ["w1"] };
  it("le chef crée et modifie un projet valide", async () => {
    await assertSucceeds(setDoc(doc(as("mgr1"), "projects/n1"), proj));
    await assertSucceeds(updateDoc(doc(as("mgr1"), "projects/n1"), { status: "planned" }));
  });
  it("refuse statut inconnu, client manquant, champ inconnu", async () => {
    await assertFails(setDoc(doc(as("mgr1"), "projects/n2"), { ...proj, status: "fini" }));
    await assertFails(setDoc(doc(as("mgr1"), "projects/n2"), { ...proj, clientId: "" }));
    await assertFails(setDoc(doc(as("mgr1"), "projects/n2"), { ...proj, secret: 1 }));
  });
  it("« Facturé » : admin seulement, en entrée comme en sortie", async () => {
    await assertFails(setDoc(doc(as("mgr1"), "projects/n3"), { ...proj, status: "invoiced" }));
    await assertSucceeds(setDoc(doc(as("admin1"), "projects/n3"), { ...proj, status: "invoiced" }));
    await assertFails(updateDoc(doc(as("mgr1"), "projects/n3"), { status: "done" }));
    await assertSucceeds(updateDoc(doc(as("admin1"), "projects/n3"), { status: "done" }));
  });
  it("l'intervenant liste ses projets uniquement avec array-contains ; la liste complète est refusée", async () => {
    await assertSucceeds(getDocs(query(collection(as("w1"), "projects"), where("memberIds", "array-contains", "w1"))));
    await assertFails(getDocs(collection(as("w1"), "projects")));
  });
  it("finance projet : acompte ≤ facturé, montants ≥ 0", async () => {
    await assertSucceeds(setDoc(doc(as("admin1"), "projectFinance/p1"), { billedAmount: 100000, depositAmount: 30000, installments: [] }));
    await assertFails(setDoc(doc(as("admin1"), "projectFinance/p1"), { billedAmount: 100, depositAmount: 300, installments: [] }));
    await assertFails(setDoc(doc(as("admin1"), "projectFinance/p1"), { billedAmount: -1, depositAmount: 0, installments: [] }));
    await assertFails(setDoc(doc(as("mgr1"), "projectFinance/p1"), { billedAmount: 1, depositAmount: 0, installments: [] }));
  });
});

describe("Phase 5 : pièces", () => {
  const room = { projectId: "p1", type: "bedroom", label: "Chambre 2", status: "todo", progress: 0, doneCount: 0, totalCount: 0, order: 1, archived: false };
  it("le chef crée et modifie une pièce ; l'intervenant ne crée pas", async () => {
    await assertSucceeds(setDoc(doc(as("mgr1"), "rooms/r9"), room));
    await assertSucceeds(updateDoc(doc(as("mgr1"), "rooms/r9"), { label: "Chambre enfant" }));
    await assertFails(setDoc(doc(as("w1"), "rooms/r10"), room));
  });
  it("refuse statut inconnu, avancement hors 0–100, nom vide, champ inconnu", async () => {
    await assertFails(setDoc(doc(as("mgr1"), "rooms/x"), { ...room, status: "blocked" }));
    await assertFails(setDoc(doc(as("mgr1"), "rooms/x"), { ...room, progress: 101 }));
    await assertFails(setDoc(doc(as("mgr1"), "rooms/x"), { ...room, label: "" }));
    await assertFails(setDoc(doc(as("mgr1"), "rooms/x"), { ...room, extra: 1 }));
  });
  it("l'intervenant du projet met à jour l'avancement, pas le nom", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), "rooms/r9"), room); });
    await assertSucceeds(updateDoc(doc(as("w1"), "rooms/r9"), { status: "done", progress: 100, doneCount: 3, totalCount: 3 }));
    await assertFails(updateDoc(doc(as("w1"), "rooms/r9"), { label: "Piraté" }));
    await assertFails(updateDoc(doc(as("w2"), "rooms/r9"), { status: "done", progress: 100 })); // pas membre de p1
  });
  it("liste des pièces : contrainte sur le projet affecté", async () => {
    await assertSucceeds(getDocs(query(collection(as("w1"), "rooms"), where("projectId", "==", "p1"))));
    await assertFails(getDocs(query(collection(as("w1"), "rooms"), where("projectId", "==", "p2"))));
  });
});

describe("Isolation financière", () => {
  it("seul l'admin lit taux horaires, finance projet, paramètres, transactions", async () => {
    for (const path of ["userRates/w1", "projectFinance/p1", "settings/app", "transactions/x", "maintenanceLedger/x", "contractFinance/x"]) {
      await assertSucceeds(getDoc(doc(as("admin1"), path)));
      await assertFails(getDoc(doc(as("mgr1"), path)));
      await assertFails(getDoc(doc(as("w1"), path)));
    }
  });
  it("le chef ne peut pas écrire de données financières", async () => {
    await assertFails(setDoc(doc(as("mgr1"), "projectFinance/p1"), { billed: 1 }));
    await assertFails(setDoc(doc(as("mgr1"), "settings/app"), { maintenancePercent: 50 }));
  });
  it("le pourcentage de maintenance doit être un nombre entre 0 et 100", async () => {
    await assertSucceeds(setDoc(doc(as("admin1"), "settings/app"), { maintenancePercent: 3.5 }));
    await assertFails(setDoc(doc(as("admin1"), "settings/app"), { maintenancePercent: 150 }));
    await assertFails(setDoc(doc(as("admin1"), "settings/app"), { maintenancePercent: "2" }));
  });
});

describe("Clients et projets", () => {
  it("clients : staff oui, intervenant non", async () => {
    await assertSucceeds(getDoc(doc(as("mgr1"), "clients/c1")));
    await assertFails(getDoc(doc(as("w1"), "clients/c1")));
  });
  it("l'intervenant ne voit que les projets où il est affecté", async () => {
    await assertSucceeds(getDoc(doc(as("w1"), "projects/p1")));
    await assertFails(getDoc(doc(as("w1"), "projects/p2")));
  });
  it("le chef crée un projet ; l'intervenant non", async () => {
    await assertSucceeds(setDoc(doc(as("mgr1"), "projects/p3"), { name: "N", clientId: "c1", status: "draft", materialIncluded: true, archived: false, memberIds: [] }));
    await assertFails(setDoc(doc(as("w1"), "projects/p4"), { name: "N", clientId: "c1", status: "draft", materialIncluded: true, archived: false, memberIds: ["w1"] }));
  });
  it("l'intervenant ne peut pas modifier le nom du projet, mais peut basculer le statut auto", async () => {
    await assertFails(updateDoc(doc(as("w1"), "projects/p1"), { name: "Piraté" }));
    await assertSucceeds(updateDoc(doc(as("w1"), "projects/p1"), { status: "done" }));
    await assertFails(updateDoc(doc(as("w1"), "projects/p1"), { status: "invoiced" }));
  });
});

describe("Pièces et tâches", () => {
  it("lecture des pièces/tâches limitée aux projets affectés", async () => {
    await assertSucceeds(getDoc(doc(as("w1"), "rooms/r1")));
    await assertSucceeds(getDoc(doc(as("w1"), "tasks/t1")));
    await assertFails(getDoc(doc(as("w1"), "tasks/t3")));
  });
  it("l'intervenant met à jour le statut de SA tâche uniquement", async () => {
    await assertSucceeds(updateDoc(doc(as("w1"), "tasks/t1"), { status: "in_progress" }));
    await assertFails(updateDoc(doc(as("w1"), "tasks/t2"), { status: "done" }));
  });
  it("l'intervenant ne peut modifier ni l'affectation ni le statut invalide", async () => {
    await assertFails(updateDoc(doc(as("w1"), "tasks/t1"), { assigneeIds: ["w1", "w2"] }));
    await assertFails(updateDoc(doc(as("w1"), "tasks/t1"), { status: "cancelled" }));
  });
  it("commentaires : membre du projet seulement, auteur = soi-même", async () => {
    await assertSucceeds(setDoc(doc(as("w1"), "tasks/t1/comments/c1"), { authorId: "w1", text: "Fait" }));
    await assertFails(setDoc(doc(as("w1"), "tasks/t1/comments/c2"), { authorId: "w2", text: "Usurpé" }));
    await assertFails(setDoc(doc(as("w1"), "tasks/t3/comments/c3"), { authorId: "w1", text: "Hors projet" }));
  });
});

describe("Heures et notifications", () => {
  it("l'intervenant saisit ses propres heures, pas celles d'autrui", async () => {
    await assertSucceeds(setDoc(doc(as("w1"), "timeEntries/e1"), { userId: "w1", minutes: 120 }));
    await assertFails(setDoc(doc(as("w1"), "timeEntries/e2"), { userId: "w2", minutes: 120 }));
    await assertFails(setDoc(doc(as("w1"), "timeEntries/e3"), { userId: "w1", minutes: -5 }));
  });
  it("notifications : lecture/lu pour soi uniquement ; création interdite côté client", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "notifications/n1"), { userId: "w1", read: false, title: "J-1" });
    });
    await assertSucceeds(getDoc(doc(as("w1"), "notifications/n1")));
    await assertFails(getDoc(doc(as("w2"), "notifications/n1")));
    await assertSucceeds(updateDoc(doc(as("w1"), "notifications/n1"), { read: true }));
    await assertFails(updateDoc(doc(as("w1"), "notifications/n1"), { title: "modifié" }));
    await assertFails(setDoc(doc(as("admin1"), "notifications/n2"), { userId: "w1", read: false }));
  });
});

describe("Entretien", () => {
  it("le technicien affecté lit son contrat, pas les autres, jamais le prix", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "maintenanceContracts/m1"), { technicianId: "w1" });
      await setDoc(doc(db, "maintenanceContracts/m2"), { technicianId: "w2" });
      await setDoc(doc(db, "contractFinance/m1"), { annualPrice: 300 });
    });
    await assertSucceeds(getDoc(doc(as("w1"), "maintenanceContracts/m1")));
    await assertFails(getDoc(doc(as("w1"), "maintenanceContracts/m2")));
    await assertFails(getDoc(doc(as("w1"), "contractFinance/m1")));
  });
});
