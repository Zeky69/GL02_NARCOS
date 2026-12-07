'use strict';

/**
 * Découpage d'une ligne de commande et lecture des options.
 *
 * Caporal.js gère les commandes, l'aide et les arguments obligatoires, mais ne sait pas
 * lire certaines syntaxes du cahier des charges : options à deux valeurs
 * (`--set <param> <valeur>`, `--interval <nb1> [nb2]`), options répétées,
 * option longue d'une lettre (`--p`) ou valeurs avec espaces (`--p name, John`).
 * Ce module lit donc les options à partir des mots bruts de la ligne.
 */

/**
 * Découpe une ligne en mots, en respectant les guillemets simples et doubles.
 * @param {string} line
 * @returns {string[]}
 * @throws {Error} guillemet non fermé
 */
function tokenize(line) {
  const tokens = [];
  let current = '';
  let inToken = false;
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === '\\' && quote === '"' && (line[i + 1] === '"' || line[i + 1] === '\\')) {
        current += line[++i];
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
    } else if (/\s/.test(ch)) {
      if (inToken) tokens.push(current);
      current = '';
      inToken = false;
    } else {
      current += ch;
      inToken = true;
    }
  }
  if (quote) throw new Error(`Guillemet ${quote} non fermé.`);
  if (inToken) tokens.push(current);
  return tokens;
}

/**
 * Lit les options d'une commande.
 *
 * Types de valeur :
 * - 'flag' : pas de valeur (ex. --all)
 * - 'one'  : un seul mot (ex. --order desc)
 * - 'rest' : tous les mots jusqu'à la prochaine option, joints par un espace
 *            (ex. --add-note Appel de relance)
 * - 'pair' : un mot (le paramètre) puis la suite comme 'rest' (ex. --set fonction Directeur commercial)
 * - 'list' : tous les mots jusqu'à la prochaine option, sous forme de tableau (ex. --interval 2 5)
 *
 * @param {string[]} tokens mots après le nom de la commande
 * @param {Record<string, {type:string, aliases?:string[], multiple?:boolean}>} spec
 * @returns {{ positionals: string[], options: Record<string, any>, errors: string[] }}
 */
function parseOptions(tokens, spec) {
  const byNotation = new Map();
  for (const [name, def] of Object.entries(spec)) {
    for (const notation of [`--${name}`, ...(def.aliases ?? [])]) byNotation.set(notation, name);
  }
  const isOption = (t) => byNotation.has(t);
  // Une valeur s'arrête à la prochaine option, connue ou non (« --xxx »).
  const isBoundary = (t) => isOption(t) || /^--[A-Za-z]/.test(t);

  const positionals = [];
  const options = {};
  const errors = [];

  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (!isOption(token)) {
      if (/^--?[A-Za-z]/.test(token)) errors.push(`option "${token}" non reconnue.`);
      else positionals.push(token);
      i++;
      continue;
    }
    const name = byNotation.get(token);
    const def = spec[name];
    i++;
    const words = [];
    if (def.type !== 'flag') {
      const limit = def.type === 'one' ? 1 : Infinity;
      while (i < tokens.length && words.length < limit && !isBoundary(tokens[i])) words.push(tokens[i++]);
    }

    let value;
    switch (def.type) {
      case 'flag':
        value = true;
        break;
      case 'one':
        if (!words.length) { errors.push(`l'option ${token} attend une valeur.`); continue; }
        [value] = words;
        break;
      case 'rest':
        if (!words.length) { errors.push(`l'option ${token} attend une valeur.`); continue; }
        value = words.join(' ');
        break;
      case 'pair':
        if (!words.length) { errors.push(`l'option ${token} attend un paramètre et une valeur.`); continue; }
        value = { param: words[0], value: words.slice(1).join(' ') };
        break;
      case 'list':
        if (!words.length) { errors.push(`l'option ${token} attend une valeur.`); continue; }
        value = words;
        break;
      default:
        throw new Error(`Type d'option inconnu : ${def.type}`);
    }

    if (def.multiple) (options[name] ??= []).push(value);
    else if (name in options) errors.push(`l'option ${token} est donnée plusieurs fois.`);
    else options[name] = value;
  }
  return { positionals, options, errors };
}

/** "1, 2,3" -> [1, 2, 3] ; null si une valeur n'est pas un entier positif. */
function parseIdList(text) {
  const parts = String(text).split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length || parts.some((p) => !/^\d+$/.test(p))) return null;
  return parts.map(Number);
}

/** "A, B" -> ['A', 'B'] */
function parseNameList(text) {
  return String(text).split(',').map((s) => s.trim()).filter(Boolean);
}

module.exports = { tokenize, parseOptions, parseIdList, parseNameList };
