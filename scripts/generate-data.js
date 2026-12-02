#!/usr/bin/env node
'use strict';

/**
 * Génère le jeu de données de test du dossier data/ (déterministe : même résultat à chaque exécution).
 *
 *   node scripts/generate-data.js
 *
 * Fichiers BaseProspect (.txt) et vCard 4.0 (.vcf), valides et corrompus,
 * plus un gros carnet de 2500 contacts pour les tests de performance (SNF02).
 */

const fs = require('node:fs');
const path = require('node:path');

const Contact = require('../src/core/Contact');
const { serialize } = require('../src/parsers/BaseProspectParser');

const OUT = path.join(__dirname, '..', 'data');
const CRLF = '\r\n';

const DOMAINS = [
  'Nettoyage de locaux', 'Sécurité électronique', 'Travaux et aménagements', 'Comptabilité',
  'Fontaines à eau', 'Informatique', 'Plomberie', 'Électricité', 'Espaces verts',
  'Transport et logistique', 'Restauration', 'Imprimerie',
];
const NOMS = ['MARTIN', 'BERNARD', 'DUBOIS', 'THOMAS', 'ROBERT', 'RICHARD', 'PETIT', 'DURAND', 'LEROY', 'MOREAU',
  'SIMON', 'LAURENT', 'LEFÈVRE', 'MICHEL', 'GARCIA', 'DAVID', 'BERTRAND', 'ROUX', 'VINCENT', 'FOURNIER'];
const PRENOMS = ['Jean', 'Marie', 'Pierre', 'Sophie', 'Luc', 'Camille', 'Hélène', 'Nicolas', 'Julie', 'Émile',
  'Claire', 'Antoine', 'Léa', 'Hugo', 'Chloé', 'Louis', 'Manon', 'Paul', 'Inès', 'Théo'];
const FONCTIONS = ['Gérant', 'Directeur commercial', 'Responsable achats', 'Assistant de direction', 'Artisan',
  'Comptable', 'Responsable technique', 'Chef de projet'];
const ENTREPRISES = ['Sodexim', 'infoTel', 'ClearWater', 'BTP Services', 'Compta Plus', 'AquaPur', 'NetPro', 'ElecPlus',
  'Jardins & Co', 'TransLog', 'Saveurs Locales', 'ImprimTout'];
const NOTES = ['Premier contact téléphonique', 'Envoi de la plaquette', 'Rendez-vous fixé', 'Relance par mail',
  'Devis envoyé', 'Contrat validé et signé', 'Pas intéressé pour le moment', 'Rappeler dans un mois'];

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ascii = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const pad = (n) => String(n).padStart(2, '0');

