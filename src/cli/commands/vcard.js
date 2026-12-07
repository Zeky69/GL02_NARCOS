'use strict';

/**
 * Commandes CLI `import` (SF02, SF04) et `export` (SF03) pour le format vCard (.vcf).
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const Contact = require('../../core/Contact');
const { isValidEmail, isValidPhone } = require('../../core/validation');
const { parse, serialize } = require('../../parsers/VCardParser');
const { findDuplicate, mergeContacts } = require('../../services/DuplicateManager');
const { atomicWrite } = require('../../services/StorageService');
const { FileAccessError } = require('../../core/errors');
const { normaliserTexte } = require('../../services/ViewService');
const Carnet = require('../../core/Carnet');
const { formatContact } = require('../format');

const EXPORT_USAGE = 'export (--all | --ids <id1,id2,...>) [--domain <d1,d2>] [-o <fichier.vcf>]';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function defaultExportFilename(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `export_${date}_${time}.vcf`;
}

async function readVcfFile(filePath) {
  let buf;
  try {
    buf = await fsp.readFile(filePath);
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error(`Fichier introuvable : ${filePath}`);
    if (err.code === 'EISDIR') throw new Error(`"${filePath}" est un répertoire, pas un fichier.`);
    throw new Error(`Impossible de lire "${filePath}" : ${err.message}`);
  }
  try {
    return utf8Decoder.decode(buf);
  } catch {
    throw new Error(`Le fichier "${filePath}" n'est pas encodé en UTF-8 valide.`);
  }
}

/** Champs à corriger : obligatoires manquants, email ou téléphones mal formés. */
function findProblems(contact) {
  const problems = contact.getMissingFields().map((field) => ({ field, kind: 'manquant' }));
  if (contact.email && !isValidEmail(contact.email)) problems.push({ field: 'email', kind: 'invalide' });
  for (const field of ['telephone1', 'telephone2']) {
    if (contact[field] && !isValidPhone(contact[field])) problems.push({ field, kind: 'invalide' });
  }
  return problems;
}

/** Vérifie une valeur saisie pour un champ (null si elle est acceptée). */
function checkInput(field, value) {
  if (field === 'email' && !isValidEmail(value)) return 'email invalide (ex. prenom.nom@domaine.fr)';
  if ((field === 'telephone1' || field === 'telephone2') && !isValidPhone(value)) {
    return 'numéro invalide (chiffres et espaces, éventuellement précédés de "+")';
  }
  return null;
}

/**
 * Complète interactivement les champs obligatoires manquants ou mal formés d'un contact (SF02).
 * Une valeur saisie invalide est redemandée ; une saisie vide exclut la fiche
 * (ou, pour le Téléphone2 optionnel, efface la valeur).
 * @returns {Promise<boolean>} true si le contact est complet, false s'il doit être ignoré
 */
async function completeMissingFields(contact, io) {
  const problems = findProblems(contact);
  if (problems.length === 0) return true;

  const label = contact.fullName || '(contact sans nom)';
  const detail = problems.map((p) => {
    const value = p.kind === 'invalide' ? ` "${contact[p.field]}"` : '';
    return `${Contact.FIELD_LABELS[p.field]} ${p.kind}${value}`;
  }).join(', ');
  io.log(`Avertissement : le contact ${label} a des champs à corriger (${detail}).`);
  const rep = await io.ask('Voulez-vous corriger cette fiche ? (o/n, "n" pour ignorer) : ');
  if (!rep || !['o', 'oui', 'y', 'yes'].includes(rep.trim().toLowerCase())) {
    io.log(`Fiche ${label} ignorée.`);
    return false;
  }

  for (const { field } of problems) {
    const optional = !Contact.isMandatory(field);
    for (;;) {
      const val = await io.ask(`  ${Contact.FIELD_LABELS[field]} : `);
      const value = val ? val.trim() : '';
      if (value === '') {
        if (optional) {
          contact[field] = '';
          break;
        }
        io.log(`Champ ${Contact.FIELD_LABELS[field]} vide : fiche ${label} exclue.`);
        return false;
      }
      const error = checkInput(field, value);
      if (!error) {
        contact[field] = value;
        break;
      }
      io.error(`  ${error}. Entrez une autre valeur (vide pour ${optional ? 'effacer' : 'ignorer la fiche'}).`);
    }
  }
  return true;
}

/**
 * Demande à l'utilisateur comment résoudre un doublon (SF04).
 */
