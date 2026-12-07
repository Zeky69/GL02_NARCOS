'use strict';

const Contact = require('../core/Contact');

/**
 * Fiche détaillée d'un contact, avec l'historique des remarques (sortie de SF05).
 * @param {Contact} contact
 * @returns {string}
 */
function formatContact(contact) {
  const width = Math.max(...Contact.ALL_FIELDS.map((f) => Contact.FIELD_LABELS[f].length));
  const lines = [`Contact ID ${contact.id} : ${contact.fullName}`];
  for (const field of Contact.ALL_FIELDS) {
    if (field === 'remarque') continue;
    const value = contact[field] || (Contact.isMandatory(field) ? '(manquant)' : '-');
    lines.push(`  ${Contact.FIELD_LABELS[field].padEnd(width)} : ${value}`);
  }
  const notes = contact.getNotes();
  lines.push(`  Historique des remarques (${notes.length}) :`);
  if (!notes.length) lines.push('    (aucune remarque)');
  for (const note of notes) {
    lines.push(note.dateText ? `    [${note.dateText}] ${note.text}` : `    ${note.text}`);
  }
  return lines.join('\n');
}

module.exports = { formatContact };
