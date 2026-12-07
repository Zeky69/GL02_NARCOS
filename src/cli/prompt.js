'use strict';

const readline = require('node:readline');

const YES = ['o', 'oui', 'y', 'yes'];

/**
 * Lecteur de lignes partagé par le shell et les questions interactives.
 *
 * Les lignes reçues sont mises en file d'attente : aucune n'est perdue quand
 * l'entrée est redirigée (ex. `node src/cli/index.js < commandes.txt`), même si plusieurs
 * lignes arrivent pendant l'exécution d'une commande.
 */
class LineReader {
  constructor({ input = process.stdin, output = process.stdout } = {}) {
    this.output = output;
    this.interactive = Boolean(input.isTTY);
    this._queue = [];
    this._waiting = null;
    this._closed = false;
    this._rl = readline.createInterface({ input, terminal: this.interactive, output: this.interactive ? output : undefined });
    this._rl.on('line', (line) => this._push(line));
    this._rl.on('close', () => {
      this._closed = true;
      this._push(null);
    });
  }

  _push(line) {
    if (this._waiting) {
      const resolve = this._waiting;
      this._waiting = null;
      resolve(line);
    } else if (line !== null) {
      this._queue.push(line);
    }
  }

  /**
   * Affiche une invite et attend la ligne suivante.
   * @returns {Promise<string|null>} null quand l'entrée est fermée (Ctrl+D, fin de fichier)
   */
  ask(prompt = '') {
    if (prompt) this.output.write(prompt);
    if (this._queue.length) {
      const line = this._queue.shift();
      if (prompt && !this.interactive) this.output.write(`${line}\n`);
      return Promise.resolve(line);
    }
    if (this._closed) {
      if (prompt) this.output.write('\n');
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      this._waiting = (line) => {
        if (prompt && !this.interactive && line !== null) this.output.write(`${line}\n`);
        resolve(line);
      };
    });
  }

  /** Question oui/non : toute réponse autre que o/oui/y/yes vaut non. */
  async confirm(question) {
    const answer = await this.ask(`${question} (o/N) `);
    return answer !== null && YES.includes(answer.trim().toLowerCase());
  }

  close() {
    this._rl.close();
  }
}

/**
 * Question oui/non ponctuelle (hors shell), avec son propre readline.
 * @param {string} question
 * @returns {Promise<boolean>}
 */
async function askYesNo(question) {
  const reader = new LineReader();
  try {
    return await reader.confirm(question);
  } finally {
    reader.close();
  }
}

module.exports = { LineReader, askYesNo };
