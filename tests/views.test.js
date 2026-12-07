'use strict';

// Tests unitaires et CLI pour les services de consultation (SF01, SF06, SF09, SNF02)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Carnet = require('../src/core/Carnet');
const { ContactNotFoundError } = require('../src/core/errors');
const { loadFile } = require('../src/services/StorageService');
const { getContacts, formatContactTable } = require('../src/services/ViewService');
const { getTimeline, formatTimeline } = require('../src/services/TimelineService');
const { getOverview, formatOverview, buildAsciiBar, MAX_BAR_WIDTH } = require('../src/services/OverviewService');
const { listAction, timelineAction, overviewAction } = require('../src/cli/commands/views');
const { createApp } = require('../src/cli/app');

const DATA_DIR = path.join(__dirname, '..', 'data');

// Crée un faux objet io pour récupérer ce qui est affiché sans écrire dans le terminal
function makeFakeIO() {
  const out = [];
  const err = [];
  return {
    out: out,
    err: err,
    log: function (msg) { out.push(msg); },
    error: function (msg) { err.push(msg); },
    ask: async function () { return null; },
    confirm: async function () { return false; },
  };
}

// Prépare un petit carnet avec plusieurs domaines et remarques datées
function makeSampleCarnet() {
  const carnet = new Carnet();
  carnet.addAll([
    {
      nom: 'LEFÈVRE',
      prenom: 'Julie',
      entreprise: 'Saveurs Locales',
      fonction: 'Directrice commerciale',
      email: 'julie.lefevre@saveurs.fr',
      telephone1: '07 00 00 68 61',
      domaine: 'Électricité',
      remarque: '05/07/24 : Premier appel; 14/03/2025 : Rendez-vous fixé',
    },
    {
      nom: 'MARTIN',
      prenom: 'Camille',
      entreprise: 'Sodexim',
      fonction: 'Responsable technique',
      email: 'camille.martin@sodexim.fr',
      telephone1: '07 01 00 02 17',
      domaine: 'Informatique',
      remarque: '06/04/23 : Contrat signé',
    },
    {
      nom: 'PETIT',
      prenom: 'Chloé',
      entreprise: 'infoTel',
      fonction: 'Comptable',
      email: 'chloe.petit@infotel.fr',
      telephone1: '07 03 00 92 08',
      domaine: 'Informatique',
      remarque: '20/09/2024 : Devis envoyé; 01/02/24 - Relance mail',
    },
    {
      nom: 'DURAND',
      prenom: 'Paul',
      entreprise: 'BTP Services',
      fonction: 'Artisan',
      email: 'paul.durand@btp.fr',
      telephone1: '06 11 22 33 44',
      domaine: '',
      remarque: 'Note sans date; 31/02/23 : date impossible',
    },
    {
      nom: 'ROBERT',
      prenom: 'Léa',
      entreprise: 'NetPro',
      fonction: 'Gérante',
      email: 'lea.robert@netpro.fr',
      telephone1: '06 08 00 13 86',
      domaine: 'Électricité',
      remarque: '',
    },
  ]);
  return carnet;
}

// ================================================================ SF01 : ViewService
test('ViewService : sélection par défaut, --all, --ids et --interval', function () {
  const carnet = makeSampleCarnet();

  // Sans option, tout le carnet est renvoyé
  const rDefault = getContacts(carnet, {});
  assert.equal(rDefault.error, null);
  assert.equal(rDefault.contacts.length, 5);

  // Avec --all
  const rAll = getContacts(carnet, { all: true });
  assert.equal(rAll.error, null);
  assert.equal(rAll.contacts.length, 5);

  // Avec --ids (doublon dans la liste + un ID qui n'existe pas)
  const rIds = getContacts(carnet, { ids: [3, 1, 3, 99] });
  assert.equal(rIds.error, null);
  assert.deepEqual(rIds.contacts.map(function (c) { return c.id; }), [3, 1]);
  assert.deepEqual(rIds.missingIds, [99]);

  // Avec --interval à 1 borne (1 à 3) et à 2 bornes (2 à 4)
  const rInt1 = getContacts(carnet, { interval: [3] });
  assert.equal(rInt1.error, null);
  assert.deepEqual(rInt1.contacts.map(function (c) { return c.id; }), [1, 2, 3]);

  const rInt2 = getContacts(carnet, { interval: [2, 4] });
  assert.equal(rInt2.error, null);
  assert.deepEqual(rInt2.contacts.map(function (c) { return c.id; }), [2, 3, 4]);
});

