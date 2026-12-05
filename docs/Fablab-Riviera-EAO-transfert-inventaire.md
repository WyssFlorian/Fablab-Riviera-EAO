# Fablab-Riviera : mise à jour de l'inventaire dans le logiciel EAO

*À coller dans le projet Claude « Inventaire » du Fablab-Riviera.*

## Contexte

Le logiciel EAO du Fablab-Riviera (dépôt GitHub `WyssFlorian/Fablab-Riviera-EAO`, en ligne sur eao.fablab-riviera.ch) propose aux membres les pièces en stock. Il lit une **copie publique réduite** de l'inventaire : `inventaire/inventaire-fablab.json`.

Ce projet « Inventaire » est la **source de vérité**. Après chaque mise à jour du stock, c'est à lui de mettre à jour cette copie publique, par une pull request.

## Mise en place (une seule fois, par Florian)

1. Dans les réglages de ce projet, ajouter le dépôt GitHub **WyssFlorian/Fablab-Riviera-EAO** aux ressources.
2. Vérifier que l'accès GitHub de Claude couvre ce dépôt (sinon : https://claude.ai/connect-github).

## Procédure après chaque mise à jour du stock

1. Exporter l'inventaire complet en JSON depuis la page d'inventaire (collection `composants`, avec tous ses champs). Formes acceptées : une liste de fiches, `{ "composants": [...] }`, `{ "composants": { "id": fiche } }` ou `{ "collections": { "composants": ... } }`.
2. Dans le dépôt EAO, sur une nouvelle branche, enregistrer ce fichier sous `inventaire/source-complete.json` (ce nom est ignoré par git).
3. Lancer :
   ```
   npm ci
   npm run inventaire -- inventaire/source-complete.json inventaire/inventaire-fablab.json AAAA-MM-JJ
   npm test
   ```
   (AAAA-MM-JJ = date de la mise à jour du stock.)
4. Committer **uniquement** `inventaire/inventaire-fablab.json`.
5. Ouvrir une pull request intitulée **« Mise à jour inventaire »**, avec dans la description : nombre de fiches, fiches ajoutées ou retirées, date. Florian la fusionne.

## Compléments venus de l'EAO (depuis le 5.12.2026)

Dans l'EAO, les membres complètent les pièces du stock (fiche technique, dimensions, numéro d'article, quantité, emplacement) et déclarent les pièces commandées (statut « commande en cours, emplacement à confirmer », lien de commande, quantité restante). Ces compléments arrivent dans une **file privée sur le relais** (décision de Florian).

1. Code de lecture réservé au projet Inventaire : secret `CODE_INVENTAIRE` du relais, posé par Florian ; il ne permet que de lire et vider la file (ni IA ni moteur). Dans l'environnement de la tâche (jamais dans un fichier) : soit `EAO_CODE_INVENTAIRE=…`, soit un secret réseau de l'environnement cloud pour l'hôte du relais (`eao-relais.champi-2026.workers.dev`), en-tête `x-code-membre` (type Bearer accepté : le relais retire un préfixe « Bearer » et lit aussi `Authorization: Bearer <code>`) : le proxy ajoute l'en-tête et `npm run complements` fonctionne sans variable.
2. Dans le dépôt EAO : `npm run complements -- complements-stock-AAAA-MM-JJ.json` (fichier privé, ignoré par git).
3. Reporter chaque complément dans l'inventaire source, **après validation de Florian** : `inventaire_id` présent = fiche existante à compléter ; absent = nouvelle pièce commandée (`reste_en_stock` = pièces en plus après le projet).
   Deux signalements viennent de la photo du tiroir :
   - Les deux portent `tiroir` (ex. « T3 ») et `emplacement` (ex. « T3 R2-C4 ») : là où la fiche situe la pièce.
   - `introuvable: true` : la pièce n'est pas à l'emplacement indiqué. Vérifier le tiroir avant de corriger la fiche, ne pas la supprimer d'office.
   - `repere: {x, y, precision: "manuel"}` (en % de la photo) : nouveau repère proposé par un membre, à reporter tel quel après validation.
   - `ajout_manuel: true` (statut « ajout manuel, à valider ») : article ajouté à la main par un membre, hors des tiroirs d'électronique (moteur, capteur, outil…). Champs en plus : `famille`, `boitier`, `remarque`. C'est une nouvelle fiche à créer après validation, à l'`emplacement` indiqué.
   - `dimensions_standard: true` : les `dimensions` sont les cotes nominales du `boitier` (DIP-8, TO-92…) remplies automatiquement, pas mesurées. On peut les reporter, en les notant « standard ».
   La confirmation de sortie de stock (pièces prélevées) viendra de l'étape « montage » de l'EAO, pas encore construite.
4. Les `dimensions` (mm) passent dans la copie publique ; le `lien_commande` **jamais** (il reste dans la source privée).
5. Une fois intégrés : `npm run complements -- complements-stock-AAAA-MM-JJ.json --retirer` pour vider la file, puis la PR « Mise à jour inventaire » habituelle.

## Règles à respecter absolument

- **Aucune mention d'achats AliExpress dans les données publiques.** Le script retire tout champ qui en parle et refuse d'écrire si une mention reste ; le test `inventaire-public` bloque aussi la PR.
- Dans la copie publique : nom, valeur, famille, tiroir, case, quantité, statut, référence, fiche technique (https), dimensions (mm), points de montage (`montage`, voir `inventaire/README.md`) et **prix estimatif** en CHF seulement.
- Jamais de prix exact, de date d'achat, de lien d'achat, de notes ni de source.
- **Ne jamais committer le fichier source complet** dans le dépôt EAO (il est public).
- Si le script ou le test signale une fuite, ne pas contourner : corriger la source ou signaler le problème à Florian.
- Ne pas modifier autre chose que `inventaire/inventaire-fablab.json` dans cette PR.

## Points à confirmer

- Format exact de l'export de la page d'inventaire (à confirmer au premier essai ; le script accepte plusieurs formes).
- Fréquence des mises à jour (après chaque session de rangement, ou hebdomadaire) : à confirmer avec Florian.

---
*Fablab-Riviera · contenu sous licence CC BY-SA 4.0*
