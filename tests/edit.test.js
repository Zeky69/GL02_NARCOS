'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Carnet = require('../src/core/Carnet');
const { editContact } = require('../src/services/EditService');
const { ContactNotFoundError } = require('../src/core/errors');

const TODAY = new Date(2026, 11, 2);

function carnetWithOne(over = {}) {
  const carnet = new Carnet();
  carnet.add({
    nom: 'SMITH', prenom: 'Dan', entreprise: 'infoTel', fonction: 'Conseiller',
    email: 'smithd@centre.fr', telephone1: '0612001133', domaine: 'Informatique', ...over,
  });
  return carnet;
}

test('edit : --set de plusieurs champs avec les noms du cahier (surname, name)', () => {
  const carnet = carnetWithOne();
  const r = editContact(carnet, 1, { set: [{ param: 'surname', value: 'John' }, { param: 'name', value: 'Doe' }] });
  assert.deepEqual(r.rejected, []);
  assert.equal(r.applied.length, 2);
  assert.equal(carnet.get(1).prenom, 'John');
  assert.equal(carnet.get(1).nom, 'Doe');
  assert.equal(r.contact.id, 1);
});

test('edit : contact inexistant → ContactNotFoundError', () => {
  assert.throws(() => editContact(carnetWithOne(), 42, { set: [{ param: 'name', value: 'X' }] }), ContactNotFoundError);
});

test('edit : paramètre inconnu ignoré, les autres changements appliqués', () => {
  const carnet = carnetWithOne();
  const r = editContact(carnet, 1, { set: [{ param: 'nmae', value: 'X' }, { param: 'fonction', value: 'Directeur' }] });
  assert.equal(r.rejected.length, 1);
  assert.match(r.rejected[0].reason, /non reconnu/);
  assert.equal(carnet.get(1).fonction, 'Directeur');
});

test('edit : vider un champ obligatoire est refusé avec la liste des champs requis', () => {
  const carnet = carnetWithOne();
  const r = editContact(carnet, 1, { set: [{ param: 'email', value: '' }] });
  assert.equal(r.applied.length, 0);
  assert.match(r.rejected[0].reason, /Nom, Prénom, Entreprise, Fonction, Email, Téléphone1/);
  assert.equal(carnet.get(1).email, 'smithd@centre.fr');
  const before = carnet.revision;
  assert.equal(carnet.revision, before, 'aucune modification enregistrée');
});

test('edit : vider un champ optionnel est autorisé', () => {
  const carnet = carnetWithOne({ telephone2: '0325487612' });
  const r = editContact(carnet, 1, { set: [{ param: 'phone2', value: '' }] });
  assert.equal(r.rejected.length, 0);
  assert.equal(carnet.get(1).telephone2, '');
});

test('edit : email et téléphone invalides refusés', () => {
  const carnet = carnetWithOne();
  const r = editContact(carnet, 1, { set: [{ param: 'mail', value: 'pas-un-mail' }, { param: 'phone', value: '06.12' }] });
  assert.equal(r.rejected.length, 2);
  assert.equal(carnet.get(1).email, 'smithd@centre.fr');
});

test('edit : --add-note ajoute une interaction datée du jour', () => {
  const carnet = carnetWithOne();
  editContact(carnet, 1, { notes: ['Premier appel'] }, { today: TODAY });
  assert.equal(carnet.get(1).remarque, '02/12/26 : Premier appel');
  editContact(carnet, 1, { notes: ['Relance; devis envoyé'] }, { today: TODAY });
  assert.equal(carnet.get(1).remarque, '02/12/26 : Premier appel; 02/12/26 : Relance; devis envoyé');
  const notes = carnet.get(1).getNotes();
  assert.equal(notes.length, 2);
  assert.equal(notes[1].text, 'Relance; devis envoyé');
});

test('edit : --add-note qui dépasse 250 caractères est annulé', () => {
  const carnet = carnetWithOne({ remarque: `01/01/26 : ${'x'.repeat(220)}` });
  const r = editContact(carnet, 1, { notes: ['Une note de trop pour la limite'] }, { today: TODAY });
  assert.equal(r.applied.length, 0);
  assert.match(r.rejected[0].reason, /250/);
  assert.equal(carnet.get(1).remarque.length, 231);
});

test('edit : note vide refusée, retours à la ligne neutralisés', () => {
  const carnet = carnetWithOne();
  assert.equal(editContact(carnet, 1, { notes: ['   '] }).rejected.length, 1);
  editContact(carnet, 1, { set: [{ param: 'fonction', value: 'Chef\nde projet' }] });
  assert.equal(carnet.get(1).fonction, 'Chef de projet');
});

test('edit : aucune modification appliquée → contact inchangé (même révision)', () => {
  const carnet = carnetWithOne();
  const before = carnet.revision;
  editContact(carnet, 1, { set: [{ param: 'inconnu', value: 'x' }] });
  assert.equal(carnet.revision, before);
});
