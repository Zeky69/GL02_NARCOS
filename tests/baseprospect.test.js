'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const Contact = require('../src/core/Contact');
const Carnet = require('../src/core/Carnet');
const { parse, serialize } = require('../src/parsers/BaseProspectParser');
const {
  loadFile, saveFile, resolveSavePath, defaultFileName,
} = require('../src/services/StorageService');
const {
  BaseProspectFormatError, FileAccessError, EmptyCarnetError, InvalidContactsError,
} = require('../src/core/errors');
const { loadAction, saveAction, EXIT } = require('../src/cli/commands/baseprospect');

const FIX = path.join(__dirname, 'fixtures');
const fixture = (name) => path.join(FIX, name);
const yes = async () => true;
const no = async () => false;

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'narcos-'));
}

/** Construit un fichier BaseProspect à partir de lignes. */
const bp = (...lines) => lines.join('\n');

const CONTACT = [
  'Nom : DUPONT', 'Prénom : Jean', 'Entreprise : ACME', 'Fonction : Gérant',
  'Email : jean@acme.fr', 'Téléphone1 : 0601020304',
];

/** Capture des sorties CLI pour tester les actions sans terminal. */
function fakeIO(answer = true) {
  const out = []; const err = []; const questions = [];
  return {
    out, err, questions,
    log: (m) => out.push(m),
    error: (m) => err.push(m),
    confirm: async (q) => { questions.push(q); return answer; },
  };
}

// ================================================================ Parseur
test('parse : fichier valide (domaines, champs, ordre, CRLF, UTF-8)', () => {
  const r = parse(fs.readFileSync(fixture('valide.txt'), 'utf8'));
  assert.equal(r.endFound, true);
  assert.deepEqual(r.domains, ['Nettoyage de locaux', 'Sécurité électronique']);
  assert.equal(r.contacts.length, 3);
  assert.deepEqual(r.anomalies, []);
  const [a, b, c] = r.contacts;
  assert.equal(a.nom, 'ALBERTI');
  assert.equal(a.domaine, 'Nettoyage de locaux');
  assert.equal(a.getNotes().length, 2);
  assert.equal(b.telephone1, '+33 6 12 00 11 33');
  assert.equal(b.telephone2, '0325487612');
  assert.equal(c.prenom, 'Hélène');
  assert.equal(c.domaine, 'Sécurité électronique');
});

test('parse : lignes vides et BOM tolérés, « Nom: » sans espace accepté', () => {
  const r = parse('﻿' + bp('### Domaine : Travaux', '', 'Nom: DUPONT', ...CONTACT.slice(1), '', 'END', ''));
  assert.equal(r.contacts.length, 1);
  assert.equal(r.contacts[0].nom, 'DUPONT');
});

test('parse : END absent → endFound=false, contacts lus', () => {
  const r = parse(fs.readFileSync(fixture('sans_end.txt'), 'utf8'));
  assert.equal(r.endFound, false);
  assert.equal(r.contacts.length, 2);
  // Le 2e contact est tronqué : Email et Téléphone1 absents → anomalies
  assert.deepEqual(r.anomalies.map((a) => a.field), ['email', 'telephone1']);
  assert.ok(r.anomalies.every((a) => a.contactIndex === 1));
});

test('parse : petites erreurs non bloquantes (champ vide/absent, date impossible, note non datée, > 250 car.)', () => {
  const r = parse(fs.readFileSync(fixture('anomalies.txt'), 'utf8'));
  assert.equal(r.contacts.length, 2);
  const msgs = r.anomalies.map((a) => `${a.contactIndex}:${a.field}:${a.line}`);
  assert.deepEqual(msgs, ['0:prenom:3', '0:remarque:8', '0:remarque:8', '1:fonction:12']);
  assert.match(r.anomalies[1].message, /sans date/);
  assert.match(r.anomalies[2].message, /date impossible/);

  const long = parse(bp('### Domaine : D', ...CONTACT, `Remarque : 01/01/24 : ${'x'.repeat(250)}`, 'END'));
  assert.equal(long.anomalies.length, 1);
  assert.match(long.anomalies[0].message, /trop longue/);
  assert.equal(long.contacts.length, 1);
});

test('parse : email mal formé → erreur bloquante avec numéro de ligne', () => {
  const text = fs.readFileSync(fixture('email_invalide.txt'), 'utf8');
  assert.throws(() => parse(text), (err) => {
    assert.ok(err instanceof BaseProspectFormatError);
    assert.equal(err.line, 6);
    assert.match(err.expected, /email/);
    return true;
  });
});

