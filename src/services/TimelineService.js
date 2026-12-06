'use strict';

// Service de chronologie des interactions datées dans les remarques (SF06)
// Pas d'affichage direct ici, juste les calculs et le formatage du texte

const { ContactNotFoundError } = require('../core/errors');

// Formate une Date UTC en JJ/MM/AAAA
function formatDateFr(date) {
  const jour = String(date.getUTCDate()).padStart(2, '0');
  const mois = String(date.getUTCMonth() + 1).padStart(2, '0');
  const annee = String(date.getUTCFullYear());
  return jour + '/' + mois + '/' + annee;
}

// Récupère les interactions datées d'un contact ou de tout le carnet
function getTimeline(carnet, options) {
  const opts = options || {};
  const hasId = opts.id !== undefined && opts.id !== null;
  const hasAll = Boolean(opts.all);
  const order = opts.order || 'desc';

  // Il faut choisir soit --id soit --all, pas les deux ni aucun
  if (hasId && hasAll) {
    return {
      error: 'Impossible d\'utiliser --id et --all en même temps.',
      events: [],
    };
  }
  if (!hasId && !hasAll) {
    return {
      error: 'Vous devez préciser --id <id> ou --all.',
      events: [],
    };
  }
  if (order !== 'asc' && order !== 'desc') {
    return {
      error: 'Ordre invalide : utilisez "asc" ou "desc".',
      events: [],
    };
  }

  let contactsCibles = [];
  let contactUnique = null;

  if (hasId) {
    const idNum = Number(opts.id);
    if (isNaN(idNum)) {
      return {
        error: 'Identifiant invalide : "' + opts.id + '".',
        events: [],
      };
    }
    contactUnique = carnet.get(idNum);
    if (!contactUnique) {
      throw new ContactNotFoundError(idNum);
    }
    contactsCibles = [contactUnique];
  } else {
    contactsCibles = carnet.getAll();
  }

  // On extrait toutes les notes avec une date valide
  const events = [];
  let ignoredCount = 0;

  for (let i = 0; i < contactsCibles.length; i++) {
    const contact = contactsCibles[i];
    const notes = contact.getNotes();

    for (let j = 0; j < notes.length; j++) {
      const note = notes[j];
      // Si la remarque n'a pas de date valide, on la passe
      if (!note.date) {
        ignoredCount++;
        continue;
      }

      events.push({
        date: note.date,
        dateFormatted: formatDateFr(note.date),
        dateText: note.dateText,
        text: note.text,
        contactId: contact.id,
        contactName: contact.fullName,
        entreprise: contact.entreprise,
        domaine: contact.domaine,
      });
    }
  }

  // Tri chronologique (asc = plus ancien d'abord, desc = plus récent d'abord)
  events.sort(function (a, b) {
    const diff = a.date.getTime() - b.date.getTime();
    if (diff !== 0) {
      if (order === 'asc') {
        return diff;
      }
      return -diff;
    }
    // En cas d'égalité de date, on trie par ID de contact
    return a.contactId - b.contactId;
  });

  return {
    error: null,
    mode: hasId ? 'single' : 'all',
    contact: contactUnique,
    order: order,
    events: events,
    ignoredCount: ignoredCount,
  };
}

// Formate la chronologie pour l'affichage dans le terminal
function formatTimeline(result) {
  const lignes = [];
  const sens = result.order === 'asc' ? 'croissant' : 'décroissant';

  if (result.mode === 'single' && result.contact) {
    lignes.push('Chronologie du contact ID ' + result.contact.id + ' — ' + result.contact.fullName + ' (ordre ' + sens + ') :');
  } else {
    lignes.push('Chronologie du carnet complet (ordre ' + sens + ') :');
  }

  if (result.events.length === 0) {
    lignes.push('  Aucune interaction datée trouvée.');
  } else {
    for (let i = 0; i < result.events.length; i++) {
      const ev = result.events[i];
      if (result.mode === 'single') {
        lignes.push('  [' + ev.dateFormatted + '] ' + ev.text);
      } else {
        const infoEntreprise = ev.entreprise ? ' (' + ev.entreprise + ')' : '';
        lignes.push('  [' + ev.dateFormatted + '] #' + ev.contactId + ' ' + ev.contactName + infoEntreprise + ' : ' + ev.text);
      }
    }
  }

  if (result.ignoredCount > 0) {
    lignes.push('Note : ' + result.ignoredCount + ' remarque(s) sans date valide ignorée(s).');
  }

  lignes.push('Total: ' + result.events.length + ' interaction(s) affichée(s)');
  return lignes.join('\n');
}

module.exports = {
  getTimeline,
  formatTimeline,
  formatDateFr,
};
