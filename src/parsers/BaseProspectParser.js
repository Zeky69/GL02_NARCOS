'use strict';

/**
 * Parseur et sérialiseur du format d'export BaseProspect (SF07, SF08).
 * Écrit à la main d'après la grammaire ABNF du cahier des charges (section 6) :
 *
 *   Fichier    = 1*Domaine "END" [ CRLF ]
 *   Domaine    = "### Domaine :" WSP NomDomaine CRLF 1*Contact
 *   Contact    = Nom CRLF Prenom CRLF Entreprise CRLF Fonction CRLF Email CRLF
 *                Telephone1 CRLF [ Telephone2 CRLF ] [ Remarque CRLF ]
 *
 * Module métier pur (SNF03) : il travaille sur des chaînes, sans console ni disque.
 */

const Contact = require('../core/Contact');
const Carnet = require('../core/Carnet');
const { BaseProspectFormatError } = require('../core/errors');
const {
  MAX_REMARQUE_LENGTH,
  isValidEmail,
  isValidPhone,
  hasControlChars,
  parseRemarque,
} = require('../core/validation');

/** Champs d'un contact dans l'ordre imposé par l'ABNF. */
const FIELD_ORDER = Object.freeze([
  { key: 'Nom', field: 'nom', mandatory: true },
  { key: 'Prénom', field: 'prenom', mandatory: true },
  { key: 'Entreprise', field: 'entreprise', mandatory: true },
  { key: 'Fonction', field: 'fonction', mandatory: true },
  { key: 'Email', field: 'email', mandatory: true },
  { key: 'Téléphone1', field: 'telephone1', mandatory: true },
  { key: 'Téléphone2', field: 'telephone2', mandatory: false },
  { key: 'Remarque', field: 'remarque', mandatory: false },
]);

const KEY_INDEX = new Map(FIELD_ORDER.map((f, i) => [f.key, i]));

/** "### Domaine :" WSP NomDomaine (l'espace avant « : » est toléré absent, cf. SF07 « Nom: »). */
const DOMAIN_REGEX = /^### Domaine ?:[ \t]+(\S.*)$/;
/** "<Clé> :" [ WSP valeur ] */
const FIELD_REGEX = /^(Nom|Prénom|Entreprise|Fonction|Email|Téléphone1|Téléphone2|Remarque) ?:(.*)$/;
const END_REGEX = /^END$/;

const FIELD_LIST_TEXT = FIELD_ORDER.map((f) => `"${f.key} :"`).join(', ');

/**
 * Analyse le contenu d'un fichier BaseProspect.
 *
 * - Erreur de structure (ligne inconnue, champ hors ordre, email/téléphone mal formé,
 *   contenu après END, ...) -> BaseProspectFormatError (chargement annulé, aucun contact gardé).
 * - Petites erreurs (champ obligatoire vide ou absent, remarque > 250 caractères,
 *   remarque non datée, date impossible) -> anomalies non bloquantes.
 * - END absent -> endFound = false (l'appelant demande confirmation à l'utilisateur).
 *
 * @param {string} text contenu du fichier (déjà décodé en UTF-8)
 * @returns {{
 *   contacts: Contact[],
 *   domains: string[],
 *   anomalies: Array<{line:number, contactIndex:number, field:string|null, message:string}>,
 *   endFound: boolean
 * }}
 */