async function askDuplicateResolution(existing, incoming, reasons, io) {
  const target = existing.id !== null ? `le contact #${existing.id}` : 'une fiche précédente du fichier';
  io.log(`\nConflit détecté (${reasons.join(', ')}) avec ${target} (${existing.fullName}) :`);
  let strategy = '';
  while (!['skip', 'overwrite', 'merge'].includes(strategy)) {
    const ans = await io.ask('Méthode (skip / overwrite / merge) : ');
    if (ans === null) return { strategy: 'skip', choices: {} };
    strategy = ans.trim().toLowerCase();
    if (!['skip', 'overwrite', 'merge'].includes(strategy)) {
      io.error('Réponse non prise en charge. Choisissez "skip", "overwrite" ou "merge" (ou consultez --help).');
    }
  }

  if (strategy !== 'merge') return { strategy, choices: {} };

  const choices = {};
  for (const field of Contact.ALL_FIELDS) {
    if (existing[field] === incoming[field]) {
      choices[field] = 1;
      continue;
    }
    io.log(`  Champ "${Contact.FIELD_LABELS[field]}" :`);
    io.log(`    [1] Existant : ${existing[field] || '(vide)'}`);
    io.log(`    [2] Nouveau  : ${incoming[field] || '(vide)'}`);
    let pick = '';
    while (pick !== '1' && pick !== '2') {
      const ans = await io.ask('  Choix (1 ou 2) : ');
      if (ans === null) {
        pick = '1';
        break;
      }
      pick = ans.trim();
      if (pick !== '1' && pick !== '2') {
        io.error('Veuillez entrer 1 ou 2.');
      }
    }
    choices[field] = Number(pick);
  }
  return { strategy: 'merge', choices };
}

/**
 * Point d'accroche de `load` sur un carnet déjà rempli : chaque contact ajouté passe par la
 * détection de doublons (SF04, SF08). Retourne `false` quand le contact est ignoré ou qu'il a
 * remplacé / fusionné un contact existant, `undefined` quand il peut être ajouté tel quel.
 */
function makeDuplicateHook(io) {
  return async (contact, carnet) => {
    const dup = findDuplicate(carnet, contact);
    if (!dup) return undefined;

    const { strategy, choices } = await askDuplicateResolution(dup.existing, contact, dup.reasons, io);
    if (strategy === 'skip') {
      io.log(`Doublon ignoré : ${contact.fullName} (contact #${dup.existing.id} conservé).`);
      return false;
    }
    const result = carnet.replace(dup.existing.id, strategy === 'merge' ? mergeContacts(dup.existing, contact, choices) : contact);
    io.log(`Conflit réglé (${strategy}) : le contact #${result.id} a été mis à jour.`);
    io.log(formatContact(result));
    return false;
  };
}

/**
 * Action CLI `import <fichier.vcf>` (SF02, SF04).
 */
async function importAction(filePath, carnet, _options, io) {
  let content;
  try {
    content = await readVcfFile(filePath);
  } catch (err) {
    io.error(`Erreur : ${err.message}`);
    return 1;
  }

  let parsed;
  try {
    parsed = parse(content);
  } catch (err) {
    io.error(`Erreur de format vCard : ${err.message}`);
    return 1;
  }

  const operations = [];
  let ignoredCount = 0;
  // Fiches déjà retenues : une fiche du fichier peut aussi être le doublon d'une fiche précédente du même fichier.
  const pending = { getAll: () => operations.map((op) => op.contact) };

  for (const contact of parsed.contacts) {
    const ok = await completeMissingFields(contact, io);
    if (!ok) {
      ignoredCount++;
      continue;
    }

    const dup = findDuplicate(carnet, contact);
    if (dup) {
      const { strategy, choices } = await askDuplicateResolution(dup.existing, contact, dup.reasons, io);
      if (strategy === 'skip') {
        io.log(`Doublon ignoré : ${contact.fullName} (contact #${dup.existing.id} conservé).`);
        ignoredCount++;
      } else {
        const resolved = strategy === 'merge' ? mergeContacts(dup.existing, contact, choices) : contact;
        io.log(`Conflit réglé (${strategy}) : le contact #${dup.existing.id} sera mis à jour après confirmation de l'import.`);
        operations.push({ type: strategy, existing: dup.existing, contact: resolved });
      }
      continue;
    }

    const inFile = findDuplicate(pending, contact);
    if (inFile) {
      const { strategy, choices } = await askDuplicateResolution(inFile.existing, contact, inFile.reasons, io);
      if (strategy === 'skip') {
        io.log(`Doublon ignoré : ${contact.fullName} (la première fiche du fichier est conservée).`);
        ignoredCount++;
      } else {
        const op = operations.find((o) => o.contact === inFile.existing);
        op.contact = strategy === 'merge' ? mergeContacts(inFile.existing, contact, choices) : contact;
        io.log(`Conflit réglé (${strategy}) : une seule fiche ${contact.fullName} sera importée.`);
        ignoredCount++;
      }
      continue;
    }

    operations.push({ type: 'add', contact });
  }

  if (operations.length === 0) {
    io.log(`Aucune fiche à importer (${ignoredCount} ignorée(s)).`);
    return 0;
  }

  io.log(`\nRécapitulatif : ${operations.length} fiche(s) prête(s) à l'import, ${ignoredCount} ignorée(s).`);
  const confirmed = await io.confirm('Confirmer l\'importation dans le carnet ?');
  if (!confirmed) {
    io.log('Importation annulée.');
    return 0;
  }

  let added = 0;
  let updated = 0;
  for (const op of operations) {
    if (op.type === 'add') {
      carnet.add(op.contact);
      added++;
    } else {
      const res = carnet.replace(op.existing.id, op.contact);
      io.log(`Conflit réglé : contact #${res.id} mis à jour.`);
      io.log(formatContact(res));
      updated++;
    }
  }

  io.log(`Importation terminée : ${added} ajouté(s), ${updated} mis à jour, ${ignoredCount} ignoré(s).`);
  return 0;
}

