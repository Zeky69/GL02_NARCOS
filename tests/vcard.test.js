'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const Contact = require('../src/core/Contact');
const Carnet = require('../src/core/Carnet');
const { ParseError } = require('../src/core/errors');
const VCardParser = require('../src/parsers/VCardParser');
const DuplicateManager = require('../src/services/DuplicateManager');
const { importAction, exportAction } = require('../src/cli/commands/vcard');

function makeIo(answers = [], confirmResult = true) {
  const logs = [];
  const errors = [];
  let idx = 0;
  return {
    logs,
    errors,
    log: (m) => logs.push(m),
    error: (m) => errors.push(m),
    ask: async () => (idx < answers.length ? answers[idx++] : null),
    confirm: async () => confirmResult,
  };
}

test('VCardParser.parse : lit data/contacts_valides.vcf', () => {
  const content = fs.readFileSync(path.join(__dirname, '..', 'data', 'contacts_valides.vcf'), 'utf8');
  const { contacts } = VCardParser.parse(content);
  assert.ok(contacts.length >= 4);
  assert.equal(contacts[0].nom, 'MARTIN');
  assert.equal(contacts[0].prenom, 'Marie');
  assert.equal(contacts[0].entreprise, 'ImprimTout 1');
  assert.equal(contacts[0].domaine, 'Imprimerie');
  assert.ok(contacts[0].remarque.includes(';'));
});

test('VCardParser.parse : gère le dépliage de lignes et les échappements', () => {
  const vcf = [
    'BEGIN:VCARD',
    'VERSION:4.0',
    'FN:Jean DUPONT',
    'N:DUPONT;Jean;;;',
    'ORG:Ma\\, Société',
    'TITLE:Chef',
    'EMAIL:jean@dupont.fr',
    'TEL:06 00 00 00 01',
    'NOTE:Ligne 1\\nLigne 2\\; fin',
    'END:VCARD',
    '',
  ].join('\r\n');

  const { contacts } = VCardParser.parse(vcf);
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].entreprise, 'Ma, Société');
  assert.equal(contacts[0].remarque, 'Ligne 1\nLigne 2; fin');
});

test('VCardParser.parse : rejette data/contacts_invalide.vcf (END:VCARD manquant)', () => {
  const content = fs.readFileSync(path.join(__dirname, '..', 'data', 'contacts_invalide.vcf'), 'utf8');
  assert.throws(() => VCardParser.parse(content), ParseError);
});

test('VCardParser : aller-retour serialize -> parse sans perte', () => {
  const c = new Contact({
    nom: 'DURAND',
    prenom: 'Alice',
    entreprise: 'Tech, SAS',
    fonction: 'Directrice',
    email: 'alice@tech.fr',
    telephone1: '06 11 22 33 44',
    telephone2: '01 22 33 44 55',
    domaine: 'Informatique',
    remarque: '10/01/25 : Appel; 12/01/25 : Devis',
  });

  const vcf = VCardParser.serialize([c]);
  const { contacts } = VCardParser.parse(vcf);
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].nom, 'DURAND');
  assert.equal(contacts[0].entreprise, 'Tech, SAS');
  assert.equal(contacts[0].telephone2, '01 22 33 44 55');
  assert.equal(contacts[0].domaine, 'Informatique');
});

test('DuplicateManager : détection par téléphone, email ou nom+prénom', () => {
  const carnet = new Carnet();
  carnet.add({
    nom: 'MARTIN',
    prenom: 'Marie',
    entreprise: 'A',
    fonction: 'Dir',
    email: 'marie@a.fr',
    telephone1: '06 00 00 00 01',
  });

  const byPhone = DuplicateManager.findDuplicate(carnet, new Contact({
    nom: 'AUTRE', prenom: 'Jean', email: 'j@b.fr', telephone1: '0600000001',
  }));
  assert.ok(byPhone);
  assert.ok(byPhone.reasons.includes('téléphone'));

  const byEmail = DuplicateManager.findDuplicate(carnet, new Contact({
    nom: 'AUTRE', prenom: 'Jean', email: 'MARIE@A.FR', telephone1: '0700000000',
  }));
  assert.ok(byEmail);
  assert.ok(byEmail.reasons.includes('email'));

  const byName = DuplicateManager.findDuplicate(carnet, new Contact({
    nom: 'martin', prenom: 'marie', email: 'autre@b.fr', telephone1: '0700000000',
  }));
  assert.ok(byName);
  assert.ok(byName.reasons.includes('nom et prénom'));
});

