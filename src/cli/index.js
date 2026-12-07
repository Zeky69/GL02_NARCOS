#!/usr/bin/env node
'use strict';

/**
 * Point d'entrée du logiciel.
 *
 *   node src/cli/index.js                      -> shell interactif, carnet vide
 *   node src/cli/index.js <fichier.txt>        -> charge le fichier BaseProspect puis ouvre le shell (SF08) ;
 *                                 si le chargement échoue, l'outil s'arrête avec un code d'erreur
 *   node src/cli/index.js <commande> [...]     -> exécute la commande puis ouvre le shell
 *   node src/cli/index.js --help | --version   -> affiche l'aide ou la version et quitte
 *
 * Le shell lit aussi des commandes redirigées : `node src/cli/index.js < commandes.txt`.
 */

const { createApp } = require('./app');
const { LineReader } = require('./prompt');

const BANNER = 'Synchronisation des contacts smartphone / BaseProspect.\n'
  + 'Tapez "help" pour la liste des commandes, "<commande> --help" pour le détail, "exit" pour quitter.';

/**
 * @param {string[]} argv arguments de la ligne de commande
 * @param {{ input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream }} [streams]
 * @returns {Promise<number>} code de sortie
 */
async function main(argv, streams = {}) {
  const output = streams.output ?? process.stdout;
  const errorOutput = streams.errorOutput ?? process.stderr;
  let reader = null;
  const getReader = () => (reader ??= new LineReader({ input: streams.input ?? process.stdin, output }));

  const io = {
    log: (msg = '') => output.write(`${msg}\n`),
    error: (msg = '') => errorOutput.write(`${msg}\n`),
    ask: (question) => getReader().ask(question),
    confirm: (question) => getReader().confirm(question),
  };
  const app = createApp({ io });

  const [first] = argv;
  if (['-h', '--help', 'help', '-V', '--version'].includes(first)) {
    await app.executeTokens(argv);
    return 0;
  }

  try {
    if (first !== undefined) {
      // SF08 : on peut passer directement le fichier au lancement de l'outil.
      const loads = !app.hasCommand(first) || first === 'load';
      const { code } = await app.executeTokens(loads ? (app.hasCommand(first) ? argv : ['load', ...argv]) : argv);
      // SF08 : fichier introuvable, illisible ou mal formé -> l'outil s'arrête net avec le code d'erreur.
      if (loads && code !== 0) return code;
    }

    const shell = getReader();
    io.log(BANNER);
    for (;;) {
      const line = await shell.ask('> ');
      if (line === null) {
        if (app.isDirty()) io.error('Fin de l\'entrée : les modifications non sauvegardées sont perdues.');
        break;
      }
      const { exit } = await app.execute(line);
      if (exit) break;
    }
  } finally {
    if (reader) reader.close();
  }
  return app.failures ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }, (err) => {
    process.stderr.write(`Erreur inattendue : ${err.stack || err.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { main };
