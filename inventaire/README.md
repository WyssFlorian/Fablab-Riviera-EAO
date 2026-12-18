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

nom, valeur, famille, tiroir, case (`emplacement`), quantité, statut, référence, fiche technique (https), prix estimatif en CHF, repère sur la photo du tiroir (`repere` : `x` et `y` en % de la photo, `precision` « case », « zone » ou « manuel »), dimensions (`dimensions`, en mm) points de montage (`montage`, ci-dessous), empreinte KiCad (`kicad`, ci-dessous) et vignette (`vignette` : `svg` de 72 × 32 sans script ni lien, `texte`, `code` facultatif ; dessin de repère produit par `npm run vignettes`, la fiche technique fait foi).

### Points de montage (`montage`)

Position des broches (points de raccordement électriques) et des trous de fixation, pour que l'EAO dessine l'empreinte exacte de la pièce sur la carte. Format convenu entre l'EAO et le projet « Inventaire » :

```json
"montage": {
  "broches": [{ "nom": "1", "fonction": "IN", "x": 0, "y": 0, "percage": 1.1 }, …],
  "pas_mm": 2.54,
  "fixations": [{ "x": …, "y": …, "diametre": 3.2 }]
}
```

- Vue de dessus (côté composants), en mm. Origine = centre de la broche 1 ; axe `x` le long de la première rangée ; `y` vers le bas (repère des empreintes de `src/lib/empreintes.ts`). Pour un boîtier à deux rangées (DIP), la seconde rangée est à `y` négatif, numérotée dans le sens inverse des aiguilles d'une montre vu de dessus.
- `nom` : numéro de la broche sur la fiche technique ; `fonction` (facultatif) : son rôle (IN, GND, C, B, E…).
- Le corps de la pièce reste dans `dimensions` (`longueur_mm` le long de `x`, `largeur_mm`, `hauteur_mm`).
- Les points de montage encore incertains restent dans la source privée (`montage_a_verifier: true`) et ne sont pas publiés.

Le script ne recopie que ces clés ; le test refuse tout autre champ. Une pièce prise dans l'inventaire garde ses points de montage (et ses dimensions) dans le projet, et l'empreinte de la carte les suit.

### Empreinte KiCad (`kicad`)

Empreinte de la bibliothèque officielle KiCad, produite par `npm run empreintes-kicad -- <inventaire.json> <sortie.json>` (règles dans `src/lib/kicad-regles.ts`) :

```json
"kicad": {
  "empreinte": "Package_TO_SOT_THT:TO-92_Inline_Wide",
  "bibliotheque": "KiCad 10.0.8",
  "confiance": "sure",
  "cotes": { "pastilles": 3, "pas_mm": 2.54, "percage_mm": 0.8, "pastille_mm": 1.5, "longueur_mm": 4.58, "largeur_mm": 4.23 }
}
```

- `confiance` : `sure` (le boîtier découle de la référence), `a_verifier` (choix probable, ou aucune empreinte sûre : alors sans `empreinte`, avec une `raison`), `sans_objet` (pièce qui ne se soude pas sur la carte).
- Barrettes, supports et borniers : `{n:02}` ou `{n}` dans le nom = nombre de broches choisi dans le projet.
- Le fichier de sortie propose aussi `montage_propose` (empreinte sûre, fiche sans `montage`) et liste les `ecarts` avec un `montage` existant : à valider avant de les recopier.
- Licence des cotes : bibliothèque KiCad, CC BY-SA 4.0 (voir `LICENCE.md`).

Pour chaque tiroir : identifiant, libellé, photo (`photos/tiroir-….jpg`) et avertissement éventuel.

Jamais : prix exact, date d'achat, lien d'achat, notes, source, ni aucune mention du fournisseur des achats. Les fiches d'achat `ae-…` deviennent `nl-…`. Le script refuse d'écrire le fichier s'il détecte une fuite.