/**
 * Action CLI `export (--all | --ids <id1,id2,...>) [-o <fichier.vcf>]` (SF03).
 */
async function exportAction(carnet, options = {}, io) {
  if (carnet.isEmpty()) {
    io.error('Erreur : le carnet est vide, export impossible.');
    return 1;
  }

  // SF03 : la sélection est obligatoire (--all ou --ids), et un seul des deux à la fois.
  const hasIds = options.ids !== undefined;
  if (!options.all && !hasIds) {
    io.error('Erreur : une sélection est obligatoire, précisez --all ou --ids <id1,id2,...>.');
    io.error(`Syntaxe : ${EXPORT_USAGE}\nUtilisez "export --help" pour plus de détails.`);
    return 1;
  }
  if (options.all && hasIds) {
    io.error('Erreur : les options --all et --ids sont exclusives : on ne peut en utiliser qu\'une seule à la fois.');
    io.error(`Syntaxe : ${EXPORT_USAGE}\nUtilisez "export --help" pour plus de détails.`);
    return 1;
  }

  let selected;
  if (hasIds) {
    selected = carnet.getByIds(options.ids);
    const missingIds = [...new Set(options.ids)].filter((id) => !carnet.has(id));
    if (missingIds.length) io.log(`Avertissement : identifiant(s) introuvable(s) : ${missingIds.join(', ')}`);
  } else {
    selected = carnet.getAll();
  }

  // Filtre optionnel par domaine (objectif 2.2 : export « éventuellement filtré par domaine »).
  if (options.domains && options.domains.length) {
    const wanted = options.domains.map(normaliserTexte);
    selected = selected.filter((c) => wanted.includes(normaliserTexte(c.domaine || Carnet.DEFAULT_DOMAIN)));
  }
  if (selected.length === 0) {
    io.error('Erreur : aucun contact ne correspond à la sélection, export impossible.');
    return 1;
  }

  let outPath = options.output ? String(options.output).trim() : defaultExportFilename();
  if (path.extname(outPath).toLowerCase() !== '.vcf') {
    io.log(`Avertissement : extension incorrecte sur "${outPath}", ajout automatique de ".vcf".`);
    outPath = `${outPath}.vcf`;
  }

  const toExport = [];
  for (const contact of selected) {
    const clone = contact.clone();
    const missing = clone.getMissingFields();
    if (missing.length === 0) {
      toExport.push(clone);
      continue;
    }

    io.log(`Avertissement : le contact #${clone.id} (${clone.fullName}) a des champs manquants (${missing.map((f) => Contact.FIELD_LABELS[f]).join(', ')}).`);
    let choice = '';
    while (!['exclure', 'forcer', 'saisir'].includes(choice)) {
      const ans = await io.ask('Choix (exclure / forcer / saisir) : ');
      if (ans === null) {
        choice = 'exclure';
        break;
      }
      choice = ans.trim().toLowerCase();
    }

    if (choice === 'exclure') {
      continue;
    }
    if (choice === 'saisir') {
      for (const field of missing) {
        for (;;) {
          const val = await io.ask(`  ${Contact.FIELD_LABELS[field]} (vide pour laisser manquant) : `);
          const value = val ? val.trim() : '';
          if (value === '') break;
          const error = checkInput(field, value);
          if (!error) {
            clone[field] = value;
            break;
          }
          io.error(`  ${error}.`);
        }
      }
    }
    toExport.push(clone);
  }

  if (toExport.length === 0) {
    io.error('Erreur : aucun contact à exporter.');
    return 1;
  }

  // SNF01 : aucune écriture sans confirmation, puis écriture atomique.
  const finalPath = path.resolve(outPath);
  const action = fs.existsSync(finalPath) ? 'remplacer le fichier existant' : 'créer le fichier';
  if (!(await io.confirm(`Exporter ${toExport.length} contact(s) et ${action} "${finalPath}" ?`))) {
    io.log('Export annulé : aucun fichier écrit.');
    return 0;
  }

  try {
    await atomicWrite(finalPath, serialize(toExport));
  } catch (err) {
    if (!(err instanceof FileAccessError)) throw err;
    io.error(`Erreur : ${err.message}`);
    return 1;
  }

  io.log(`Export réussi : ${toExport.length} contact(s) enregistré(s) dans ${finalPath}.`);
  return 0;
}

module.exports = {
  makeDuplicateHook,
  importAction,
  exportAction,
  defaultExportFilename,
};
