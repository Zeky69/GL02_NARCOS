'use strict';

/**
 * Actions CLI des commandes `load` (SF08) et `save` (SF07).
 * Seule couche qui affiche et dialogue avec l'utilisateur ; la logique est dans
 * src/services/StorageService.js (SNF03). À brancher dans src/cli/index.js (Caporal.js).
 *
 * Chaque action retourne un code de sortie (0 = succès).
 */

const { loadFile, saveFile } = require('../../services/StorageService');
const {
  BaseProspectFormatError,
  FileAccessError,
  EmptyCarnetError,
  InvalidContactsError,
} = require('../../core/errors');
const { askYesNo } = require('../prompt');

const EXIT = Object.freeze({ OK: 0, CANCELLED: 0, FILE_ERROR: 2, FORMAT_ERROR: 3, EMPTY: 4, INVALID_DATA: 5 });

const defaultIO = {
  log: (...a) => console.log(...a),
  error: (...a) => console.error(...a),
  confirm: askYesNo,
};

/**
 * `load <fichier>` : charge un fichier BaseProspect dans le carnet.
 * @param {string} file
 * @param {import('../../core/Carnet')} carnet
 * @param {object} [options] { beforeAdd } transmis à StorageService.loadFile (doublons, SF04)
 * @param {object} [io] { log, error, confirm } — injectable pour les tests
 */
async function loadAction(file, carnet, options = {}, io = defaultIO) {
  try {
    const result = await loadFile(file, carnet, {
      beforeAdd: options.beforeAdd,
      confirmForceLoad: async ({ contactCount }) => {
        io.error(`Attention : balise END absente, le fichier "${file}" est sûrement tronqué (${contactCount} contact(s) lus).`);
        return io.confirm('Forcer quand même le chargement ?');
      },
    });

    if (result.status === 'cancelled') {
      io.log('Chargement annulé : aucun contact ajouté.');
      return EXIT.CANCELLED;
    }

    io.log(`Chargement terminé : ${result.added.length} contact(s) ajouté(s), ${result.domains.length} domaine(s) (${result.domains.join(', ')}).`);
    if (result.notAdded > 0) io.log(`${result.notAdded} contact(s) non ajouté(s) (doublons).`);
    if (result.anomalies.length) {
      io.log(`${result.anomalies.length} anomalie(s) détectée(s) :`);
      for (const a of result.anomalies) {
        const who = a.id !== null ? `contact ID ${a.id}` : 'contact non ajouté';
        io.log(`  - ligne ${a.line} (${who}) : ${a.message}`);
      }
    }
    return EXIT.OK;
  } catch (err) {
    if (err instanceof BaseProspectFormatError) {
      io.error(`Erreur de format : ${err.message}`);
      io.error('Chargement annulé : aucun contact n\'a été enregistré.');
      return EXIT.FORMAT_ERROR;
    }
    if (err instanceof FileAccessError) {
      io.error(`Erreur : ${err.message}`);
      return EXIT.FILE_ERROR;
    }
    throw err;
  }
}

/**
 * `save [--path <chemin>]` : sauvegarde le carnet au format BaseProspect.
 * @param {import('../../core/Carnet')} carnet
 * @param {{path?:string, onSaved?:(result)=>void}} [options] onSaved est appelé après une écriture réussie
 * @param {object} [io]
 */
async function saveAction(carnet, options = {}, io = defaultIO) {
  try {
    const result = await saveFile(carnet, options.path, {
      confirmWrite: async ({ path, exists, contactCount, domains, warnings }) => {
        for (const w of warnings) io.log(`Avertissement (contact ID ${w.id}) : ${w.message}`);
        const action = exists ? 'remplacer le fichier existant' : 'créer le fichier';
        return io.confirm(`Sauvegarder ${contactCount} contact(s) (${domains.length} domaine(s)) et ${action} "${path}" ?`);
      },
    });
    if (result.status === 'cancelled') {
      io.log('Sauvegarde annulée : aucun fichier écrit.');
      return EXIT.CANCELLED;
    }
    io.log(`Sauvegarde réussie : ${result.contactCount} contact(s) enregistré(s) dans ${result.path}`);
    if (options.onSaved) options.onSaved(result);
    return EXIT.OK;
  } catch (err) {
    if (err instanceof EmptyCarnetError) {
      io.error(`${err.message} Utilisez d'abord "load" ou "import".`);
      return EXIT.EMPTY;
    }
    if (err instanceof InvalidContactsError) {
      io.error(`Sauvegarde refusée : ${err.message}`);
      for (const p of err.problems) io.error(`  - contact ID ${p.id} : ${p.message}`);
      io.error('Corrigez ces valeurs avec la commande "edit" puis relancez "save".');
      return EXIT.INVALID_DATA;
    }
    if (err instanceof FileAccessError) {
      io.error(`Erreur : ${err.message}`);
      return EXIT.FILE_ERROR;
    }
    throw err;
  }
}

module.exports = { loadAction, saveAction, EXIT };
