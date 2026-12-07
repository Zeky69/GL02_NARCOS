'use strict';

/**
 * Tests d'intégration : aller-retour load → edit → save → load, par les services
 * et par le vrai programme en ligne de commande, et performances (SNF02).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const Carnet = require('../src/core/Carnet');
const { loadFile, saveFile } = require('../src/services/StorageService');
const { editContact } = require('../src/services/EditService');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const CLI = path.join(ROOT, 'src', 'cli', 'index.js');
const yes = async () => true;

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gl02-it-'));

/** Lance la CLI avec des commandes envoyées sur l'entrée standard. */
function runCli(args, commands) {
  const res = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    input: commands.map((c) => `${c}\n`).join(''),
    encoding: 'utf8',
    timeout: 15000,
  });
  return { code: res.status, out: res.stdout, err: res.stderr };
}

test('aller-retour par les services : load → edit → save → load', async () => {
  const carnet = new Carnet();
  const loaded = await loadFile(path.join(DATA, 'baseprospect_valide.txt'), carnet);
  assert.equal(loaded.status, 'loaded');
  const count = carnet.size;

  const r = editContact(carnet, 2, {
    set: [{ param: 'fonction', value: 'Directrice générale' }, { param: 'phone2', value: '+33 3 25 00 00 00' }],
    notes: ['Rendez-vous de signature'],
  }, { today: new Date(2026, 11, 2) });
  assert.equal(r.rejected.length, 0);

  const target = path.join(tmpDir(), 'carnet.txt');
  const saved = await saveFile(carnet, target, { confirmWrite: yes });
  assert.equal(saved.status, 'saved');

  const reloaded = new Carnet();
  const again = await loadFile(target, reloaded);
  assert.deepEqual(again.anomalies, []);
  assert.equal(reloaded.size, count);
  // Le regroupement par domaine peut changer l'ordre : on compare par contenu.
  const key = (c) => `${c.nom}|${c.prenom}|${c.email}`;
  const byKey = new Map(reloaded.getAll().map((c) => [key(c), c]));
  for (const c of carnet.getAll()) {
    const twin = byKey.get(key(c));
    assert.ok(twin, `contact retrouvé : ${key(c)}`);
    assert.deepEqual({ ...twin.toJSON(), id: null }, { ...c.toJSON(), id: null });
  }
  const edited = byKey.get(key(carnet.get(2)));
  assert.equal(edited.fonction, 'Directrice générale');
  assert.match(edited.remarque, /02\/12\/26 : Rendez-vous de signature$/);

  // Une deuxième sauvegarde du carnet rechargé produit exactement le même fichier.
  const target2 = path.join(path.dirname(target), 'carnet2.txt');
  await saveFile(reloaded, target2, { confirmWrite: yes });
  assert.equal(fs.readFileSync(target2, 'utf8'), fs.readFileSync(target, 'utf8'));
});

test('aller-retour par la CLI : lancement avec <fichier> → edit → save → nouvelle session load', () => {
  const target = path.join(tmpDir(), 'sortie.txt');
  const first = runCli([path.join('data', 'baseprospect_valide.txt')], [
    'edit 1 --set fonction Responsable achats --add-note Appel de relance',
    `save --path "${target}"`,
    'o',
    'exit',
  ]);
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /Chargement terminé : 12 contact\(s\) ajouté\(s\)/);
  assert.match(first.out, /Contact ID 1 modifié avec succès \(2 modification\(s\)\)/);
  assert.match(first.out, /Sauvegarde réussie : 12 contact\(s\)/);
  assert.ok(fs.existsSync(target));

  const second = runCli([], [`load "${target}"`, 'edit 1 --add-note Contrat signé', 'exit', 'o']);
  assert.equal(second.code, 0, second.err);
  assert.match(second.out, /12 contact\(s\) ajouté\(s\)/);
  assert.match(second.out, /Fonction\s+: Responsable achats/);
  assert.match(second.out, /\] Appel de relance\n.*\] Contrat signé/);
  assert.match(second.out, /pas été sauvegardées/);
});

