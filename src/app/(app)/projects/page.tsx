"use client";
import { useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, CalendarDays, Copy, MapPin, Package, Pencil, Plus, Search, Trash2, Users as UsersIcon } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ProjectForm } from "@/components/ProjectForm";
import { RoomsSection } from "@/components/RoomsSection";
import { Accordion } from "@/components/ui/Accordion";
import { KebabMenu } from "@/components/ui/KebabMenu";
import { Modal } from "@/components/ui/Modal";
import { watchUsers } from "@/lib/access";
import { watchClients } from "@/lib/clientsDb";
import { formatAddress, mapsLink, type Client } from "@/lib/clients";
import {
  deleteProject, duplicateProject, saveProject, setProjectArchived, updateProjectStatus, watchFinances, watchProjects,
} from "@/lib/projectsDb";
import {
  STATUSES, STATUS_LABELS, STATUS_STYLES, allowedTransitions, applyStatusChange, emptyProject, filterProjects, financeSummary,
  formatDateFr, isLate, todayIso, type Project, type ProjectFilter, type ProjectFinance, type ProjectStatus,
} from "@/lib/projects";
import { formatEuros } from "@/lib/users";
import type { UserProfile } from "@/types/user";

const Badge = ({ status }: { status: ProjectStatus }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}>{STATUS_LABELS[status]}</span>
);

