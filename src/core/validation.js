'use strict';

/**
 * Règles de validation partagées par le modèle et les parseurs.
 * Module métier pur : aucun affichage console, aucune entrée/sortie.
 *
 * Les expressions suivent la grammaire ABNF BaseProspect du cahier des charges
 * (section 6), avec les corrections documentées dans le README
 * (« Écarts et corrections par rapport au cahier des charges »).
 */

/** Longueur maximale du champ Remarque (SF05, SF08). */
const MAX_REMARQUE_LENGTH = 250;

/**
 * Email = 1*( ALPHA / DIGIT / "-" / "_" / "." ) "@" 1*( ALPHA / DIGIT / "-" ) "." 1*( ALPHA / DIGIT )
 * Correction : la partie domaine accepte plusieurs sous-domaines
 * (ex. prenom.nom@etu.utt.fr), refusés par l'ABNF d'origine.
 */
const EMAIL_REGEX = /^[A-Za-z0-9._-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z0-9]+$/;

/**
 * PhoneVal = [ "+" ] 1*( DIGIT / " " )
 * Précision : au moins un chiffre est exigé (l'ABNF accepte une valeur composée
 * uniquement d'espaces).
 */
const PHONE_REGEX = /^\+?[0-9 ]*[0-9][0-9 ]*$/;

/** Date = 2DIGIT "/" 2DIGIT "/" ( 2DIGIT / 4DIGIT ) */
const DATE_PATTERN = '\\d{2}/\\d{2}/(?:\\d{4}|\\d{2})';

/** NoteItem = Date *WSP ( ":" / "-" ) WSP 1*( VCHAR / WSP ) */
const NOTE_ITEM_REGEX = new RegExp(`^(${DATE_PATTERN})[ \\t]*[:-][ \\t]+(.+)$`);

/**
 * Séparateur entre deux NoteItem : ";" WSP. Comme ";" est aussi un VCHAR autorisé
 * dans le texte d'une note, on ne coupe que si le « ; » est suivi d'une date
 * (lever d'ambiguïté documenté dans le README).
 */
const NOTE_SEPARATOR_REGEX = new RegExp(`;[ \\t]+(?=${DATE_PATTERN}[ \\t]*[:-])`);

/**
 * Caractères de contrôle interdits dans une valeur (VCHAR / WSP uniquement).
 * Correction : VCHAR est étendu aux caractères Unicode imprimables (UTF-8),
 * sinon « Hélène » ou « Société » seraient refusés.
 */
const CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000A-\u001F\u007F]/;

function isValidEmail(value) {
  return typeof value === 'string' && EMAIL_REGEX.test(value);
}

function isValidPhone(value) {
  return typeof value === 'string' && PHONE_REGEX.test(value);
}

function hasControlChars(value) {
  return CONTROL_CHARS_REGEX.test(value);
}

/**
 * Convertit une date JJ/MM/AA ou JJ/MM/AAAA en objet Date (UTC).
 * Les années sur 2 chiffres sont interprétées comme 20AA.
 * @returns {Date|null} null si la date n'existe pas (ex. 31/02/23).
 */
function parseDate(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}|\d{2})$/.exec(text);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = Number(m[3]);
  if (m[3].length === 2) year += 2000;
  if (month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date;
}

/** Formate une date au format JJ/MM/AA (format utilisé dans les maquettes). */
function formatDate(date) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yy = String(date.getFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
}

/**
 * Découpe un champ Remarque en interactions datées.
 * @param {string} remarque
 * @returns {{ notes: Array<{raw:string, dateText:string|null, date:Date|null, text:string}>,
 *            problems: string[] }}
 *   `problems` liste les anomalies non bloquantes (date absente, date impossible).
 */
function parseRemarque(remarque) {
  const notes = [];
  const problems = [];
  if (!remarque || !remarque.trim()) return { notes, problems };

  for (const rawItem of remarque.trim().split(NOTE_SEPARATOR_REGEX)) {
    const raw = rawItem.trim();
    if (!raw) continue;
    const m = NOTE_ITEM_REGEX.exec(raw);
    if (!m) {
      notes.push({ raw, dateText: null, date: null, text: raw });
      problems.push(`remarque sans date au format JJ/MM/AA ou JJ/MM/AAAA : "${raw}"`);
      continue;
    }
    const date = parseDate(m[1]);
    if (!date) problems.push(`date impossible "${m[1]}" dans la remarque`);
    notes.push({ raw, dateText: m[1], date, text: m[2].trim() });
  }
  return { notes, problems };
}

module.exports = {
  MAX_REMARQUE_LENGTH,
  EMAIL_REGEX,
  PHONE_REGEX,
  isValidEmail,
  isValidPhone,
  hasControlChars,
  parseDate,
  formatDate,
  parseRemarque,
};