test('CLI : refuser la sauvegarde n\'écrit aucun fichier, erreurs signalées par le code de sortie', () => {
  const dir = tmpDir();
  const res = runCli([], [
    'load data/baseprospect_corrompu.txt',
    'load data/baseprospect_valide.txt',
    `save --path "${path.join(dir, 'x.txt')}"`,
    'n',
    'exit',
    'o',
  ]);
  assert.equal(res.code, 1, 'une commande a échoué (fichier corrompu)');
  assert.match(res.err, /Ligne 6 : format invalide/);
  assert.match(res.out, /Sauvegarde annulée/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('CLI : --help et --version', () => {
  const help = spawnSync(process.execPath, [CLI, '--help', '--no-color'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  // eslint-disable-next-line no-control-regex
  const cleanHelp = help.stdout.replace(/\u001b\[[0-9;]*m/g, '');
  for (const cmd of ['load', 'save', 'edit', 'list', 'timeline', 'overview', 'import', 'export']) {
    assert.match(cleanHelp, new RegExp(`\\b${cmd}\\b`));
  }
  const version = spawnSync(process.execPath, [CLI, '--version'], { encoding: 'utf8' });
  assert.match(version.stdout, /1\.0\.0/);
});

test('jeu de données : fichiers BaseProspect valides, avec anomalies, corrompu, tronqué', async () => {
  const anomalies = await loadFile(path.join(DATA, 'baseprospect_anomalies.txt'), new Carnet());
  assert.equal(anomalies.added.length, 3);
  assert.equal(anomalies.anomalies.length, 5);

  await assert.rejects(loadFile(path.join(DATA, 'baseprospect_corrompu.txt'), new Carnet()), /Ligne 6/);

  const truncated = await loadFile(path.join(DATA, 'baseprospect_sans_end.txt'), new Carnet(), { confirmForceLoad: yes });
  assert.equal(truncated.endFound, false);
  assert.equal(truncated.added.length, 3);

  const big = await loadFile(path.join(DATA, 'baseprospect_2500.txt'), new Carnet());
  assert.equal(big.added.length, 2500);
  assert.equal(big.domains.length, 12);
  assert.deepEqual(big.anomalies, []);
});

test('jeu de données : fichiers vCard présents et au format 4.0', () => {
  for (const name of ['contacts_valides.vcf', 'contacts_doublons.vcf', 'contacts_incomplets.vcf', 'contacts_invalide.vcf']) {
    const text = fs.readFileSync(path.join(DATA, name), 'utf8');
    assert.match(text, /^BEGIN:VCARD\r\nVERSION:4\.0\r\n/, name);
  }
  const incomplete = fs.readFileSync(path.join(DATA, 'contacts_incomplets.vcf'), 'utf8');
  assert.equal(incomplete.split('BEGIN:VCARD').length - 1, 3);
  assert.ok(!fs.readFileSync(path.join(DATA, 'contacts_invalide.vcf'), 'utf8').includes('END:VCARD'));
});

test('SNF02 : 2500 contacts — load + edit + save + reload en moins d\'une seconde', async () => {
  const start = process.hrtime.bigint();
  const carnet = new Carnet();
  await loadFile(path.join(DATA, 'baseprospect_2500.txt'), carnet);
  editContact(carnet, 1250, { notes: ['Relance'] });
  const target = path.join(tmpDir(), 'perf.txt');
  await saveFile(carnet, target, { confirmWrite: yes });
  const reloaded = new Carnet();
  await loadFile(target, reloaded);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.equal(reloaded.size, 2500);
  assert.ok(ms < 1000, `durée : ${ms.toFixed(0)} ms`);
});

test('SNF02 : la CLI charge, modifie et sauvegarde 2500 contacts en moins d\'une seconde (démarrage compris)', () => {
  const target = path.join(tmpDir(), 'perf-cli.txt');
  const start = process.hrtime.bigint();
  const res = runCli(['data/baseprospect_2500.txt'], ['edit 2500 --add-note Test perf', `save --path "${target}"`, 'o', 'exit']);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.equal(res.code, 0, res.err);
  assert.match(res.out, /Sauvegarde réussie : 2500 contact\(s\)/);
  assert.ok(ms < 1000, `durée : ${ms.toFixed(0)} ms`);
});

test('SF08 : au lancement, un fichier introuvable ou corrompu arrête l\'outil avec un code d\'erreur', () => {
  const missing = runCli(['/introuvable.txt'], []);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /introuvable/);
  assert.doesNotMatch(missing.out, /^> /m);

  const broken = runCli([path.join(DATA, 'baseprospect_corrompu.txt')], []);
  assert.equal(broken.code, 3);
  assert.doesNotMatch(broken.out, /^> /m);

  const ok = runCli([path.join(DATA, 'baseprospect_valide.txt')], ['exit', 'o']);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /^> /m);
});

test('SF03 : export sans sélection refusé par la CLI', () => {
  const res = runCli([path.join(DATA, 'baseprospect_valide.txt')], ['export', 'exit', 'o']);
  assert.match(res.err, /--all ou --ids/);
  assert.equal(res.code, 1);
});
