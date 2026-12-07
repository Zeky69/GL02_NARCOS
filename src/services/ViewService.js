'use strict';

// Service de consultation et de filtrage des contacts (SF01)
// Pas d'affichage direct ici pour garder la logique séparée du CLI

const Contact = require('../core/Contact');
const Carnet = require('../core/Carnet');

// Enlève les accents et met en minuscules pour comparer plus facilement
function normaliserTexte(texte) {
  if (!texte) {
    return '';
  }
  return String(texte)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// Vérifie les options et retourne les contacts sélectionnés + filtrés
function getContacts(carnet, options) {
  const opts = options || {};

  // On vérifie qu'un seul sélecteur est utilisé à la fois
  let nbSelecteurs = 0;
  if (opts.all) nbSelecteurs++;
  if (opts.ids !== undefined) nbSelecteurs++;
  if (opts.interval !== undefined) nbSelecteurs++;

  if (nbSelecteurs > 1) {
    return {
      error: 'Les options --all, --ids et --interval sont exclusives : on ne peut en utiliser qu\'une seule à la fois.',
      contacts: [],
      missingIds: [],
    };
  }

  let selection = [];
  const missingIds = [];

  // 1. Sélection des contacts selon le mode choisi
  if (opts.ids !== undefined) {
    if (!Array.isArray(opts.ids) || opts.ids.length === 0) {
      return {
        error: 'L\'option --ids attend au moins un identifiant.',
        contacts: [],
        missingIds: [],
      };
    }

    // On évite d'afficher deux fois le même contact si un ID est répété
    const vus = [];
    for (let i = 0; i < opts.ids.length; i++) {
      const id = Number(opts.ids[i]);
      if (vus.includes(id)) {
        continue;
      }
      vus.push(id);

      const contact = carnet.get(id);
      if (contact) {
        selection.push(contact);
      } else {
        missingIds.push(id);
      }
    }
  } else if (opts.interval !== undefined) {
    if (!Array.isArray(opts.interval) || opts.interval.length < 1 || opts.interval.length > 2) {
      return {
        error: 'L\'option --interval attend un ou deux nombres entiers.',
        contacts: [],
        missingIds: [],
      };
    }

    let debut;
    let fin;
    if (opts.interval.length === 1) {
      debut = 1;
      fin = Number(opts.interval[0]);
    } else {
      debut = Number(opts.interval[0]);
      fin = Number(opts.interval[1]);
    }

    if (isNaN(debut) || isNaN(fin) || debut < 1 || fin < 1 || debut > fin) {
      return {
        error: 'Intervalle invalide : les bornes doivent être >= 1 et la première doit être <= à la deuxième.',
        contacts: [],
        missingIds: [],
      };
    }

    const tous = carnet.getAll();
    for (let i = 0; i < tous.length; i++) {
      const c = tous[i];
      if (c.id >= debut && c.id <= fin) {
        selection.push(c);
      }
    }
  } else {
    // Par défaut (ou avec --all) on prend tout le carnet
    selection = carnet.getAll();
  }

  // 2. Filtre par domaine (si --domain est donné)
  if (opts.domains !== undefined && opts.domains.length > 0) {
    const domainesCherches = [];
    for (let i = 0; i < opts.domains.length; i++) {
      domainesCherches.push(normaliserTexte(opts.domains[i]));
    }

    const filtresDomaine = [];
    for (let i = 0; i < selection.length; i++) {
      const c = selection[i];
      const domaineContact = normaliserTexte(c.domaine || Carnet.DEFAULT_DOMAIN);
      if (domainesCherches.includes(domaineContact)) {
        filtresDomaine.push(c);
      }
    }
    selection = filtresDomaine;
  }

  // 3. Filtre ciblé sur un champ (si --p <champ>,<texte> est donné)
  if (opts.p !== undefined) {
    const champ = Contact.resolveField(opts.p.field);
    if (!champ) {
      return {
        error: 'Champ "' + opts.p.field + '" inconnu pour --p. Champs possibles : nom, prenom, entreprise, fonction, email, telephone1, telephone2, remarque, domaine.',
        contacts: [],
        missingIds: [],
      };
    }

    const texteRecherche = normaliserTexte(opts.p.text);
    if (!texteRecherche) {
      return {
        error: 'Le texte à rechercher pour --p ne peut pas être vide.',
        contacts: [],
        missingIds: [],
      };
    }

    const filtresChamp = [];
    for (let i = 0; i < selection.length; i++) {
      const c = selection[i];
      let valeur = c[champ];
      if (champ === 'domaine' && !valeur) {
        valeur = Carnet.DEFAULT_DOMAIN;
      }

      const valeurNorm = normaliserTexte(valeur);
      let trouve = valeurNorm.includes(texteRecherche);

      // Pour les téléphones on accepte aussi la recherche sans espaces
      if (!trouve && (champ === 'telephone1' || champ === 'telephone2')) {
        const telSansEspace = valeurNorm.replace(/\s+/g, '');
        const rechSansEspace = texteRecherche.replace(/\s+/g, '');
        if (telSansEspace.includes(rechSansEspace)) {
          trouve = true;
        }
      }

      if (trouve) {
        filtresChamp.push(c);
      }
    }
    selection = filtresChamp;
  }

  return {
    error: null,
    contacts: selection,
    missingIds: missingIds,
  };
}

// Ligne de total de la maquette SF01 (tout est affiché sur une seule page)
function formatTotal(nombre) {
  return 'Total : ' + nombre + ' contact(s) affiché(s) [Page 1/1]';
}

// Prépare le tableau texte à afficher dans le terminal (colonnes de la maquette SF01)
function formatContactTable(contacts) {
  const liste = contacts || [];

  if (liste.length === 0) {
    return 'Aucun contact à afficher.\n' + formatTotal(0);
  }

  const labels = ['ID', 'Nom et Prénom', 'Entreprise', 'Fonction', 'Email', 'Téléphone'];

  // On prépare les valeurs de chaque ligne pour calculer la largeur des colonnes
  const lignes = [];
  const largeurs = labels.map(function (l) { return l.length; });

  for (let i = 0; i < liste.length; i++) {
    const c = liste[i];
    const row = [
      String(c.id),
      c.fullName || '-',
      c.entreprise || '-',
      c.fonction || '-',
      c.email || '-',
      c.telephone1 || '-',
    ];

    for (let j = 0; j < row.length; j++) {
      if (row[j].length > largeurs[j]) {
        largeurs[j] = row[j].length;
      }
    }
    lignes.push(row);
  }

  const sortie = [];
  sortie.push(labels.map(function (l, j) { return l.padEnd(largeurs[j]); }).join(' | '));
  sortie.push(largeurs.map(function (w) { return '-'.repeat(w); }).join('-+-'));

  // On aligne l'ID à droite, le reste à gauche
  for (let i = 0; i < lignes.length; i++) {
    sortie.push(lignes[i].map(function (v, j) {
      return j === 0 ? v.padStart(largeurs[j]) : v.padEnd(largeurs[j]);
    }).join(' | '));
  }

  sortie.push('');
  sortie.push(formatTotal(liste.length));

  return sortie.join('\n');
}

module.exports = {
  getContacts,
  formatContactTable,
  formatTotal,
  normaliserTexte,
};
