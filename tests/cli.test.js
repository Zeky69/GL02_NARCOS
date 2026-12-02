'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { tokenize, parseOptions, parseIdList } = require('../src/cli/args');
const { createApp } = require('../src/cli/app');
const { editAction } = require('../src/cli/commands/edit');
const Carnet = require('../src/core/Carnet');

const FIX = path.join(__dirname, 'fixtures');

function fakeIO(answers = []) {
  const out = []; const err = []; const questions = [];
  return {
    out, err, questions,
    log: (m) => out.push(m),
    error: (m) => err.push(m),
    ask: async (q) => { questions.push(q); return answers.shift() ?? null; },
    confirm: async (q) => { questions.push(q); return ['o', 'oui'].includes(answers.shift()); },
  };
}

// ---------------------------------------------------------------- Découpage de la ligne
test('tokenize : espaces, guillemets simples et doubles, échappement', () => {
  assert.deepEqual(tokenize('edit 3 --set name Doe'), ['edit', '3', '--set', 'name', 'Doe']);
  assert.deepEqual(tokenize('load "mon fichier.txt"'), ['load', 'mon fichier.txt']);
  assert.deepEqual(tokenize("edit 1 --add-note 'Appel; rappel'"), ['edit', '1', '--add-note', 'Appel; rappel']);
  assert.deepEqual(tokenize('a "dit \\"oui\\"" ""'), ['a', 'dit "oui"', '']);
  assert.deepEqual(tokenize('   '), []);
  assert.throws(() => tokenize('load "abc'), /non fermé/);
});

test('parseOptions : pair répétée, rest, list, flag, option inconnue', () => {
  const spec = {
    set: { type: 'pair', multiple: true },
    'add-note': { type: 'rest', multiple: true },
    interval: { type: 'list' },
    all: { type: 'flag' },
  };
  const r = parseOptions(['3', '--set', 'fonction', 'Directeur', 'commercial', '--set', 'name', 'Doe',
    '--add-note', 'Appel', 'de', 'relance', '--interval', '2', '5', '--all', '--oops'], spec);
  assert.deepEqual(r.positionals, ['3']);
  assert.deepEqual(r.options.set, [{ param: 'fonction', value: 'Directeur commercial' }, { param: 'name', value: 'Doe' }]);
  assert.deepEqual(r.options['add-note'], ['Appel de relance']);
  assert.deepEqual(r.options.interval, ['2', '5']);
  assert.equal(r.options.all, true);
  assert.deepEqual(r.errors, ['option "--oops" non reconnue.']);
});

test('parseOptions : valeur manquante et option en double signalées', () => {
  const r = parseOptions(['--order', '--order', 'asc', '--order', 'desc'], { order: { type: 'one' } });
  assert.equal(r.errors.length, 2);
  assert.equal(r.options.order, 'asc');
});

test('parseIdList', () => {
  assert.deepEqual(parseIdList('1, 2,3'), [1, 2, 3]);
  assert.equal(parseIdList('1,a'), null);
  assert.equal(parseIdList(''), null);
});

// ---------------------------------------------------------------- Action edit
test('editAction : syntaxe du cahier « 3 --set surname John --set name Doe »', async () => {
  const app = createApp({ io: fakeIO() });
  await app.execute(`load ${path.join(FIX, 'valide.txt')}`);
  const io = fakeIO();
  const code = editAction(app.carnet, ['3', '--set', 'surname', 'John', '--set', 'name', 'Doe'], io);
  assert.equal(code, 0);
  assert.match(io.out[0], /Contact ID 3 modifié avec succès \(2 modification\(s\)\)/);
  assert.match(io.out[1], /Contact ID 3 — DOE John/);
  assert.match(io.out[1], /Historique des remarques \(1\)/);
});

