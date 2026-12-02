'use strict';

/**
 * Action CLI de la commande `edit` (SF05).
 * Syntaxe : edit <id> [--set <param> <valeur>]... [--add-note <texte>]...
 */

const { editContact } = require('../../services/EditService');
const { ContactNotFoundError } = require('../../core/errors');
const { parseOptions } = require('../args');
const { formatContact } = require('../format');

const USAGE = 'edit <id> [--set <param> <valeur>]... [--add-note <texte>]...';
const HELP_HINT = `Syntaxe : ${USAGE}\nUtilisez "edit --help" pour plus de détails.`;

const EDIT_OPTIONS = Object.freeze({
  set: { type: 'pair', multiple: true },
  'add-note': { type: 'rest', multiple: true },
});

const EXIT = Object.freeze({ OK: 0, USAGE: 1, NOT_FOUND: 6 });

/**
 * @param {import('../../core/Carnet')} carnet
 * @param {string[]} tokens mots qui suivent « edit » sur la ligne de commande
 * @param {{log:Function, error:Function}} io
 * @param {{today?:Date}} [options]
 * @returns {number} code de sortie
 */
function editAction(carnet, tokens, io, options = {}) {
  const { positionals, options: opts, errors } = parseOptions(tokens, EDIT_OPTIONS);
  const [idText, ...extra] = positionals;

  if (!idText || !/^\d+$/.test(idText)) {
    io.error(idText ? `Erreur : identifiant invalide "${idText}".` : 'Erreur : identifiant du contact manquant.');
    io.error(HELP_HINT);
    return EXIT.USAGE;
  }

  const problems = [...errors];
  if (extra.length) problems.push(`argument(s) inattendu(s) "${extra.join(' ')}" (mettez les valeurs avec espaces entre guillemets ou après --set <param>).`);

  // `--set <param>` sans valeur vide le champ : refusé par EditService si le champ est obligatoire.
  const set = opts.set ?? [];
  const notes = opts['add-note'] ?? [];

  if (!set.length && !notes.length) {
    for (const p of problems) io.error(`Erreur : ${p}`);
    io.error('Erreur : aucune modification demandée (--set ou --add-note).');
    io.error(HELP_HINT);
    return EXIT.USAGE;
  }

  let result;
  try {
    result = editContact(carnet, Number(idText), { set, notes }, options);
  } catch (err) {
    if (err instanceof ContactNotFoundError) {
      io.error(`Erreur : ${err.message}`);
      io.error(HELP_HINT);
      return EXIT.NOT_FOUND;
    }
    throw err;
  }

  for (const p of problems) io.error(`Erreur : ${p} Changement ignoré.`);
  for (const r of result.rejected) io.error(`Erreur (${r.param}) : ${r.reason} Changement ignoré.`);
  if (problems.length || result.rejected.length) io.error('Utilisez "edit --help" pour connaître la syntaxe.');

  if (result.applied.length) {
    io.log(`Contact ID ${result.contact.id} modifié avec succès (${result.applied.length} modification(s)). Pensez à "save" pour l'enregistrer sur disque.`);
  } else {
    io.log('Aucune modification appliquée.');
  }
  io.log(formatContact(result.contact));
  return problems.length || result.rejected.length ? EXIT.USAGE : EXIT.OK;
}

module.exports = { editAction, USAGE, EXIT };
