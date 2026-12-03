# Inventaire public du Fablab

`inventaire-fablab.json` est la **copie publique réduite** de l'inventaire. La source de vérité est le projet Claude « Inventaire » du Fablab, qui met ce fichier à jour par une pull request « Mise à jour inventaire ».

## Mettre à jour

1. Exporter l'inventaire complet en JSON (collections `composants`, et `tiroirs` si besoin) dans `inventaire/source-complete.json`. Ce nom est ignoré par git : **ne jamais committer la source complète**.
2. `npm run inventaire -- inventaire/source-complete.json inventaire/inventaire-fablab.json AAAA-MM-JJ`
3. `npm test` (le test `inventaire-public` bloque toute fuite).
4. Committer seulement `inventaire/inventaire-fablab.json` et ouvrir une PR « Mise à jour inventaire ».

## Ce que contient la copie publique

nom, valeur, famille, tiroir, case (`emplacement`), quantité, statut, référence, fiche technique (https) et prix estimatif en CHF.

Jamais : prix exact, date d'achat, lien d'achat, notes, source, ni aucune mention du fournisseur des achats. Les fiches d'achat `ae-…` deviennent `nl-…`. Le script refuse d'écrire le fichier s'il détecte une fuite.
