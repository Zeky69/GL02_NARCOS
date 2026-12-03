'use strict';

/**
 * Détection et résolution des doublons lors de l'import (SF04).
 * Logique métier pure (SNF03) : aucune entrée/sortie console.
 */

const Contact = require('../core/Contact');

function normText(v) {
  return String(v ?? '').trim().toLowerCase();
}

function normPhone(v) {
  return String(v ?? '').replace(/\s+/g, '').trim();
}

/**
 * Recherche dans le carnet un contact en conflit avec `candidate`.
 * Critères d'égalité exacte (SF04) :
 * - même téléphone (telephone1 ou telephone2)
 * - même email
 * - même combinaison Nom + Prénom
 *
 * @param {import('../core/Carnet')} carnet
 * @param {Contact} candidate
 * @returns {{ existing: Contact, reasons: string[] } | null}
 */
function findDuplicate(carnet, candidate) {
  const candEmail = normText(candidate.email);
  const candNom = normText(candidate.nom);
  const candPrenom = normText(candidate.prenom);
  const candPhones = [normPhone(candidate.telephone1), normPhone(candidate.telephone2)].filter(Boolean);

  for (const existing of carnet.getAll()) {
    const reasons = [];

    const exPhones = [normPhone(existing.telephone1), normPhone(existing.telephone2)].filter(Boolean);
    if (candPhones.some((p) => exPhones.includes(p))) {
      reasons.push('téléphone');
    }

    if (candEmail && normText(existing.email) === candEmail) {
      reasons.push('email');
    }

    if (candNom && candPrenom && normText(existing.nom) === candNom && normText(existing.prenom) === candPrenom) {
      reasons.push('nom et prénom');
    }

    if (reasons.length > 0) {
      return { existing, reasons };
    }
  }

  return null;
}

/**
 * Fusionne deux contacts champ par champ selon les choix fournis (`1` = existant, `2` = entrant).
 * Si un champ n'est pas dans `choices`, on conserve l'existant s'il est non vide, sinon l'entrant.
 *
 * @param {Contact} existing
 * @param {Contact} incoming
 * @param {Record<string, 1|2>} [choices]
 * @returns {Contact}
 */
function mergeContacts(existing, incoming, choices = {}) {
  const merged = { id: existing.id };
  for (const field of Contact.ALL_FIELDS) {
    const choice = choices[field];
    if (choice === 2) {
      merged[field] = incoming[field];
    } else if (choice === 1) {
      merged[field] = existing[field];
    } else {
      merged[field] = existing[field] || incoming[field];
    }
  }
  return new Contact(merged);
}

/**
 * Applique une stratégie de résolution de doublon sur le carnet.
 * @param {import('../core/Carnet')} carnet
 * @param {Contact} existing
 * @param {Contact} incoming
 * @param {'skip'|'overwrite'|'merge'} strategy
 * @param {Record<string, 1|2>} [mergeChoices]
 * @returns {{ action: 'skipped'|'overwritten'|'merged', contact: Contact }}
 */
function resolveDuplicate(carnet, existing, incoming, strategy, mergeChoices = {}) {
  switch (strategy) {
    case 'skip':
      return { action: 'skipped', contact: existing };
    case 'overwrite': {
      const updated = carnet.replace(existing.id, incoming);
      return { action: 'overwritten', contact: updated };
    }
    case 'merge': {
      const merged = mergeContacts(existing, incoming, mergeChoices);
      const updated = carnet.replace(existing.id, merged);
      return { action: 'merged', contact: updated };
    }
    default:
      throw new RangeError(`Stratégie de doublon inconnue : "${strategy}"`);
  }
}

module.exports = {
  findDuplicate,
  mergeContacts,
  resolveDuplicate,
};
