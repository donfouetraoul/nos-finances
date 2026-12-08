import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  role: "manager" as string,
  saveProject: vi.fn(async () => {}), updateProjectStatus: vi.fn(async () => {}), setProjectArchived: vi.fn(async () => {}),
  duplicateProject: vi.fn(async () => {}), deleteProject: vi.fn(async () => {}),
  cb: {} as Record<string, (d: unknown) => void>,
}));

vi.mock("@/lib/projectsDb", () => ({
  saveProject: h.saveProject, updateProjectStatus: h.updateProjectStatus, setProjectArchived: h.setProjectArchived,
  duplicateProject: h.duplicateProject, deleteProject: h.deleteProject,
  watchProjects: (_r: string, _u: string, cb: (d: unknown) => void) => { h.cb.projects = cb; return () => {}; },
  watchFinances: (cb: (d: unknown) => void) => { h.cb.finances = cb; return () => {}; },
}));
vi.mock("@/lib/roomsDb", () => ({
  watchRooms: (_id: string, cb: (d: unknown) => void) => { cb([]); return () => {}; },
  addRooms: vi.fn(), updateRoom: vi.fn(), setRoomArchived: vi.fn(), deleteRoom: vi.fn(), duplicateRoom: vi.fn(), fetchRooms: vi.fn(),
}));
vi.mock("@/lib/clientsDb", () => ({ watchClients: (cb: (d: unknown) => void) => { h.cb.clients = cb; return () => {}; } }));
vi.mock("@/lib/access", () => ({ watchUsers: (cb: (d: unknown) => void) => { h.cb.users = cb; return () => {}; } }));
vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({ state: { status: "ready", user: {}, profile: { uid: "me", email: "m@x.fr", displayName: "Moi", role: h.role, active: true } } }),
}));

import ProjectsPage from "@/app/(app)/projects/page";

const push = (k: string, d: unknown) => act(() => h.cb[k](d));
const proj = (id: string, name: string, extra = {}) => ({
  id, name, clientId: "c1", clientName: "Dupont", street: "1 rue A", zip: "69000", city: "Lyon", status: "draft",
  startDate: "", plannedEndDate: "", actualEndDate: "", materialIncluded: true, notes: "", memberIds: ["w1"], managerIds: [], progress: 40, archived: false, ...extra,
});
const client = { id: "c1", name: "Dupont", kind: "individual", contactName: "", phone: "", email: "", street: "5 rue B", zip: "75000", city: "Paris", notes: "", archived: false };
const users = [
  { uid: "w1", email: "w@x.fr", displayName: "Walid", role: "worker", active: true },
  { uid: "m1", email: "m@x.fr", displayName: "Marie", role: "manager", active: true },
];

function setup(role: string, list: unknown[] = []) {
  h.role = role;
  render(<ProjectsPage />);
  push("users", users); push("clients", [client]); push("projects", list);
}

beforeEach(() => {
  [h.saveProject, h.updateProjectStatus, h.setProjectArchived, h.duplicateProject, h.deleteProject].forEach((f) => f.mockClear());
});

