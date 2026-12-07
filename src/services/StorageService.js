'use strict';

/**
 * Chargement (SF08) et sauvegarde (SF07) du carnet au format BaseProspect.
 *
 * Logique métier sans affichage (SNF03) : les interactions avec l'utilisateur
 * (confirmations) sont fournies par l'appelant sous forme de fonctions asynchrones,
 * ce qui permet de réutiliser ce module tel quel dans le futur portail web.
 * Uniquement des accès disque locaux, aucun module réseau (SNF04).
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const Contact = require('../core/Contact');
const { parse, serialize } = require('../parsers/BaseProspectParser');
const { FileAccessError, EmptyCarnetError, InvalidContactsError } = require('../core/errors');
const { MAX_REMARQUE_LENGTH, isValidEmail, isValidPhone } = require('../core/validation');

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function readErrorMessage(err, filePath) {
  switch (err.code) {
    case 'ENOENT': return `Fichier introuvable : ${filePath}`;
    case 'EISDIR': return `"${filePath}" est un répertoire, pas un fichier.`;
    case 'EACCES':
    case 'EPERM': return `Fichier illisible (droits d'accès insuffisants) : ${filePath}`;
    default: return `Impossible de lire le fichier ${filePath} : ${err.message}`;
  }
}

function writeErrorMessage(err, filePath) {
  switch (err.code) {
    case 'EACCES':
    case 'EPERM':
    case 'EROFS': return `Droits d'écriture insuffisants pour enregistrer ${filePath}.`;
    case 'ENOSPC':
    case 'EDQUOT': return `Espace disque insuffisant pour enregistrer ${filePath}.`;
    case 'ENOENT': return `Le répertoire de destination n'existe pas : ${path.dirname(filePath)}`;
    case 'EISDIR': return `"${filePath}" est un répertoire.`;
    default: return `Écriture impossible dans ${filePath} : ${err.message}`;
  }
}

/** Lit un fichier et le décode strictement en UTF-8. */
async function readUtf8(filePath) {
  let buffer;
  try {
    buffer = await fsp.readFile(filePath);
  } catch (err) {
    throw new FileAccessError(readErrorMessage(err, filePath), filePath, err);
  }
  try {
    return utf8Decoder.decode(buffer);
  } catch (err) {
    throw new FileAccessError(`Fichier illisible : ${filePath} n'est pas encodé en UTF-8.`, filePath, err);
  }
}

/**
 * Charge un fichier BaseProspect dans le carnet (SF08).
 *
 * @param {string} filePath
 * @param {import('../core/Carnet')} carnet
 * @param {object} [options]
 * @param {(info:{path:string, contactCount:number}) => Promise<boolean>|boolean} [options.confirmForceLoad]
 *        appelée si la balise END est absente ; retourner true pour forcer le chargement.
 *        Sans cette fonction, un fichier sans END n'est pas chargé.
 * @param {(contact:Contact, carnet) => Promise<Contact|false|void>|Contact|false|void} [options.beforeAdd]
 *        point d'accroche appelé pour chaque contact quand le carnet n'est pas vide
 *        (gestion des doublons, SF04). Retourner false : le contact n'est pas ajouté ;
 *        retourner un Contact : c'est lui qui est ajouté ; sinon le contact d'origine est ajouté.
 * @returns {Promise<{status:'loaded'|'cancelled', path:string, endFound:boolean,
 *   contactsInFile:number, added:Contact[], notAdded:number, domains:string[],
 *   anomalies:Array<{line:number, id:number|null, field:string|null, message:string}>}>}
 * @throws {FileAccessError} fichier introuvable ou illisible
 * @throws {import('../core/errors').BaseProspectFormatError} ligne mal formée (rien n'est chargé)
 */
async function loadFile(filePath, carnet, options = {}) {
  const { confirmForceLoad, beforeAdd } = options;
  const text = await readUtf8(filePath);
  const result = parse(text); // lève BaseProspectFormatError : rien n'est ajouté au carnet

  const base = {
    path: filePath,
    endFound: result.endFound,
    contactsInFile: result.contacts.length,
    domains: result.domains,
  };

  if (!result.endFound) {
    const force = confirmForceLoad
      ? await confirmForceLoad({ path: filePath, contactCount: result.contacts.length })
      : false;
    if (!force) {
      return { ...base, status: 'cancelled', added: [], notAdded: result.contacts.length, anomalies: [] };
    }
  }

  const useHook = typeof beforeAdd === 'function' && !carnet.isEmpty();
  const idByIndex = new Map();
  const added = [];

  for (let i = 0; i < result.contacts.length; i++) {
    let candidate = result.contacts[i];
    if (useHook) {
      const decision = await beforeAdd(candidate, carnet);
      if (decision === false) continue;
      if (decision instanceof Contact) candidate = decision;
    }
    const stored = carnet.add(candidate);
    idByIndex.set(i, stored.id);
    added.push(stored);
  }

  const anomalies = result.anomalies.map((a) => ({
    line: a.line,
    id: idByIndex.get(a.contactIndex) ?? null,
    field: a.field,
    message: a.message,
  }));

  return { ...base, status: 'loaded', added, notAdded: result.contacts.length - added.length, anomalies };
}