test('ViewService : sélecteurs exclusifs et intervalle invalide refusés', function () {
  const carnet = makeSampleCarnet();

  const r1 = getContacts(carnet, { all: true, ids: [1, 2] });
  assert.ok(r1.error);
  assert.match(r1.error, /exclusives/);

  const r2 = getContacts(carnet, { ids: [1], interval: [1, 3] });
  assert.ok(r2.error);

  const r3 = getContacts(carnet, { all: true, interval: [1, 3] });
  assert.ok(r3.error);

  const rBadInt = getContacts(carnet, { interval: [4, 2] });
  assert.ok(rBadInt.error);
  assert.match(rBadInt.error, /Intervalle invalide/);

  const rZeroInt = getContacts(carnet, { interval: [0, 2] });
  assert.ok(rZeroInt.error);
});

test('ViewService : filtres --domain et --p cumulables', function () {
  const carnet = makeSampleCarnet();

  // Filtre domaine insensible à la casse et aux accents
  const rDom = getContacts(carnet, { domains: ['electricite'] });
  assert.equal(rDom.error, null);
  assert.deepEqual(rDom.contacts.map(function (c) { return c.id; }), [1, 5]);

  // Filtre domaine sur "Non classé" pour un contact sans domaine
  const rNonClasse = getContacts(carnet, { domains: ['Non classé'] });
  assert.deepEqual(rNonClasse.contacts.map(function (c) { return c.id; }), [4]);

  // Filtre --p avec alias de champ (name, phone, entreprise)
  const rNom = getContacts(carnet, { p: { field: 'name', text: 'lefevre' } });
  assert.equal(rNom.error, null);
  assert.deepEqual(rNom.contacts.map(function (c) { return c.id; }), [1]);

  const rTel = getContacts(carnet, { p: { field: 'phone', text: '070300' } });
  assert.equal(rTel.error, null);
  assert.deepEqual(rTel.contacts.map(function (c) { return c.id; }), [3]);

  // Cumul --interval + --domain + --p
  const rCumul = getContacts(carnet, {
    interval: [1, 4],
    domains: ['Informatique', 'Électricité'],
    p: { field: 'entreprise', text: 'infotel' },
  });
  assert.equal(rCumul.error, null);
  assert.deepEqual(rCumul.contacts.map(function (c) { return c.id; }), [3]);

  // Champ inconnu ou texte vide refusé
  const rBadField = getContacts(carnet, { p: { field: 'ville', text: 'Troyes' } });
  assert.ok(rBadField.error);
  assert.match(rBadField.error, /inconnu/);

  const rEmptyText = getContacts(carnet, { p: { field: 'nom', text: '   ' } });
  assert.ok(rEmptyText.error);
});

test('ViewService : formatContactTable affiche le tableau et le compteur Total', function () {
  const carnet = makeSampleCarnet();
  const res = getContacts(carnet, { ids: [1, 4] });
  const table = formatContactTable(res.contacts);

  // Colonnes de la maquette SF01 : ID, Nom et Prénom, Entreprise, Fonction, Email, Téléphone
  assert.match(table.split('\n')[0], /^ID \| Nom et Prénom +\| Entreprise +\| Fonction +\| Email +\| Téléphone/);
  assert.match(table, /LEFÈVRE Julie/);
  assert.match(table, /Total : 2 contact\(s\) affiché\(s\) \[Page 1\/1\]/);

  const emptyTable = formatContactTable([]);
  assert.match(emptyTable, /Total : 0 contact\(s\) affiché\(s\) \[Page 1\/1\]/);
});

// ================================================================ SF06 : TimelineService
test('TimelineService : chronologie d\'un contact (--id) en ordre desc et asc', function () {
  const carnet = makeSampleCarnet();

  // Par défaut : desc (du plus récent au plus ancien)
  const rDesc = getTimeline(carnet, { id: 1, order: 'desc' });
  assert.equal(rDesc.error, null);
  assert.equal(rDesc.events.length, 2);
  assert.equal(rDesc.events[0].dateFormatted, '14/03/2025');
  assert.equal(rDesc.events[1].dateFormatted, '05/07/2024');

  // En ordre asc (du plus ancien au plus récent)
  const rAsc = getTimeline(carnet, { id: 1, order: 'asc' });
  assert.equal(rAsc.events[0].dateFormatted, '05/07/2024');
  assert.equal(rAsc.events[1].dateFormatted, '14/03/2025');

  const texte = formatTimeline(rDesc);
  // Maquette SF06 : titre, dates JJ/MM/AA, frise verticale, total avec l'ordre
  assert.match(texte, /^CHRONOLOGIE DES INTERACTIONS - Julie LEFÈVRE \(Saveurs Locales\)/);
  assert.match(texte, /\[14\/03\/25\] Rendez-vous fixé\n\n {3}\|\n\n\[05\/07\/24\]/);
  assert.match(texte, /Total : 2 interaction\(s\) répertoriée\(s\) \(Ordre : antéchronologique\)/);
  assert.match(formatTimeline(rAsc), /\(Ordre : chronologique\)/);
});