function Details({ p, users, finance, role, uid, onStatus }: {
  p: Project; users: UserProfile[]; finance?: ProjectFinance; role: UserProfile["role"]; uid: string; onStatus: (to: ProjectStatus) => void;
}) {
  const map = mapsLink(p);
  const team = p.memberIds.map((id) => users.find((u) => u.uid === id)?.displayName ?? "Utilisateur supprimé");
  const moves = allowedTransitions(p.status, role);
  const sum = finance ? financeSummary(finance) : null;
  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-1.5">
        <p><strong>Client :</strong> {p.clientName || "—"}</p>
        {formatAddress(p) && (map ? <a className="inline-flex items-center gap-2 text-brand-700 underline dark:text-orange-400" href={map} target="_blank" rel="noopener noreferrer"><MapPin size={16} aria-hidden /> {formatAddress(p)}</a> : <p>{formatAddress(p)}</p>)}
        <p className="inline-flex items-center gap-2"><CalendarDays size={16} aria-hidden />
          Début {formatDateFr(p.startDate)} · Fin prévue {formatDateFr(p.plannedEndDate)} · Fin réelle {formatDateFr(p.actualEndDate)}</p>
        <p className="inline-flex items-center gap-2"><Package size={16} aria-hidden /> Matériel {p.materialIncluded ? "inclus" : "non inclus"}</p>
        <p className="inline-flex items-center gap-2"><UsersIcon size={16} aria-hidden /> {team.length ? team.join(", ") : "Aucun intervenant affecté"}</p>
      </div>
      {p.notes && <p className="whitespace-pre-wrap rounded-lg bg-amber-50 p-3 dark:bg-amber-950/40">{p.notes}</p>}

      <div>
        <div className="mb-1 flex justify-between"><span>Avancement</span><span>{p.progress} %</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className="h-full bg-brand-600" style={{ width: `${p.progress}%` }} /></div>
        <p className="mt-1 text-slate-500">Moyenne de l'avancement des pièces ; toutes terminées ⇒ projet terminé.</p>
      </div>

      <RoomsSection project={p} canEdit={role !== "worker"} uid={uid} />

      {moves.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span>Changer le statut :</span>
          {moves.map((to) => (
            <button key={to} onClick={() => onStatus(to)} className="rounded-full border border-slate-300 px-3 py-1 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
              → {STATUS_LABELS[to]}
            </button>
          ))}
        </div>
      )}

      {role === "admin" && (
        <div className="space-y-1 rounded-xl border border-violet-300 p-3 dark:border-violet-800">
          <p className="font-medium">Finances</p>
          {finance && sum ? (
            <>
              <p>Facturé : {formatEuros(finance.billedAmount)} · Acompte : {formatEuros(finance.depositAmount)}</p>
              <p>Reçu : {formatEuros(sum.received)} · <strong>Reste à encaisser : {formatEuros(sum.outstanding)}</strong></p>
              {sum.unscheduled > 0 && <p className="text-amber-700 dark:text-amber-400">{formatEuros(sum.unscheduled)} non échéancés</p>}
              <ul className="space-y-1">
                {finance.installments.map((i, k) => (
                  <li key={k} className="flex justify-between rounded-lg bg-slate-100 px-3 py-1 dark:bg-slate-800">
                    <span>{formatDateFr(i.dueDate)} — {formatEuros(i.amount)}</span><span>{i.paid ? "payée" : "à payer"}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="text-slate-500">Aucun montant saisi (Modifier → Finances).</p>}
        </div>
      )}
    </div>
  );
}

export default function ProjectsPage() {
  const { state } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [finances, setFinances] = useState<Record<string, ProjectFinance>>({});
  const [filter, setFilter] = useState<ProjectFilter>({ query: "", status: "all", showArchived: false });
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const role = state.status === "ready" ? state.profile.role : null;
  const uid = state.status === "ready" ? state.profile.uid : "";
  useEffect(() => {
    if (!role) return;
    const subs = [watchProjects(role, uid, setProjects), watchUsers(setUsers)];
    if (role !== "worker") subs.push(watchClients(setClients));
    if (role === "admin") subs.push(watchFinances(setFinances));
    return () => subs.forEach((u) => u());
  }, [role, uid]);

  const shown = useMemo(() => filterProjects(projects, filter), [projects, filter]);
  if (!role) return null;
  const isStaff = role !== "worker";
  const today = todayIso();

  async function run(action: () => Promise<void>) {
    setError(null);
    try { await action(); } catch { setError("Action refusée ou impossible."); }
  }

  const field = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{isStaff ? "Projets" : "Mes projets"}</h1>
        {isStaff && (
          <button onClick={() => setEditing("new")} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white">
            <Plus size={16} aria-hidden /> Nouveau projet
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1">
          <Search size={16} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input aria-label="Rechercher un projet" value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })}
            placeholder="Projet, client, ville…" className={field + " w-full pl-9"} />
        </label>
        <select aria-label="Filtrer par statut" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value as ProjectFilter["status"] })} className={field}>
          <option value="all">Tous les statuts</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        {isStaff && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={filter.showArchived} onChange={(e) => setFilter({ ...filter, showArchived: e.target.checked })} /> Archivés
          </label>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div className="space-y-2">
        {shown.map((p) => (
          <Accordion
            key={p.id}
            title={<span className="flex flex-wrap items-center gap-2">{p.name}<Badge status={p.status} />
              {isLate(p, today) && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-900 dark:text-red-100">En retard</span>}
              {p.archived && <span className="rounded bg-slate-200 px-1.5 text-xs dark:bg-slate-700">archivé</span>}</span>}
            subtitle={[p.clientName, p.city, p.plannedEndDate && `fin prévue ${formatDateFr(p.plannedEndDate)}`].filter(Boolean).join(" · ")}
            actions={isStaff ? (
              <KebabMenu label={`Actions pour ${p.name}`} actions={[
                { label: "Modifier", icon: <Pencil size={16} />, onSelect: () => setEditing(p) },
                { label: "Dupliquer", icon: <Copy size={16} />, onSelect: () => run(() => duplicateProject(p, uid)) },
                p.archived
                  ? { label: "Désarchiver", icon: <ArchiveRestore size={16} />, onSelect: () => run(() => setProjectArchived(p.id, false)) }
                  : { label: "Archiver", icon: <Archive size={16} />, onSelect: () => run(() => setProjectArchived(p.id, true)) },
                ...(role === "admin" ? [{
                  label: "Supprimer", icon: <Trash2 size={16} />, danger: true,
                  onSelect: () => { if (window.confirm(`Supprimer définitivement « ${p.name} » et ses montants ? Irréversible.`)) run(() => deleteProject(p.id)); },
                }] : []),
              ]} />
            ) : undefined}
          >
            <Details p={p} users={users} finance={finances[p.id]} role={role} uid={uid}
              onStatus={(to) => run(() => updateProjectStatus(p.id, applyStatusChange(p, to, todayIso())))} />
          </Accordion>
        ))}
        {shown.length === 0 && (
          <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
            {projects.length === 0 ? (isStaff ? "Aucun projet. Touchez « Nouveau projet » pour commencer." : "Aucun projet ne vous est affecté pour l'instant.") : "Aucun résultat."}
          </p>
        )}
      </div>

      {editing && isStaff && (
        <Modal title={editing === "new" ? "Nouveau projet" : "Modifier le projet"} onClose={() => setEditing(null)}>
          <ProjectForm
            initial={editing === "new" ? emptyProject() : editing}
            initialFinance={editing === "new" ? undefined : finances[editing.id]}
            clients={clients} users={users} isAdmin={role === "admin"}
            onCancel={() => setEditing(null)}
            onSubmit={async (d, finance) => {
              const managerIds = d.memberIds.filter((id) => ["manager", "admin"].includes(users.find((u) => u.uid === id)?.role ?? ""));
              await saveProject(editing === "new" ? null : editing.id, d, managerIds, finance, uid);
              setEditing(null);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