test('parse : erreurs de structure bloquantes', () => {
  const cases = [
    [bp('Nom : X'), 1, /Domaine/],                                       // contact avant domaine
    [bp('### Domaine X', ...CONTACT, 'END'), 1, /### Domaine :/],        // en-tête mal formé
    [bp('### Domaine : D', 'Prénom : Jean'), 2, /Nom :/],                // contact sans « Nom : »
    [bp('### Domaine : D', ...CONTACT, 'Ville : Troyes', 'END'), 8, /champ/], // clé inconnue
    [bp('### Domaine : D', ...CONTACT, 'Prénom : Bis', 'END'), 8, /hors ordre/], // champ en double
    [bp('### Domaine : D', ...CONTACT, 'Téléphone2 : abc', 'END'), 8, /numéro/],
    [bp('### Domaine : D', ...CONTACT, 'END', 'Nom : X'), 9, /après "END"/],
    [bp('### Domaine : D', 'END'), 2, /au moins un contact/],            // domaine vide
    [bp('### Domaine : A', '### Domaine : B', ...CONTACT, 'END'), 2, /au moins un contact/],
    [bp('### Domaine : D', 'Nom :DUPONT'), 2, /espace/],
    ['', 1, /fichier vide/],
  ];
  for (const [text, line, expected] of cases) {
    assert.throws(() => parse(text), (err) => {
      assert.ok(err instanceof BaseProspectFormatError, `attendu BaseProspectFormatError pour ${JSON.stringify(text)}`);
      assert.equal(err.line, line, `ligne pour ${JSON.stringify(text)} : ${err.message}`);
      assert.match(err.expected, expected);
      return true;
    });
  }
});

test('parse : un même domaine répété est fusionné dans la liste des domaines', () => {
  const r = parse(bp('### Domaine : A', ...CONTACT, '### Domaine : B', ...CONTACT, '### Domaine : A', ...CONTACT, 'END'));
  assert.deepEqual(r.domains, ['A', 'B']);
  assert.deepEqual(r.contacts.map((c) => c.domaine), ['A', 'B', 'A']);
});

// ================================================================ Sérialiseur
test('serialize : regroupement par domaine, ordre ABNF, END, CRLF, optionnels omis', () => {
  const carnet = new Carnet();
  carnet.addAll([
    { ...Object.fromEntries([]), nom: 'A', prenom: 'a', entreprise: 'E', fonction: 'F', email: 'a@e.fr', telephone1: '01', domaine: 'D1', remarque: '01/01/24 : x' },
    { nom: 'B', prenom: 'b', entreprise: 'E', fonction: 'F', email: 'b@e.fr', telephone1: '02', telephone2: '03', domaine: 'D2' },
    { nom: 'C', prenom: 'c', entreprise: 'E', fonction: 'F', email: 'c@e.fr', telephone1: '04', domaine: 'D1' },
  ]);
  const text = serialize(carnet);
  assert.ok(text.endsWith('END\r\n'));
  assert.ok(!/[^\r]\n/.test(text), 'toutes les fins de ligne sont CRLF');
  assert.deepEqual(text.split('\r\n'), [
    '### Domaine : D1',
    'Nom : A', 'Prénom : a', 'Entreprise : E', 'Fonction : F', 'Email : a@e.fr', 'Téléphone1 : 01', 'Remarque : 01/01/24 : x',
    'Nom : C', 'Prénom : c', 'Entreprise : E', 'Fonction : F', 'Email : c@e.fr', 'Téléphone1 : 04',
    '### Domaine : D2',
    'Nom : B', 'Prénom : b', 'Entreprise : E', 'Fonction : F', 'Email : b@e.fr', 'Téléphone1 : 02', 'Téléphone2 : 03',
    'END', '',
  ]);
});

test('serialize : retours à la ligne neutralisés, contact sans domaine → « Non classé »', () => {
  const text = serialize([new Contact({ nom: 'X', prenom: 'Y\nZ', entreprise: 'E', fonction: 'F', email: 'x@e.fr', telephone1: '01' })]);
  assert.match(text, /^### Domaine : Non classé\r\n/);
  assert.match(text, /Prénom : Y Z\r\n/);
});

test('aller-retour parse → serialize → parse sans perte', () => {
  const original = fs.readFileSync(fixture('valide.txt'), 'utf8');
  const first = parse(original);
  const text = serialize(first.contacts);
  const second = parse(text);
  assert.deepEqual(second.contacts.map((c) => c.toJSON()), first.contacts.map((c) => c.toJSON()));
  assert.equal(text, original, 'le fichier valide (CRLF) est reproduit à l\'identique');
});

test('aller-retour avec contact incomplet : le champ vide est conservé (anomalie au rechargement)', () => {
  const r = parse(fs.readFileSync(fixture('anomalies.txt'), 'utf8'));
  const again = parse(serialize(r.contacts));
  assert.deepEqual(again.contacts.map((c) => c.toJSON()), r.contacts.map((c) => c.toJSON()));
  assert.ok(again.anomalies.some((a) => a.field === 'prenom'));
});

// ================================================================ StorageService : chargement
test('loadFile : charge les contacts avec IDs séquentiels et domaine', async () => {
  const carnet = new Carnet();
  const r = await loadFile(fixture('valide.txt'), carnet);
  assert.equal(r.status, 'loaded');
  assert.deepEqual(r.added.map((c) => c.id), [1, 2, 3]);
  assert.equal(carnet.get(3).domaine, 'Sécurité électronique');
  // Second chargement : IDs à la suite
  await loadFile(fixture('valide.txt'), carnet);
  assert.equal(carnet.size, 6);
  assert.equal(carnet.get(4).nom, 'ALBERTI');
});

test('loadFile : anomalies rattachées aux IDs attribués', async () => {
  const carnet = new Carnet();
  carnet.add({ nom: 'Existant' });
  const r = await loadFile(fixture('anomalies.txt'), carnet);
  assert.deepEqual([...new Set(r.anomalies.map((a) => a.id))], [2, 3]);
});

test('loadFile : END absent → confirmation ; refus = rien chargé, accord = chargé', async () => {
  const carnet = new Carnet();
  let asked = null;
  const refused = await loadFile(fixture('sans_end.txt'), carnet, { confirmForceLoad: async (info) => { asked = info; return false; } });
  assert.equal(refused.status, 'cancelled');
  assert.equal(asked.contactCount, 2);
  assert.ok(carnet.isEmpty());

  const noCallback = await loadFile(fixture('sans_end.txt'), carnet);
  assert.equal(noCallback.status, 'cancelled');

  const forced = await loadFile(fixture('sans_end.txt'), carnet, { confirmForceLoad: yes });
  assert.equal(forced.status, 'loaded');
  assert.equal(carnet.size, 2);
});

test('loadFile : erreur de format → aucun contact ajouté', async () => {
  const carnet = new Carnet();
  carnet.add({ nom: 'Existant' });
  await assert.rejects(loadFile(fixture('email_invalide.txt'), carnet), BaseProspectFormatError);
  assert.equal(carnet.size, 1);
});

test('loadFile : fichier introuvable, répertoire, encodage non UTF-8', async () => {
  const carnet = new Carnet();
  await assert.rejects(loadFile(fixture('inexistant.txt'), carnet), (e) => e instanceof FileAccessError && /introuvable/.test(e.message));
  await assert.rejects(loadFile(FIX, carnet), FileAccessError);
  const dir = tmpDir();
  const latin1 = path.join(dir, 'latin1.txt');
  fs.writeFileSync(latin1, Buffer.from('### Domaine : S\xe9curit\xe9\nEND\n', 'latin1'));
  await assert.rejects(loadFile(latin1, carnet), (e) => e instanceof FileAccessError && /UTF-8/.test(e.message));
});

test('loadFile : carnet non vide → chaque contact repasse par beforeAdd (doublons SF04)', async () => {
  const carnet = new Carnet();
  carnet.add({ nom: 'ALBERTI', prenom: 'Alexandre' });
  const seen = [];
  const r = await loadFile(fixture('valide.txt'), carnet, {
    beforeAdd: (c) => {
      seen.push(c.nom);
      if (c.nom === 'ALBERTI') return false; // ignoré (skip)
      if (c.nom === 'SMITH') return new Contact({ ...c.toJSON(), fonction: 'Modifié' });
      return undefined;
    },
  });
  assert.deepEqual(seen, ['ALBERTI', 'SMITH', 'BALIN']);
  assert.equal(r.notAdded, 1);
  assert.deepEqual(carnet.getAll().map((c) => c.nom), ['ALBERTI', 'SMITH', 'BALIN']);
  assert.equal(carnet.get(2).fonction, 'Modifié');

  // Carnet vide : le hook n'est pas appelé
  let called = false;
  await loadFile(fixture('valide.txt'), new Carnet(), { beforeAdd: () => { called = true; } });
  assert.equal(called, false);
});

// ================================================================ StorageService : sauvegarde
async function loadedCarnet(name = 'valide.txt') {
  const carnet = new Carnet();
  await loadFile(fixture(name), carnet, { confirmForceLoad: yes });
  return carnet;
}

test('saveFile : refuse de fonctionner sans fonction de confirmation (SNF01)', async () => {
  const carnet = await loadedCarnet();
  await assert.rejects(saveFile(carnet, path.join(tmpDir(), 'x.txt')), TypeError);
});

test('saveFile : refus de confirmation → aucun fichier écrit', async () => {
  const dir = tmpDir();
  const target = path.join(dir, 'save.txt');
  const r = await saveFile(await loadedCarnet(), target, { confirmWrite: no });
  assert.equal(r.status, 'cancelled');
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('saveFile : écrit le fichier, sans fichier temporaire résiduel, et il se recharge à l\'identique', async () => {
  const dir = tmpDir();
  const target = path.join(dir, 'save.txt');
  const carnet = await loadedCarnet();
  let info;
  const r = await saveFile(carnet, target, { confirmWrite: async (i) => { info = i; return true; } });
  assert.equal(r.status, 'saved');
  assert.equal(info.exists, false);
  assert.equal(info.contactCount, 3);
  assert.deepEqual(fs.readdirSync(dir), ['save.txt']);
  assert.equal(fs.readFileSync(target, 'utf8'), fs.readFileSync(fixture('valide.txt'), 'utf8'));

  const reloaded = new Carnet();
  await loadFile(target, reloaded);
  assert.deepEqual(reloaded.getAll().map((c) => c.toJSON()), carnet.getAll().map((c) => c.toJSON()));

  // Deuxième sauvegarde : le fichier existe, il est remplacé
  await saveFile(carnet, target, { confirmWrite: async (i) => { info = i; return true; } });
  assert.equal(info.exists, true);
});

test('saveFile : carnet vide → EmptyCarnetError, rien écrit', async () => {
  const dir = tmpDir();
  await assert.rejects(saveFile(new Carnet(), path.join(dir, 'x.txt'), { confirmWrite: yes }), EmptyCarnetError);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('saveFile : email/téléphone invalides → InvalidContactsError ; contact incomplet → simple avertissement', async () => {
  const dir = tmpDir();
  const carnet = new Carnet();
  carnet.add({ nom: 'A', prenom: 'a', entreprise: 'E', fonction: 'F', email: 'pas-un-email', telephone1: '06.12' });
  await assert.rejects(saveFile(carnet, path.join(dir, 'x.txt'), { confirmWrite: yes }), (e) => {
    assert.ok(e instanceof InvalidContactsError);
    assert.deepEqual(e.problems.map((p) => p.field), ['email', 'telephone1']);
    return true;
  });

  const incomplete = new Carnet();
  incomplete.add({ nom: 'A', prenom: 'a', entreprise: 'E', email: 'a@e.fr', telephone1: '01' });
  const r = await saveFile(incomplete, path.join(dir, 'y.txt'), { confirmWrite: yes });
  assert.equal(r.status, 'saved');
  assert.equal(r.warnings.length, 1);
  assert.match(fs.readFileSync(path.join(dir, 'y.txt'), 'utf8'), /Fonction :\r\n/);
});

test('saveFile : répertoire inexistant → FileAccessError', async () => {
  const target = path.join(tmpDir(), 'absent', 'x.txt');
  await assert.rejects(saveFile(await loadedCarnet(), target, { confirmWrite: yes }), (e) => e instanceof FileAccessError && /n'existe pas/.test(e.message));
});

test('saveFile : droits d\'écriture insuffisants → FileAccessError', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const dir = tmpDir();
  fs.chmodSync(dir, 0o500);
  try {
    await assert.rejects(saveFile(await loadedCarnet(), path.join(dir, 'x.txt'), { confirmWrite: yes }), (e) => e instanceof FileAccessError && /Droits/.test(e.message));
  } finally {
    fs.chmodSync(dir, 0o700);
  }
});

test('resolveSavePath : nom par défaut, répertoire, fichier', () => {
  const now = new Date(2026, 11, 2, 9, 5);
  assert.equal(defaultFileName(now), 'baseprospect_20261202_0905.txt');
  assert.equal(resolveSavePath(undefined, now), path.resolve('baseprospect_20261202_0905.txt'));
  const dir = tmpDir();
  assert.equal(resolveSavePath(dir, now), path.join(dir, 'baseprospect_20261202_0905.txt'));
  assert.equal(resolveSavePath(path.join(dir, 'nouveau') + path.sep, now), path.join(dir, 'nouveau', 'baseprospect_20261202_0905.txt'));
  assert.equal(resolveSavePath(path.join(dir, 'f.txt'), now), path.join(dir, 'f.txt'));
});

// ================================================================ Actions CLI load / save
test('CLI load : récapitulatif (contacts, domaines, anomalies)', async () => {
  const io = fakeIO();
  const code = await loadAction(fixture('anomalies.txt'), new Carnet(), {}, io);
  assert.equal(code, EXIT.OK);
  assert.match(io.out[0], /2 contact\(s\) ajouté\(s\), 1 domaine\(s\)/);
  assert.match(io.out.join('\n'), /4 anomalie\(s\)/);
  assert.match(io.out.join('\n'), /ligne 3 \(contact ID 1\)/);
});

test('CLI load : END absent → avertissement + question ; erreurs de format et de fichier', async () => {
  const io = fakeIO(false);
  const carnet = new Carnet();
  assert.equal(await loadAction(fixture('sans_end.txt'), carnet, {}, io), EXIT.CANCELLED);
  assert.match(io.err[0], /END absente/);
  assert.equal(io.questions.length, 1);
  assert.ok(carnet.isEmpty());

  const io2 = fakeIO();
  assert.equal(await loadAction(fixture('email_invalide.txt'), carnet, {}, io2), EXIT.FORMAT_ERROR);
  assert.match(io2.err[0], /Ligne 6/);

  const io3 = fakeIO();
  assert.equal(await loadAction(fixture('nope.txt'), carnet, {}, io3), EXIT.FILE_ERROR);
});

test('CLI save : confirmation demandée, chemin affiché ; carnet vide signalé', async () => {
  const dir = tmpDir();
  const io = fakeIO(true);
  const target = path.join(dir, 's.txt');
  assert.equal(await saveAction(await loadedCarnet(), { path: target }, io), EXIT.OK);
  assert.match(io.questions[0], /Sauvegarder 3 contact\(s\)/);
  assert.match(io.out.at(-1), new RegExp(`Sauvegarde réussie.*${path.basename(target)}`));

  const io2 = fakeIO(false);
  assert.equal(await saveAction(await loadedCarnet(), { path: path.join(dir, 'n.txt') }, io2), EXIT.CANCELLED);
  assert.ok(!fs.existsSync(path.join(dir, 'n.txt')));

  const io3 = fakeIO();
  assert.equal(await saveAction(new Carnet(), {}, io3), EXIT.EMPTY);
  assert.match(io3.err[0], /aucune donnée à sauvegarder/);
  assert.equal(io3.questions.length, 0);
});

// ================================================================ Exigences non fonctionnelles
test('SNF02 : chargement + sauvegarde de 3000 contacts en moins d\'une seconde', async () => {
  const carnet = new Carnet();
  for (let i = 0; i < 3000; i++) {
    carnet.add({
      nom: `NOM${i}`, prenom: 'Prénom', entreprise: 'Entreprise', fonction: 'Fonction',
      email: `c${i}@domaine.fr`, telephone1: '0601020304', domaine: `Domaine ${i % 12}`,
      remarque: '15/01/23 : Premier contact; 12/04/2023 - Relance',
    });
  }
  const dir = tmpDir();
  const target = path.join(dir, 'perf.txt');
  const start = process.hrtime.bigint();
  await saveFile(carnet, target, { confirmWrite: yes });
  const reloaded = new Carnet();
  await loadFile(target, reloaded);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.equal(reloaded.size, 3000);
  assert.ok(ms < 1000, `durée ${ms.toFixed(0)} ms`);
});

test('SNF03 / SNF04 : code métier sans console ni readline, aucun module réseau', () => {
  const root = path.join(__dirname, '..', 'src');
  const files = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p);
  });
  walk(root);
  const mine = ['core/Contact.js', 'core/Carnet.js', 'core/validation.js', 'core/errors.js',
    'parsers/BaseProspectParser.js', 'services/StorageService.js'].map((f) => path.join(root, f));
  for (const f of mine) {
    const src = fs.readFileSync(f, 'utf8');
    assert.ok(!/console\.|readline/.test(src), `${f} ne doit pas utiliser console/readline`);
  }
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    assert.ok(!/require\(['"](node:)?(https?|net|dgram|tls|http2)['"]\)|\bfetch\(/.test(src), `${f} ne doit pas utiliser le réseau`);
  }
});
