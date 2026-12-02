'use strict';

const Contact = require('./Contact');

/** Domaine utilisé pour les contacts sans domaine (ex. importés d'une vCard sans CATEGORIES). */
const DEFAULT_DOMAIN = 'Non classé';

/**
 * Carnet de contacts en mémoire.
 * Les IDs sont séquentiels (1, 2, 3, ...), attribués dans l'ordre d'ajout
 * et jamais réutilisés, même après suppression (ID = « numéro unique », glossaire).
 * Classe métier pure (SNF03) : aucun affichage, aucune lecture/écriture disque.
 */
class Carnet {
  constructor() {
    /** @type {Map<number, Contact>} — Map : accès O(1) par ID et ordre d'insertion conservé (SNF02). */
    this._contacts = new Map();
    this._nextId = 1;
    this._revision = 0;
  }

  /** Compteur incrémenté à chaque modification (permet de savoir s'il reste des changements non sauvegardés). */
  get revision() {
    return this._revision;
  }

  get size() {
    return this._contacts.size;
  }

  isEmpty() {
    return this._contacts.size === 0;
  }

  /**
   * Ajoute un contact et lui attribue le prochain ID.
   * @param {Contact|object} contactOrData
   * @returns {Contact} le contact stocké (avec son id)
   */
  add(contactOrData) {
    const contact = contactOrData instanceof Contact ? contactOrData.clone() : new Contact(contactOrData);
    contact.id = this._nextId++;
    this._contacts.set(contact.id, contact);
    this._revision++;
    return contact;
  }

  /** Ajoute plusieurs contacts dans l'ordre. @returns {Contact[]} */
  addAll(list) {
    return list.map((c) => this.add(c));
  }

  has(id) {
    return this._contacts.has(Number(id));
  }

  /** @returns {Contact|undefined} */
  get(id) {
    return this._contacts.get(Number(id));
  }

  /** Tous les contacts, triés par ID croissant. */
  getAll() {
    return [...this._contacts.values()];
  }

  /** Contacts correspondant aux IDs demandés (IDs inconnus ignorés), dans l'ordre demandé. */
  getByIds(ids) {
    return ids.map((id) => this.get(id)).filter(Boolean);
  }

  /**
   * Remplace un contact existant en conservant son ID (utile pour « overwrite », SF04).
   * @returns {Contact}
   */
  replace(id, contactOrData) {
    const key = Number(id);
    if (!this._contacts.has(key)) throw new RangeError(`Aucun contact avec l'ID ${id}`);
    const contact = contactOrData instanceof Contact ? contactOrData.clone() : new Contact(contactOrData);
    contact.id = key;
    this._contacts.set(key, contact);
    this._revision++;
    return contact;
  }

  /** @returns {boolean} true si un contact a été supprimé. */
  remove(id) {
    const removed = this._contacts.delete(Number(id));
    if (removed) this._revision++;
    return removed;
  }

  clear() {
    this._contacts.clear();
    this._nextId = 1;
    this._revision++;
  }

  /** Domaines présents, dans l'ordre de première apparition. */
  getDomains() {
    return [...this.groupByDomain().keys()];
  }

  /**
   * Regroupe les contacts par domaine (ordre de première apparition, contacts triés par ID).
   * Les contacts sans domaine sont rangés dans « Non classé ».
   * @returns {Map<string, Contact[]>}
   */
  groupByDomain() {
    const groups = new Map();
    for (const contact of this._contacts.values()) {
      const domain = contact.domaine || DEFAULT_DOMAIN;
      if (!groups.has(domain)) groups.set(domain, []);
      groups.get(domain).push(contact);
    }
    return groups;
  }
}

Carnet.DEFAULT_DOMAIN = DEFAULT_DOMAIN;

module.exports = Carnet;