test('DuplicateManager : stratégies skip, overwrite et merge', () => {
  const carnet = new Carnet();
  const existing = carnet.add({
    nom: 'MARTIN', prenom: 'Marie', entreprise: 'OldCorp', fonction: 'Dir',
    email: 'marie@old.fr', telephone1: '0600000001',
  });
  const incoming = new Contact({
    nom: 'MARTIN', prenom: 'Marie', entreprise: 'NewCorp', fonction: 'PDG',
    email: 'marie@new.fr', telephone1: '0600000001',
  });

  const skipped = DuplicateManager.resolveDuplicate(carnet, existing, incoming, 'skip');
  assert.equal(skipped.action, 'skipped');
  assert.equal(carnet.get(1).entreprise, 'OldCorp');

  const merged = DuplicateManager.resolveDuplicate(carnet, existing, incoming, 'merge', {
    entreprise: 2, fonction: 1, email: 2,
  });
  assert.equal(merged.action, 'merged');
  assert.equal(carnet.get(1).entreprise, 'NewCorp');
  assert.equal(carnet.get(1).fonction, 'Dir');

  const overwritten = DuplicateManager.resolveDuplicate(carnet, existing, incoming, 'overwrite');
  assert.equal(overwritten.action, 'overwritten');
  assert.equal(carnet.get(1).fonction, 'PDG');
});

