'use strict';

/**
 * Parseur et sérialiseur manuel vCard 4.0 (SF02, SF03).
 * Conforme à la grammaire ABNF vCard du cahier des charges (RFC 6350 et RFC 6868).
 * Logique métier pure (SNF03) : aucune entrée/sortie console.
 */

const Contact = require('../core/Contact');
const { ParseError } = require('../core/errors');

/**
 * Déplie les lignes repliées selon la RFC 6350 (CRLF ou LF suivi d'un espace ou d'une tabulation)
 * et conserve le numéro de ligne d'origine pour les messages d'erreur.
 */
function unfoldLines(text) {
  const normalized = text.replace(/^\uFEFF/, '');
  const rawLines = normalized.split(/\r\n|\n|\r/);
  const unfolded = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1].text += line.slice(1);
    } else {
      unfolded.push({ lineNo: i + 1, text: line });
    }
  }
  return unfolded;
}

/** Décode les séquences échappées d'une valeur texte vCard (RFC 6350). */
function unescapeVCardText(value) {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\;/g, ';')
    .replace(/\\,/g, ',')
    .replace(/\\\\/g, '\\');
}

/** Échappe une valeur texte pour l'export vCard (RFC 6350). */
function escapeVCardText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** Décode les séquences RFC 6868 (^n, ^^, ^') dans les valeurs de paramètres. */
function decodeParamValue(value) {
  return value
    .replace(/\^n/g, '\n')
    .replace(/\^'/g, '"')
    .replace(/\^\^/g, '^');
}

/**
 * Découpe une ligne vCard `PROP;PARAM=VAL:VALUE` en respectant les guillemets
 * et les échappements `\:`.
 */
function parseContentLine(line, lineNo) {
  let inQuotes = false;
  let colonIdx = -1;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ':' && !inQuotes) {
      colonIdx = i;
      break;
    }
  }

  if (colonIdx === -1) {
    throw new ParseError(lineNo, "':' attendu dans la propriété vCard", line);
  }

  const left = line.slice(0, colonIdx);
  const rawValue = line.slice(colonIdx + 1);
  const parts = left.split(';');
  const propName = parts[0].trim().toUpperCase();

  if (!/^[A-Z0-9-]+$/.test(propName)) {
    throw new ParseError(lineNo, `nom de propriété vCard invalide ("${parts[0]}")`, line);
  }

  const params = {};
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    const eq = seg.indexOf('=');
    if (eq > 0) {
      const pName = seg.slice(0, eq).trim().toUpperCase();
      let pVal = seg.slice(eq + 1).trim();
      if (pVal.startsWith('"') && pVal.endsWith('"') && pVal.length >= 2) {
        pVal = pVal.slice(1, -1);
      }
      params[pName] = decodeParamValue(pVal);
    }
  }

  return { name: propName, params, value: rawValue };
}

/** Découpe une valeur structurée (ex. `N:Nom;Prenom;;;`) sur `;` non échappés. */
function splitUnescapedSemicolons(value) {
  const parts = [];
  let current = '';
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\' && i + 1 < value.length) {
      current += value[i] + value[i + 1];
      i++;
    } else if (value[i] === ';') {
      parts.push(unescapeVCardText(current));
      current = '';
    } else {
      current += value[i];
    }
  }
  parts.push(unescapeVCardText(current));
  return parts;
}

/**
 * Analyse le contenu d'un fichier `.vcf` (vCard 4.0).
 * @param {string} content
 * @returns {{ contacts: Contact[] }}
 * @throws {ParseError} si la structure vCard est invalide
 */
