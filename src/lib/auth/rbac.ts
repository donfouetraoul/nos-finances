import type { Role } from "@/types/user";

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrateur",
  manager: "Chef de chantier",
  worker: "Intervenant",
};

/**
 * Matrice des permissions (côté interface).
 * La VRAIE sécurité est dans firestore.rules : ce fichier sert uniquement
 * à masquer ce que l'utilisateur n'a pas le droit d'utiliser.
 * Les deux doivent rester synchronisés (cf. docs/03-roles-et-securite.md).
 */
export type Permission =
  | "users.manage"
  | "finance.view"
  | "finance.manage"
  | "stats.view"
  | "settings.manage"
  | "clients.manage"
  | "projects.manage"
  | "teams.manage"
  | "progress.view"
  | "tasks.updateOwn"
  | "photos.add"
  | "maintenance.manage"
  | "maintenance.executeOwn";

const MATRIX: Record<Role, readonly Permission[]> = {
  admin: [
    "users.manage",
    "finance.view",
    "finance.manage",
    "stats.view",
    "settings.manage",
    "clients.manage",
    "projects.manage",
    "teams.manage",
    "progress.view",
    "tasks.updateOwn",
    "photos.add",
    "maintenance.manage",
    "maintenance.executeOwn",
  ],
  manager: [
    "clients.manage",
    "projects.manage",
    "teams.manage",
    "progress.view",
    "tasks.updateOwn",
    "photos.add",
    "maintenance.manage",
    "maintenance.executeOwn",
  ],
  worker: ["tasks.updateOwn", "photos.add", "maintenance.executeOwn"],
};

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return MATRIX[role].includes(permission);
}

export interface NavItem {
  href: string;
  label: string;
  icon: "dashboard" | "clients" | "projects" | "maintenance" | "finance" | "users" | "settings";
  roles: readonly Role[];
  /** Phase de livraison ; tant que la phase n'est pas livrée, l'entrée est grisée. */
  phase: number;
}

export const CURRENT_PHASE = 5;

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/dashboard", label: "Tableau de bord", icon: "dashboard", roles: ["admin", "manager", "worker"], phase: 1 },
  { href: "/projects", label: "Projets", icon: "projects", roles: ["admin", "manager", "worker"], phase: 4 },
  { href: "/clients", label: "Clients", icon: "clients", roles: ["admin", "manager"], phase: 3 },
  { href: "/maintenance", label: "Entretien", icon: "maintenance", roles: ["admin", "manager", "worker"], phase: 9 },
  { href: "/finance", label: "Finances", icon: "finance", roles: ["admin"], phase: 7 },
  { href: "/users", label: "Accès", icon: "users", roles: ["admin"], phase: 1 },
  { href: "/settings", label: "Paramètres", icon: "settings", roles: ["admin"], phase: 8 },
];

export function navForRole(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function canAccessPath(role: Role, pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const item = NAV_ITEMS.find((i) => clean === i.href || clean.startsWith(i.href + "/"));
  // Chemins inconnus : laissés à la page (404) ; seules les routes déclarées sont contrôlées.
  return item ? item.roles.includes(role) : true;
}