test('CLI importAction : importe un fichier vCard avec gestion de doublon (overwrite)', async () => {
  const carnet = new Carnet();
  carnet.add({
    nom: 'MARTIN', prenom: 'Marie', entreprise: 'Ancienne', fonction: 'Commercial',
    email: 'marie.martin1@imprimtout.fr', telephone1: '06 00 00 29 53',
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-vcf-'));
  const vcfPath = path.join(tmpDir, 'test.vcf');
  fs.writeFileSync(vcfPath, [
    'BEGIN:VCARD',
    'VERSION:4.0',
    'FN:Marie MARTIN',
    'N:MARTIN;Marie;;;',
    'ORG:Nouvelle',
    'TITLE:Directrice',
    'EMAIL:marie.martin1@imprimtout.fr',
    'TEL:06 00 00 29 53',
    'END:VCARD',
  ].join('\r\n'));

  const io = makeIo(['overwrite'], true);
  const code = await importAction(vcfPath, carnet, {}, io);
  assert.equal(code, 0);
  assert.equal(carnet.size, 1);
  assert.equal(carnet.get(1).entreprise, 'Nouvelle');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('CLI exportAction : exporte le carnet et ajoute .vcf si extension absente', async () => {
  const carnet = new Carnet();
  carnet.add({
    nom: 'DUPONT', prenom: 'Jean', entreprise: 'Acme', fonction: 'Dev',
    email: 'jean@acme.fr', telephone1: '06 12 34 56 78',
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-exp-'));
  const outBase = path.join(tmpDir, 'sortie');
  const io = makeIo([], true);

  const code = await exportAction(carnet, { all: true, output: outBase }, io);
  assert.equal(code, 0);
  assert.ok(fs.existsSync(`${outBase}.vcf`));
  const content = fs.readFileSync(`${outBase}.vcf`, 'utf8');
  assert.ok(content.includes('FN:Jean DUPONT'));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- Corrections d'écarts au cahier des charges

function sampleCarnet() {
  const carnet = new Carnet();
  carnet.add({ nom: 'DUPONT', prenom: 'Jean', entreprise: 'Acme', fonction: 'Dev', email: 'jean@acme.fr', telephone1: '06 12 34 56 78', domaine: 'Informatique' });
  carnet.add({ nom: 'MARTIN', prenom: 'Lea', entreprise: 'Bati', fonction: 'Chef', email: 'lea@bati.fr', telephone1: '06 98 76 54 32', domaine: 'Travaux' });
  return carnet;
}

const vcard = (lines) => `${['BEGIN:VCARD', 'VERSION:4.0', ...lines, 'END:VCARD'].join('\r\n')}\r\n`;

test('SF03 export : la sélection (--all ou --ids) est obligatoire et exclusive', async () => {
  const carnet = sampleCarnet();

  const none = makeIo();
  assert.equal(await exportAction(carnet, {}, none), 1);
  assert.match(none.errors.join('\n'), /--all ou --ids/);
  assert.match(none.errors.join('\n'), /Syntaxe : export/);

  const both = makeIo();
  assert.equal(await exportAction(carnet, { all: true, ids: [1] }, both), 1);
  assert.match(both.errors.join('\n'), /exclusives/);
});

test('SF03 export : identifiants inconnus signalés, filtre --domain', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-exp-'));
  try {
    const out = path.join(tmpDir, 'a.vcf');
    const io = makeIo([], true);
    assert.equal(await exportAction(sampleCarnet(), { ids: [1, 99], output: out }, io), 0);
    assert.match(io.logs.join('\n'), /introuvable\(s\) : 99/);
    assert.equal((fs.readFileSync(out, 'utf8').match(/BEGIN:VCARD/g) || []).length, 1);

    const out2 = path.join(tmpDir, 'b.vcf');
    assert.equal(await exportAction(sampleCarnet(), { all: true, domains: ['travaux'], output: out2 }, makeIo([], true)), 0);
    const content = fs.readFileSync(out2, 'utf8');
    assert.ok(content.includes('MARTIN') && !content.includes('DUPONT'));

    const none = makeIo();
    assert.equal(await exportAction(sampleCarnet(), { all: true, domains: ['inconnu'], output: out2 }, none), 1);
    assert.match(none.errors.join('\n'), /aucun contact ne correspond/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SF03 export : saisie d\'un champ manquant validée', async () => {
  const carnet = sampleCarnet();
  carnet.add({ nom: 'SANS', prenom: 'Mail', entreprise: 'X', fonction: 'Y', telephone1: '0102030405' });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-exp-'));
  try {
    const out = path.join(tmpDir, 'c.vcf');
    const io = makeIo(['saisir', 'pas-un-email', 'ok@x.fr'], true);
    assert.equal(await exportAction(carnet, { ids: [3], output: out }, io), 0);
    assert.match(io.errors.join('\n'), /email invalide/);
    assert.ok(fs.readFileSync(out, 'utf8').includes('EMAIL;TYPE=work:ok@x.fr'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SF02 import : email ou téléphone invalide du fichier corrigé à l\'invite, saisie invalide redemandée', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-vcf-'));
  try {
    const file = path.join(tmpDir, 'bad.vcf');
    fs.writeFileSync(file, vcard(['N:Test;Bad;;;', 'ORG:Acme', 'TITLE:Boss', 'EMAIL:pas-un-email', 'TEL:abc']));
    const carnet = new Carnet();
    const io = makeIo(['o', 'encore-faux', 'bad@acme.fr', '01 02 03 04 05'], true);
    assert.equal(await importAction(file, carnet, {}, io), 0);
    assert.match(io.logs.join('\n'), /Email invalide "pas-un-email"/);
    assert.match(io.errors.join('\n'), /email invalide/);
    assert.equal(carnet.get(1).email, 'bad@acme.fr');
    assert.equal(carnet.get(1).telephone1, '01 02 03 04 05');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SF02 import : saisie vide sur un champ obligatoire → fiche exclue', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-vcf-'));
  try {
    const file = path.join(tmpDir, 'bad.vcf');
    fs.writeFileSync(file, vcard(['N:Test;Bad;;;', 'ORG:Acme', 'TITLE:Boss', 'EMAIL:pas-un-email', 'TEL:0102030405']));
    const carnet = new Carnet();
    const io = makeIo(['o', ''], true);
    assert.equal(await importAction(file, carnet, {}, io), 0);
    assert.equal(carnet.size, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SF04 import : doublon entre deux fiches du même fichier détecté', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-vcf-'));
  try {
    const card = ['N:Dup;Un;;;', 'ORG:A', 'TITLE:B', 'EMAIL:d@x.fr', 'TEL:0102030405'];
    const file = path.join(tmpDir, 'dup.vcf');
    fs.writeFileSync(file, vcard(card) + vcard(card));

    const skip = new Carnet();
    const io1 = makeIo(['skip'], true);
    assert.equal(await importAction(file, skip, {}, io1), 0);
    assert.equal(skip.size, 1);
    assert.match(io1.logs.join('\n'), /fiche précédente du fichier/);

    const overwrite = new Carnet();
    assert.equal(await importAction(file, overwrite, {}, makeIo(['overwrite'], true)), 0);
    assert.equal(overwrite.size, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SF04 : après la résolution, le contact est affiché avec tous ses paramètres', async () => {
  const carnet = new Carnet();
  carnet.add({ nom: 'MARTIN', prenom: 'Marie', entreprise: 'Ancienne', fonction: 'Commercial', email: 'm@x.fr', telephone1: '0600000001' });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-vcf-'));
  try {
    const file = path.join(tmpDir, 't.vcf');
    fs.writeFileSync(file, vcard(['N:MARTIN;Marie;;;', 'ORG:Nouvelle', 'TITLE:Directrice', 'EMAIL:m@x.fr', 'TEL:0600000001']));
    const io = makeIo(['overwrite'], true);
    await importAction(file, carnet, {}, io);
    const out = io.logs.join('\n');
    assert.match(out, /Conflit réglé/);
    for (const label of ['Nom', 'Prénom', 'Entreprise', 'Fonction', 'Email', 'Téléphone1', 'Historique des remarques']) {
      assert.ok(out.includes(label), label);
    }
    assert.match(out, /Nouvelle/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
