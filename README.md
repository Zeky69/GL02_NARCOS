# GL02_NARCOS

Outil en ligne de commande (Node.js) de synchronisation des contacts entre les smartphones (vCard) et BaseProspect pour RegistreTPE. Fonctionne sous Windows, Linux et macOS (Node.js 18 ou plus).

## Installation

```bash
npm install
```

## Utilisation

NARC'OS est un shell interactif : le carnet reste en mémoire pendant toute la session, on enchaîne les commandes, puis on enregistre avec `save`.

```bash
npm start
```

```bash
node src/cli/index.js data/baseprospect_valide.txt
```

La deuxième forme charge directement un fichier BaseProspect au lancement (SF08). Exemple de session :

```
narcos> load data/baseprospect_valide.txt
narcos> edit 3 --set surname John --set name Doe
narcos> edit 3 --add-note Rendez-vous fixé
narcos> save --path data/sortie.txt
narcos> exit
```

| Commande | Rôle | Exigence | Responsable |
|---|---|---|---|
| `load <fichier>` | Charger un fichier BaseProspect | SF08 | Étudiant 1 |
| `save [--path <chemin>]` | Sauvegarder au format BaseProspect, après confirmation | SF07 | Étudiant 1 |
| `import <fichier.vcf>` | Importer une vCard, avec gestion des doublons | SF02, SF04 | Étudiant 2 |
| `export (--all \| --ids <ids>) [-o <fichier>]` | Exporter en vCard | SF03 | Étudiant 2 |
| `list [--all \| --ids <ids> \| --interval <nb1> [nb2]] [--domain <d1,d2>] [--p <champ>,<texte>]` | Afficher les contacts | SF01 | Étudiant 3 |
| `timeline (--id <id> \| --all) [--order asc\|desc]` | Chronologie des interactions | SF06 | Étudiant 3 |
| `overview [--domain <d1,d2>]` | Vue d'ensemble par domaine | SF09 | Étudiant 3 |
| `edit <id> [--set <param> <valeur>]... [--add-note <texte>]...` | Modifier un contact | SF05 | Étudiant 4 |
| `help [commande]`, `<commande> --help` | Aide | | Étudiant 4 |
| `exit`, `quit` | Quitter (confirmation s'il reste des modifications non sauvegardées) | | Étudiant 4 |

Les commandes peuvent aussi être envoyées par un fichier : `node src/cli/index.js < commandes.txt`. Le code de sortie vaut 1 si une commande a échoué.

## Tests

```bash
npm test
```

---

## Étudiant 1 — Modèle et format BaseProspect

Exigences couvertes : `SF07`, `SF08`, `SNF01`, `SNF03`, `SNF04`.

### Fichiers

| Fichier | Rôle |
|---|---|
| `src/core/Contact.js` | Classe `Contact` : champs obligatoires (`nom`, `prenom`, `entreprise`, `fonction`, `email`, `telephone1`), optionnels (`telephone2`, `remarque`, `domaine`), `getMissingFields()`, `isComplete()`, `getNotes()`, `Contact.resolveField(nom)` (alias CLI). |
| `src/core/Carnet.js` | Carnet en mémoire : IDs séquentiels (1, 2, 3…) dans l'ordre d'ajout, jamais réutilisés ; `add`, `addAll`, `get`, `getAll`, `getByIds`, `replace`, `remove`, `groupByDomain`, `getDomains`. |
| `src/core/validation.js` | Règles partagées : email, téléphone, dates `JJ/MM/AA(AA)`, découpage des remarques datées, limite de 250 caractères. |
| `src/core/errors.js` | Erreurs métier : `BaseProspectFormatError` (avec numéro de ligne), `FileAccessError`, `EmptyCarnetError`, `InvalidContactsError`. |
| `src/parsers/BaseProspectParser.js` | `parse(texte)` et `serialize(carnet)` écrits à la main d'après l'ABNF BaseProspect. |
| `src/services/StorageService.js` | `loadFile()` (SF08) et `saveFile()` (SF07) : lecture UTF-8 stricte, écriture atomique après confirmation. |
| `src/cli/commands/baseprospect.js` | Actions CLI `loadAction` et `saveAction` (affichage + confirmations), branchées dans `src/cli/app.js`. |
| `tests/core.test.js`, `tests/baseprospect.test.js`, `tests/fixtures/` | Tests unitaires (modèle, parseur, sérialiseur, chargement, sauvegarde, actions CLI, performance, absence de réseau). |

**Séparation métier / interface (SNF03)** : `src/core`, `src/parsers` et `src/services/StorageService.js` n'utilisent ni `console` ni `readline`. Les confirmations sont passées en paramètre sous forme de fonctions (`confirmForceLoad`, `confirmWrite`), ce qui permettra de réutiliser ces modules dans le portail web. Un test vérifie cette règle.

**Données personnelles (SNF04)** : uniquement des accès disque locaux (`fs`). Un test vérifie qu'aucun fichier de `src/` n'utilise `http`, `https`, `net`, `dgram`, `tls` ou `fetch`.

### Commande `load` (SF08)

```bash
node src/cli/index.js load <fichier>
```

- Lit le fichier en UTF-8 (BOM accepté). Un fichier qui n'est pas en UTF-8 est refusé.
- Les contacts reçoivent le domaine de leur en-tête `### Domaine :` et un ID dans l'ordre du fichier, à la suite des contacts déjà présents.
- Affiche un récapitulatif : nombre de contacts ajoutés, domaines chargés, puis la liste des anomalies (ligne, ID du contact, problème).
- **Anomalies non bloquantes** (le contact est chargé, l'anomalie est signalée) : champ obligatoire vide ou absent, remarque de plus de 250 caractères, remarque non datée, date impossible (ex. `31/02/23`).
- **Erreur bloquante** (rien n'est chargé) : ligne inconnue, champ hors ordre ou en double, contact ne commençant pas par `Nom :`, domaine sans contact, email ou téléphone mal formé, contenu après `END`. Le message donne le numéro de ligne, ce qui était attendu et ce qui a été trouvé :
  ```
  Erreur de format : Ligne 6 : format invalide. Attendu : une adresse email valide (ex. "Email : prenom.nom@domaine.fr"). Trouvé : "Email : paul.durand@btp"
  Chargement annulé : aucun contact n'a été enregistré.
  ```
- **Balise `END` absente** : avertissement (fichier probablement tronqué) puis question `Forcer quand même le chargement ? (o/N)`.
- **Fichier introuvable / illisible** : message d'erreur, code de sortie 2.
- **Carnet déjà rempli** : chaque contact passe par le point d'accroche `beforeAdd(contact, carnet)` pour la gestion des doublons (SF04, Étudiant 2). Retourner `false` pour ne pas l'ajouter, ou un `Contact` à ajouter à la place.

Codes de retour de l'action : `0` succès ou annulation, `2` erreur de fichier, `3` erreur de format.

### Commande `save` (SF07)

```bash
node src/cli/index.js save [--path <fichier ou répertoire>]
```

- Sans `--path` : fichier `baseprospect_AAAAMMJJ_HHMM.txt` dans le répertoire courant. Si `--path` est un répertoire, ce nom par défaut est créé dans ce répertoire.
- Contacts regroupés par domaine (ordre de première apparition), champs dans l'ordre de l'ABNF, `Téléphone2` et `Remarque` omis s'ils sont vides, fin de fichier `END`, fins de ligne CRLF.
- **Aucune écriture sans confirmation (SNF01)** : le nombre de contacts, de domaines et le chemin sont affichés, et le système indique si un fichier existant va être remplacé, avant la question `(o/N)`. `saveFile()` refuse de s'exécuter sans fonction de confirmation.
- **Protection contre la corruption (SNF01)** : le contenu généré est relu par le parseur avant écriture (contrôle d'intégrité) puis écrit dans un fichier temporaire, synchronisé sur le disque (`fsync`) et renommé. En cas d'erreur, l'ancien fichier reste intact.
- Contact incomplet : simple avertissement, le champ est écrit vide (`Fonction :`) et sera signalé comme anomalie au prochain `load`.
- Email ou téléphone mal formé : sauvegarde refusée (le fichier ne serait pas réimportable dans BaseProspect), avec la liste des contacts à corriger via `edit`.
- Erreurs : carnet vide (code 4), droits d'écriture insuffisants, espace disque insuffisant ou répertoire inexistant (code 2), données invalides (code 5).

Exemple de fichier produit :

```
### Domaine : Nettoyage de locaux
Nom : ALBERTI
Prénom : Alexandre
Entreprise : Sodexim
Fonction : Commercial
Email : albertia@cw.fr
Téléphone1 : 0998099877
Remarque : 15/01/23 : Premier contact téléphonique; 12/04/2023 - Rappel prévu
END
```

### Écarts par rapport au cahier des charges

1. **Emails à plusieurs sous-domaines** : l'ABNF refuse `prenom.nom@etu.utt.fr`. Ces adresses sont acceptées.
2. **Accents** : l'ABNF (`VCHAR`) n'autorise que l'ASCII, alors que le fichier est en UTF-8. Les accents sont acceptés.
3. **Contact incomplet ou remarque sans date** : le cahier se contredit. Selon l'ABNF, ce serait une ligne invalide qui annule tout le chargement. Selon SF08, c'est une simple anomalie. On a suivi SF08 : le contact est chargé et le problème est affiché (ex. `ligne 12 (contact ID 2) : contact incomplet : champ "Fonction" absent`).
4. **`Nom:` sans espace** : SF07 écrit `Nom:` alors que l'ABNF écrit `Nom :`. Les deux formes sont acceptées en lecture.
5. **Fins de ligne `LF` et lignes vides** : l'ABNF impose `CRLF` sans ligne vide, ce qui bloque les fichiers Linux/macOS. Elles sont acceptées en lecture, et l'écriture reste en `CRLF`.
6. **Téléphone vide** : l'ABNF accepte un numéro fait uniquement d'espaces. Au moins un chiffre est exigé.

---

## Étudiant 3 — Consultation, chronologie et vue secteur

Exigences couvertes : `SF01`, `SF06`, `SF09`, `SNF02`.

### Fichiers

| Fichier | Rôle |
|---|---|
| `src/services/ViewService.js` | Sélection (`--all`, `--ids`, `--interval`), filtres cumulables (`--domain`, `--p`) et mise en forme du tableau de contacts (SF01). |
| `src/services/TimelineService.js` | Extraction et tri chronologique (`asc` / `desc`) des remarques datées `JJ/MM/AA` ou `JJ/MM/AAAA` (SF06). |
| `src/services/OverviewService.js` | Regroupement par domaine, comptage, pourcentage arrondi, dernière date de contact, tri décroissant et barres ASCII de 22 caractères max (SF09). |
| `src/cli/commands/views.js` | Actions CLI `listAction`, `timelineAction` et `overviewAction` branchées dans `src/cli/app.js`. |
| `tests/views.test.js` | Tests unitaires sur les filtres, le tri, les statistiques, l'intégration CLI et les performances (2500 contacts < 1s). |

### Commande `list` (SF01)

```
list [--all | --ids <id1,id2,...> | --interval <nb1> [nb2]] [--domain <d1,d2>] [--p <champ>,<texte>]
```

- **Sélecteurs exclusifs** (un seul à la fois ; sans sélecteur, `--all` est utilisé par défaut) :
  - `--all` : tous les contacts du carnet.
  - `--ids 1,3,5` : uniquement les contacts dont l'ID est indiqué.
  - `--interval 5` : contacts d'ID `1` à `5` ; `--interval 2 6` : contacts d'ID `2` à `6`.
- **Filtres cumulables** :
  - `--domain D1,D2` : garde uniquement les contacts des domaines donnés (insensible aux majuscules et aux accents).
  - `--p <champ>,<texte>` (ou `-p`, `--pattern`) : recherche partielle sur un champ (ex. `--p name,Martin`, `--p entreprise,infoTel`, `--p phone,0607`).
- Affiche les contacts sous forme de tableau aligné suivi du compteur `Total: X contact(s) affiché(s)`.

Exemples :

```
narcos> list --all
narcos> list --interval 1 5 --domain Informatique
narcos> list --domain Électricité,Informatique --p entreprise,Saveurs
```

### Commande `timeline` (SF06)

```
timeline (--id <id> | --all) [--order asc|desc]
```

- Extrait les interactions datées (`JJ/MM/AA` ou `JJ/MM/AAAA`) présentes dans le champ `Remarque`.
- `--id <id>` : chronologie d'un contact précis.
- `--all` : chronologie globale de tout le carnet.
- `--order asc|desc` : ordre croissant (du plus ancien au plus récent) ou décroissant (par défaut, du plus récent au plus ancien).
- Les remarques sans date ou avec une date impossible sont ignorées sans planter l'affichage.

Exemples :

```
narcos> timeline --id 1
narcos> timeline --all --order asc
```

### Commande `overview` (SF09)

```
overview [--domain <d1,d2>]
```

- Regroupe les contacts par domaine (les contacts sans domaine apparaissent dans `Non classé`).
- Pour chaque domaine : nombre de contacts, pourcentage arrondi, date du dernier contact trouvé dans les remarques et barre ASCII (`#`, 22 caractères maximum).
- Les domaines sont triés par nombre de contacts décroissant, avec une ligne `Total` récapitulative en bas.
- `--domain D1,D2` permet de limiter les statistiques à certains domaines.

Exemples :

```
narcos> overview
narcos> overview --domain Informatique,Électricité
```

---

## Étudiant 4 — CLI, édition, jeu de données et tests d'intégration

Exigences couvertes : `SF05`, `SNF02`, `SNF03`, `SNF05`.

### Fichiers

| Fichier | Rôle |
|---|---|
| `src/cli/index.js` | Point d'entrée : aide, version, chargement d'un fichier au lancement, boucle du shell. |
| `src/cli/app.js` | Définition des commandes avec Caporal.js et exécution d'une ligne sur le carnet de la session. |
| `src/cli/args.js` | Découpage de la ligne (guillemets) et lecture des options que Caporal ne gère pas (voir plus bas). |
| `src/cli/prompt.js` | Lecture des lignes partagée par le shell et les confirmations (aucune ligne perdue avec une entrée redirigée). |
| `src/cli/commands/edit.js`, `src/cli/format.js` | Action `edit` et affichage détaillé d'un contact. |
| `src/services/EditService.js` | Logique de `edit` (SF05), sans console. |
| `scripts/generate-data.js` | Génère le dossier `data/` (`npm run generate-data`). |
| `tests/edit.test.js`, `tests/cli.test.js`, `tests/integration.test.js` | Tests unitaires, d'intégration et de performance. |

### Commande `edit` (SF05)

```
edit <id> [--set <param> <valeur>]... [--add-note <texte>]...
```

- `--set` est répétable : `edit 3 --set surname John --set name Doe`. Une valeur avec espaces s'écrit sans guillemets : `--set fonction Directeur commercial`.
- Paramètres acceptés : `name`/`nom`, `surname`/`prenom`, `entreprise`/`company`, `fonction`/`title`, `email`/`mail`, `phone`/`telephone1`, `phone2`/`telephone2`, `remarque`, `domaine`/`domain`.
- `--add-note <texte>` ajoute `JJ/MM/AA : <texte>` (date du jour) à la remarque, séparé par `; `.
- Sortie : message de succès puis la fiche complète du contact avec l'historique des remarques.
- Erreurs : paramètre inconnu ou syntaxe incorrecte (changement ignoré, renvoi vers `--help`), champ obligatoire vidé (refusé, rappel des champs requis), remarque de plus de 250 caractères (ajout annulé), ID inexistant.

### Jeu de données (`data/`)

| Fichier | Contenu |
|---|---|
| `baseprospect_valide.txt` | 12 contacts valides sur 7 domaines. |
| `baseprospect_2500.txt` | 2500 contacts sur 12 domaines (tests de performance). |
| `baseprospect_anomalies.txt` | Champ vide, champ absent, remarque non datée, date impossible, remarque de plus de 250 caractères. |
| `baseprospect_corrompu.txt` | Email mal formé ligne 6 : chargement annulé. |
| `baseprospect_sans_end.txt` | Balise `END` absente. |
| `contacts_valides.vcf` | 6 contacts vCard 4.0 complets. |
| `contacts_doublons.vcf` | Doublons de `baseprospect_valide.txt` par téléphone, email et Nom + Prénom, plus un contact nouveau. |
| `contacts_incomplets.vcf` | Contacts sans fonction, sans email ni téléphone. |
| `contacts_invalide.vcf` | `END:VCARD` manquant. |

### Tests d'intégration et performances

- Aller-retour `load → edit → save → load` par les services et par le vrai programme (processus lancé avec des commandes sur l'entrée standard).
- Une deuxième sauvegarde du carnet rechargé donne exactement le même fichier.
- SNF02 : 2500 contacts chargés, modifiés, sauvegardés et rechargés en moins d'une seconde (environ 0,1 s pour la CLI complète).

### Intégration des autres parties

Les commandes `list`, `timeline`, `overview`, `import` et `export` sont déjà déclarées (options, aide). Tant que leur action n'existe pas, la CLI affiche « commande pas encore disponible ». Pour les brancher, il suffit d'exporter ces fonctions, sur le modèle de `src/cli/commands/baseprospect.js` :

| Fichier à créer | Fonction | Paramètres reçus |
|---|---|---|
| `src/cli/commands/views.js` (Étudiant 3) | `listAction(carnet, options, io)` | `options = { all, ids?, interval?: [nb1, nb2], domains?, p?: { field, text } }` |
| | `timelineAction(carnet, options, io)` | `options = { id?, all, order: 'asc' \| 'desc' }` |
| | `overviewAction(carnet, options, io)` | `options = { domains? }` |
| `src/cli/commands/vcard.js` (Étudiant 2) | `importAction(fichier, carnet, options, io)` | `options = {}` |
| | `exportAction(carnet, options, io)` | `options = { all, ids?, output? }` |

- `io` fournit `log(texte)`, `error(texte)`, `ask(question)` (réponse libre) et `confirm(question)` (oui/non). Il faut l'utiliser à la place de `console` et `readline` pour que les questions marchent dans le shell.
- Chaque action retourne un code de sortie (0 = succès).
- La syntaxe des options est déjà vérifiée par la CLI (nombres, listes d'IDs, `--order asc|desc`). Les règles métier restent à faire dans les services, comme l'exclusivité de `--all`, `--ids` et `--interval` (SF01).

### Remarques sur Caporal.js

Caporal.js gère les commandes, l'aide et les commandes inconnues. Il ne sait pas déclarer `--p` (option longue d'une seule lettre), une option à deux valeurs (`--set <param> <valeur>`, `--interval <nb1> [nb2]`) ni une option répétée. Ces options sont donc lues par `src/cli/args.js`, avec la syntaxe exacte du cahier des charges. Dans l'aide, `--p` apparaît sous la forme `-p, --pattern`, et les trois notations sont acceptées.

### Écarts par rapport au cahier des charges

1. **Pas d'écriture automatique après `edit`** : SF05 dit que le contact est sauvegardé après modification, mais SNF01 interdit toute écriture sans confirmation. La modification reste en mémoire, et il faut lancer `save`. `exit` prévient s'il reste des modifications non sauvegardées.
2. **Email et téléphone vérifiés dans `edit`** : SF05 ne le demande pas. Une valeur mal formée est refusée, sinon `save` ne pourrait plus produire un fichier BaseProspect valide.
