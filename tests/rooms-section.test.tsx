import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const db = vi.hoisted(() => ({
  push: null as null | ((r: unknown[]) => void),
  addRooms: vi.fn(async () => {}), updateRoom: vi.fn(async () => {}), setRoomArchived: vi.fn(async () => {}),
  deleteRoom: vi.fn(async () => {}), duplicateRoom: vi.fn(async () => {}),
}));
vi.mock("@/lib/roomsDb", () => ({
  watchRooms: (_id: string, cb: (r: unknown[]) => void) => { db.push = cb; return () => {}; },
  addRooms: db.addRooms, updateRoom: db.updateRoom, setRoomArchived: db.setRoomArchived,
  deleteRoom: db.deleteRoom, duplicateRoom: db.duplicateRoom,
}));

import { RoomsSection } from "@/components/RoomsSection";
import { emptyProject, type Project } from "@/lib/projects";

const project: Project = { ...emptyProject(), id: "p1", name: "Villa", clientId: "c", status: "in_progress", managerIds: [], progress: 0, archived: false };
const room = (id: string, label: string, extra = {}) => ({
  id, projectId: "p1", type: "bedroom", label, status: "todo", progress: 0, doneCount: 0, totalCount: 0, order: 1, notes: "", archived: false, ...extra,
});
const show = (rooms: unknown[]) => act(() => db.push!(rooms));

beforeEach(() => {
  Object.values(db).forEach((f) => typeof f === "function" && "mockClear" in f && (f as { mockClear(): void }).mockClear());
});

describe("RoomsSection (intégration)", () => {
  it("état vide puis ajout de 2 chambres : libellés numérotés", async () => {
    render(<RoomsSection project={project} canEdit uid="u1" />);
    show([]);
    expect(screen.getByText(/Aucune pièce/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Type de pièce"), { target: { value: "bedroom" } });
    fireEvent.change(screen.getByLabelText("Quantité"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }));
    await waitFor(() => expect(db.addRooms).toHaveBeenCalledWith(project, [], "bedroom", ["Chambre", "Chambre 2"], "u1"));
  });

  it("une troisième chambre prend le premier numéro libre", async () => {
    render(<RoomsSection project={project} canEdit uid="u1" />);
    show([room("1", "Chambre"), room("3", "Chambre 3")]);
    fireEvent.change(screen.getByLabelText("Type de pièce"), { target: { value: "bedroom" } });
    fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }));
    await waitFor(() => expect(db.addRooms).toHaveBeenCalledWith(project, expect.any(Array), "bedroom", ["Chambre 2"], "u1"));
  });

  it("pièce libre : nom obligatoire et unique", async () => {
    render(<RoomsSection project={project} canEdit uid="u1" />);
    show([room("1", "Buanderie", { type: "other" })]);
    fireEvent.change(screen.getByLabelText("Type de pièce"), { target: { value: "other" } });
    fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Saisissez un nom");
    fireEvent.change(screen.getByLabelText("Nom de la nouvelle pièce"), { target: { value: "buanderie" } });
    fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("déjà ce nom");
    fireEvent.change(screen.getByLabelText("Nom de la nouvelle pièce"), { target: { value: "Cellier" } });
    fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }));
    await waitFor(() => expect(db.addRooms).toHaveBeenCalledWith(project, expect.any(Array), "other", ["Cellier"], "u1"));
  });

  it("statut manuel d'une pièce sans tâche", () => {
    render(<RoomsSection project={project} canEdit uid="u1" />);
    show([room("1", "Salon", { type: "living" })]);
    fireEvent.click(screen.getByRole("button", { name: /^Salon/ }));
    fireEvent.click(screen.getByRole("button", { name: "Terminée" }));
    expect(db.updateRoom).toHaveBeenCalledWith(project, expect.any(Array), "1", { status: "done" });
  });

  it("pièce avec tâches : statut automatique, pas de boutons manuels", () => {
    render(<RoomsSection project={project} canEdit uid="u1" />);
    show([room("1", "Cuisine", { type: "kitchen", totalCount: 4, doneCount: 1, progress: 25, status: "in_progress" })]);
    expect(screen.getByText(/1\/4 tâches/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Cuisine/ }));
    expect(screen.getByText(/calculé automatiquement/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Terminée" })).toBeNull();
  });

  it("menu ⋮ : renommer, dupliquer (numéro suivant), archiver, supprimer avec confirmation", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<RoomsSection project={project} canEdit uid="u1" />);
    show([room("1", "Chambre")]);
    const menu = () => fireEvent.click(screen.getByRole("button", { name: "Actions pour Chambre" }));
    menu(); fireEvent.click(screen.getByRole("menuitem", { name: "Dupliquer" }));
    expect(db.duplicateRoom).toHaveBeenCalledWith(project, expect.any(Array), "1", "Chambre 2", "u1");
    menu(); fireEvent.click(screen.getByRole("menuitem", { name: "Archiver" }));
    expect(db.setRoomArchived).toHaveBeenCalledWith(project, expect.any(Array), "1", true);
    menu(); fireEvent.click(screen.getByRole("menuitem", { name: "Supprimer" }));
    expect(db.deleteRoom).toHaveBeenCalledWith(project, expect.any(Array), "1");
    menu(); fireEvent.click(screen.getByRole("menuitem", { name: "Modifier" }));
    fireEvent.click(screen.getByRole("button", { name: /^Chambre/ }));
    fireEvent.change(screen.getByLabelText("Nom de la pièce"), { target: { value: "Chambre enfant" } });
    fireEvent.click(screen.getByRole("button", { name: "Renommer" }));
    await waitFor(() => expect(db.updateRoom).toHaveBeenCalledWith(project, expect.any(Array), "1", { label: "Chambre enfant" }));
    confirm.mockRestore();
  });

  it("archivées masquées par défaut, affichables", () => {
    render(<RoomsSection project={project} canEdit uid="u1" />);
    show([room("1", "Salon"), room("2", "Garage", { archived: true })]);
    expect(screen.queryByRole("button", { name: /^Garage/ })).toBeNull();
    fireEvent.click(screen.getByLabelText(/archivées \(1\)/));
    expect(screen.getByRole("button", { name: /^Garage/ })).toBeInTheDocument();
  });

  it("intervenant : lecture seule (aucun ajout, aucun menu, aucun bouton de statut)", () => {
    render(<RoomsSection project={project} canEdit={false} uid="w1" />);
    show([room("1", "Salon")]);
    expect(screen.queryByLabelText("Type de pièce")).toBeNull();
    expect(screen.queryByRole("button", { name: "Actions pour Salon" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Salon/ }));
    expect(screen.queryByRole("button", { name: "Terminée" })).toBeNull();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });
});
