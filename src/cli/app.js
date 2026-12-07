'use strict';

/**
 * Application CLI : définition des commandes avec Caporal.js et exécution
 * d'une ligne de commande sur le carnet en mémoire de la session.
 *
 * Le carnet vit en mémoire pendant toute la session (shell interactif) : on peut
 * enchaîner load -> list -> edit -> save sans écriture disque intermédiaire, ce qui
 * respecte SNF01 (aucune écriture sans confirmation).
 */

const { Program } = require('@caporal/core');

const pkg = require('../../package.json');
const Carnet = require('../core/Carnet');
const { tokenize, parseOptions, parseIdList, parseNameList } = require('./args');
const { loadAction, saveAction } = require('./commands/baseprospect');
const { editAction } = require('./commands/edit');
const { makeDuplicateHook } = require('./commands/vcard');

/** Options globales gérées par Caporal (ignorées par l'analyse des options de commande). */
const GLOBAL_OPTIONS = Object.freeze({
  help: { type: 'flag', aliases: ['-h'] },
  version: { type: 'flag', aliases: ['-V'] },
  verbose: { type: 'flag', aliases: ['-v'] },
  quiet: { type: 'flag' },
  silent: { type: 'flag' },
  'no-color': { type: 'flag' },
});

/**
 * Commandes fournies par les autres membres de l'équipe.
 * Chaque module exporte une action `(…, options, io) => code de sortie`
 * sur le modèle de src/cli/commands/baseprospect.js.
 */
const EXTERNAL_ACTIONS = Object.freeze({
  list: { module: './commands/views', fn: 'listAction', owner: 'Étudiant 3' },
  timeline: { module: './commands/views', fn: 'timelineAction', owner: 'Étudiant 3' },
  overview: { module: './commands/views', fn: 'overviewAction', owner: 'Étudiant 3' },
  import: { module: './commands/vcard', fn: 'importAction', owner: 'Étudiant 2' },
  export: { module: './commands/vcard', fn: 'exportAction', owner: 'Étudiant 2' },
});

