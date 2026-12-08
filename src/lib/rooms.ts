import type { ProjectStatus } from "@/lib/projects";

export type RoomStatus = "todo" | "in_progress" | "done";
export const ROOM_STATUS_LABELS: Record<RoomStatus, string> = { todo: "À faire", in_progress: "En cours", done: "Terminée" };
export const ROOM_STATUS_STYLES: Record<RoomStatus, string> = {
  todo: "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100",
  in_progress: "bg-orange-100 text-orange-900 dark:bg-orange-900 dark:text-orange-100",
  done: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
};

export const ROOM_TYPES = [
  { id: "living", label: "Salon" }, { id: "kitchen", label: "Cuisine" }, { id: "bedroom", label: "Chambre" },
  { id: "master_bedroom", label: "Chambre parentale" }, { id: "bathroom", label: "Salle de bain" }, { id: "wc", label: "WC" },
  { id: "garage", label: "Garage" }, { id: "veranda", label: "Véranda" }, { id: "terrace", label: "Terrasse" },
  { id: "garden", label: "Jardin" }, { id: "facade", label: "Façade" }, { id: "roof", label: "Toiture" },
  { id: "other", label: "Autre (nom libre)" },
] as const;

export interface Room {
  id: string;
  projectId: string;
  type: string;
  label: string;
  status: RoomStatus;
  progress: number; // 0–100
  doneCount: number; // tâches terminées (Phase 6)
  totalCount: number; // tâches au total (Phase 6)
  order: number;
  notes: string;
  archived: boolean;
}

export function typeLabel(typeId: string): string {
  return ROOM_TYPES.find((t) => t.id === typeId)?.label ?? typeId;
}

/**
 * Libellés pour N nouvelles pièces d'un même type : « Chambre », « Chambre 2 », « Chambre 3 »…
 * Prend le plus petit numéro libre (insensible à la casse), y compris si une pièce intermédiaire a été supprimée.
 */
export function nextRoomLabels(base: string, existing: Pick<Room, "label">[], quantity: number): string[] {
  const used = new Set(existing.map((r) => r.label.trim().toLowerCase()));
  const out: string[] = [];
  for (let n = 1; out.length < quantity; n++) {
    const label = n === 1 ? base : `${base} ${n}`;
    if (!used.has(label.toLowerCase())) {
      used.add(label.toLowerCase());
      out.push(label);
    }
  }
  return out;
}

export function nextOrder(rooms: Pick<Room, "order">[]): number {
  return rooms.reduce((m, r) => Math.max(m, r.order), 0) + 1;
}

/** Sans tâches (ou avant la Phase 6), le statut est manuel : 0 % / 50 % / 100 %. */
export const MANUAL_PROGRESS: Record<RoomStatus, number> = { todo: 0, in_progress: 50, done: 100 };

/**
 * Règle : TOUTES les tâches terminées ⇒ pièce terminée. Avec des tâches, statut et avancement sont calculés ;
 * sans tâche, le statut manuel est conservé.
 */
export function roomAuto(r: { status: RoomStatus; doneCount: number; totalCount: number; activeCount?: number }): { status: RoomStatus; progress: number } {
  if (r.totalCount <= 0) return { status: r.status, progress: MANUAL_PROGRESS[r.status] };
  const progress = Math.round((Math.min(r.doneCount, r.totalCount) / r.totalCount) * 100);
  if (r.doneCount >= r.totalCount) return { status: "done", progress: 100 };
  if (r.doneCount > 0 || (r.activeCount ?? 0) > 0) return { status: "in_progress", progress };
  return { status: "todo", progress };
}

/** Avancement du projet = moyenne de l'avancement des pièces non archivées. */
export function projectProgress(rooms: Pick<Room, "progress" | "archived">[]): number {
  const active = rooms.filter((r) => !r.archived);
  if (active.length === 0) return 0;
  return Math.round(active.reduce((s, r) => s + r.progress, 0) / active.length);
}

export interface ProjectPatch {
  progress: number;
  status?: ProjectStatus;
  actualEndDate?: string;
}

/**
 * Règle : TOUTES les pièces terminées ⇒ projet terminé (si « En cours »).
 * Inversement, une pièce rouverte sur un projet « Terminé » le remet « En cours ».
 * Un projet « Facturé » n'est jamais modifié automatiquement. Retourne null si rien ne change.
 */
export function syncProject(
  p: { status: ProjectStatus; actualEndDate: string; progress: number },
  rooms: Pick<Room, "status" | "progress" | "archived">[],
  today: string,
): ProjectPatch | null {
  const active = rooms.filter((r) => !r.archived);
  const progress = projectProgress(rooms);
  const allDone = active.length > 0 && active.every((r) => r.status === "done");

  if (p.status === "in_progress" && allDone) return { progress, status: "done", actualEndDate: p.actualEndDate || today };
  if (p.status === "done" && !allDone) return { progress, status: "in_progress", actualEndDate: "" };
  return progress !== p.progress ? { progress } : null;
}