function parse(content) {
  if (typeof content !== 'string') {
    throw new ParseError(1, 'contenu vCard attendu sous forme de chaîne UTF-8');
  }

  const lines = unfoldLines(content);
  const contacts = [];

  let inCard = false;
  let cardStartLine = 0;
  let hasVersion = false;
  let current = null;
  let fnFallback = '';

  for (const { lineNo, text } of lines) {
    const trimmed = text.trim();
    if (trimmed === '') continue;

    const { name, value } = parseContentLine(trimmed, lineNo);

    if (!inCard) {
      if (name === 'BEGIN' && value.trim().toUpperCase() === 'VCARD') {
        inCard = true;
        cardStartLine = lineNo;
        hasVersion = false;
        fnFallback = '';
        current = {
          nom: '',
          prenom: '',
          entreprise: '',
          fonction: '',
          email: '',
          telephone1: '',
          telephone2: '',
          remarque: '',
          domaine: '',
        };
      } else {
        throw new ParseError(lineNo, 'BEGIN:VCARD attendu', text);
      }
      continue;
    }

    if (name === 'END' && value.trim().toUpperCase() === 'VCARD') {
      if (!hasVersion) {
        throw new ParseError(cardStartLine, 'propriété VERSION:4.0 manquante dans la vCard');
      }
      // Si N est absent mais FN présent, on déduit prénom / nom depuis FN
      if (!current.nom && !current.prenom && fnFallback) {
        const tokens = fnFallback.trim().split(/\s+/);
        if (tokens.length === 1) {
          current.nom = tokens[0];
        } else {
          current.prenom = tokens.slice(0, -1).join(' ');
          current.nom = tokens[tokens.length - 1];
        }
      }
      contacts.push(new Contact(current));
      inCard = false;
      current = null;
      continue;
    }

    switch (name) {
      case 'VERSION': {
        const ver = value.trim();
        if (ver !== '4.0') {
          throw new ParseError(lineNo, `VERSION:4.0 attendue (reçu "${ver}")`, text);
        }
        hasVersion = true;
        break;
      }
      case 'FN':
        fnFallback = unescapeVCardText(value).trim();
        break;
      case 'N': {
        const parts = splitUnescapedSemicolons(value);
        current.nom = (parts[0] || '').trim();
        current.prenom = (parts[1] || '').trim();
        break;
      }
      case 'ORG':
        current.entreprise = unescapeVCardText(value).split(';')[0].trim();
        break;
      case 'TITLE':
        current.fonction = unescapeVCardText(value).trim();
        break;
      case 'EMAIL':
        if (!current.email) current.email = unescapeVCardText(value).trim();
        break;
      case 'TEL': {
        const tel = unescapeVCardText(value).trim();
        if (!current.telephone1) current.telephone1 = tel;
        else if (!current.telephone2) current.telephone2 = tel;
        break;
      }
      case 'CATEGORIES': {
        const cats = unescapeVCardText(value).split(',').map((s) => s.trim()).filter(Boolean);
        if (cats.length > 0 && !current.domaine) current.domaine = cats[0];
        break;
      }
      case 'NOTE': {
        const note = unescapeVCardText(value).trim();
        if (note) {
          current.remarque = current.remarque ? `${current.remarque}; ${note}` : note;
        }
        break;
      }
      default:
        // Propriétés vCard secondaires ignorées sans erreur
        break;
    }
  }

  if (inCard) {
    throw new ParseError(cardStartLine, 'END:VCARD manquant pour fermer la fiche vCard');
  }

  if (contacts.length === 0) {
    throw new ParseError(1, 'aucune fiche vCard trouvée dans le fichier');
  }

  return { contacts };
}

/**
 * Sérialise une liste de contacts au format vCard 4.0 (CRLF).
 * @param {Contact[]} contacts
 * @returns {string}
 */
function serialize(contacts) {
  const CRLF = '\r\n';
  const blocks = [];

  for (const c of contacts) {
    const lines = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      `FN:${escapeVCardText(`${c.prenom} ${c.nom}`.trim())}`,
      `N:${escapeVCardText(c.nom)};${escapeVCardText(c.prenom)};;;`,
    ];

    if (c.entreprise) lines.push(`ORG:${escapeVCardText(c.entreprise)}`);
    if (c.fonction) lines.push(`TITLE:${escapeVCardText(c.fonction)}`);
    if (c.email) lines.push(`EMAIL;TYPE=work:${escapeVCardText(c.email)}`);
    if (c.telephone1) lines.push(`TEL;TYPE=cell:${escapeVCardText(c.telephone1)}`);
    if (c.telephone2) lines.push(`TEL;TYPE=work:${escapeVCardText(c.telephone2)}`);
    if (c.domaine) lines.push(`CATEGORIES:${escapeVCardText(c.domaine)}`);
    if (c.remarque) lines.push(`NOTE:${escapeVCardText(c.remarque)}`);

    lines.push('END:VCARD');
    blocks.push(lines.join(CRLF));
  }

  return blocks.join(CRLF) + CRLF;
}

module.exports = {
  parse,
  serialize,
  unescapeVCardText,
  escapeVCardText,
};