test('editAction : erreurs (id manquant, id inconnu, rien à modifier, paramètre inconnu)', () => {
  const carnet = new Carnet();
  carnet.add({ nom: 'A', prenom: 'a', entreprise: 'E', fonction: 'F', email: 'a@e.fr', telephone1: '01' });
  let io = fakeIO();
  assert.equal(editAction(carnet, [], io), 1);
  assert.match(io.err[0], /identifiant du contact manquant/);
  io = fakeIO();
  assert.equal(editAction(carnet, ['9', '--set', 'name', 'X'], io), 6);
  assert.match(io.err[0], /Aucun contact avec l'ID 9/);
  io = fakeIO();
  assert.equal(editAction(carnet, ['1'], io), 1);
  assert.match(io.err.join('\n'), /aucune modification demandée/);
  io = fakeIO();
  assert.equal(editAction(carnet, ['1', '--set', 'ville', 'Troyes', '--set', 'nom', 'B'], io), 1);
  assert.match(io.err.join('\n'), /"ville" non reconnu.*Changement ignoré/);
  assert.match(io.err.join('\n'), /--help/);
  assert.equal(carnet.get(1).nom, 'B');
});

// ---------------------------------------------------------------- Application (Caporal)
test('app : commandes connues et inconnues', async () => {
  const io = fakeIO();
  const app = createApp({ io });
  for (const name of ['load', 'save', 'edit', 'list', 'timeline', 'overview', 'import', 'export', 'exit', 'quit']) {
    assert.ok(app.hasCommand(name), name);
  }
  const r = await app.execute('nope');
  assert.equal(r.code, 1);
  assert.match(io.err[0], /Unknown command nope/);
  assert.match(io.err[1], /help/);
});

test('app : guillemet non fermé signalé sans planter', async () => {
  const io = fakeIO();
  const app = createApp({ io });
  const r = await app.execute('load "abc');
  assert.equal(r.code, 1);
  assert.match(io.err[0], /non fermé/);
});

test('app : commandes des autres étudiants signalées comme non disponibles tant qu\'elles n\'existent pas', async () => {
  const io = fakeIO();
  const app = createApp({ io });
  const r = await app.execute('list --all');
  assert.equal(r.code, 1);
  assert.match(io.err[0], /pas encore disponible.*listAction.*src\/cli\/commands\/views\.js/);
});

test('app : load → edit → save dans la même session, état « non sauvegardé » suivi', async () => {
  const dir = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'narcos-cli-'));
  const target = path.join(dir, 'out.txt');
  const io = fakeIO(['o']);
  const app = createApp({ io, today: new Date(2026, 11, 2) });
  assert.equal(app.isDirty(), false);
  assert.equal((await app.execute(`load "${path.join(FIX, 'valide.txt')}"`)).code, 0);
  assert.equal(app.isDirty(), true);
  assert.equal((await app.execute('edit 1 --add-note Rendez-vous fixé')).code, 0);
  assert.equal((await app.execute(`save --path "${target}"`)).code, 0);
  assert.equal(app.isDirty(), false);
  assert.match(require('node:fs').readFileSync(target, 'utf8'), /Remarque : .*; 02\/12\/26 : Rendez-vous fixé\r\n/);
});

test('app : exit demande confirmation s\'il reste des modifications', async () => {
  const io = fakeIO(['n', 'o']);
  const app = createApp({ io });
  await app.execute(`load ${path.join(FIX, 'valide.txt')}`);
  assert.equal((await app.execute('exit')).exit, false);
  assert.match(io.questions[0], /pas été sauvegardées/);
  assert.equal((await app.execute('quit')).exit, true);

  const clean = createApp({ io: fakeIO() });
  assert.equal((await clean.execute('exit')).exit, true);
});

test('app : options de list/timeline/overview/export lues et transmises aux actions', async () => {
  const calls = [];
  const record = (name) => async (...params) => { calls.push([name, params.slice(0, -1)]); return 0; };
  const io = fakeIO();
  const app = createApp({
    io,
    actions: Object.fromEntries(['list', 'timeline', 'overview', 'import', 'export'].map((n) => [n, record(n)])),
  });
  const carnet = app.carnet;

  await app.execute('list --interval 5 --domain Nettoyage de locaux, Comptabilité --p name, John');
  assert.deepEqual(calls.at(-1), ['list', [carnet, {
    all: false, interval: [1, 5], domains: ['Nettoyage de locaux', 'Comptabilité'], p: { field: 'name', text: 'John' },
  }]]);
  await app.execute('list --ids 1, 2, 3 -p entreprise,infoTel');
  assert.deepEqual(calls.at(-1)[1][1], { all: false, ids: [1, 2, 3], p: { field: 'entreprise', text: 'infoTel' } });
  await app.execute('list --interval 2 5');
  assert.deepEqual(calls.at(-1)[1][1].interval, [2, 5]);
  await app.execute('timeline --id 3 --order asc');
  assert.deepEqual(calls.at(-1), ['timeline', [carnet, { id: 3, all: false, order: 'asc' }]]);
  await app.execute('timeline --all');
  assert.equal(calls.at(-1)[1][1].order, 'desc');
  await app.execute('overview --domain Plomberie,Imprimerie');
  assert.deepEqual(calls.at(-1), ['overview', [carnet, { domains: ['Plomberie', 'Imprimerie'] }]]);
  await app.execute('import "data/contacts valides.vcf"');
  assert.deepEqual(calls.at(-1), ['import', ['data/contacts valides.vcf', carnet, {}]]);
  await app.execute('export --ids 1,2 -o sortie.vcf');
  assert.deepEqual(calls.at(-1), ['export', [carnet, { all: false, output: 'sortie.vcf', ids: [1, 2] }]]);

  const before = calls.length;
  for (const bad of ['list --interval a', 'list --interval 1 2 3', 'list --ids 1,x', 'list --p nom', 'timeline --order up', 'timeline --id x', 'export --ids', 'list --bad']) {
    const r = await app.execute(bad);
    assert.equal(r.code, 1, bad);
  }
  assert.equal(calls.length, before, 'aucune action appelée avec des options invalides');
  assert.match(io.err.join('\n'), /Syntaxe : list/);
});
