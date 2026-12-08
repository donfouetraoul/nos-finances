"use client";
import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { Accordion } from "@/components/ui/Accordion";
import { KebabMenu } from "@/components/ui/KebabMenu";
import type { Project } from "@/lib/projects";
import {
  ROOM_STATUS_LABELS, ROOM_STATUS_STYLES, ROOM_TYPES, nextRoomLabels, typeLabel, type Room, type RoomStatus,
} from "@/lib/rooms";
import { addRooms, deleteRoom, duplicateRoom, setRoomArchived, updateRoom, watchRooms } from "@/lib/roomsDb";

const field = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900";

function Bar({ value }: { value: number }) {
  return (
    <div role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
      <div className="h-full bg-brand-600" style={{ width: `${value}%` }} />
    </div>
  );
}

/** Pièces d'un projet : ajout (plusieurs du même type), statut, avancement. Monté seulement quand la fiche est dépliée. */
export function RoomsSection({ project, canEdit, uid }: { project: Project; canEdit: boolean; uid: string }) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [type, setType] = useState("living");
  const [qty, setQty] = useState(1);
  const [custom, setCustom] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => watchRooms(project.id, setRooms), [project.id]);

  async function run(action: () => Promise<void>) {
    setError(null);
    try { await action(); } catch { setError("Action refusée ou impossible."); }
  }

  async function add() {
    if (type === "other") {
      const label = custom.trim();
      if (!label) return setError("Saisissez un nom de pièce.");
      if (rooms.some((r) => r.label.trim().toLowerCase() === label.toLowerCase())) return setError("Une pièce porte déjà ce nom.");
      await run(() => addRooms(project, rooms, "other", [label], uid));
      setCustom("");
      return;
    }
    const labels = nextRoomLabels(typeLabel(type), rooms, qty);
    await run(() => addRooms(project, rooms, type, labels, uid));
  }

  const visible = rooms.filter((r) => showArchived || !r.archived);
  const archivedCount = rooms.filter((r) => r.archived).length;

  return (
    <section className="space-y-2" aria-label="Pièces">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Pièces ({rooms.filter((r) => !r.archived).length})</h3>
        {archivedCount > 0 && (
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> archivées ({archivedCount})</label>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {visible.length === 0 && <p className="text-sm text-slate-500">Aucune pièce. {canEdit ? "Ajoutez la première ci-dessous." : ""}</p>}
      {visible.map((r) => (
        <Accordion
          key={r.id}
          title={<span className="flex flex-wrap items-center gap-2">{r.label}
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ROOM_STATUS_STYLES[r.status]}`}>{ROOM_STATUS_LABELS[r.status]}</span>
            {r.archived && <span className="rounded bg-slate-200 px-1.5 text-xs dark:bg-slate-700">archivée</span>}</span>}
          subtitle={`${r.progress} %${r.totalCount > 0 ? ` · ${r.doneCount}/${r.totalCount} tâches` : ""}`}
          actions={canEdit ? (
            <KebabMenu label={`Actions pour ${r.label}`} actions={[
              { label: "Modifier", icon: <Pencil size={16} />, onSelect: () => setRenaming({ id: r.id, label: r.label }) },
              { label: "Dupliquer", icon: <Copy size={16} />, onSelect: () => run(() => duplicateRoom(project, rooms, r.id, nextRoomLabels(r.type === "other" ? r.label : typeLabel(r.type), rooms, 1)[0], uid)) },
              r.archived
                ? { label: "Désarchiver", icon: <ArchiveRestore size={16} />, onSelect: () => run(() => setRoomArchived(project, rooms, r.id, false)) }
                : { label: "Archiver", icon: <Archive size={16} />, onSelect: () => run(() => setRoomArchived(project, rooms, r.id, true)) },
              { label: "Supprimer", icon: <Trash2 size={16} />, danger: true,
                onSelect: () => { if (window.confirm(`Supprimer « ${r.label} » ?`)) run(() => deleteRoom(project, rooms, r.id)); } },
            ]} />
          ) : undefined}
        >
          <div className="space-y-2 text-sm">
            <Bar value={r.progress} />
            {renaming?.id === r.id && (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const label = renaming.label.trim(); if (label) run(async () => { await updateRoom(project, rooms, r.id, { label }); setRenaming(null); }); }}>
                <input aria-label="Nom de la pièce" className={field + " flex-1"} value={renaming.label} onChange={(e) => setRenaming({ id: r.id, label: e.target.value })} />
                <button type="submit" className="rounded-lg bg-brand-600 px-3 py-2 text-white">Renommer</button>
              </form>
            )}
            {r.totalCount > 0 ? (
              <p className="text-slate-500">Statut calculé automatiquement : toutes les tâches terminées ⇒ pièce terminée.</p>
            ) : canEdit ? (
              <div className="flex flex-wrap items-center gap-2">
                <span>Statut :</span>
                {(Object.keys(ROOM_STATUS_LABELS) as RoomStatus[]).map((s) => (
                  <button key={s} aria-pressed={r.status === s} onClick={() => r.status !== s && run(() => updateRoom(project, rooms, r.id, { status: s }))}
                    className={`rounded-full border px-3 py-1 ${r.status === s ? "border-brand-600 bg-brand-600/10 font-medium" : "border-slate-300 dark:border-slate-700"}`}>
                    {ROOM_STATUS_LABELS[s]}
                  </button>
                ))}
              </div>
            ) : null}
            {r.totalCount === 0 && <p className="text-slate-500">Aucune tâche (Phase 6).</p>}
            {r.notes && <p className="whitespace-pre-wrap">{r.notes}</p>}
          </div>
        </Accordion>
      ))}

      {canEdit && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
          <label className="space-y-1 text-xs"><span>Type de pièce</span>
            <select aria-label="Type de pièce" className={field + " block"} value={type} onChange={(e) => setType(e.target.value)}>
              {ROOM_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select></label>
          {type === "other" ? (
            <label className="space-y-1 text-xs"><span>Nom</span>
              <input aria-label="Nom de la nouvelle pièce" className={field + " block"} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="ex : Buanderie" /></label>
          ) : (
            <label className="space-y-1 text-xs"><span>Quantité</span>
              <input aria-label="Quantité" type="number" min={1} max={10} className={field + " block w-20"} value={qty}
                onChange={(e) => setQty(Math.max(1, Math.min(10, Math.floor(Number(e.target.value)) || 1)))} /></label>
          )}
          <button onClick={add} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white">
            <Plus size={16} aria-hidden /> Ajouter
          </button>
        </div>
      )}
    </section>
  );
}
