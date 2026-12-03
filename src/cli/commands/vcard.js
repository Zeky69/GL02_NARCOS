'use strict';

/**
 * Commandes CLI `import` (SF02, SF04) et `export` (SF03) pour le format vCard (.vcf).
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const Contact = require('../../core/Contact');
const { parse, serialize } = require('../../parsers/VCardParser');
const { findDuplicate, mergeContacts } = require('../../services/DuplicateManager');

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

/**
 * Complète interactivement les champs obligatoires manquants d'un contact (SF02).
 * @returns {Promise<boolean>} true si le contact est complet, false s'il doit être ignoré
 */
async function completeMissingFields(contact, io) {
  const missing = contact.getMissingFields();
  if (missing.length === 0) return true;

  const label = contact.fullName || '(contact sans nom)';
  io.log(`Avertissement : le contact ${label} a des champs obligatoires manquants (${missing.map((f) => Contact.FIELD_LABELS[f]).join(', ')}).`);
  const rep = await io.ask('Voulez-vous compléter cette fiche ? (o/n, "n" pour ignorer) : ');
  if (!rep || !['o', 'oui', 'y', 'yes'].includes(rep.trim().toLowerCase())) {
    io.log(`Fiche ${label} ignorée.`);
    return false;
  }

  for (const field of missing) {
    const val = await io.ask(`  ${Contact.FIELD_LABELS[field]} : `);
    if (!val || val.trim() === '') {
      io.log(`Champ ${Contact.FIELD_LABELS[field]} vide : fiche ${label} exclue.`);
      return false;
    }
    contact[field] = val.trim();
  }
  return true;
}

/**
 * Demande à l'utilisateur comment résoudre un doublon (SF04).
 */
async function askDuplicateResolution(existing, incoming, reasons, io) {
  io.log(`\nConflit détecté (${reasons.join(', ')}) avec le contact #${existing.id} (${existing.fullName}) :`);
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
      } else if (strategy === 'overwrite') {
        operations.push({ type: 'overwrite', existing: dup.existing, contact });
      } else if (strategy === 'merge') {
        const merged = mergeContacts(dup.existing, contact, choices);
        operations.push({ type: 'merge', existing: dup.existing, contact: merged });
      }
    } else {
      operations.push({ type: 'add', contact });
    }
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
      io.log(`Contact #${res.id} mis à jour : ${res.fullName} (${res.entreprise}, ${res.email}, ${res.telephone1})`);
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

  let selected;
  if (options.ids) {
    selected = carnet.getByIds(options.ids);
    if (selected.length === 0) {
      io.error('Erreur : aucun contact trouvé pour les identifiants indiqués.');
      return 1;
    }
  } else {
    selected = carnet.getAll();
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
        const val = await io.ask(`  ${Contact.FIELD_LABELS[field]} : `);
        if (val) clone[field] = val.trim();
      }
    }
    toExport.push(clone);
  }

  if (toExport.length === 0) {
    io.error('Erreur : aucun contact à exporter.');
    return 1;
  }

  try {
    const vcfContent = serialize(toExport);
    fs.writeFileSync(outPath, vcfContent, 'utf8');
  } catch (err) {
    io.error(`Erreur lors de l'écriture de "${outPath}" : ${err.message}`);
    return 1;
  }

  io.log(`Export réussi : ${toExport.length} contact(s) enregistré(s) dans ${outPath}.`);
  return 0;
}

module.exports = {
  importAction,
  exportAction,
  defaultExportFilename,
};
