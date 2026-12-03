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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'narcos-vcf-'));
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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'narcos-exp-'));
  const outBase = path.join(tmpDir, 'sortie');
  const io = makeIo([], true);

  const code = await exportAction(carnet, { all: true, output: outBase }, io);
  assert.equal(code, 0);
  assert.ok(fs.existsSync(`${outBase}.vcf`));
  const content = fs.readFileSync(`${outBase}.vcf`, 'utf8');
  assert.ok(content.includes('FN:Jean DUPONT'));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
