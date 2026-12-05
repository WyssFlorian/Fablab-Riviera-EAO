# Inventaire public du Fablab

`inventaire-fablab.json` est la **copie publique réduite** de l'inventaire. La source de vérité est le projet Claude « Inventaire » du Fablab, qui met ce fichier à jour par une pull request « Mise à jour inventaire ».

## Mettre à jour

1. Exporter l'inventaire complet en JSON, collections `composants` **et** `tiroirs`, sous la forme `{ "composants": [...], "tiroirs": [...] }`, dans `inventaire/source-complete.json`. Ce nom est ignoré par git : **ne jamais committer la source complète**.
2. Récupérer les photos des tiroirs (`tiroir-t1.jpg`, …, fichiers de la page d'inventaire) dans un dossier hors du dépôt.
3. `npm run inventaire -- inventaire/source-complete.json inventaire/inventaire-fablab.json AAAA-MM-JJ <dossier des photos>`. Le script copie les photos des tiroirs publiés dans `public/photos/` et retire celles qui ne le sont plus. Sans dossier de photos, il garde les photos déjà publiées.
4. `npm test` (le test `inventaire-public` bloque toute fuite et vérifie que chaque photo citée est publiée, sans photo en trop).
5. Committer `inventaire/inventaire-fablab.json` et, si elles ont changé, les photos de `public/photos/`. Ouvrir une PR « Mise à jour inventaire ».

## Tiroirs publiés

`tiroirs-eao.json` liste les tiroirs utilisés en électronique : seules leurs fiches (et les commandes `NL`, pas encore rangées) vont dans la copie publique, avec la photo du tiroir et le repère de chaque pièce. Un tiroir marqué privé dans la base n'est publié que s'il est dans cette liste, et porte alors l'avertissement `avertissement_prive`, affiché à côté de chaque pièce et transmis à Claude.

## Ce que contient la copie publique

nom, valeur, famille, tiroir, case (`emplacement`), quantité, statut, référence, fiche technique (https), prix estimatif en CHF, repère sur la photo du tiroir (`repere` : `x` et `y` en % de la photo, `precision` « case », « zone » ou « manuel »), dimensions (`dimensions`, en mm) et points de montage (`montage`, ci-dessous).

### Points de montage (`montage`)

Position des points de raccordement électriques (broches, bornes, connecteurs) et des trous de fixation, pour que l'EAO dessine l'empreinte exacte de la pièce sur la carte.

- Unité : mm. Vue de dessus, côté composants. Origine = pastille 1 ; `x` vers la droite, `y` vers le bas (même repère que les empreintes de `src/lib/empreintes.ts`).
- `type` : `traversant` (broches à souder), `cms`, `module` (carte à broches), `bornier` (bornes à vis), `fils` (sorties par fils, sans position), `panneau` (pièce de façade à cosses ou à vis).
- `pastilles` : `[{ "n": 1, "nom": "VCC", "x": 0, "y": 0, "percage": 1.0 }, …]`. `nom` = nom de la broche sur la fiche technique ; `x`/`y` absents pour `fils` ; `percage` absent pour `cms`.
- `corps` (facultatif) : encombrement `{ "x0", "y0", "x1", "y1" }` relatif à la pastille 1.
- `fixations` (facultatif) : trous de vis `[{ "x", "y", "diametre" }]`, relatifs à la pastille 1.
- `precision` : `fiche` (cotes lues sur la fiche technique ou le plan du fabricant), `standard` (boîtier normalisé : TO-92, TO-220, DIP, DO-41…), `a_verifier` (à contrôler sur la pièce : l'EAO marque l'empreinte « à vérifier »).

Le script ne recopie que ces clés ; le test refuse tout autre champ. Une pièce prise dans l'inventaire garde ses points de montage dans le projet (`composants[].montage`), et l'empreinte de la carte les suit pour les types `traversant`, `module` et `bornier`.

Pour chaque tiroir : identifiant, libellé, photo (`photos/tiroir-….jpg`) et avertissement éventuel.

Jamais : prix exact, date d'achat, lien d'achat, notes, source, ni aucune mention du fournisseur des achats. Les fiches d'achat `ae-…` deviennent `nl-…`. Le script refuse d'écrire le fichier s'il détecte une fuite.
