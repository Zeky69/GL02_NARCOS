'use strict';

/**
 * Modification d'un contact (SF05) : changement de champs (--set) et ajout
 * d'interactions datées (--add-note).
 *
 * Logique métier pure (SNF03) : aucune console, aucun disque. Les modifications
 * sont faites dans le carnet en mémoire ; l'écriture sur disque se fait avec `save`
 * après confirmation (SNF01).
 */

const Contact = require('../core/Contact');
const { ContactNotFoundError } = require('../core/errors');
const {
  MAX_REMARQUE_LENGTH, isValidEmail, isValidPhone, formatDate,
} = require('../core/validation');

const REQUIRED_LABELS = Contact.MANDATORY_FIELDS.map((f) => Contact.FIELD_LABELS[f]).join(', ');

/** Remplace retours à la ligne et caractères de contrôle par des espaces. */
function clean(value) {
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/ {2,}/g, ' ').trim();
}

/**
 * Vérifie une nouvelle valeur pour un champ.
 * @returns {string|null} message d'erreur, ou null si la valeur est acceptée
 */
function checkValue(field, value) {
  if (value === '') {
    if (Contact.isMandatory(field)) {
      return `impossible de vider un champ obligatoire. Champs requis : ${REQUIRED_LABELS}.`;
    }
    return null;
  }
  if (field === 'email' && !isValidEmail(value)) return `email invalide "${value}" (ex. prenom.nom@domaine.fr).`;
  if ((field === 'telephone1' || field === 'telephone2') && !isValidPhone(value)) {
    return `numéro invalide "${value}" (chiffres et espaces, éventuellement précédés de "+").`;
  }
  if (field === 'remarque' && value.length > MAX_REMARQUE_LENGTH) {
    return `remarque trop longue (${value.length} caractères, maximum ${MAX_REMARQUE_LENGTH}).`;
  }
  return null;
}

/**
 * Modifie un contact du carnet.
 *
 * Chaque changement est traité séparément : un changement refusé (champ inconnu,
 * champ obligatoire vidé, valeur invalide, limite de 250 caractères dépassée)
 * est ignoré et signalé, les autres sont appliqués.
 *
 * @param {import('../core/Carnet')} carnet
 * @param {number|string} id
 * @param {{ set?: Array<{param:string, value:string}>, notes?: string[] }} changes
 * @param {{ today?: Date }} [options] date utilisée pour les notes (date du jour par défaut)
 * @returns {{ contact: Contact,
 *   applied: Array<{field:string, value:string}|{note:string}>,
 *   rejected: Array<{param:string, reason:string}> }}
 * @throws {ContactNotFoundError}
 */
function editContact(carnet, id, changes = {}, options = {}) {
  const current = carnet.get(id);
  if (!current) throw new ContactNotFoundError(id);

  const today = options.today ?? new Date();
  const draft = current.clone();
  const applied = [];
  const rejected = [];

  for (const { param, value } of changes.set ?? []) {
    const field = Contact.resolveField(param);
    if (!field) {
      rejected.push({ param, reason: `paramètre "${param}" non reconnu.` });
      continue;
    }
    const newValue = clean(value);
    const error = checkValue(field, newValue);
    if (error) {
      rejected.push({ param, reason: error });
      continue;
    }
    draft[field] = newValue;
    applied.push({ field, value: newValue });
  }

  for (const rawNote of changes.notes ?? []) {
    const text = clean(rawNote);
    if (!text) {
      rejected.push({ param: 'add-note', reason: 'la note est vide.' });
      continue;
    }
    const note = `${formatDate(today)} : ${text}`;
    const remarque = draft.remarque ? `${draft.remarque}; ${note}` : note;
    if (remarque.length > MAX_REMARQUE_LENGTH) {
      rejected.push({
        param: 'add-note',
        reason: `ajout annulé : le champ Remarque dépasserait ${MAX_REMARQUE_LENGTH} caractères (${remarque.length}).`,
      });
      continue;
    }
    draft.remarque = remarque;
    applied.push({ note });
  }

  const contact = applied.length ? carnet.replace(current.id, draft) : current;
  return { contact, applied, rejected };
}

module.exports = { editContact, checkValue };
