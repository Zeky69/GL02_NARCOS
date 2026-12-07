'use strict';

/**
 * Erreurs métier. Elles portent les informations nécessaires à l'affichage
 * (numéro de ligne, chemin, ...) mais n'affichent rien elles-mêmes (SNF03).
 */

/** Ligne non conforme à la grammaire BaseProspect : le chargement est annulé (SF08). */
class BaseProspectFormatError extends Error {
  /**
   * @param {number} line numéro de ligne (1 = première ligne)
   * @param {string} expected ce qui était attendu
   * @param {string} found contenu de la ligne fautive
   */
  constructor(line, expected, found) {
    super(`Ligne ${line} : format invalide. Attendu : ${expected}. Trouvé : "${found}"`);
    this.name = 'BaseProspectFormatError';
    this.line = line;
    this.expected = expected;
    this.found = found;
  }
}

/** Fichier introuvable, illisible ou non écrivable. */
class FileAccessError extends Error {
  constructor(message, path, cause) {
    super(message);
    this.name = 'FileAccessError';
    this.path = path;
    if (cause) this.cause = cause;
  }
}

/** Opération impossible sur un carnet vide (SF07). */
class EmptyCarnetError extends Error {
  constructor(message = 'Le carnet est vide : aucune donnée à sauvegarder.') {
    super(message);
    this.name = 'EmptyCarnetError';
  }
}

/**
 * Des contacts contiennent des valeurs qui rendraient le fichier BaseProspect
 * non conforme (email ou téléphone mal formé) : la sauvegarde est refusée (SNF01).
 */
class InvalidContactsError extends Error {
  /** @param {Array<{id:number, field:string, message:string}>} problems */
  constructor(problems) {
    super(`${problems.length} valeur(s) invalide(s) empêchent une sauvegarde conforme au format BaseProspect.`);
    this.name = 'InvalidContactsError';
    this.problems = problems;
  }
}

/** Fichier vCard non conforme à la grammaire du cahier des charges : l'import est annulé (SF02). */
class ParseError extends Error {
  /**
   * @param {number} line numéro de ligne (1 = première ligne)
   * @param {string} message ce qui ne va pas
   * @param {string} [found] contenu de la ligne fautive
   */
  constructor(line, message, found) {
    super(`Ligne ${line} : ${message}${found ? `. Trouvé : "${found}"` : ''}`);
    this.name = 'ParseError';
    this.line = line;
    this.found = found;
  }
}

/** Aucun contact ne correspond à l'ID demandé. */
class ContactNotFoundError extends Error {
  constructor(id) {
    super(`Aucun contact avec l'ID ${id}.`);
    this.name = 'ContactNotFoundError';
    this.id = id;
  }
}

module.exports = {
  BaseProspectFormatError, FileAccessError, EmptyCarnetError, InvalidContactsError, ContactNotFoundError, ParseError,
};
