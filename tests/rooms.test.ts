import { describe, expect, it } from "vitest";
import { MANUAL_PROGRESS, nextOrder, nextRoomLabels, projectProgress, roomAuto, syncProject, typeLabel, ROOM_TYPES } from "@/lib/rooms";
import { parseRoom } from "@/lib/roomsDb";

describe("types de pièces", () => {
  it("contient tous les types demandés", () => {
    const labels = ROOM_TYPES.map((t) => t.label);
    for (const l of ["Salon", "Cuisine", "Chambre", "Chambre parentale", "Salle de bain", "WC", "Garage", "Véranda", "Terrasse", "Jardin", "Façade", "Toiture"]) {
      expect(labels).toContain(l);
    }
    expect(typeLabel("master_bedroom")).toBe("Chambre parentale");
  });
});

describe("nextRoomLabels : plusieurs pièces du même type", () => {
  it("première pièce sans numéro, puis 2, 3…", () => {
    expect(nextRoomLabels("Chambre", [], 1)).toEqual(["Chambre"]);
    expect(nextRoomLabels("Chambre", [{ label: "Chambre" }], 2)).toEqual(["Chambre 2", "Chambre 3"]);
  });
  it("réutilise un numéro libéré par une suppression, sans doublon", () => {
    expect(nextRoomLabels("Chambre", [{ label: "Chambre" }, { label: "Chambre 3" }], 1)).toEqual(["Chambre 2"]);
    expect(nextRoomLabels("Chambre", [{ label: "chambre" }], 1)).toEqual(["Chambre 2"]); // insensible à la casse
  });
  it("ne mélange pas les types voisins", () => {
    expect(nextRoomLabels("Chambre", [{ label: "Chambre parentale" }], 1)).toEqual(["Chambre"]);
  });
  it("nextOrder continue la numérotation", () => {
    expect(nextOrder([])).toBe(1);
    expect(nextOrder([{ order: 4 }, { order: 2 }])).toBe(5);
  });
});

describe("roomAuto : toutes les tâches terminées ⇒ pièce terminée", () => {
  it("sans tâche : statut manuel conservé, avancement 0/50/100", () => {
    expect(roomAuto({ status: "todo", doneCount: 0, totalCount: 0 })).toEqual({ status: "todo", progress: 0 });
    expect(roomAuto({ status: "in_progress", doneCount: 0, totalCount: 0 })).toEqual({ status: "in_progress", progress: MANUAL_PROGRESS.in_progress });
    expect(roomAuto({ status: "done", doneCount: 0, totalCount: 0 })).toEqual({ status: "done", progress: 100 });
  });
  it("avec tâches : terminée quand toutes sont faites, même si le statut précédent était autre", () => {
    expect(roomAuto({ status: "in_progress", doneCount: 4, totalCount: 4 })).toEqual({ status: "done", progress: 100 });
  });
  it("partiellement faite : en cours, avancement proportionnel", () => {
    expect(roomAuto({ status: "todo", doneCount: 1, totalCount: 3 })).toEqual({ status: "in_progress", progress: 33 });
  });
  it("aucune faite : à faire, ou en cours si une tâche est démarrée", () => {
    expect(roomAuto({ status: "done", doneCount: 0, totalCount: 3 })).toEqual({ status: "todo", progress: 0 });
    expect(roomAuto({ status: "todo", doneCount: 0, totalCount: 3, activeCount: 1 }).status).toBe("in_progress");
  });
  it("une tâche rouverte repasse la pièce terminée en cours", () => {
    expect(roomAuto({ status: "done", doneCount: 2, totalCount: 3 }).status).toBe("in_progress");
  });
});

describe("projectProgress", () => {
  it("moyenne des pièces non archivées, 0 sans pièce", () => {
    expect(projectProgress([])).toBe(0);
    expect(projectProgress([{ progress: 100, archived: false }, { progress: 50, archived: false }, { progress: 0, archived: true }])).toBe(75);
  });
});

describe("syncProject : toutes les pièces terminées ⇒ projet terminé", () => {
  const r = (status: "todo" | "in_progress" | "done", progress: number, archived = false) => ({ status, progress, archived });
  const p = (status: "in_progress" | "done" | "planned" | "invoiced" | "suspended", extra = {}) => ({ status, actualEndDate: "", progress: 0, ...extra });

  it("termine automatiquement un projet En cours dont toutes les pièces sont terminées", () => {
    expect(syncProject(p("in_progress"), [r("done", 100), r("done", 100)], "2026-12-20")).toEqual({ progress: 100, status: "done", actualEndDate: "2026-12-20" });
  });
  it("conserve une fin réelle déjà saisie", () => {
    expect(syncProject(p("in_progress", { actualEndDate: "2026-12-01" }), [r("done", 100)], "2026-12-20")?.actualEndDate).toBe("2026-12-01");
  });
  it("ignore les pièces archivées pour décider", () => {
    expect(syncProject(p("in_progress"), [r("done", 100), r("todo", 0, true)], "2026-12-20")?.status).toBe("done");
  });
  it("ne termine pas un projet sans pièce", () => {
    expect(syncProject(p("in_progress"), [], "2026-12-20")).toBeNull();
  });
  it("pièce rouverte sur projet Terminé ⇒ retour En cours, fin réelle effacée", () => {
    expect(syncProject(p("done", { progress: 100, actualEndDate: "2026-12-20" }), [r("done", 100), r("in_progress", 50)], "2026-12-21"))
      .toEqual({ progress: 75, status: "in_progress", actualEndDate: "" });
  });
  it("un projet Facturé, Planifié ou Suspendu n'est jamais changé de statut automatiquement", () => {
    for (const s of ["invoiced", "planned", "suspended"] as const) {
      expect(syncProject(p(s), [r("done", 100)], "2026-12-20")).toEqual({ progress: 100 });
    }
    expect(syncProject(p("invoiced", { progress: 100 }), [r("todo", 0)], "2026-12-20")).toEqual({ progress: 0 });
  });
  it("ne renvoie rien quand rien ne change", () => {
    expect(syncProject(p("in_progress", { progress: 50 }), [r("in_progress", 50)], "2026-12-20")).toBeNull();
  });
});

describe("parseRoom", () => {
  it("valeurs par défaut sûres", () => {
    expect(parseRoom("r", { label: "Salon", status: "bizarre" })).toMatchObject({ status: "todo", progress: 0, doneCount: 0, archived: false });
    expect(parseRoom("r", { status: "done" }).status).toBe("done");
  });
});
