import {
  collection, doc, getDocs, onSnapshot, query, serverTimestamp, where, writeBatch, type DocumentData, type Unsubscribe, type WriteBatch,
} from "firebase/firestore";
import { getFirebase } from "@/lib/firebase/client";
import { todayIso, type Project } from "@/lib/projects";
import { MANUAL_PROGRESS, nextOrder, roomAuto, syncProject, type Room, type RoomStatus } from "@/lib/rooms";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : 0);

export function parseRoom(id: string, d: DocumentData): Room {
  const status: RoomStatus = d.status === "done" || d.status === "in_progress" ? d.status : "todo";
  return {
    id, status, projectId: str(d.projectId), type: str(d.type), label: str(d.label),
    progress: num(d.progress), doneCount: num(d.doneCount), totalCount: num(d.totalCount), order: num(d.order),
    notes: str(d.notes), archived: d.archived === true,
  };
}

export function watchRooms(projectId: string, cb: (r: Room[]) => void): Unsubscribe {
  const q = query(collection(getFirebase().db, "rooms"), where("projectId", "==", projectId));
  return onSnapshot(q, (s) => cb(s.docs.map((d) => parseRoom(d.id, d.data())).sort((a, b) => a.order - b.order)));
}

/**
 * Applique un changement de pièces ET recalcule le projet (avancement, « terminé » automatique)
 * dans une seule écriture groupée : les deux restent toujours cohérents, même hors connexion.
 */
async function commit(project: Project, apply: (batch: WriteBatch) => Room[]): Promise<void> {
  const { db } = getFirebase();
  const batch = writeBatch(db);
  const next = apply(batch);
  const patch = syncProject(project, next, todayIso());
  if (patch) batch.update(doc(db, "projects", project.id), { ...patch, updatedAt: serverTimestamp() });
  await batch.commit();
}

export function addRooms(project: Project, rooms: Room[], type: string, labels: string[], uid: string): Promise<void> {
  return commit(project, (batch) => {
    const created: Room[] = [];
    let order = nextOrder(rooms);
    for (const label of labels) {
      const ref = doc(collection(getFirebase().db, "rooms"));
      const room: Room = { id: ref.id, projectId: project.id, type, label, status: "todo", progress: 0, doneCount: 0, totalCount: 0, order: order++, notes: "", archived: false };
      const { id: _id, ...data } = room;
      batch.set(ref, { ...data, createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      created.push(room);
    }
    return [...rooms, ...created];
  });
}

export function updateRoom(project: Project, rooms: Room[], id: string, patch: Partial<Pick<Room, "label" | "notes" | "status">>): Promise<void> {
  return commit(project, (batch) => {
    const cur = rooms.find((r) => r.id === id)!;
    const merged = { ...cur, ...patch };
    // Sans tâches : statut manuel → avancement 0/50/100 ; avec tâches : tout est calculé, le statut manuel est ignoré.
    const auto = patch.status !== undefined ? (cur.totalCount > 0 ? roomAuto(cur) : { status: patch.status, progress: MANUAL_PROGRESS[patch.status] }) : { status: cur.status, progress: cur.progress };
    const next = { ...merged, ...auto };
    batch.update(doc(getFirebase().db, "rooms", id), {
      ...(patch.label !== undefined ? { label: next.label.trim() } : {}),
      ...(patch.notes !== undefined ? { notes: next.notes.trim() } : {}),
      status: next.status, progress: next.progress, updatedAt: serverTimestamp(),
    });
    return rooms.map((r) => (r.id === id ? next : r));
  });
}

export function setRoomArchived(project: Project, rooms: Room[], id: string, archived: boolean): Promise<void> {
  return commit(project, (batch) => {
    batch.update(doc(getFirebase().db, "rooms", id), { archived, updatedAt: serverTimestamp() });
    return rooms.map((r) => (r.id === id ? { ...r, archived } : r));
  });
}

export function deleteRoom(project: Project, rooms: Room[], id: string): Promise<void> {
  return commit(project, (batch) => {
    batch.delete(doc(getFirebase().db, "rooms", id));
    return rooms.filter((r) => r.id !== id);
  });
}

/** Copie une pièce (sans ses tâches) avec un nouveau libellé, à « À faire ». */
export function duplicateRoom(project: Project, rooms: Room[], id: string, label: string, uid: string): Promise<void> {
  const src = rooms.find((r) => r.id === id)!;
  return addRooms(project, rooms, src.type, [label], uid);
}

/** Pièces d'un projet (pour dupliquer ou supprimer un projet). */
export async function fetchRooms(projectId: string): Promise<Room[]> {
  const s = await getDocs(query(collection(getFirebase().db, "rooms"), where("projectId", "==", projectId)));
  return s.docs.map((d) => parseRoom(d.id, d.data()));
}
