'use strict';

// Service de vue d'ensemble par domaine avec statistiques et barres ASCII (SF09)
// Aucun affichage direct ici pour respecter la séparation métier / interface

const { normaliserTexte } = require('./ViewService');
const { formatDateFr } = require('./TimelineService');

const MAX_BAR_WIDTH = 22;

// Cherche la date la plus récente dans les remarques d'une liste de contacts
function getDerniereDate(contacts) {
  let maxDate = null;

  for (let i = 0; i < contacts.length; i++) {
    const notes = contacts[i].getNotes();
    for (let j = 0; j < notes.length; j++) {
      const d = notes[j].date;
      if (d && (!maxDate || d.getTime() > maxDate.getTime())) {
        maxDate = d;
      }
    }
  }

  return maxDate;
}

// Construit une barre ASCII de 22 caractères max proportionnelle au maximum
function buildAsciiBar(count, maxCount) {
  if (count <= 0 || maxCount <= 0) {
    return '';
  }
  let longueur = Math.round((count / maxCount) * MAX_BAR_WIDTH);
  // Si un domaine a au moins 1 contact on affiche au moins 1 caractère
  if (longueur < 1) {
    longueur = 1;
  }
  if (longueur > MAX_BAR_WIDTH) {
    longueur = MAX_BAR_WIDTH;
  }
  return '#'.repeat(longueur);
}

// Calcule les statistiques par domaine (filtrables avec --domain)
function getOverview(carnet, options) {
  const opts = options || {};
  const groupes = carnet.groupByDomain();

  // Préparation du filtre --domain s'il est renseigné
  let filtreDomaines = null;
  if (opts.domains !== undefined && opts.domains.length > 0) {
    filtreDomaines = [];
    for (let i = 0; i < opts.domains.length; i++) {
      filtreDomaines.push(normaliserTexte(opts.domains[i]));
    }
  }

  // Domaines demandés qui n'existent pas dans le carnet
  const unknownDomains = [];
  if (filtreDomaines) {
    const connus = [...groupes.keys()].map(normaliserTexte);
    for (let i = 0; i < filtreDomaines.length; i++) {
      if (!connus.includes(filtreDomaines[i])) unknownDomains.push(opts.domains[i]);
    }
  }

  const stats = [];
  let totalContacts = 0;
  let globalLastDate = null;

  // On parcourt les domaines du carnet
  for (const [domaine, contacts] of groupes.entries()) {
    if (filtreDomaines && !filtreDomaines.includes(normaliserTexte(domaine))) {
      continue;
    }

    const lastDate = getDerniereDate(contacts);
    if (lastDate && (!globalLastDate || lastDate.getTime() > globalLastDate.getTime())) {
      globalLastDate = lastDate;
    }

    totalContacts += contacts.length;
    stats.push({
      domain: domaine,
      count: contacts.length,
      percentage: 0,
      lastContactDate: lastDate,
      lastContactFormatted: lastDate ? formatDateFr(lastDate) : '-',
      bar: '',
    });
  }

  // Tri décroissant par nombre de contacts, puis alphabétique en cas d'égalité
  stats.sort(function (a, b) {
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return a.domain.localeCompare(b.domain, 'fr');
  });

  // Calcul du pourcentage arrondi et de la barre ASCII
  const maxCount = stats.length > 0 ? stats[0].count : 0;
  for (let i = 0; i < stats.length; i++) {
    if (totalContacts > 0) {
      stats[i].percentage = Math.round((stats[i].count / totalContacts) * 100);
    }
    stats[i].bar = buildAsciiBar(stats[i].count, maxCount);
  }

  return {
    domains: stats,
    unknownDomains: unknownDomains,
    totalContacts: totalContacts,
    totalDomains: stats.length,
    lastContactDate: globalLastDate,
    lastContactFormatted: globalLastDate ? formatDateFr(globalLastDate) : '-',
  };
}

// Formate la vue d'ensemble en tableau avec barres ASCII et ligne Total
function formatOverview(overview) {
  if (!overview || overview.totalContacts === 0) {
    return 'Aucun contact à analyser pour cette vue d\'ensemble.\nTotal : 0 contact(s) sur 0 domaine(s)';
  }

  // Calcul des largeurs de colonnes pour que le tableau soit bien aligné
  let wDomaine = 'Domaine'.length;
  let wContacts = Math.max('Contacts'.length, String(overview.totalContacts).length);
  const wPourcent = 4; // ex: "100%"
  const wDate = 'Dernier contact'.length;
  const wBarre = MAX_BAR_WIDTH;

  for (let i = 0; i < overview.domains.length; i++) {
    const d = overview.domains[i];
    if (d.domain.length > wDomaine) {
      wDomaine = d.domain.length;
    }
    if (String(d.count).length > wContacts) {
      wContacts = String(d.count).length;
    }
  }

  const lignes = [];

  // En-tête
  const entete = 'Domaine'.padEnd(wDomaine) + ' | '
    + 'Contacts'.padStart(wContacts) + ' | '
    + '%'.padStart(wPourcent) + ' | '
    + 'Dernier contact'.padEnd(wDate) + ' | '
    + 'Répartition';

  const sep = '-'.repeat(wDomaine) + '-+-'
    + '-'.repeat(wContacts) + '-+-'
    + '-'.repeat(wPourcent) + '-+-'
    + '-'.repeat(wDate) + '-+-'
    + '-'.repeat(wBarre);

  lignes.push(entete);
  lignes.push(sep);

  // Une ligne par domaine
  for (let i = 0; i < overview.domains.length; i++) {
    const d = overview.domains[i];
    const pctText = d.percentage + '%';
    const ligne = d.domain.padEnd(wDomaine) + ' | '
      + String(d.count).padStart(wContacts) + ' | '
      + pctText.padStart(wPourcent) + ' | '
      + d.lastContactFormatted.padEnd(wDate) + ' | '
      + d.bar;
    lignes.push(ligne);
  }

  // Ligne de total en bas
  lignes.push(sep);
  const totalLigne = 'Total'.padEnd(wDomaine) + ' | '
    + String(overview.totalContacts).padStart(wContacts) + ' | '
    + '100%'.padStart(wPourcent) + ' | '
    + overview.lastContactFormatted.padEnd(wDate) + ' | '
    + overview.totalDomains + ' domaine(s)';
  lignes.push(totalLigne);

  return lignes.join('\n');
}

module.exports = {
  MAX_BAR_WIDTH,
  getOverview,
  formatOverview,
  buildAsciiBar,
};
