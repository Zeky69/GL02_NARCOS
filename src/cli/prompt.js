'use strict';

const readline = require('node:readline/promises');

/**
 * Pose une question oui/non dans le terminal (readline).
 * Toute réponse autre que o/oui/y/yes est considérée comme un refus.
 * @param {string} question
 * @returns {Promise<boolean>}
 */
async function askYesNo(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} (o/N) `)).trim().toLowerCase();
    return ['o', 'oui', 'y', 'yes'].includes(answer);
  } finally {
    rl.close();
  }
}

module.exports = { askYesNo };