function parse(text) {
  if (typeof text !== 'string') throw new TypeError('parse() attend une chaîne de caractères');
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // BOM UTF-8

  const lines = source.split(/\r?\n/);
  const contacts = [];
  const domains = [];
  const anomalies = [];

  let currentDomain = null;
  let domainContactCount = 0;
  let current = null; // { data, startLine, lastIndex, contactIndex }
  let endLine = null;

  const anomaly = (line, field, message) => {
    anomalies.push({ line, contactIndex: current ? current.contactIndex : contacts.length, field, message });
  };

  const finishContact = () => {
    if (!current) return;
    // Champs obligatoires absents en fin de contact (Téléphone1 manquant, etc.)
    for (let i = current.lastIndex + 1; i < FIELD_ORDER.length; i++) {
      if (FIELD_ORDER[i].mandatory) {
        anomaly(current.startLine, FIELD_ORDER[i].field, `contact incomplet : champ "${FIELD_ORDER[i].key}" absent`);
      }
    }
    contacts.push(new Contact({ ...current.data, domaine: currentDomain }));
    domainContactCount++;
    current = null;
  };

  const requireContactInDomain = (lineNo, found) => {
    if (currentDomain !== null && domainContactCount === 0 && !current) {
      throw new BaseProspectFormatError(lineNo, `"Nom :" (un domaine doit contenir au moins un contact)`, found);
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i].replace(/[ \t]+$/, '');

    // Lignes vides tolérées (ignorées), voir README.
    if (line === '') continue;

    if (endLine !== null) {
      throw new BaseProspectFormatError(lineNo, `fin de fichier (aucun contenu après "END" ligne ${endLine})`, line);
    }

    if (hasControlChars(line)) {
      throw new BaseProspectFormatError(lineNo, 'une ligne sans caractère de contrôle', line);
    }

    // --- Fin de fichier ---
    if (END_REGEX.test(line)) {
      if (currentDomain === null) {
        throw new BaseProspectFormatError(lineNo, '"### Domaine : <nom>" (au moins un domaine avant END)', line);
      }
      requireContactInDomain(lineNo, line);
      finishContact();
      endLine = lineNo;
      continue;
    }

    // --- En-tête de domaine ---
    if (line.startsWith('###')) {
      const m = DOMAIN_REGEX.exec(line);
      if (!m) throw new BaseProspectFormatError(lineNo, '"### Domaine : <nom du domaine>"', line);
      requireContactInDomain(lineNo, line);
      finishContact();
      currentDomain = m[1].trim();
      domainContactCount = 0;
      if (!domains.includes(currentDomain)) domains.push(currentDomain);
      continue;
    }

    // --- Champ d'un contact ---
    const m = FIELD_REGEX.exec(line);
    if (!m) {
      const expected = currentDomain === null
        ? '"### Domaine : <nom du domaine>"'
        : `un champ (${FIELD_LIST_TEXT}), "### Domaine : <nom>" ou "END"`;
      throw new BaseProspectFormatError(lineNo, expected, line);
    }
    if (currentDomain === null) {
      throw new BaseProspectFormatError(lineNo, '"### Domaine : <nom du domaine>" avant le premier contact', line);
    }

    const key = m[1];
    const rest = m[2];
    if (rest !== '' && !/^[ \t]/.test(rest)) {
      throw new BaseProspectFormatError(lineNo, `un espace après "${key} :"`, line);
    }
    const value = rest.trim();
    const index = KEY_INDEX.get(key);
    const spec = FIELD_ORDER[index];

    if (key === 'Nom') {
      finishContact();
      current = { data: {}, startLine: lineNo, lastIndex: -1, contactIndex: contacts.length };
    } else if (!current) {
      throw new BaseProspectFormatError(lineNo, '"Nom :" pour commencer un contact', line);
    } else if (index <= current.lastIndex) {
      throw new BaseProspectFormatError(
        lineNo,
        `"Nom :" pour commencer un nouveau contact (le champ "${key}" est déjà renseigné ou hors ordre)`,
        line,
      );
    }

    // Champs obligatoires sautés entre le précédent et celui-ci -> contact incomplet.
    for (let j = current.lastIndex + 1; j < index; j++) {
      if (FIELD_ORDER[j].mandatory) {
        anomaly(lineNo, FIELD_ORDER[j].field, `contact incomplet : champ "${FIELD_ORDER[j].key}" absent`);
      }
    }
    current.lastIndex = index;

    // Validation de la valeur
    if (value === '') {
      if (spec.mandatory) anomaly(lineNo, spec.field, `contact incomplet : champ "${key}" vide`);
    } else if (spec.field === 'email' && !isValidEmail(value)) {
      throw new BaseProspectFormatError(lineNo, 'une adresse email valide (ex. "Email : prenom.nom@domaine.fr")', line);
    } else if ((spec.field === 'telephone1' || spec.field === 'telephone2') && !isValidPhone(value)) {
      throw new BaseProspectFormatError(lineNo, `un numéro composé de chiffres et d'espaces, éventuellement précédé de "+" (ex. "${key} : 06 12 34 56 78")`, line);
    } else if (spec.field === 'remarque') {
      if (value.length > MAX_REMARQUE_LENGTH) {
        anomaly(lineNo, 'remarque', `remarque trop longue (${value.length} caractères, maximum ${MAX_REMARQUE_LENGTH})`);
      }
      for (const problem of parseRemarque(value).problems) anomaly(lineNo, 'remarque', problem);
    }
    current.data[spec.field] = value;
  }

  // Fin du texte sans END
  if (currentDomain === null) {
    throw new BaseProspectFormatError(Math.max(lines.length, 1), '"### Domaine : <nom du domaine>" (fichier vide ou sans domaine)', '');
  }
  if (endLine === null) {
    requireContactInDomain(lines.length, '');
    finishContact();
  }

  return { contacts, domains, anomalies, endFound: endLine !== null };
}

/** Supprime les retours à la ligne et caractères de contrôle d'une valeur avant écriture. */
function sanitize(value) {
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/ {2,}/g, ' ').trim();
}

function fieldLine(key, value) {
  return value === '' ? `${key} :` : `${key} : ${value}`;
}

/**
 * Formate des contacts selon le format d'export BaseProspect (SF07).
 * Contacts regroupés par domaine (ordre de première apparition), champs dans l'ordre ABNF,
 * Téléphone2 / Remarque omis s'ils sont vides, fin de fichier "END", fins de ligne CRLF.
 *
 * @param {Carnet|Contact[]} source
 * @returns {string}
 */
function serialize(source) {
  let groups;
  if (source instanceof Carnet) {
    groups = source.groupByDomain();
  } else {
    const tmp = new Carnet();
    tmp.addAll(source);
    groups = tmp.groupByDomain();
  }

  const out = [];
  for (const [domain, contacts] of groups) {
    out.push(`### Domaine : ${sanitize(domain) || Carnet.DEFAULT_DOMAIN}`);
    for (const contact of contacts) {
      for (const spec of FIELD_ORDER) {
        const value = sanitize(contact[spec.field]);
        if (!spec.mandatory && value === '') continue;
        out.push(fieldLine(spec.key, value));
      }
    }
  }
  out.push('END');
  return out.join('\r\n') + '\r\n';
}

module.exports = { parse, serialize, FIELD_ORDER };
