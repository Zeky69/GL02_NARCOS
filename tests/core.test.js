'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Contact = require('../src/core/Contact');
const Carnet = require('../src/core/Carnet');
const {
  isValidEmail, isValidPhone, parseDate, parseRemarque, formatDate,
} = require('../src/core/validation');

const sample = (over = {}) => ({
  nom: 'Dupont', prenom: 'Jean', entreprise: 'ACME', fonction: 'Gérant',
  email: 'jean@acme.fr', telephone1: '0601020304', domaine: 'Travaux', ...over,
});

// ---------------------------------------------------------------- Contact
test('Contact : champs normalisés et optionnels vides par défaut', () => {
  const c = new Contact({ ...sample(), nom: '  Dupont  ' });
  assert.equal(c.nom, 'Dupont');
  assert.equal(c.telephone2, '');
  assert.equal(c.remarque, '');
  assert.equal(c.id, null);
});

test('Contact : détection des champs obligatoires manquants', () => {
  assert.ok(new Contact(sample()).isComplete());
  const c = new Contact(sample({ fonction: '', email: undefined }));
  assert.deepEqual(c.getMissingFields(), ['fonction', 'email']);
  assert.equal(c.isComplete(), false);
});

test('Contact : résolution des noms de champs (alias CLI)', () => {
  assert.equal(Contact.resolveField('name'), 'nom');
  assert.equal(Contact.resolveField('surname'), 'prenom');
  assert.equal(Contact.resolveField('Prénom'), 'prenom');
  assert.equal(Contact.resolveField('phone'), 'telephone1');
  assert.equal(Contact.resolveField('mail'), 'email');
  assert.equal(Contact.resolveField('inconnu'), null);
});

test('Contact : getNotes extrait les interactions datées', () => {
  const c = new Contact(sample({ remarque: '15/01/23 : Appel; 20/05/2023 - Signature' }));
  const notes = c.getNotes();
  assert.equal(notes.length, 2);
  assert.equal(notes[0].text, 'Appel');
  assert.equal(notes[1].dateText, '20/05/2023');
  assert.equal(notes[1].date.toISOString().slice(0, 10), '2023-05-20');
});

test('Contact : clone indépendant', () => {
  const a = new Contact(sample());
  const b = a.clone();
  b.nom = 'Autre';
  assert.equal(a.nom, 'Dupont');
});

// ---------------------------------------------------------------- Carnet
test('Carnet : IDs séquentiels dans l\'ordre d\'ajout', () => {
  const carnet = new Carnet();
  const [a, b, c] = carnet.addAll([sample(), sample({ nom: 'B' }), sample({ nom: 'C' })]);
  assert.deepEqual([a.id, b.id, c.id], [1, 2, 3]);
  assert.equal(carnet.size, 3);
  assert.equal(carnet.get(2).nom, 'B');
  assert.equal(carnet.get('3').nom, 'C');
});

test('Carnet : un ID n\'est jamais réutilisé après suppression', () => {
  const carnet = new Carnet();
  carnet.addAll([sample(), sample()]);
  assert.ok(carnet.remove(2));
  assert.equal(carnet.add(sample()).id, 3);
  assert.equal(carnet.has(2), false);
});

test('Carnet : add copie le contact (pas de partage de référence)', () => {
  const carnet = new Carnet();
  const original = new Contact(sample());
  const stored = carnet.add(original);
  original.nom = 'Modifié';
  assert.equal(stored.nom, 'Dupont');
  assert.equal(original.id, null);
});

test('Carnet : getByIds, replace, clear', () => {
  const carnet = new Carnet();
  carnet.addAll([sample({ nom: 'A' }), sample({ nom: 'B' })]);
  assert.deepEqual(carnet.getByIds([2, 99, 1]).map((c) => c.nom), ['B', 'A']);
  const r = carnet.replace(1, sample({ nom: 'Z' }));
  assert.equal(r.id, 1);
  assert.deepEqual(carnet.getAll().map((c) => c.nom), ['Z', 'B']);
  assert.throws(() => carnet.replace(42, sample()), RangeError);
  carnet.clear();
  assert.ok(carnet.isEmpty());
  assert.equal(carnet.add(sample()).id, 1);
});

test('Carnet : regroupement par domaine (ordre d\'apparition, sans domaine → Non classé)', () => {
  const carnet = new Carnet();
  carnet.addAll([
    sample({ domaine: 'Travaux' }),
    sample({ domaine: 'Comptabilité' }),
    sample({ domaine: '' }),
    sample({ domaine: 'Travaux' }),
  ]);
  const groups = carnet.groupByDomain();
  assert.deepEqual([...groups.keys()], ['Travaux', 'Comptabilité', Carnet.DEFAULT_DOMAIN]);
  assert.deepEqual(groups.get('Travaux').map((c) => c.id), [1, 4]);
  assert.deepEqual(carnet.getDomains(), ['Travaux', 'Comptabilité', 'Non classé']);
});

// ---------------------------------------------------------------- Validation
test('Validation : emails (ABNF + sous-domaines multiples)', () => {
  assert.ok(isValidEmail('albertia@cw.fr'));
  assert.ok(isValidEmail('n.balin@infotel.fr'));
  assert.ok(isValidEmail('prenom.nom@etu.utt.fr'));
  assert.ok(!isValidEmail('sans-arobase.fr'));
  assert.ok(!isValidEmail('a@domaine'));
  assert.ok(!isValidEmail('a b@domaine.fr'));
});

test('Validation : téléphones (PhoneVal)', () => {
  assert.ok(isValidPhone('0612001133'));
  assert.ok(isValidPhone('+33 6 12 00 11 33'));
  assert.ok(!isValidPhone('06.12.00.11.33'));
  assert.ok(!isValidPhone('   '));
  assert.ok(!isValidPhone('+'));
});

test('Validation : dates JJ/MM/AA et JJ/MM/AAAA, dates impossibles', () => {
  assert.equal(parseDate('15/01/23').getUTCFullYear(), 2023);
  assert.equal(parseDate('29/02/2024').getUTCDate(), 29);
  assert.equal(parseDate('29/02/2023'), null);
  assert.equal(parseDate('32/01/23'), null);
  assert.equal(parseDate('10/13/23'), null);
  assert.equal(parseDate('1/1/23'), null);
  assert.equal(formatDate(new Date(2026, 11, 2)), '02/12/26');
});

test('Validation : remarque, « ; » dans le texte d\'une note n\'est pas un séparateur', () => {
  const { notes, problems } = parseRemarque('12/04/23 : OK; transfert service contrat; 20/05/23 - Signé');
  assert.equal(problems.length, 0);
  assert.equal(notes.length, 2);
  assert.equal(notes[0].text, 'OK; transfert service contrat');
  assert.equal(notes[1].text, 'Signé');
});

test('Validation : remarque sans date ou avec date impossible → problèmes signalés', () => {
  const { notes, problems } = parseRemarque('Rappeler lundi');
  assert.equal(notes.length, 1);
  assert.equal(problems.length, 1);
  assert.equal(parseRemarque('31/02/23 : x').problems.length, 1);
  assert.deepEqual(parseRemarque(''), { notes: [], problems: [] });
});
