# Répartition des tâches — Projet GL02 (Équipe NARC'OS)

Pour réussir la phase 2 (/10 points) et obtenir une bonne note individuelle (qui dépend directement de l'historique Git), il ne faut surtout pas qu'un seul étudiant fasse tout le code pendant qu'un autre fait le README.

La stratégie retenue est de découper le projet en **4 modules techniques indépendants**, où **chaque étudiant est responsable de son code, de ses tests unitaires, de sa branche Git et de sa section du README**.

---

## Règles communes à l'équipe (Critères 1, 3 et 5)

Avant de coder, l'équipe s'accorde sur ces 3 points imposés par le cahier des charges et le cours GL02 :

* **Architecture modulaire (`SNF03`) :** Séparer strictement le dossier `src/core/` (logique métier pure : `Contact`, `Carnet`, parseurs, services) du dossier `src/cli/` (interface **Caporal.js** et prompts `readline`). Aucune logique métier ne doit contenir de `console.log` afin de rester réutilisable dans le futur portail web.
* **Workflow Git (Critère 1) :** Créer une branche par fonctionnalité (`feat/core-baseprospect`, `feat/vcard-duplicates`, `feat/views-analytics`, `feat/cli-edit-qa`). Interdiction de coder directement sur `main` : passer par des *Pull Requests* / *Merge Requests* relues par un autre membre.
* **Tests & README (Critères 3 et 4) :** Chaque étudiant écrit les tests unitaires de son module (ex. avec Jest, Mocha ou `node:test`) et documente ses commandes dans le `README.md`.

---

## Répartition équilibrée pour 4 étudiants

### Étudiant 1 — Noyau Métier & Persistance BaseProspect

**Branche Git :** `feat/core-baseprospect` | **Exigences :** `SF07`, `SF08`, `SNF01`, `SNF03`, `SNF04`

* **Modèle métier (`src/core/Contact.js`, `src/core/Carnet.js`) :**
  * Implémenter la classe `Contact` (champs obligatoires : Nom, Prénom, Entreprise, Fonction, Mail, Téléphone1 ; optionnels : Téléphone2, Remarques, Domaine) et `Carnet` (stockage local en mémoire, attribution séquentielle des IDs).
* **Parseur manuel BaseProspect (`src/parsers/BaseProspectParser.js` — `SF08`) :**
  * Coder le tokenizer et le parseur à la main (sur le modèle de `VpfParser.js` vu en TD) en respectant la grammaire ABNF BaseProspect (`### Domaine :`, champs clés, `END`).
  * Gérer l'encodage UTF-8, la vérification des champs obligatoires, des dates et de la limite de 250 caractères des remarques.
  * Gérer les erreurs : arrêt net avec numéro de ligne en cas de mauvais format, et avertissement + confirmation interactive si la balise `END` manque.
* **Sérialiseur & Sauvegarde (`SF07`, `SNF01`) :**
  * Regrouper les contacts par domaine, formater strictement selon l'ABNF BaseProspect et écrire sur disque (`--path`) uniquement après confirmation de l'utilisateur. Gérer le carnet vide et les erreurs de droits d'écriture.
* **Tests & Doc :** Tests unitaires sur `Contact`, `Carnet` et le parseur/sérialiseur BaseProspect + documentation des commandes `load` et `save` dans le README.

---

### Étudiant 2 — Interopérabilité vCard & Gestion des Doublons

**Branche Git :** `feat/vcard-duplicates` | **Exigences :** `SF02`, `SF03`, `SF04`, `SNF01`

* **Parseur manuel vCard 4.0 (`src/parsers/VCardParser.js` — `SF02`) :**
  * Implémenter le parseur conforme à la grammaire ABNF vCard (`BEGIN:VCARD`, `VERSION:4.0`, `FN`, `N`, `ORG`, `TITLE`, `EMAIL`, `TEL`, `CATEGORIES`, `NOTE`, `END:VCARD`) et aux RFC 6350 / 6868.
  * Vérifier les champs obligatoires à l'import : si un champ manque, lancer une invite interactive (`readline`) pour compléter ou ignorer la fiche, puis afficher un récapitulatif avant confirmation globale.
* **Export vCard (`SF03`) :**
  * Gérer la sélection (`--all` ou `--ids <id1,id2,...>`) et le fichier de sortie (`-o`, ou par défaut `export_YYYYMMDD_HHMM.vcf`).
  * Contrôler l'extension `.vcf` et gérer les contacts incomplets de façon interactive (exclure, forcer l'export ou saisir la donnée manquante).