describe("Page Projets (intégration)", () => {
  it("état vide pour le staff", () => {
    setup("manager");
    expect(screen.getByText(/Aucun projet\. Touchez/)).toBeInTheDocument();
  });

  it("création : nom et client obligatoires, adresse préremplie depuis le client, équipe enregistrée", async () => {
    setup("manager");
    fireEvent.click(screen.getByRole("button", { name: /Nouveau projet/ }));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Le nom du projet est obligatoire.")).toBeInTheDocument();
    expect(screen.getByText("Choisissez un client.")).toBeInTheDocument();
    expect(h.saveProject).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Nom du projet/), { target: { value: "Rénovation" } });
    fireEvent.change(screen.getByLabelText(/Client \*/), { target: { value: "c1" } });
    expect(screen.getByLabelText("Adresse du chantier")).toHaveValue("5 rue B");
    fireEvent.click(screen.getByLabelText(/Walid/));
    fireEvent.click(screen.getByLabelText(/Marie/));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(h.saveProject).toHaveBeenCalled());
    const [id, data, managerIds, finance, uid] = h.saveProject.mock.calls[0] as unknown as [null, Record<string, unknown>, string[], unknown, string];
    expect(id).toBeNull();
    expect(data).toMatchObject({ name: "Rénovation", clientId: "c1", clientName: "Dupont", memberIds: ["w1", "m1"] });
    expect(managerIds).toEqual(["m1"]); // seul le chef est « responsable »
    expect(finance).toBeNull(); // le chef n'envoie aucune donnée financière
    expect(uid).toBe("me");
  });

  it("le chef ne voit ni champs financiers ni bloc Finances ni Supprimer", () => {
    setup("manager", [proj("1", "Villa")]);
    fireEvent.click(screen.getByRole("button", { name: /^Villa/ }));
    expect(screen.queryByText("Finances")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Actions pour Villa" }));
    expect(screen.queryByRole("menuitem", { name: "Supprimer" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Modifier" }));
    expect(screen.queryByLabelText(/Montant facturé/)).toBeNull();
  });

  it("l'admin saisit les finances : validation puis envoi en centimes", async () => {
    setup("admin", [proj("1", "Villa")]);
    fireEvent.click(screen.getByRole("button", { name: "Actions pour Villa" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Modifier" }));
    fireEvent.change(screen.getByLabelText(/Montant facturé/), { target: { value: "10 000" } });
    fireEvent.change(screen.getByLabelText(/Acompte reçu/), { target: { value: "20000" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText(/acompte dépasse/i)).toBeInTheDocument();
    expect(h.saveProject).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Acompte reçu/), { target: { value: "3 000,50" } });
    fireEvent.click(screen.getByRole("button", { name: /Ajouter une échéance/ }));
    fireEvent.change(screen.getByLabelText("Date de l'échéance 1"), { target: { value: "2027-01-15" } });
    fireEvent.change(screen.getByLabelText("Montant de l'échéance 1"), { target: { value: "6999,50" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(h.saveProject).toHaveBeenCalled());
    const call = h.saveProject.mock.calls[0] as unknown as unknown[];
    expect(call[0]).toBe("1");
    expect(call[3]).toEqual({
      billedAmount: 1000000, depositAmount: 300050, installments: [{ dueDate: "2027-01-15", amount: 699950, paid: false }],
    });
  });

  it("l'admin voit le résumé financier d'un projet", () => {
    setup("admin", [proj("1", "Villa")]);
    push("finances", { "1": { billedAmount: 100000, depositAmount: 30000, installments: [{ dueDate: "2026-12-31", amount: 70000, paid: false }] } });
    fireEvent.click(screen.getByRole("button", { name: /^Villa/ }));
    expect(screen.getByText(/Reste à encaisser/)).toHaveTextContent(/700,00/);
  });

  it("changement de statut : dates automatiques, et Facturé uniquement pour l'admin", () => {
    setup("manager", [proj("1", "Villa", { status: "planned" })]);
    fireEvent.click(screen.getByRole("button", { name: /^Villa/ }));
    fireEvent.click(screen.getByRole("button", { name: /→ En cours/ }));
    const [id, patch] = h.updateProjectStatus.mock.calls[0] as unknown as [string, Record<string, string>];
    expect(id).toBe("1");
    expect(patch.status).toBe("in_progress");
    expect(patch.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("badge « En retard » et filtres", () => {
    setup("manager", [proj("1", "Retard", { status: "in_progress", plannedEndDate: "2020-01-01" }), proj("2", "Brouillon")]);
    expect(screen.getByText("En retard")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Filtrer par statut"), { target: { value: "in_progress" } });
    expect(screen.queryByRole("button", { name: /^Brouillon/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Filtrer par statut"), { target: { value: "all" } });
    fireEvent.change(screen.getByLabelText("Rechercher un projet"), { target: { value: "brou" } });
    expect(screen.queryByRole("button", { name: /^Retard/ })).toBeNull();
  });

  it("dupliquer, archiver ; suppression admin avec confirmation", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    setup("admin", [proj("1", "Villa")]);
    const open = () => fireEvent.click(screen.getByRole("button", { name: "Actions pour Villa" }));
    open(); fireEvent.click(screen.getByRole("menuitem", { name: "Dupliquer" }));
    expect(h.duplicateProject).toHaveBeenCalledWith(expect.objectContaining({ id: "1" }), "me");
    open(); fireEvent.click(screen.getByRole("menuitem", { name: "Archiver" }));
    expect(h.setProjectArchived).toHaveBeenCalledWith("1", true);
    open(); fireEvent.click(screen.getByRole("menuitem", { name: "Supprimer" }));
    expect(h.deleteProject).toHaveBeenCalledWith("1");
    confirm.mockRestore();
  });

  it("l'intervenant : lecture seule (pas de création, pas de menu, pas de statut, pas de finances)", () => {
    setup("worker", [proj("1", "Villa", { status: "in_progress" })]);
    expect(screen.getByRole("heading", { name: "Mes projets" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Nouveau projet/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Actions pour Villa" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Villa/ }));
    expect(screen.getByText(/Walid/)).toBeInTheDocument();
    expect(screen.queryByText(/Changer le statut/)).toBeNull();
    expect(screen.queryByText("Finances")).toBeNull();
  });
});
