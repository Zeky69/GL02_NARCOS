# Répartition des tâches - Projet GL02 (NARC'OS)

## Règles de travail
- On sépare le code métier dans `src/core/` (sans `console.log`) et l'interface CLI (Caporal.js + `readline`) dans `src/cli/`.
- Chacun travaille sur sa branche et passe par une Pull Request sur `main` avant de fusionner.
- Chacun écrit les tests unitaires de sa partie et complète sa section dans `README.md`.

---

## Étudiant 1 - Modèle et format BaseProspect
Branche : `feat/core-baseprospect`  
Exigences : `SF07`, `SF08`, `SNF01`, `SNF03`, `SNF04`

- `src/core/Contact.js` et `src/core/Carnet.js` : classe `Contact` (champs obligatoires : Nom, Prénom, Entreprise, Fonction, Mail, Téléphone1 ; optionnels : Téléphone2, Remarques, Domaine) et gestion du carnet en mémoire avec IDs séquentiels.
- `src/parsers/BaseProspectParser.js` (`SF08`) : parseur manuel conforme à la grammaire ABNF BaseProspect (`### Domaine :`, champs clés, `END`), gestion UTF-8, vérification des champs obligatoires, des dates et de la limite de 250 caractères pour les remarques. Erreur avec numéro de ligne si format invalide, confirmation interactive si `END` manque.
- Sauvegarde (`SF07`, `SNF01`) : regrouper les contacts par domaine, formater selon l'ABNF BaseProspect et écrire sur disque (`--path`) après confirmation.
- Tests unitaires sur `Contact`, `Carnet`, parseur et sérialiseur BaseProspect + doc des commandes `load` et `save` dans `README.md`.

---

## Étudiant 2 - Import/Export vCard et doublons
Branche : `feat/vcard-duplicates`  
Exigences : `SF02`, `SF03`, `SF04`, `SNF01`

- `src/parsers/VCardParser.js` (`SF02`) : parseur vCard 4.0 (`BEGIN:VCARD`, `VERSION:4.0`, `FN`, `N`, `ORG`, `TITLE`, `EMAIL`, `TEL`, `CATEGORIES`, `NOTE`, `END:VCARD`, RFC 6350 / 6868). Invite `readline` si un champ obligatoire manque à l'import, récapitulatif avant confirmation.
- Export vCard (`SF03`) : sélection (`--all` ou `--ids <id1,id2,...>`), sortie (`-o` ou `export_YYYYMMDD_HHMM.vcf`), contrôle de l'extension `.vcf` et gestion des contacts incomplets.
- `src/services/DuplicateManager.js` (`SF04`) : détection des doublons sur téléphone, email ou Nom + Prénom, avec les 3 choix interactifs (`skip`, `overwrite`, `merge` champ par champ).
- Tests unitaires sur le parseur/générateur vCard et les doublons + doc des commandes `import` et `export` dans `README.md`.

---

## Étudiant 3 - Consultation, chronologie et vue secteur
Branche : `feat/views-analytics`  
Exigences : `SF01`, `SF06`, `SF09`, `SNF02`

- `src/services/ViewService.js` (`SF01`) : sélecteurs exclusifs (`--all`, `--ids`, `--interval <nb1> [nb2]`), filtres cumulables (`--domain`, `--p <champ>,<texte>`), affichage en tableau avec compteur `Total: X contact(s) affiché(s)`.
- `src/services/TimelineService.js` (`SF06`) : extraction et tri des dates (`JJ/MM/AA` ou `JJ/MM/AAAA`) dans les remarques pour un contact (`--id`) ou tout le carnet (`--all`), option `--order asc|desc`.
- `src/services/OverviewService.js` (`SF09`) : regroupement par domaine (`--domain`), comptage, pourcentage arrondi, date de dernier contact, tri décroissant et barres ASCII (max 22 caractères) avec total.
- Tests unitaires sur les filtres, le tri et les statistiques + doc des commandes `list`, `timeline` et `overview` dans `README.md`.

---

## Étudiant 4 - CLI, édition, jeu de données et tests d'intégration
Branche : `feat/cli-edit-qa`  
Exigences : `SF05`, `SNF02`, `SNF03`, `SNF05`

- `src/cli/index.js` (`SNF05`) : mise en place de la CLI avec Caporal.js, `package.json`, définition des commandes/options, aide `--help`, branchement des services et gestion des erreurs.
- `src/services/EditService.js` (`SF05`) : modification d'un contact par `<id>` (`--set <param> <valeur>`, refus si champ obligatoire vidé) et ajout de note (`--add-note <texte>` avec date du jour et limite à 250 caractères).
- Dossier `data/` : fichiers `.txt` BaseProspect valides/corrompus, `.vcf` avec doublons/champs manquants, et un fichier de 2000+ contacts pour tester les perfs (< 1s).
- Test d'intégration aller-retour (`load -> edit -> save -> load`) et relecture finale du `README.md`.

---

## Ordre de développement
1. Étudiant 1 pousse `Contact.js` et `Carnet.js` sur `main`, et Étudiant 4 pousse `package.json` + le squelette Caporal.js.
2. Chacun développe ses modules et ses tests sur sa branche.
3. Fusion des branches sur `main`, passage des tests d'intégration et de performance.
