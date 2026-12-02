# GL02_NARCOS

Outil en ligne de commande (Node.js) de synchronisation des contacts entre les smartphones (vCard) et BaseProspect pour RegistreTPE.

Lancer les tests :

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
| `src/cli/commands/baseprospect.js` | Actions CLI `loadAction` et `saveAction` (affichage + confirmations `readline`), à brancher dans `src/cli/index.js` (Caporal.js, Étudiant 4). |
| `src/cli/prompt.js` | Question oui/non avec `readline`. |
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

Codes de sortie : `0` succès ou annulation, `2` erreur de fichier, `3` erreur de format.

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
