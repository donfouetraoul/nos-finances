# 10 — Phase 5 : Gestion des pièces

## Objectifs
Découper chaque projet en pièces, suivre leur avancement et appliquer les deux règles automatiques :
**toutes les tâches terminées ⇒ pièce terminée** ; **toutes les pièces terminées ⇒ projet terminé**.

## Fonctionnalités
- Section **Pièces** dans la fiche d'un projet (dépliée à la demande).
- Types : Salon, Cuisine, Chambre, Chambre parentale, Salle de bain, WC, Garage, Véranda, Terrasse, Jardin, Façade, Toiture, ou **nom libre**.
- **Plusieurs pièces du même type** : « Chambre », « Chambre 2 », « Chambre 3 » ; ajout par lot (quantité 1 à 10) ; le plus petit numéro libre est réutilisé après une suppression.
- Chaque pièce : statut (À faire / En cours / Terminée), avancement, compteur de tâches, accordéon + menu ⋮ (Modifier = renommer, Dupliquer, Archiver, Supprimer avec confirmation).
- **Sans tâche**, le statut se change à la main (avancement 0 % / 50 % / 100 %). **Avec tâches** (Phase 6), statut et avancement sont calculés automatiquement.
- **Avancement du projet** = moyenne des pièces non archivées.
- **Projet terminé automatiquement** quand toutes ses pièces sont terminées (projet « En cours » : date de fin réelle = aujourd'hui) ; si une pièce est rouverte, le projet repasse « En cours » et la fin réelle est effacée. Un projet Brouillon, Planifié, Suspendu ou **Facturé** n'est jamais modifié automatiquement.
- **Dupliquer un projet** copie aussi ses pièces (remises « À faire »). **Supprimer un projet** supprime ses pièces.
- Intervenant : consultation seule.

## Architecture
- `rooms/{id}` : projectId, type, label, status, progress, doneCount, totalCount, order, notes, archived.
- Chaque modification de pièce recalcule le projet **dans la même écriture groupée** (writeBatch) : pièce et projet restent cohérents, même hors connexion.
- Règles : staff crée/modifie avec validation (statut, avancement 0–100, nom 1–80, champs connus) ; l'intervenant d'un projet peut seulement mettre à jour statut/avancement/compteurs (pour l'avancement automatique de la Phase 6) ; liste des pièces limitée aux projets visibles.
- Code : `lib/rooms.ts` (règles pures), `lib/roomsDb.ts`, `components/RoomsSection.tsx`.

## Tests (117 au total, verts)
- `rooms.test.ts` : types, numérotation (trous, casse, types voisins), calcul automatique de la pièce, avancement du projet, **projet terminé / rouvert / jamais touché si Facturé-Planifié-Suspendu**.
- `rooms-section.test.tsx` : ajout par lot, numéro suivant, pièce libre (nom obligatoire/unique), statut manuel, statut automatique avec tâches, menu ⋮, archivées, intervenant en lecture seule.
- Règles (`tests/rules`, + 4 scénarios) : écrits, **à exécuter avec l'émulateur (non exécutés ici)**.

## Recette
| # | Scénario | Attendu |
|---|---|---|
| R5.1 | Fiche projet → Pièces → Ajouter 1 Salon | « Salon » créée, avancement du projet 0 % |
| R5.2 | Ajouter 3 chambres | « Chambre », « Chambre 2 », « Chambre 3 » |
| R5.3 | Supprimer « Chambre 2 », ajouter une chambre | Elle s'appelle « Chambre 2 » |
| R5.4 | Ajouter une pièce libre « Buanderie » ; la rajouter | Refus : nom déjà utilisé |
| R5.5 | Projet **En cours** avec 2 pièces : passer la 1re à « En cours » | Avancement du projet 25 % |
| R5.6 | Passer les 2 pièces à « Terminée » | Projet **Terminé** automatiquement, fin réelle = aujourd'hui, 100 % |
| R5.7 | Remettre une pièce « À faire » | Projet repasse **En cours**, fin réelle effacée |
| R5.8 | Même test sur un projet **Planifié** | Le statut du projet ne change pas |
| R5.9 | ⋮ Renommer / Dupliquer / Archiver une pièce | Libellé modifié ; copie « Chambre 2 » ; archivée masquée, avancement recalculé |
| R5.10 | Dupliquer le projet puis ouvrir la copie | Mêmes pièces, toutes « À faire », projet en Brouillon |
| R5.11 | Supprimer un projet (admin) | Projet et pièces disparus |
| R5.12 | Intervenant sur son projet | Pièces visibles, aucun bouton d'ajout/modification |

## Limites connues
Les tâches arrivent en Phase 6 : la règle « toutes les tâches terminées ⇒ pièce terminée » est déjà codée et testée, mais ne s'active qu'avec elles. La suppression d'un projet ne supprimera les tâches qu'à partir de la Phase 6.
