import {
  collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch,
  type DocumentData, type Unsubscribe,
} from "firebase/firestore";
import { getFirebase } from "@/lib/firebase/client";
import {
  STATUSES, duplicateProjectName, normalizeProject, type Project, type ProjectData, type ProjectFinance, type ProjectStatus,
} from "@/lib/projects";
import type { Role } from "@/types/user";
import { fetchRooms } from "@/lib/roomsDb";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function parseProject(id: string, d: DocumentData): Project {
  const status = STATUSES.includes(d.status) ? (d.status as ProjectStatus) : "draft";
  return {
    id, status, name: str(d.name), clientId: str(d.clientId), clientName: str(d.clientName),
    street: str(d.street), zip: str(d.zip), city: str(d.city),
    startDate: str(d.startDate), plannedEndDate: str(d.plannedEndDate), actualEndDate: str(d.actualEndDate),
    materialIncluded: d.materialIncluded !== false, notes: str(d.notes),
    memberIds: strs(d.memberIds), managerIds: strs(d.managerIds),
    progress: typeof d.progress === "number" ? d.progress : 0, archived: d.archived === true,
  };
}

/** Le staff voit tout ; l'intervenant doit filtrer sur ses affectations (sinon les règles refusent la requête). */
export function watchProjects(role: Role, uid: string, cb: (p: Project[]) => void): Unsubscribe {
  const col = collection(getFirebase().db, "projects");
  const q = role === "worker" ? query(col, where("memberIds", "array-contains", uid)) : query(col);
  return onSnapshot(q, (s) => cb(s.docs.map((d) => parseProject(d.id, d.data()))));
}

export function watchFinances(cb: (f: Record<string, ProjectFinance>) => void): Unsubscribe {
  return onSnapshot(query(collection(getFirebase().db, "projectFinance")), (s) => {
    const out: Record<string, ProjectFinance> = {};
    s.docs.forEach((d) => {
      out[d.id] = {
        billedAmount: Number(d.get("billedAmount")) || 0,
        depositAmount: Number(d.get("depositAmount")) || 0,
        installments: (d.get("installments") ?? []) as ProjectFinance["installments"],
      };
    });
    cb(out);
  });
}

/** Crée ou met à jour le projet (+ sa finance si l'appelant est admin) en une seule opération. */
export async function saveProject(
  id: string | null, data: ProjectData, managerIds: string[], finance: ProjectFinance | null, uid: string,
): Promise<void> {
  const { db } = getFirebase();
  const ref = id ? doc(db, "projects", id) : doc(collection(db, "projects"));
  const batch = writeBatch(db);
  const clean = normalizeProject(data);
  if (id) batch.update(ref, { ...clean, managerIds, updatedAt: serverTimestamp() });
  else batch.set(ref, { ...clean, managerIds, progress: 0, archived: false, createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  if (finance) batch.set(doc(db, "projectFinance", ref.id), { ...finance, updatedAt: serverTimestamp() });
  await batch.commit();
}

export async function updateProjectStatus(id: string, patch: Pick<ProjectData, "status" | "startDate" | "actualEndDate">): Promise<void> {
  await updateDoc(doc(getFirebase().db, "projects", id), { ...patch, updatedAt: serverTimestamp() });
}

export async function setProjectArchived(id: string, archived: boolean): Promise<void> {
  await updateDoc(doc(getFirebase().db, "projects", id), { archived, updatedAt: serverTimestamp() });
}

/** Copie en brouillon (sans dates réelles ni finance) AVEC ses pièces remises « À faire ». */
export async function duplicateProject(p: Project, uid: string): Promise<void> {
  const { db } = getFirebase();
  const rooms = (await fetchRooms(p.id)).filter((r) => !r.archived);
  const { id: _id, archived: _a, progress: _p, managerIds, ...data } = p;
  const ref = doc(collection(db, "projects"));
  const batch = writeBatch(db);
  batch.set(ref, {
    ...normalizeProject({ ...data, name: duplicateProjectName(p.name), status: "draft", actualEndDate: "" }),
    managerIds, progress: 0, archived: false, createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  for (const r of rooms) {
    batch.set(doc(collection(db, "rooms")), {
      projectId: ref.id, type: r.type, label: r.label, status: "todo", progress: 0, doneCount: 0, totalCount: 0,
      order: r.order, notes: r.notes, archived: false, createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

/** Supprime le projet, ses montants ET ses pièces (les tâches seront ajoutées en Phase 6). */
export async function deleteProject(id: string): Promise<void> {
  const { db } = getFirebase();
  const rooms = await fetchRooms(id);
  const batch = writeBatch(db);
  rooms.forEach((r) => batch.delete(doc(db, "rooms", r.id)));
  batch.delete(doc(db, "projects", id));
  batch.delete(doc(db, "projectFinance", id));
  await batch.commit();
}