* **Moteur de doublons (`src/services/DuplicateManager.js` — `SF04`) :**
  * Détecter les conflits à l'import par égalité exacte sur le téléphone, l'email ou la paire Nom + Prénom.
  * Implémenter les 3 stratégies interactives : `skip` (ignorer), `overwrite` (écraser) et `merge` (choix champ par champ `1` ou `2` via `readline`).
* **Tests & Doc :** Tests unitaires sur le parseur/générateur vCard et sur la détection/fusion de doublons + documentation des commandes `import` et `export` dans le README.

---

### Étudiant 3 — Consultation, Chronologie & Visualisation Secteur

**Branche Git :** `feat/views-analytics` | **Exigences :** `SF01`, `SF06`, `SF09`, `SNF02`

* **Visualisation & Filtres (`src/services/ViewService.js` — `SF01`) :**
  * Implémenter les sélecteurs d'intervalle exclusifs (`--all` par défaut, `--ids`, `--interval <nb1> [nb2]`) avec erreur explicite si plusieurs sont cumulés.
  * Implémenter les filtres cumulables (`--domain` et recherche `--p <champ>,<texte>`) avec `.filter()`.
  * Formater l'affichage en tableau propre dans le terminal avec compteur (`Total: X contact(s) affiché(s)`).
* **Suivi de chronologie (`src/services/TimelineService.js` — `SF06`) :**
  * Extraire et parser les dates (`JJ/MM/AA` ou `JJ/MM/AAAA`) dans les remarques pour un contact (`--id`) ou tout le carnet (`--all`).
  * Trier par date (`--order asc|desc`, `desc` par défaut) et afficher la frise chronologique formatée. Gérer les IDs inexistants et l'absence de remarques.
* **Vue d'ensemble par secteur (`src/services/OverviewService.js` — `SF09`) :**
  * Regrouper par domaine (filtrable via `--domain`), compter les contacts, calculer le pourcentage arrondi à l'unité et trouver la date de dernier contact (ou `-` si aucune).
  * Trier par ordre décroissant et générer le graphique en barres ASCII proportionnelles (max 22 caractères, min 1 si non vide) avec ligne de total.
* **Tests & Doc :** Tests unitaires sur les filtres, le tri chronologique et les calculs de pourcentages/barres + documentation des commandes `list`, `timeline` et `overview` dans le README.

---

### Étudiant 4 — Interface CLI, Édition de Contacts, Données & Tests d'Intégration

**Branche Git :** `feat/cli-edit-qa` | **Exigences :** `SF05`, `SNF02`, `SNF03`, `SNF05` + Critères 3, 4 et 5

* **Point d'entrée CLI (`src/cli/index.js` — `SNF05`) :**
  * Mettre en place l'application CLI avec **Caporal.js** (compatible Windows, Linux, macOS), initialiser `package.json`, définir toutes les commandes, options et le système d'aide complet (`--help`).
  * Brancher les services des Étudiants 1, 2 et 3 et uniformiser la gestion des erreurs et codes de retour.
* **Gestion / Édition des contacts (`src/services/EditService.js` — `SF05`) :**
  * Implémenter la commande de modification par `<id>` avec options cumulables `--set <param> <valeur>` (refus si tentative de vider un champ obligatoire).
  * Implémenter `--add-note <texte>` (génération automatique de la date du jour, concaténation à `Remarque`, rejet si dépassement des 250 caractères).
* **Jeu de données de référence & Tests d'intégration (Critère 4 & `SNF02`) :**
  * Constituer le dossier `data/` (fichiers `.txt` BaseProspect valides/corrompus, fichiers `.vcf` avec doublons et champs manquants, et un fichier volumineux de 2000+ contacts pour valider le temps d'exécution < 1s).
  * Écrire le **test aller-retour** demandé en conclusion (`chargement BaseProspect -> édition -> sauvegarde -> rechargement`) et vérifier la cohérence finale du `README.md` (procédure d'installation, exemples de commandes).

---

## Ordre de synchronisation (Développement incrémental)

1. **Étape 1 (Prioritaire) :** L'Étudiant 1 livre `Contact.js` et `Carnet.js` sur `main` (via PR/MR) dès le début, et l'Étudiant 4 pousse le squelette `package.json` + Caporal.js. Cela débloque toute l'équipe.
2. **Étape 2 (Parallèle) :** Chacun code ses services et ses tests unitaires sur sa branche sans se marcher sur les pieds.
3. **Étape 3 (Intégration & Recette) :** Fusion des branches sur `main`, exécution du test aller-retour, test de performance sur 2000 contacts et vérification de l'archive finale.
