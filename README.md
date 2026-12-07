# Synchronisation des contacts smartphone / BaseProspect

Ce logiciel est un outil en ligne de commande (Node.js) qui synchronise les contacts des smartphones (fichiers vCard) avec BaseProspect, le logiciel interne de RegistreTPE. Il charge et sauvegarde les fichiers d'export BaseProspect, importe et exporte des vCard, gère les doublons, permet de modifier les contacts, d'en suivre la chronologie et d'obtenir une vue d'ensemble par domaine.


## Sommaire

1. [Installation et dépendances](#installation-et-dépendances)
2. [Utilisation](#utilisation)
3. [Aide intégrée](#aide-intégrée)
4. [Commandes](#commandes)
5. [Tests](#tests)
6. [Jeux de données fournis](#jeux-de-données-fournis)
7. [Organisation du code](#organisation-du-code)
8. [Détail des commandes](#détail-des-commandes)
9. [Écarts au cahier des charges](#écarts-au-cahier-des-charges)

## Installation et dépendances

**Prérequis** : Node.js 18 ou plus (testé avec Node.js 24) et npm. Le logiciel fonctionne sous Windows, Linux et macOS.

```bash
git clone <url-du-dépôt>
cd <dossier-du-projet>
npm install
```

**Dépendances** :

| Paquet | Usage |
|---|---|
| `@caporal/core` (^2.0.7) | Définition des commandes et aide générée (`--help`). Seule dépendance. |

Tout le reste utilise les modules fournis avec Node.js (`fs`, `path`, `readline`, `node:test`). Les parseurs BaseProspect et vCard sont écrits à la main d'après les grammaires ABNF du cahier des charges. Le logiciel n'utilise aucun accès réseau : les données restent sur la machine (SNF04).

Vérifier l'installation :

```bash
node src/cli/index.js --version
npm test
```

## Utilisation

Le logiciel est un shell interactif (invite `>`) : le carnet reste en mémoire pendant toute la session. On enchaîne les commandes, puis on enregistre avec `save`. Rien n'est écrit sur le disque sans confirmation.

```bash
npm start
```

```bash
node src/cli/index.js data/baseprospect_valide.txt
```

La deuxième forme charge directement un fichier BaseProspect au lancement (SF08) puis ouvre le shell. Si le fichier est introuvable, illisible ou mal formé, l'outil s'arrête avec un code d'erreur. Exemple de session :

```
> load data/baseprospect_valide.txt
> list --domain Informatique
> edit 3 --set surname John --set name Doe
> edit 3 --add-note Rendez-vous fixé
> timeline --id 3
> save --path data/sortie.txt
> exit
```

Une commande peut aussi être donnée directement après `node src/cli/index.js` (elle s'exécute, puis le shell s'ouvre), et les commandes peuvent venir d'un fichier : `node src/cli/index.js < commandes.txt`.

- Les valeurs avec espaces s'écrivent sans guillemets pour `--set`, `--add-note` et `--p` (`--set fonction Directeur commercial`). Des guillemets simples ou doubles servent pour les chemins qui contiennent des espaces.
- Les questions posées par le logiciel (confirmations, doublons, champs manquants) s'adressent à l'utilisateur ; avec une entrée redirigée, elles lisent les lignes suivantes du fichier.
- Code de sortie du programme : `0` si toutes les commandes ont réussi, `1` si l'une a échoué. Au lancement avec un fichier, le code de l'erreur est renvoyé (`2` fichier introuvable ou illisible, `3` format invalide).
- `exit` (ou `quit`) demande confirmation s'il reste des modifications non sauvegardées.

## Aide intégrée

| Commande | Effet |
|---|---|
| `help` ou `--help` | Liste des commandes |
| `help <commande>` ou `<commande> --help` | Syntaxe et options d'une commande |
| `--version` | Numéro de version |

Quand une commande est mal utilisée (option inconnue, valeur manquante, deux sélecteurs exclusifs…), le message d'erreur nomme le problème, rappelle la syntaxe et renvoie vers `--help`.

## Commandes

| Commande | Rôle | Exigence | Détail |
|---|---|---|---|
| `load <fichier>` | Charger un fichier BaseProspect | SF08 | [voir](#commande-load-sf08) |
| `save [--path <chemin>]` | Sauvegarder au format BaseProspect, après confirmation | SF07 | [voir](#commande-save-sf07) |
| `import <fichier.vcf>` | Importer une vCard, avec gestion des doublons | SF02, SF04 | [voir](#commande-import-sf02-sf04) |
| `export (--all \| --ids <ids>) [--domain <d1,d2>] [-o <fichier>]` | Exporter en vCard | SF03 | [voir](#commande-export-sf03) |
| `list [--all \| --ids <ids> \| --interval <nb1> [nb2]] [--domain <d1,d2>] [--p <champ>,<texte>]` | Afficher les contacts | SF01 | [voir](#commande-list-sf01) |
| `timeline (--id <id> \| --all) [--order asc\|desc]` | Chronologie des interactions | SF06 | [voir](#commande-timeline-sf06) |
| `overview [--domain <d1,d2>]` | Vue d'ensemble par domaine | SF09 | [voir](#commande-overview-sf09) |
| `edit <id> [--set <param> <valeur>]... [--add-note <texte>]...` | Modifier un contact | SF05 | [voir](#commande-edit-sf05) |
| `help`, `exit` / `quit` | Aide, sortie | | |

## Tests

```bash
npm test
```

Les tests utilisent le lanceur intégré de Node.js (`node --test`), sans dépendance supplémentaire. Ils couvrent les parseurs, le carnet, le chargement et la sauvegarde, les doublons, `import`, `export`, `edit`, `list`, `timeline`, `overview` et la ligne de commande. Ils comprennent :

- un test d'aller-retour `load → edit → save → load`, par les services et par le vrai programme ;
- des tests de performance : 2500 contacts se chargent, se modifient, se sauvegardent et se rechargent en moins d'une seconde (SNF02).

## Jeux de données fournis

Le dossier `data/` contient des fichiers prêts à l'emploi pour essayer le logiciel. Ils sont générés de façon reproductible par `npm run generate-data` (script `scripts/generate-data.js`).

| Fichier | Contenu | À essayer avec |
|---|---|---|
| `baseprospect_valide.txt` | 12 contacts valides sur 7 domaines. | `load`, `list`, `timeline`, `overview` |
| `baseprospect_2500.txt` | 2500 contacts sur 12 domaines (performance). | `load`, `save`, `overview` |
| `baseprospect_anomalies.txt` | Champ vide, champ absent, remarque non datée, date impossible, remarque de plus de 250 caractères : le chargement réussit et affiche 5 anomalies. | `load` |
| `baseprospect_corrompu.txt` | Email mal formé ligne 6 : chargement annulé. | `load` |
| `baseprospect_sans_end.txt` | Balise `END` absente : question « forcer le chargement ? ». | `load` |
| `contacts_valides.vcf` | 6 contacts vCard 4.0 complets. | `import` |
| `contacts_doublons.vcf` | 4 contacts dont 3 en doublon de `baseprospect_valide.txt` (par téléphone, email et nom + prénom) et 1 nouveau. | `load` puis `import` (`skip`, `overwrite`, `merge`) |
| `contacts_incomplets.vcf` | 3 contacts sans fonction, sans email ni téléphone : invite pour compléter ou ignorer. | `import` |
| `contacts_invalide.vcf` | `END:VCARD` manquant : import refusé. | `import` |

Exemple pour tester les doublons :

```
> load data/baseprospect_valide.txt
> import data/contacts_doublons.vcf
```

## Organisation du code

```
src/
  core/        Contact, Carnet (contacts en mémoire, IDs séquentiels), validation, erreurs
  parsers/     BaseProspectParser.js, VCardParser.js (écrits à la main d'après les ABNF)
  services/    StorageService (load / save), DuplicateManager, EditService,
               ViewService (list), TimelineService, OverviewService
  cli/         index.js (point d'entrée et shell), app.js (commandes, Caporal.js),
               args.js (lecture des options), prompt.js (questions), commands/ (une action par commande)
data/          Jeux de données
scripts/       Générateur des jeux de données
tests/         Tests automatiques
```

La logique métier (`core`, `parsers`, `services`) n'affiche rien et ne pose aucune question : l'interface lui passe des fonctions de confirmation. Elle pourra donc être réutilisée telle quelle dans le futur portail web (SNF03).

## Détail des commandes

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
- **Carnet déjà rempli** : chaque contact ajouté passe par la gestion des doublons (SF04) : en cas de conflit, la CLI demande `skip`, `overwrite` ou `merge`, comme pour `import`.

### Commande `save` (SF07)

```bash
node src/cli/index.js save [--path <fichier ou répertoire>]
```

- Sans `--path` : fichier `baseprospect_AAAAMMJJ_HHMM.txt` dans le répertoire courant. Si `--path` est un répertoire, ce nom par défaut est créé dans ce répertoire.
- Contacts regroupés par domaine (ordre de première apparition), champs dans l'ordre de l'ABNF, `Téléphone2` et `Remarque` omis s'ils sont vides, fin de fichier `END`, fins de ligne CRLF.
- **Aucune écriture sans confirmation (SNF01)** : le nombre de contacts, de domaines et le chemin sont affichés, et le système indique si un fichier existant va être remplacé, avant la question `(o/N)`.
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

### Format vCard lu et écrit (`import`, `export`)

| Propriété vCard | Champ du contact |
|---|---|
| `N` (ou `FN` si `N` est absent) | Nom, Prénom |
| `ORG` | Entreprise (premier élément) |
| `TITLE` | Fonction |
| `EMAIL` | Email (le premier) |
| `TEL` | Téléphone1, puis Téléphone2 (les deux premiers) |
| `CATEGORIES` | Domaine (la première catégorie). Sans catégorie, le contact est rangé dans « Non classé ». |
| `NOTE` | Remarque (plusieurs `NOTE` sont réunies par `; `) |

Seule la version `VERSION:4.0` est acceptée. Les propriétés qui ne figurent pas dans ce tableau (photo, adresse…) sont ignorées. À l'export, chaque contact produit `FN`, `N`, `ORG`, `TITLE`, `EMAIL`, un ou deux `TEL`, `CATEGORIES` et `NOTE`, avec des fins de ligne `CRLF`.

### Commande `import` (SF02, SF04)

```
import <fichier.vcf>
```

1. Le fichier est lu en UTF-8 et analysé. Fichier introuvable, non UTF-8 ou structure invalide (ex. `END:VCARD` manquant) : message d'erreur avec le numéro de ligne, rien n'est importé, code de retour `1`.
2. Pour chaque fiche, les champs obligatoires (Nom, Prénom, Entreprise, Fonction, Email, Téléphone1) sont contrôlés. Si un champ manque, ou si un email ou un téléphone est mal formé, un avertissement apparaît et la question `Voulez-vous corriger cette fiche ? (o/n)` est posée. Avec `o`, chaque valeur est demandée (une valeur invalide est redemandée) ; une saisie vide, ou la réponse `n`, ignore la fiche.
3. Chaque fiche est comparée aux contacts du carnet **et aux fiches précédentes du même fichier**. Il y a conflit si le téléphone (Téléphone1 ou 2), l'email, ou la combinaison Nom + Prénom est identique. Le logiciel demande alors `skip`, `overwrite` ou `merge` :
   - `skip` : l'ancien contact est conservé, la fiche entrante est ignorée.
   - `overwrite` : la fiche entrante remplace le contact existant (qui garde son ID).
   - `merge` : pour chaque champ qui diffère, l'utilisateur répond `1` (valeur existante) ou `2` (valeur entrante).
   - Toute autre réponse est refusée avec un message qui renvoie vers `--help`.
4. Un récapitulatif indique le nombre de fiches prêtes à l'import, puis une confirmation globale est demandée avant d'enregistrer. Après un conflit résolu, le contact est affiché avec tous ses paramètres.

Exemple :

```
> import data/contacts_doublons.vcf

Conflit détecté (téléphone, nom et prénom) avec le contact #1 (LEFÈVRE Julie) :
Méthode (skip / overwrite / merge) : skip
Doublon ignoré : LEFÈVRE Julie (contact #1 conservé).
...
Récapitulatif : 3 fiche(s) prête(s) à l'import, 1 ignorée(s).
Confirmer l'importation dans le carnet ? (o/N) o
```

### Commande `export` (SF03)

```
export (--all | --ids <id1,id2,...>) [--domain <d1,d2>] [-o <fichier.vcf>]
```

- La sélection est obligatoire : `--all` (tout le carnet) ou `--ids` (liste d'identifiants), pas les deux. Sans sélection, ou avec un carnet vide, l'export est refusé avec un message d'erreur et le rappel de la syntaxe.
- `--domain` (facultatif) ne garde que les contacts des domaines indiqués, avec ou sans `--ids`.
- Les identifiants qui n'existent pas sont signalés par un avertissement.
- `-o` donne le nom ou le chemin du fichier. Sans `-o`, le fichier s'appelle `export_AAAAMMJJ_HHMM.vcf` dans le répertoire courant. Si l'extension n'est pas `.vcf`, elle est ajoutée avec un avertissement.
- Un contact auquel il manque un champ obligatoire est signalé (nom et champ manquant). Il faut choisir `exclure` (le contact n'est pas exporté), `forcer` (exporté tel quel) ou `saisir` (la valeur est demandée dans le terminal, et redemandée si elle est invalide).
- Aucune écriture sans confirmation : le nombre de contacts et le chemin sont affichés avant la question `(o/N)` (SNF01). Le fichier est écrit de façon atomique (fichier temporaire, puis renommage).

### Commande `list` (SF01)

```
list [--all | --ids <id1,id2,...> | --interval <nb1> [nb2]] [--domain <d1,d2>] [--p <champ>,<texte>]
```

- **Sélecteurs exclusifs** (un seul à la fois ; sans sélecteur, `--all` est utilisé par défaut) :
  - `--all` : tous les contacts du carnet.
  - `--ids 1,3,5` : uniquement les contacts dont l'ID est indiqué (les IDs inconnus sont signalés).
  - `--interval 5` : contacts d'ID `1` à `5` ; `--interval 2 6` : contacts d'ID `2` à `6`.
  - Deux sélecteurs ensemble : message d'erreur qui nomme le conflit, rappelle la syntaxe et renvoie vers `--help`.
- **Filtres cumulables entre eux et avec le sélecteur** :
  - `--domain D1,D2` : garde uniquement les contacts des domaines donnés (insensible aux majuscules et aux accents).
  - `--p <champ>,<texte>` (ou `-p`, `--pattern`) : recherche partielle sur un champ (ex. `--p name,Martin`, `--p entreprise,infoTel`, `--p phone,0607`). Les noms de champs acceptés sont ceux de `edit` (voir plus bas).
- Affichage : tableau `ID | Nom et Prénom | Entreprise | Fonction | Email | Téléphone`, puis `Total : X contact(s) affiché(s) [Page 1/1]`.

```
ID | Nom et Prénom  | Entreprise        | Fonction             | Email                     | Téléphone
---+----------------+-------------------+----------------------+---------------------------+---------------
 1 | LEFÈVRE Julie  | Saveurs Locales 1 | Directeur commercial | julie.lefevre1@saveurs.fr | 07 00 00 68 61
 2 | THOMAS Antoine | BTP Services 11   | Chef de projet       | antoine.thomas11@btp.fr   | 06 10 00 49 61

Total : 2 contact(s) affiché(s) [Page 1/1]
```

Exemples :

```
> list --all
> list --interval 1 5 --domain Informatique
> list --domain Électricité,Informatique --p entreprise,Saveurs
```

### Commande `timeline` (SF06)

```
timeline (--id <id> | --all) [--order asc|desc]
```

- Extrait les interactions datées (`JJ/MM/AA` ou `JJ/MM/AAAA`) du champ `Remarque`.
- `--id <id>` : chronologie d'un contact. `--all` : chronologie de tout le carnet, avec le contact et son entreprise sur chaque ligne.
- `--order asc` : du plus ancien au plus récent. `--order desc` (défaut) : du plus récent au plus ancien.
- Les remarques sans date ou avec une date impossible sont ignorées et comptées dans une note.
- Contact inexistant : erreur avec rappel de la syntaxe (code `6`). Contact sans remarque datée : message indiquant qu'aucun historique n'est disponible.

```
> timeline --id 1
CHRONOLOGIE DES INTERACTIONS - Julie LEFÈVRE (Saveurs Locales 1)

[14/03/25] Rendez-vous fixé

   |

[05/07/24] Pas intéressé pour le moment

Total : 2 interaction(s) répertoriée(s) (Ordre : antéchronologique)
```

### Commande `overview` (SF09)

```
overview [--domain <d1,d2>]
```

- Regroupe les contacts par domaine (les contacts sans domaine apparaissent dans `Non classé`).
- Pour chaque domaine : nombre de contacts, pourcentage arrondi, date du dernier contact trouvé dans les remarques (`-` s'il n'y en a pas) et barre ASCII (`#`, 22 caractères au plus, 1 au minimum).
- Les domaines sont triés par nombre de contacts décroissant, avec une ligne `Total` en bas.
- `--domain D1,D2` limite la vue à certains domaines. Un domaine inconnu donne un avertissement, les autres restent affichés.
- Carnet vide : message d'erreur (code `1`) qui suggère `load` ou `import`.

```
> overview
Domaine      | Contacts |    % | Dernier contact | Répartition
-------------+----------+------+-----------------+-----------------------
Informatique |        3 |  25% | 06/04/2023      | ######################
Électricité  |        2 |  17% | 14/03/2025      | ###############
...
```

### Commande `edit` (SF05)

```
edit <id> [--set <param> <valeur>]... [--add-note <texte>]...
```

- `--set` est répétable : `edit 3 --set surname John --set name Doe`. Une valeur avec espaces s'écrit sans guillemets : `--set fonction Directeur commercial`.
- Paramètres acceptés : `name`/`nom`, `surname`/`prenom`, `entreprise`/`company`, `fonction`/`title`, `email`/`mail`, `phone`/`telephone1`, `phone2`/`telephone2`, `remarque`, `domaine`/`domain`.
- `--add-note <texte>` ajoute `JJ/MM/AA : <texte>` (date du jour) à la remarque, séparé par `; `.
- Sortie : message de succès puis la fiche complète du contact avec l'historique des remarques.
- Erreurs : paramètre inconnu ou syntaxe incorrecte (changement ignoré, renvoi vers `--help`), champ obligatoire vidé (refusé, rappel des champs requis), remarque de plus de 250 caractères (ajout annulé), ID inexistant.

## Écarts au cahier des charges

Cette section liste uniquement les points où le comportement du logiciel diffère de ce que dit le cahier des charges. Les contradictions du cahier lui-même sont indiquées comme telles.

### Écarts voulus

1. **Pas d'écriture automatique après `edit`** (SF05). Le cahier dit que le contact est sauvegardé après la modification, mais SNF01 interdit toute écriture sans confirmation. La modification reste en mémoire et il faut lancer `save`. `exit` prévient s'il reste des modifications non sauvegardées.
2. **`edit` et `save` refusent les emails et téléphones mal formés** (SF05, SF07). Le cahier ne le demande pas, mais un tel contact rendrait le fichier BaseProspect non réimportable. Exemple : `edit 3 --set email pas-un-email` est refusé, et `save` liste les contacts à corriger.
3. **Emails à plusieurs sous-domaines et accents acceptés** (ABNF BaseProspect). L'ABNF refuse `prenom.nom@etu.utt.fr` et les caractères non ASCII, alors que le fichier est en UTF-8. Les deux sont acceptés (`Hélène`, `Société`).
4. **Contact incomplet ou remarque sans date : anomalie, pas erreur** (SF08). Le cahier se contredit : selon l'ABNF, c'est une ligne invalide qui annule tout le chargement ; selon SF08, c'est une petite erreur qui ne bloque pas. On a suivi SF08 : le contact est chargé et le problème est affiché (ex. `ligne 12 (contact ID 2) : contact incomplet : champ "Fonction" absent`).
5. **Lecture plus tolérante des fichiers BaseProspect** (ABNF). `Nom:` sans espace avant les deux-points (écrit ainsi dans SF07), fins de ligne `LF` et lignes vides sont acceptés en lecture. Les fichiers écrits restent en `CRLF`, sans ligne vide.
6. **Téléphone** (ABNF). L'ABNF accepte un numéro fait uniquement d'espaces. Au moins un chiffre est exigé.
7. **Import vCard : valeurs invalides et doublons dans le fichier** (SF02, SF04). Le cahier ne parle que des champs manquants. Un email ou un téléphone mal formé est traité comme un champ à corriger (invite, saisie vide = fiche ignorée). Deux fiches identiques dans le même fichier sont aussi détectées comme doublons.
8. **`merge` ne pose la question que pour les champs différents** (SF04). Le cahier propose « pour chaque paramètre » de choisir 1 ou 2 ; demander un choix sur deux valeurs identiques n'aurait aucun sens.
9. **Export : `--all` et `--ids` sont exclusifs, et `--domain` est ajouté** (SF03). Le cahier rend la sélection obligatoire mais ne dit pas si les deux peuvent être donnés ; on les refuse ensemble. L'option `--domain` n'existe pas dans la fiche SF03, mais l'objectif 2.2 prévoit un export « éventuellement filtré par domaine » : elle est facultative.
10. **Propriétés vCard inconnues ignorées** (ABNF vCard). L'ABNF n'autorise que huit propriétés. Les fichiers exportés par un téléphone en contiennent d'autres (photo, adresse…) : elles sont ignorées au lieu de faire échouer l'import. La version doit rester `4.0`.
11. **`list` n'est pas paginé** (SF01). La maquette se termine par `[Page 1/1]`. Tous les contacts sont affichés d'un coup et la mention `[Page 1/1]` est toujours affichée.
12. **Au lancement avec un fichier invalide, l'outil s'arrête** (SF08). Le shell ne s'ouvre pas et le code de retour est `2` (fichier) ou `3` (format).

### Précisions sur les paramètres de la ligne de commande

- `--p` n'est pas une option que Caporal.js sait déclarer. Elle est lue par `src/cli/args.js`, avec la syntaxe du cahier (`--p name, John`). Dans l'aide, elle apparaît sous la forme `-p, --pattern`, et les trois notations marchent.
- `--set surname John --set name Doe` : `surname` est le prénom et `name` le nom, comme dans l'exemple de SF05. Les noms français (`nom`, `prenom`, `entreprise`, `fonction`, `email`, `phone`…) sont aussi acceptés.