function makeContacts(count, seed) {
  const rand = rng(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const contacts = [];
  for (let i = 0; i < count; i++) {
    const nom = pick(NOMS);
    const prenom = pick(PRENOMS);
    const entreprise = `${pick(ENTREPRISES)} ${i + 1}`;
    const notes = [];
    const nbNotes = Math.floor(rand() * 3);
    for (let n = 0; n < nbNotes; n++) {
      const date = `${pad(1 + Math.floor(rand() * 28))}/${pad(1 + Math.floor(rand() * 12))}/${rand() < 0.5 ? '2' + (3 + Math.floor(rand() * 3)) : '202' + (3 + Math.floor(rand() * 3))}`;
      notes.push(`${date} : ${pick(NOTES)}`);
    }
    contacts.push(new Contact({
      nom,
      prenom,
      entreprise,
      fonction: pick(FONCTIONS),
      email: `${ascii(prenom)}.${ascii(nom)}${i + 1}@${ascii(entreprise.split(' ')[0])}.fr`,
      telephone1: `0${6 + Math.floor(rand() * 2)} ${pad(i % 100)} ${pad(Math.floor(i / 100) % 100)} ${pad(Math.floor(rand() * 100))} ${pad(Math.floor(rand() * 100))}`,
      telephone2: rand() < 0.2 ? `03 25 ${pad(Math.floor(rand() * 100))} ${pad(Math.floor(rand() * 100))} ${pad(Math.floor(rand() * 100))}` : '',
      remarque: notes.join('; '),
      domaine: DOMAINS[Math.floor(rand() * DOMAINS.length)],
    }));
  }
  return contacts;
}

/** Échappement d'une valeur texte vCard (RFC 6350 §3.4). */
const vEscape = (s) => s.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n');

function toVCard(c, { omit = [] } = {}) {
  const lines = ['BEGIN:VCARD', 'VERSION:4.0'];
  if (!omit.includes('fn')) lines.push(`FN:${vEscape(`${c.prenom} ${c.nom}`)}`);
  if (!omit.includes('n')) lines.push(`N:${vEscape(c.nom)};${vEscape(c.prenom)};;;`);
  if (!omit.includes('org')) lines.push(`ORG:${vEscape(c.entreprise)}`);
  if (!omit.includes('title')) lines.push(`TITLE:${vEscape(c.fonction)}`);
  if (!omit.includes('email')) lines.push(`EMAIL;TYPE=work:${c.email}`);
  if (!omit.includes('tel')) lines.push(`TEL;TYPE=cell:${c.telephone1}`);
  if (c.telephone2) lines.push(`TEL;TYPE=work:${c.telephone2}`);
  if (c.domaine) lines.push(`CATEGORIES:${vEscape(c.domaine)}`);
  if (c.remarque) lines.push(`NOTE:${vEscape(c.remarque)}`);
  lines.push('END:VCARD');
  return lines.join(CRLF) + CRLF;
}

function write(name, content) {
  fs.writeFileSync(path.join(OUT, name), content, 'utf8');
  return name;
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const written = [];

  // --- BaseProspect valide (petit) -----------------------------------------------
  const small = makeContacts(12, 42);
  written.push(write('baseprospect_valide.txt', serialize(small)));

  // --- BaseProspect volumineux (SNF02 : plusieurs milliers de contacts) ----------
  written.push(write('baseprospect_2500.txt', serialize(makeContacts(2500, 2026))));

  // --- BaseProspect avec anomalies non bloquantes (SF08) -------------------------
  written.push(write('baseprospect_anomalies.txt', [
    '### Domaine : Fontaines à eau',
    'Nom : PETIT', 'Prénom :', 'Entreprise : AquaPur', 'Fonction : Directeur',
    'Email : petit@aquapur.fr', 'Téléphone1 : 06 01 02 03 04',
    'Remarque : Rappeler la semaine prochaine; 31/02/23 : date impossible',
    'Nom : GRAND', 'Prénom : Marc', 'Entreprise : AquaPur',
    'Email : grand@aquapur.fr', 'Téléphone1 : 06 01 02 03 05',
    'Nom : LONG', 'Prénom : Anne', 'Entreprise : AquaPur', 'Fonction : Comptable',
    'Email : long@aquapur.fr', 'Téléphone1 : 06 01 02 03 06',
    `Remarque : 10/10/24 : ${'Échange très détaillé avec la cliente. '.repeat(7).trim()}`,
    'END', '',
  ].join(CRLF)));

  // --- BaseProspect corrompu : ligne mal formée, chargement annulé (SF08) --------
  written.push(write('baseprospect_corrompu.txt', [
    '### Domaine : Travaux et aménagements',
    'Nom : DURAND', 'Prénom : Paul', 'Entreprise : BTP Services', 'Fonction : Artisan',
    'Email : paul.durand@btp', 'Téléphone1 : 06 11 22 33 44',
    'END', '',
  ].join(CRLF)));

  // --- BaseProspect tronqué : balise END absente (SF08) --------------------------
  const truncated = serialize(small.slice(0, 3)).replace(/END\r\n$/, '');
  written.push(write('baseprospect_sans_end.txt', truncated));

  // --- vCard valide ---------------------------------------------------------------
  const phone = makeContacts(6, 7);
  written.push(write('contacts_valides.vcf', phone.map((c) => toVCard(c)).join('')));

  // --- vCard avec doublons du fichier baseprospect_valide.txt (SF04) -------------
  const [a, b, c] = small;
  const dupPhone = new Contact({ ...a.toJSON(), email: 'nouvelle.adresse@exemple.fr', fonction: 'Nouveau poste' });
  const dupEmail = new Contact({ ...b.toJSON(), telephone1: '07 99 99 99 99' });
  const dupName = new Contact({ ...c.toJSON(), email: 'autre@exemple.fr', telephone1: '07 88 88 88 88', entreprise: 'Nouvelle Entreprise' });
  written.push(write('contacts_doublons.vcf', [dupPhone, dupEmail, dupName, phone[0]].map((x) => toVCard(x)).join('')));

  // --- vCard avec champs obligatoires manquants (SF02) ---------------------------
  const inc = makeContacts(3, 99);
  written.push(write('contacts_incomplets.vcf', [
    toVCard(inc[0], { omit: ['title'] }),
    toVCard(inc[1], { omit: ['email', 'tel'] }),
    toVCard(inc[2]),
  ].join('')));

  // --- vCard non conforme : END:VCARD manquant (SF02, gestion d'erreurs) ----------
  written.push(write('contacts_invalide.vcf', toVCard(inc[2]).replace(`END:VCARD${CRLF}`, '')));

  return written;
}

if (require.main === module) {
  for (const name of main()) process.stdout.write(`data/${name}\n`);
}

module.exports = { main, makeContacts };