// eslint-disable-next-line no-control-regex
const stripAnsi = (text) => String(text).replace(/\u001b\[[0-9;]*m/g, '');

/** Retourne l'action externe si elle est déjà implémentée, sinon null. */
function findExternalAction(name) {
  const { module, fn } = EXTERNAL_ACTIONS[name];
  try {
    require.resolve(module);
  } catch {
    return null;
  }
  const action = require(module)[fn];
  return typeof action === 'function' ? action : null;
}

/**
 * Crée une session du logiciel.
 * @param {{ io: {log:Function, error:Function, ask:Function, confirm:Function}, today?: Date,
 *           actions?: Record<string, Function> }} params
 *        `actions` permet de fournir (ou de simuler en test) les actions list, timeline, overview, import, export.
 */
function createApp({ io, today, actions = {} } = {}) {
  const carnet = new Carnet();
  const session = {
    tokens: [],
    savedRevision: carnet.revision,
    exitRequested: false,
    failures: 0,
  };

  const args = () => session.tokens.slice(1);
  const usageError = (messages, usage) => {
    for (const m of messages) io.error(`Erreur : ${m}`);
    io.error(`Syntaxe : ${usage}\nUtilisez "${usage.split(' ')[0]} --help" pour plus de détails.`);
    return 1;
  };
  /** Lit les options de la commande en cours (options globales Caporal ignorées). */
  const readOptions = (spec) => parseOptions(args(), { ...GLOBAL_OPTIONS, ...spec });

  async function runExternal(name, usage, buildCall) {
    const action = actions[name] ?? findExternalAction(name);
    if (!action) {
      const { module, fn, owner } = EXTERNAL_ACTIONS[name];
      io.error(`La commande "${name}" n'est pas encore disponible (fonction ${fn} attendue dans src/cli/${module.slice(2)}.js, ${owner}).`);
      return 1;
    }
    const call = buildCall();
    if (call.errors.length) return usageError(call.errors, usage);
    return (await action(...call.params, io)) ?? 0;
  }

  const program = new Program();
  program
    .name('Synchronisation des contacts')
    .bin('node src/cli/index.js')
    .version(pkg.version)
    .description('Contacts des smartphones (vCard) et BaseProspect (RegistreTPE)')
    .configure({ autoCast: false })
    .strict(false);

  // ------------------------------------------------------------ SF08 / SF07 (Étudiant 1)
  program
    .command('load', 'Charger un fichier BaseProspect dans le carnet (SF08)')
    .argument('<fichier>', 'Fichier texte BaseProspect encodé en UTF-8')
    .action(async () => {
      const { positionals, errors } = readOptions({});
      if (positionals.length !== 1) errors.push('un seul fichier attendu (mettez le chemin entre guillemets s\'il contient des espaces).');
      if (errors.length) return usageError(errors, 'load <fichier>');
      // SF08 : si le carnet n'est pas vide, chaque contact ajouté passe par la gestion des doublons (SF04).
      return loadAction(positionals[0], carnet, { beforeAdd: makeDuplicateHook(io) }, io);
    });

  program
    .command('save', 'Sauvegarder le carnet au format BaseProspect, après confirmation (SF07)')
    .option('--path <chemin>', 'Fichier ou répertoire cible (défaut : baseprospect_AAAAMMJJ_HHMM.txt)')
    .action(async () => {
      const { positionals, options, errors } = readOptions({ path: { type: 'rest' } });
      if (positionals.length) errors.push(`argument(s) inattendu(s) "${positionals.join(' ')}".`);
      if (errors.length) return usageError(errors, 'save [--path <chemin>]');
      return saveAction(carnet, {
        path: options.path,
        onSaved: () => { session.savedRevision = carnet.revision; },
      }, io);
    });

  // ------------------------------------------------------------ SF05 (Étudiant 4)
  program
    .command('edit', 'Modifier un contact ou ajouter une interaction datée (SF05)')
    .argument('<id>', 'Identifiant du contact')
    .option('--set <param>', 'Modifier un champ : --set <param> <valeur> (répétable). Param : name/nom, surname/prenom, entreprise, fonction, email, phone, phone2, domaine')
    .option('--add-note <texte>', 'Ajouter une interaction datée du jour à la remarque (250 caractères max)')
    .action(() => editAction(carnet, args(), io, { today }));

  // ------------------------------------------------------------ SF01 / SF06 / SF09 (Étudiant 3)
  program
    .command('list', 'Afficher les contacts du carnet (SF01)')
    .option('--all', 'Tous les contacts (par défaut)')
    .option('--ids <ids>', 'Contacts dont les IDs sont donnés : --ids 1,2,3')
    .option('--interval <nb1>', 'Contacts de nb1 à nb2 : --interval <nb1> [nb2] (un seul nombre : 1 à nb1)')
    .option('--domain <domaines>', 'Filtrer par domaine(s) : --domain D1,D2')
    .option('-p, --pattern <champ,texte>', 'Recherche ciblée, aussi écrite --p <champ>,<texte> (ex. --p name,John)')
    .action(() => runExternal('list', 'list [--all | --ids <ids> | --interval <nb1> [nb2]] [--domain <d1,d2>] [--p <champ>,<texte>]', () => {
      const { positionals, options, errors } = readOptions({
        all: { type: 'flag' },
        ids: { type: 'rest' },
        interval: { type: 'list' },
        domain: { type: 'rest' },
        p: { type: 'rest', aliases: ['-p', '--pattern'] },
      });
      if (positionals.length) errors.push(`argument(s) inattendu(s) "${positionals.join(' ')}".`);
      const normalized = { all: Boolean(options.all) };
      if (options.ids !== undefined) {
        normalized.ids = parseIdList(options.ids);
        if (!normalized.ids) errors.push('--ids attend des identifiants numériques séparés par des virgules.');
      }
      if (options.interval !== undefined) {
        const nums = options.interval;
        if (nums.length > 2 || nums.some((n) => !/^\d+$/.test(n))) errors.push('--interval attend un ou deux nombres entiers.');
        else normalized.interval = nums.length === 1 ? [1, Number(nums[0])] : nums.map(Number);
      }
      if (options.domain !== undefined) normalized.domains = parseNameList(options.domain);
      if (options.p !== undefined) {
        const comma = options.p.indexOf(',');
        if (comma <= 0) errors.push('--p attend <champ>,<texte> (ex. --p name,John).');
        else normalized.p = { field: options.p.slice(0, comma).trim(), text: options.p.slice(comma + 1).trim() };
      }
      return { errors, params: [carnet, normalized] };
    }));

  program
    .command('timeline', 'Chronologie des interactions d\'un contact ou de tout le carnet (SF06)')
    .option('--id <id>', 'Identifiant d\'un contact')
    .option('--all', 'Chronologie de tout le carnet')
    .option('--order <asc|desc>', 'Ordre d\'affichage (desc par défaut)')
    .action(() => runExternal('timeline', 'timeline (--id <id> | --all) [--order asc|desc]', () => {
      const { positionals, options, errors } = readOptions({
        id: { type: 'one' }, all: { type: 'flag' }, order: { type: 'one' },
      });
      if (positionals.length) errors.push(`argument(s) inattendu(s) "${positionals.join(' ')}".`);
      if (options.id !== undefined && !/^\d+$/.test(options.id)) errors.push('--id attend un identifiant numérique.');
      if (options.order !== undefined && !['asc', 'desc'].includes(options.order)) errors.push('--order attend asc ou desc.');
      return {
        errors,
        params: [carnet, {
          id: options.id !== undefined ? Number(options.id) : undefined,
          all: Boolean(options.all),
          order: options.order ?? 'desc',
        }],
      };
    }));

  program
    .command('overview', 'Vue d\'ensemble du carnet par domaine (SF09)')
    .option('--domain <domaines>', 'Limiter à certains domaines : --domain D1,D2')
    .action(() => runExternal('overview', 'overview [--domain <d1,d2>]', () => {
      const { positionals, options, errors } = readOptions({ domain: { type: 'rest' } });
      if (positionals.length) errors.push(`argument(s) inattendu(s) "${positionals.join(' ')}".`);
      return { errors, params: [carnet, { domains: options.domain !== undefined ? parseNameList(options.domain) : undefined }] };
    }));

  // ------------------------------------------------------------ SF02 / SF03 / SF04 (Étudiant 2)
  program
    .command('import', 'Importer des contacts depuis un fichier vCard (SF02, doublons SF04)')
    .argument('<fichier>', 'Fichier .vcf (vCard 4.0)')
    .action(() => runExternal('import', 'import <fichier.vcf>', () => {
      const { positionals, errors } = readOptions({});
      if (positionals.length !== 1) errors.push('un seul fichier attendu.');
      return { errors, params: [positionals[0], carnet, {}] };
    }));

  program
    .command('export', 'Exporter des contacts vers un fichier vCard (SF03)')
    .option('--all', 'Exporter tout le carnet')
    .option('--ids <ids>', 'Exporter les contacts donnés : --ids 1,2,3')
    .option('--domain <domaines>', 'Ne garder que certains domaines : --domain D1,D2 (en plus de --all ou --ids)')
    .option('-o, --output <fichier>', 'Fichier de sortie (défaut : export_AAAAMMJJ_HHMM.vcf)')
    .action(() => runExternal('export', 'export (--all | --ids <id1,id2,...>) [--domain <d1,d2>] [-o <fichier.vcf>]', () => {
      const { positionals, options, errors } = readOptions({
        all: { type: 'flag' }, ids: { type: 'rest' }, domain: { type: 'rest' }, o: { type: 'rest', aliases: ['-o', '--output'] },
      });
      if (positionals.length) errors.push(`argument(s) inattendu(s) "${positionals.join(' ')}".`);
      const normalized = { all: Boolean(options.all), output: options.o };
      if (options.domain !== undefined) normalized.domains = parseNameList(options.domain);
      if (options.ids !== undefined) {
        normalized.ids = parseIdList(options.ids);
        if (!normalized.ids) errors.push('--ids attend des identifiants numériques séparés par des virgules.');
      }
      return { errors, params: [carnet, normalized] };
    }));

  // ------------------------------------------------------------ Session
  program
    .command('exit', 'Quitter le logiciel (une confirmation est demandée s\'il reste des modifications non sauvegardées)')
    .alias('quit')
    .action(async () => {
      if (isDirty() && !(await io.confirm('Des modifications n\'ont pas été sauvegardées (commande "save"). Quitter quand même ?'))) {
        return 0;
      }
      session.exitRequested = true;
      return 0;
    });

  function isDirty() {
    return carnet.revision !== session.savedRevision;
  }

  /**
   * Exécute une commande déjà découpée en mots.
   * @returns {Promise<{code:number, exit:boolean}>}
   */
  async function executeTokens(tokens) {
    if (!tokens.length) return { code: 0, exit: false };
    session.tokens = tokens;
    let code;
    try {
      const result = await program.run(tokens);
      code = typeof result === 'number' && result > 0 ? result : 0;
    } catch (err) {
      io.error(`Erreur : ${stripAnsi(err.message).trim()}`);
      io.error('Tapez "help" pour la liste des commandes, ou "<commande> --help" pour l\'aide d\'une commande.');
      code = 1;
    }
    if (code !== 0) session.failures++;
    return { code, exit: session.exitRequested };
  }

  /** Exécute une ligne tapée dans le shell. */
  async function execute(line) {
    let tokens;
    try {
      tokens = tokenize(line);
    } catch (err) {
      io.error(`Erreur : ${err.message}`);
      session.failures++;
      return { code: 1, exit: false };
    }
    return executeTokens(tokens);
  }

  const hasCommand = (name) => program.commands.some((c) => c.name === name || c.hasAlias(name));

  return {
    carnet,
    program,
    execute,
    executeTokens,
    hasCommand,
    isDirty,
    get failures() { return session.failures; },
  };
}

module.exports = { createApp, EXTERNAL_ACTIONS };