test('TimelineService : chronologie de tout le carnet (--all) et notes invalides ignorées', function () {
  const carnet = makeSampleCarnet();

  const rAll = getTimeline(carnet, { all: true, order: 'asc' });
  assert.equal(rAll.error, null);
  // 5 dates valides au total : 06/04/2023, 01/02/2024, 05/07/2024, 20/09/2024, 14/03/2025
  assert.deepEqual(
    rAll.events.map(function (e) { return e.dateFormatted; }),
    ['06/04/2023', '01/02/2024', '05/07/2024', '20/09/2024', '14/03/2025']
  );
  // Le contact 4 a 2 notes sans date valide (non datée + 31/02/23)
  assert.equal(rAll.ignoredCount, 2);

  const texte = formatTimeline(rAll);
  assert.match(texte, /#1 Julie LEFÈVRE \(Saveurs Locales\)/);
  assert.match(texte, /2 remarque\(s\) sans date valide ignorée\(s\)/);
});

test('TimelineService : gestion des erreurs (options invalides, contact inexistant)', function () {
  const carnet = makeSampleCarnet();

  // Ni --id ni --all
  assert.ok(getTimeline(carnet, {}).error);
  // Les deux en même temps
  assert.ok(getTimeline(carnet, { id: 1, all: true }).error);
  // Ordre invalide
  assert.ok(getTimeline(carnet, { all: true, order: 'random' }).error);
  // ID inexistant -> ContactNotFoundError
  assert.throws(function () {
    getTimeline(carnet, { id: 404 });
  }, ContactNotFoundError);
});

// ================================================================ SF09 : OverviewService
test('OverviewService : regroupement par domaine, tri décroissant, pourcentage et dernière date', function () {
  const carnet = makeSampleCarnet();
  const ov = getOverview(carnet, {});

  assert.equal(ov.totalContacts, 5);
  assert.equal(ov.totalDomains, 3);
  assert.equal(ov.lastContactFormatted, '14/03/2025');

  // Électricité (2) et Informatique (2) avant Non classé (1), ordre alphabétique sur égalité
  assert.deepEqual(
    ov.domains.map(function (d) { return d.domain; }),
    ['Électricité', 'Informatique', 'Non classé']
  );
  assert.deepEqual(
    ov.domains.map(function (d) { return d.count; }),
    [2, 2, 1]
  );
  assert.deepEqual(
    ov.domains.map(function (d) { return d.percentage; }),
    [40, 40, 20]
  );
  assert.equal(ov.domains[0].lastContactFormatted, '14/03/2025');
  assert.equal(ov.domains[1].lastContactFormatted, '20/09/2024');
  assert.equal(ov.domains[2].lastContactFormatted, '-');

  // Vérification des barres ASCII (22 caractères max)
  assert.equal(ov.domains[0].bar.length, MAX_BAR_WIDTH);
  assert.equal(ov.domains[2].bar.length, 11);
  for (let i = 0; i < ov.domains.length; i++) {
    assert.ok(ov.domains[i].bar.length <= 22);
    assert.match(ov.domains[i].bar, /^#+$/);
  }
});

test('OverviewService : filtre --domain et formatage du tableau avec total', function () {
  const carnet = makeSampleCarnet();
  const ov = getOverview(carnet, { domains: ['informatique'] });

  assert.equal(ov.totalContacts, 2);
  assert.equal(ov.totalDomains, 1);
  assert.equal(ov.domains[0].percentage, 100);

  const texte = formatOverview(ov);
  assert.match(texte, /Informatique/);
  assert.match(texte, /100%/);
  assert.match(texte, /20\/09\/2024/);
  assert.match(texte, /#{22}/);
  assert.match(texte, /Total/);

  // Carnet vide
  const vide = getOverview(new Carnet(), {});
  assert.equal(vide.totalContacts, 0);
  assert.match(formatOverview(vide), /Total : 0 contact\(s\)/);
  assert.equal(buildAsciiBar(0, 10), '');
});

// ================================================================ Intégration CLI (views.js + app.js)
test('CLI views : listAction, timelineAction et overviewAction via createApp', async function () {
  const io = makeFakeIO();
  const app = createApp({ io: io });

  await app.execute('load "' + path.join(DATA_DIR, 'baseprospect_valide.txt') + '"');

  // Commande list avec filtres
  const rList = await app.execute('list --domain Informatique --p entreprise,Saveurs');
  assert.equal(rList.code, 0);
  assert.match(io.out.join('\n'), /PETIT/);
  assert.match(io.out.join('\n'), /Total : 1 contact\(s\) affiché\(s\)/);

  // Commande list avec sélecteurs en conflit -> code 1
  const rListErr = await app.execute('list --all --ids 1,2');
  assert.equal(rListErr.code, 1);
  assert.match(io.err.join('\n'), /exclusives/);
  assert.match(io.err.join('\n'), /Syntaxe : list /); // SF01 : la syntaxe correcte est rappelée
  assert.match(io.err.join('\n'), /list --help/);

  // Commande timeline --all
  const rTime = await app.execute('timeline --all --order asc');
  assert.equal(rTime.code, 0);
  assert.match(io.out.join('\n'), /CHRONOLOGIE DES INTERACTIONS - Carnet complet/);

  // Commande timeline --id inexistant
  const rTimeMissing = await app.execute('timeline --id 999');
  assert.equal(rTimeMissing.code, 6);
  assert.match(io.err.join('\n'), /Syntaxe : timeline /); // SF06 : la syntaxe est rappelée

  // Commande overview
  const rOv = await app.execute('overview');
  assert.equal(rOv.code, 0);
  assert.match(io.out.join('\n'), /7 domaine\(s\)/);

  // Appel direct sur carnet vide
  const ioVide = makeFakeIO();
  assert.equal(listAction(new Carnet(), { all: true }, ioVide), 0);
  assert.equal(timelineAction(new Carnet(), { all: true, order: 'desc' }, ioVide), 0);
  // SF09 : carnet vide → erreur (code 1) qui suggère load ou import
  const ioOvVide = makeFakeIO();
  assert.equal(overviewAction(new Carnet(), {}, ioOvVide), 1);
  assert.match(ioOvVide.err.join('\n'), /vide/);
  assert.match(ioOvVide.err.join('\n'), /load/);
});

// ================================================================ Exigences non fonctionnelles (SNF02, SNF03)
test('SNF02 : list, timeline et overview sur 2500 contacts en moins d\'une seconde', async function () {
  const carnet = new Carnet();
  await loadFile(path.join(DATA_DIR, 'baseprospect_2500.txt'), carnet);

  const debut = process.hrtime.bigint();

  const resList = getContacts(carnet, { domains: ['Informatique', 'Électricité'], p: { field: 'fonction', text: 'Gérant' } });
  formatContactTable(resList.contacts);

  const resTimeline = getTimeline(carnet, { all: true, order: 'desc' });
  formatTimeline(resTimeline);

  const resOverview = getOverview(carnet, {});
  formatOverview(resOverview);

  const dureeMs = Number(process.hrtime.bigint() - debut) / 1e6;
  assert.equal(resOverview.totalContacts, 2500);
  assert.ok(resTimeline.events.length > 0);
  assert.ok(dureeMs < 1000, 'trop lent : ' + dureeMs.toFixed(0) + ' ms');
});

test('SNF03 : les services de vues ne contiennent ni console ni readline', function () {
  const fichiers = [
    path.join(__dirname, '..', 'src', 'services', 'ViewService.js'),
    path.join(__dirname, '..', 'src', 'services', 'TimelineService.js'),
    path.join(__dirname, '..', 'src', 'services', 'OverviewService.js'),
  ];

  for (let i = 0; i < fichiers.length; i++) {
    const code = fs.readFileSync(fichiers[i], 'utf8');
    // On ignore les commentaires avant de vérifier console/readline
    const sansCommentaires = code.replace(/\/\/.*$/gm, '');
    assert.ok(!/console\.|readline/.test(sansCommentaires), fichiers[i] + ' ne doit pas utiliser console ou readline');
  }
});

test('SF06 : contact sans remarque datée → message d\'absence d\'historique', function () {
  const carnet = new Carnet();
  carnet.add({ nom: 'SANS', prenom: 'Note', entreprise: 'X', fonction: 'Y', email: 'a@b.fr', telephone1: '0102030405' });
  const texte = formatTimeline(getTimeline(carnet, { id: 1 }));
  assert.match(texte, /Aucun historique d'interaction n'est disponible pour ce prospect/);
  assert.match(texte, /Total : 0 interaction\(s\)/);
});
