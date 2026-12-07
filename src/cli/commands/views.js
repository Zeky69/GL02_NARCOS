'use strict';

// Actions CLI pour les commandes list (SF01), timeline (SF06) et overview (SF09)
// On passe par l'objet io pour tout l'affichage pour que ça marche dans le shell

const { getContacts, formatContactTable, formatTotal } = require('../../services/ViewService');
const { getTimeline, formatTimeline } = require('../../services/TimelineService');
const { getOverview, formatOverview } = require('../../services/OverviewService');
const { ContactNotFoundError } = require('../../core/errors');

const LIST_USAGE = 'list [--all | --ids <id1,id2,...> | --interval <nb1> [nb2]] [--domain <d1,d2>] [--p <champ>,<texte>]';
const TIMELINE_USAGE = 'timeline (--id <id> | --all) [--order asc|desc]';

const defaultIO = {
  log: function (msg) { console.log(msg); },
  error: function (msg) { console.error(msg); },
};

// Action de la commande `list`
function listAction(carnet, options, io) {
  const out = io || defaultIO;
  const result = getContacts(carnet, options);

  if (result.error) {
    out.error('Erreur : ' + result.error);
    out.error('Syntaxe : ' + LIST_USAGE);
    out.error('Utilisez "list --help" pour la documentation complète.');
    return 1;
  }

  // On prévient si certains IDs demandés n'existent pas dans le carnet
  if (result.missingIds.length > 0) {
    out.log('Avertissement : identifiant(s) introuvable(s) : ' + result.missingIds.join(', '));
  }

  if (carnet.isEmpty()) {
    out.log('Le carnet est vide.');
    out.log(formatTotal(0));
    return 0;
  }

  out.log(formatContactTable(result.contacts));
  return 0;
}

// Action de la commande `timeline`
function timelineAction(carnet, options, io) {
  const out = io || defaultIO;
  let result;

  try {
    result = getTimeline(carnet, options);
  } catch (err) {
    if (err instanceof ContactNotFoundError) {
      out.error('Erreur : ' + err.message);
      out.error('Syntaxe : ' + TIMELINE_USAGE);
      out.error('Utilisez "timeline --help" pour la documentation complète.');
      return 6;
    }
    throw err;
  }

  if (result.error) {
    out.error('Erreur : ' + result.error);
    out.error('Syntaxe : ' + TIMELINE_USAGE);
    out.error('Utilisez "timeline --help" pour la documentation complète.');
    return 1;
  }

  if (carnet.isEmpty()) {
    out.log('Le carnet est vide.');
    out.log('Total : 0 interaction(s) répertoriée(s)');
    return 0;
  }

  out.log(formatTimeline(result));
  return 0;
}

// Action de la commande `overview`
function overviewAction(carnet, options, io) {
  const out = io || defaultIO;

  if (carnet.isEmpty()) {
    out.error('Erreur : le carnet est vide, aucune vue d\'ensemble à afficher.');
    out.error('Chargez d\'abord un fichier avec "load" ou "import".');
    return 1;
  }

  const result = getOverview(carnet, options);
  if (result.unknownDomains.length > 0) {
    out.log('Avertissement : domaine(s) inconnu(s) ignoré(s) : ' + result.unknownDomains.join(', '));
  }
  out.log(formatOverview(result));
  return 0;
}

module.exports = {
  listAction,
  timelineAction,
  overviewAction,
};