/** Nom de fichier par défaut : baseprospect_AAAAMMJJ_HHMM.txt */
function defaultFileName(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `baseprospect_${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}.txt`;
}

/**
 * Détermine le fichier cible de la sauvegarde.
 * - aucun chemin : fichier par défaut dans le répertoire courant ;
 * - chemin vers un répertoire existant (ou se terminant par un séparateur) : fichier par défaut dans ce répertoire ;
 * - sinon : le chemin tel quel.
 */
function resolveSavePath(targetPath, now = new Date()) {
  if (!targetPath) return path.resolve(defaultFileName(now));
  const endsWithSep = /[\\/]$/.test(targetPath);
  let isDir = false;
  try {
    isDir = fs.statSync(targetPath).isDirectory();
  } catch { /* n'existe pas encore */ }
  if (isDir || endsWithSep) return path.resolve(targetPath, defaultFileName(now));
  return path.resolve(targetPath);
}

/**
 * Vérifie que chaque contact peut être écrit dans un fichier BaseProspect réimportable.
 * @returns {{ errors: Array, warnings: Array }} errors = bloquant, warnings = informatif
 */
function checkContacts(contacts) {
  const errors = [];
  const warnings = [];
  for (const c of contacts) {
    const missing = c.getMissingFields();
    if (missing.length) {
      warnings.push({ id: c.id, field: missing[0], message: `contact incomplet (champ(s) vide(s) : ${missing.map((f) => Contact.FIELD_LABELS[f]).join(', ')})` });
    }
    if (c.email && !isValidEmail(c.email)) {
      errors.push({ id: c.id, field: 'email', message: `email invalide "${c.email}"` });
    }
    for (const f of ['telephone1', 'telephone2']) {
      if (c[f] && !isValidPhone(c[f])) {
        errors.push({ id: c.id, field: f, message: `${Contact.FIELD_LABELS[f]} invalide "${c[f]}" (chiffres, espaces et "+" initial uniquement)` });
      }
    }
    if (c.remarque.length > MAX_REMARQUE_LENGTH) {
      warnings.push({ id: c.id, field: 'remarque', message: `remarque de ${c.remarque.length} caractères (maximum ${MAX_REMARQUE_LENGTH})` });
    }
  }
  return { errors, warnings };
}

/** Écriture atomique : fichier temporaire + fsync + renommage (SNF01). */
async function atomicWrite(targetPath, content) {
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `.${path.basename(targetPath)}.${process.pid}.${Date.now()}.tmp`);
  let handle;
  try {
    handle = await fsp.open(tmpPath, 'wx');
    await handle.writeFile(content, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fsp.rename(tmpPath, targetPath);
  } catch (err) {
    if (handle) await handle.close().catch(() => {});
    await fsp.unlink(tmpPath).catch(() => {});
    throw new FileAccessError(writeErrorMessage(err, targetPath), targetPath, err);
  }
}

/**
 * Sauvegarde le carnet au format BaseProspect (SF07).
 * Aucune écriture n'a lieu sans confirmation explicite (SNF01).
 *
 * @param {import('../core/Carnet')} carnet
 * @param {string|undefined} targetPath valeur de --path (fichier ou répertoire), optionnelle
 * @param {object} options
 * @param {(info:{path:string, exists:boolean, contactCount:number, domains:string[], warnings:Array}) => Promise<boolean>|boolean} options.confirmWrite
 *        obligatoire : retourner true pour autoriser l'écriture.
 * @param {Date} [options.now] date utilisée pour le nom de fichier par défaut
 * @returns {Promise<{status:'saved'|'cancelled', path:string, contactCount:number, domains:string[], warnings:Array}>}
 * @throws {EmptyCarnetError} carnet vide
 * @throws {InvalidContactsError} valeurs qui rendraient le fichier non conforme
 * @throws {FileAccessError} droits insuffisants, disque plein, répertoire inexistant
 */
async function saveFile(carnet, targetPath, options = {}) {
  const { confirmWrite, now } = options;
  if (typeof confirmWrite !== 'function') {
    throw new TypeError('saveFile() exige une fonction confirmWrite : aucune écriture sans confirmation (SNF01).');
  }
  if (carnet.isEmpty()) throw new EmptyCarnetError();

  const contacts = carnet.getAll();
  const { errors, warnings } = checkContacts(contacts);
  if (errors.length) throw new InvalidContactsError(errors);

  const content = serialize(carnet);

  // Contrôle d'intégrité : le fichier produit doit être relisible et complet.
  const check = parse(content);
  if (!check.endFound || check.contacts.length !== contacts.length) {
    throw new Error('Contrôle d\'intégrité échoué : le contenu généré ne correspond pas au carnet. Sauvegarde annulée.');
  }

  const finalPath = resolveSavePath(targetPath, now);
  const exists = fs.existsSync(finalPath);
  const domains = carnet.getDomains();
  const info = { path: finalPath, exists, contactCount: contacts.length, domains, warnings };

  if (!(await confirmWrite(info))) {
    return { status: 'cancelled', path: finalPath, contactCount: contacts.length, domains, warnings };
  }

  await atomicWrite(finalPath, content);
  return { status: 'saved', path: finalPath, contactCount: contacts.length, domains, warnings };
}

module.exports = { loadFile, saveFile, atomicWrite, resolveSavePath, defaultFileName, checkContacts };
