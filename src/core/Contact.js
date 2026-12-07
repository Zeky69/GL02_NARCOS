'use strict';

const { parseRemarque } = require('./validation');

/** Champs obligatoires (SF02, SF03, SF05, ABNF BaseProspect). */
const MANDATORY_FIELDS = Object.freeze(['nom', 'prenom', 'entreprise', 'fonction', 'email', 'telephone1']);

/** Champs optionnels. */
const OPTIONAL_FIELDS = Object.freeze(['telephone2', 'remarque', 'domaine']);

const ALL_FIELDS = Object.freeze([...MANDATORY_FIELDS, ...OPTIONAL_FIELDS]);

/** Libellés lisibles (identiques aux clés du format BaseProspect). */
const FIELD_LABELS = Object.freeze({
  nom: 'Nom',
  prenom: 'Prénom',
  entreprise: 'Entreprise',
  fonction: 'Fonction',
  email: 'Email',
  telephone1: 'Téléphone1',
  telephone2: 'Téléphone2',
  remarque: 'Remarque',
  domaine: 'Domaine',
});

/**
 * Noms de champs acceptés en ligne de commande (--set, --p) -> champ interne.
 * « name » / « surname » suivent l'exemple de SF05 (« --set surname John --set name Doe ») :
 * surname = prénom, name = nom (voir README, écarts au cahier des charges).
 */
const FIELD_ALIASES = Object.freeze({
  nom: 'nom', name: 'nom', lastname: 'nom',
  prenom: 'prenom', 'prénom': 'prenom', surname: 'prenom', firstname: 'prenom',
  entreprise: 'entreprise', company: 'entreprise', org: 'entreprise',
  fonction: 'fonction', function: 'fonction', title: 'fonction', job: 'fonction',
  email: 'email', mail: 'email',
  telephone1: 'telephone1', 'téléphone1': 'telephone1', telephone: 'telephone1', phone: 'telephone1', phone1: 'telephone1', tel: 'telephone1',
  telephone2: 'telephone2', 'téléphone2': 'telephone2', phone2: 'telephone2', tel2: 'telephone2',
  remarque: 'remarque', remarques: 'remarque', note: 'remarque', notes: 'remarque',
  domaine: 'domaine', domain: 'domaine',
});

function normalizeValue(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

/**
 * Un contact (prospect) du carnet.
 * Classe métier pure : aucune entrée/sortie, réutilisable par le futur portail web (SNF03).
 */
class Contact {
  /**
   * @param {object} data champs du contact (clés internes : nom, prenom, ...)
   */
  constructor(data = {}) {
    /** @type {number|null} attribué par le Carnet */
    this.id = data.id ?? null;
    for (const field of ALL_FIELDS) {
      this[field] = normalizeValue(data[field]);
    }
  }

  /** Résout un nom de champ (français, anglais, avec ou sans accent) vers la clé interne. */
  static resolveField(name) {
    if (typeof name !== 'string') return null;
    return FIELD_ALIASES[name.trim().toLowerCase()] ?? null;
  }

  static isMandatory(field) {
    return MANDATORY_FIELDS.includes(field);
  }

  /** @returns {string[]} les champs obligatoires vides. */
  getMissingFields() {
    return MANDATORY_FIELDS.filter((f) => this[f] === '');
  }

  isComplete() {
    return this.getMissingFields().length === 0;
  }

  get fullName() {
    return `${this.nom.toUpperCase()} ${this.prenom}`.trim();
  }

  /** Interactions datées extraites du champ Remarque (utile pour SF06 / SF09). */
  getNotes() {
    return parseRemarque(this.remarque).notes;
  }

  /** Copie indépendante (l'id est conservé). */
  clone() {
    return new Contact(this.toJSON());
  }

  toJSON() {
    const out = { id: this.id };
    for (const field of ALL_FIELDS) out[field] = this[field];
    return out;
  }
}

Contact.MANDATORY_FIELDS = MANDATORY_FIELDS;
Contact.OPTIONAL_FIELDS = OPTIONAL_FIELDS;
Contact.ALL_FIELDS = ALL_FIELDS;
Contact.FIELD_LABELS = FIELD_LABELS;
Contact.FIELD_ALIASES = FIELD_ALIASES;

module.exports = Contact;
