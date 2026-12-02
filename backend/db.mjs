import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  loadStoreFromSqlite,
  saveStoreToSqlite,
  reindexCourseChunksFTS5,
  searchChunksFTS5,
  saveCourseChunkEmbeddings,
  getCourseChunkEmbeddings,
  deleteCourseChunkEmbeddings,
  queryUserCoursesRelational,
  getSqliteStats
} from './sqlite-store.mjs';
import { reviewCardFSRS6 } from './fsrs.mjs';

export {
  reindexCourseChunksFTS5,
  searchChunksFTS5,
  saveCourseChunkEmbeddings,
  getCourseChunkEmbeddings,
  deleteCourseChunkEmbeddings,
  queryUserCoursesRelational,
  getSqliteStats
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const DB_JSON_PATH = path.join(ROOT_DIR, 'donnees.json');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function loadEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  const cfg = {
    GOOGLE_API_KEY: process.env.GOOGLE_API_KEY || '',
    MODELE_IA: process.env.MODELE_IA || 'gemini-4-hydrogen',
    MODELE_EMBEDDING: process.env.MODELE_EMBEDDING || 'gemini-embedding-2',
    MODE_DEV: 'true',
    PORT: '3000',
    TAILLE_MAX_FICHIER_MO: '50',
    LIMITE_MESSAGES_PAR_JOUR: '100',
    SECRET_JWT: 'agent_pedagogue_local_secret',
    PAIEMENT_MODE: 'simule',
  };
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx > 0) {
        const k = trimmed.slice(0, idx).trim();
        const v = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
        cfg[k] = v;
      }
    }
  }
  return cfg;
}

export function saveApiKeyToEnv(newKey, newModel) {
  const envPath = path.join(ROOT_DIR, '.env');
  const cfg = loadEnv();
  if (typeof newKey === 'string') {
    const cleanKey = newKey.trim();
    if (/[\r\n]/.test(cleanKey)) throw new Error('CARACTERES_INTERDITS_CLE');
    cfg.GOOGLE_API_KEY = cleanKey;
  }
  if (typeof newModel === 'string' && newModel.trim()) {
    const cleanModel = newModel.trim();
    if (/[\r\n]/.test(cleanModel) || !/^[a-zA-Z0-9._-]{2,64}$/.test(cleanModel)) {
      throw new Error('MODELE_IA_INVALIDE');
    }
    cfg.MODELE_IA = cleanModel;
  }
  const content = Object.entries(cfg).map(([k, v]) => `${k}=${String(v).replace(/[\r\n]+/g, ' ')}`).join('\n') + '\n';
  fs.writeFileSync(envPath, content, 'utf8');
  return cfg;
}

export function hashSecret(pin, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(pin, stored) {
  if (!stored || !String(stored).includes(':')) return false;
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  try {
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(crypto.scryptSync(String(pin), salt, 32).toString('hex'), 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysISO(baseDateStr, days) {
  const d = new Date(baseDateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function createInitialDemoState() {
  const today = todayISO();
  const yesterday = addDaysISO(today, -1);
  const twoDaysAgo = addDaysISO(today, -2);
  const demoUserId = 1;

  const samplePages = [
    {
      page: 1,
      text: "CHAPITRE 1 : CINÉMATIQUE ET LOIS DE NEWTON\n\n1.1 Référentiel et vecteurs cinématiques\nL'étude du mouvement d'un point matériel M nécessite le choix préalable d'un référentiel R muni d'un repère d'espace et d'une horloge. Le vecteur position OM(t) permet de définir le vecteur vitesse v(t) = dOM/dt (exprimé en m/s) ainsi que le vecteur accélération a(t) = dv/dt = d²OM/dt² (exprimé en m/s²).\n\nDéfinition fondamentale : Un mouvement rectiligne uniforme (MRU) est caractérisé par un vecteur vitesse constant (a = 0), tandis qu'un mouvement rectiligne uniformément varié (MRUV) possède une accélération constante a0, donnant x(t) = 1/2 a0 t² + v0 t + x0.\n\nPiège fréquent : Ne jamais confondre vitesse moyenne sur un trajet et norme de la vitesse instantanée à l'instant t."
    },
    {
      page: 2,
      text: "1.2 Les trois lois de Newton\nPremière loi (Principe d'inertie) : Dans un référentiel galiléen, tout corps persévère dans son état de repos ou de mouvement rectiligne uniforme si la somme vectorielle des forces extérieures qui s'exercent sur lui est nulle (∑ F_ext = 0).\n\nDeuxième loi (Principe fondamental de la dynamique - PFD) : Dans un référentiel galiléen, la somme vectorielle des forces extérieures appliquées à un système ponctuel de masse m constante est égale au produit de sa masse par son vecteur accélération : ∑ F_ext = m · a.\n\nTroisième loi (Principe des actions réciproques) : Si un corps A exerce une force F_{A/B} sur un corps B, alors B exerce simultanément sur A une force opposée F_{B/A} = -F_{A/B}.\n\nExemple résolu : Un bloc de masse m = 2 kg glisse sans frottement sur un plan incliné d'angle α = 30° (g = 9,8 m/s²). La projection du PFD sur l'axe du plan donne m·a = m·g·sin(30°), soit a = 9,8 × 0,5 = 4,9 m/s²."
    },
    {
      page: 3,
      text: "CHAPITRE 2 : TRAVAIL, ÉNERGIE MÉCANIQUE ET CONSERVATION\n\n2.1 Travail d'une force et théorème de l'énergie cinétique\nLe travail élémentaire d'une force F lors d'un déplacement infinitésimal dl est δW = F · dl. Pour une force constante sur un trajet rectiligne AB, W_{AB}(F) = F · AB = ||F|| · ||AB|| · cos(θ).\n\nL'énergie cinétique d'un point matériel de masse m animé d'une vitesse v vaut Ec = 1/2 m v² (en Joules, J).\nThéorème de l'énergie cinétique (TEC) : Dans un référentiel galiléen, la variation d'énergie cinétique entre deux instants A et B est égale à la somme algébrique des travaux de toutes les forces extérieures : ΔEc = Ec(B) - Ec(A) = ∑ W_{AB}(F_ext)."
    },
    {
      page: 4,
      text: "2.2 Énergie potentielle et conservation de l'énergie mécanique\nUne force est dite conservative lorsque son travail ne dépend pas du chemin suivi mais uniquement des positions initiale et finale (exemple : le poids P, avec Ep = m·g·z + constante ; la force de rappel élastique d'un ressort F = -k·x·u_x, avec Ep = 1/2 k x²).\n\nL'énergie mécanique totale est définie par Em = Ec + Ep.\nThéorème de l'énergie mécanique : En l'absence de forces non conservatives (frottements nuls ou travail nul des réactions normales), l'énergie mécanique se conserve : ΔEm = 0, soit Ec(A) + Ep(A) = Ec(B) + Ep(B). En présence de frottements f, ΔEm = W_{AB}(f) < 0 : l'énergie mécanique diminue par dissipation thermique."
    }
  ];

  const fullText = samplePages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n');

  return {
    seq: {
      utilisateur: 2,
      dossier: 3,
      cahier: 3,
      cours: 2,
      notion: 5,
      morceau: 5,
      conversation: 2,
      message: 2,
      fiche: 2,
      carte: 5,
      quiz: 2,
      tentative_quiz: 2,
      epreuve: 2,
      composition: 1,
      rappel: 2,
      examen: 2,
      paiement: 1,
      journal_ia: 1,
      journal_cout: 1
    },
    sessions: {},
    login_attempts: {},
    utilisateurs: [
      {
        id: demoUserId,
        prenom: 'Apprenant',
        telephone: '+237690000000',
        pays: 'CM',
        niveau: 'Terminale',
        annee_naissance: 2004,
        code_hash: hashSecret('1234'),
        formule: 'reussite',
        cree_le: new Date().toISOString()
      }
    ],
    dossiers: [
      { id: 1, utilisateur_id: demoUserId, parent_id: null, nom: 'Physique', type: 'dossier' },
      { id: 2, utilisateur_id: demoUserId, parent_id: null, nom: 'Mathématiques', type: 'dossier' }
    ],
    cahiers: [
      { id: 1, utilisateur_id: demoUserId, dossier_id: 1, nom: 'Mécanique Classique' },
      { id: 2, utilisateur_id: demoUserId, dossier_id: 2, nom: 'Analyse & Suites' }
    ],
    cours: [
      {
        id: 1,
        utilisateur_id: demoUserId,
        dossier_id: 1,
        cahier_id: 1,
        titre: 'Physique — Cinématique, Lois de Newton & Énergie',
        type_fichier: 'pdf',
        statut: 'pret',
        etape: 'pret',
        progression_import: 100,
        nb_pages: 4,
        empreinte: 'demo_physique_v1',
        chemin_fichier: null,
        pages: samplePages,
        texte_nettoye: fullText,
        cree_le: new Date().toISOString()
      }
    ],
    notions: [
      {
        id: 1,
        cours_id: 1,
        titre: 'Référentiel, vitesse et accélération (MRU / MRUV)',
        resume: 'Définition des vecteurs position, vitesse et accélération dans un référentiel et équations horaires.',
        page_debut: 1,
        page_fin: 1,
        debut_char: 0,
        fin_char: samplePages[0].text.length,
        niveau: 1,
        parent_id: null
      },
      {
        id: 2,
        cours_id: 1,
        titre: 'Les trois lois de Newton et le PFD',
        resume: "Principe d'inertie, principe fondamental de la dynamique (∑F = m·a) et actions réciproques avec projection sur plan incliné.",
        page_debut: 2,
        page_fin: 2,
        debut_char: samplePages[0].text.length + 10,
        fin_char: samplePages[0].text.length + samplePages[1].text.length + 10,
        niveau: 1,
        parent_id: null
      },
      {
        id: 3,
        cours_id: 1,
        titre: "Travail d'une force et théorème de l'énergie cinétique",
        resume: "Calcul du travail W = F·AB·cos(θ) et relation ΔEc = ∑W(F_ext) avec Ec = 1/2 m v².",
        page_debut: 3,
        page_fin: 3,
        debut_char: 0,
        fin_char: samplePages[2].text.length,
        niveau: 1,
        parent_id: null
      },
      {
        id: 4,
        cours_id: 1,
        titre: 'Énergie potentielle et conservation de Em',
        resume: "Forces conservatives, énergie potentielle de pesanteur et élastique, conservation de Em et dissipation par frottements.",
        page_debut: 4,
        page_fin: 4,
        debut_char: 0,
        fin_char: samplePages[3].text.length,
        niveau: 1,
        parent_id: null
      }
    ],
    morceaux: samplePages.map((p, idx) => ({
      id: idx + 1,
      cours_id: 1,
      notion_id: idx + 1,
      rang: idx + 1,
      page: p.page,
      texte: p.text,
      embedding: null
    })),
    progression_notions: [
      {
        id: 1,
        utilisateur_id: demoUserId,
        notion_id: 1,
        maitrise: 0.78,
        nb_observations: 4,
        nb_succes_consecutifs: 2,
        nb_erreurs: 1,
        derniere_revision: yesterday,
        prochaine_revision: addDaysISO(today, 2)
      },
      {
        id: 2,
        utilisateur_id: demoUserId,
        notion_id: 2,
        maitrise: 0.32,
        nb_observations: 3,
        nb_succes_consecutifs: 0,
        nb_erreurs: 3,
        derniere_revision: yesterday,
        prochaine_revision: today
      },
      {
        id: 3,
        utilisateur_id: demoUserId,
        notion_id: 3,
        maitrise: 0.55,
        nb_observations: 2,
        nb_succes_consecutifs: 1,
        nb_erreurs: 1,
        derniere_revision: twoDaysAgo,
        prochaine_revision: today
      },
      {
        id: 4,
        utilisateur_id: demoUserId,
        notion_id: 4,
        maitrise: 0,
        nb_observations: 0,
        nb_succes_consecutifs: 0,
        nb_erreurs: 0,
        derniere_revision: null,
        prochaine_revision: today
      }
    ],
    activite_jours: [
      { utilisateur_id: demoUserId, jour: twoDaysAgo, minutes_etude: 25, nb_quiz: 1, nb_messages: 4 },
      { utilisateur_id: demoUserId, jour: yesterday, minutes_etude: 35, nb_quiz: 2, nb_messages: 6 },
      { utilisateur_id: demoUserId, jour: today, minutes_etude: 15, nb_quiz: 0, nb_messages: 1 }
    ],
    conversations: [
      {
        id: 1,
        utilisateur_id: demoUserId,
        cours_id: 1,
        resume: '',
        cree_le: new Date().toISOString()
      }
    ],
    messages: [
      {
        id: 1,
        conversation_id: 1,
        role: 'tuteur',
        texte_reponse: "J'ai lu ton cours « Physique — Cinématique, Lois de Newton & Énergie ». Il contient 4 notions réparties sur 4 pages. Par où veux-tu commencer ?",
        provenance: 'cours',
        citations: [{ extrait: 'CHAPITRE 1 : CINÉMATIQUE ET LOIS DE NEWTON', page: 1, notion_id: 1 }],
        notion_principale: 1,
        action_interface: 'aucune',
        suggestions: [
          'Référentiel, vitesse et accélération (MRU / MRUV)',
          'Les trois lois de Newton et le PFD',
          "Travail d'une force et théorème de l'énergie cinétique"
        ],
        question_verification: '',
        sources_web: [],
        cree_le: new Date().toISOString()
      }
    ],
    resumes: [],
    notes_perso: [
      {
        id: 1,
        utilisateur_id: demoUserId,
        cours_id: 1,
        notion_id: 2,
        titre: 'Méthode PFD sur plan incliné',
        contenu: '1. Définir le système et le référentiel galiléen.\n2. Faire le bilan des forces (Poids P, Réaction R).\n3. Projeter ∑F = m·a sur les axes (Ox parallèle à la pente, Oy perpendiculaire).\nAttention : sur plan incliné d’angle α, P_x = +m·g·sin(α) !',
        modifie_le: new Date().toISOString()
      }
    ],
    schemas: [],
    cartes: [
      {
        id: 1,
        utilisateur_id: demoUserId,
        cours_id: 1,
        notion_id: 1,
        recto: 'Quelle relation lie le vecteur accélération a(t) au vecteur vitesse v(t) et au vecteur position OM(t) ?',
        verso: 'a(t) = dv/dt = d²OM/dt² (en m/s²). En MRUV d’accélération constante a0 : x(t) = 1/2 a0 t² + v0 t + x0.',
        page_source: 1,
        facilite: 2.5,
        intervalle_jours: 0,
        prochaine_revision: today
      },
      {
        id: 2,
        utilisateur_id: demoUserId,
        cours_id: 1,
        notion_id: 2,
        recto: 'Énonce la deuxième loi de Newton (PFD) et précise sa condition de validité.',
        verso: 'Dans un référentiel galiléen, pour un système de masse m constante : ∑ F_ext = m · a.',
        page_source: 2,
        facilite: 2.35,
        intervalle_jours: 1,
        prochaine_revision: today
      },
      {
        id: 3,
        utilisateur_id: demoUserId,
        cours_id: 1,
        notion_id: 3,
        recto: "Quelle est l'expression du théorème de l'énergie cinétique (TEC) entre deux points A et B ?",
        verso: 'ΔEc = Ec(B) - Ec(A) = ∑ W_AB(F_ext), avec Ec = 1/2 m v² exprimée en Joules (J).',
        page_source: 3,
        facilite: 2.5,
        intervalle_jours: 0,
        prochaine_revision: today
      },
      {
        id: 4,
        utilisateur_id: demoUserId,
        cours_id: 1,
        notion_id: 4,
        recto: "Comment évolue l'énergie mécanique Em = Ec + Ep en présence d'une force de frottement f ?",
        verso: "Elle ne se conserve pas : ΔEm = W_AB(f) < 0. L'énergie mécanique diminue par dissipation thermique.",
        page_source: 4,
        facilite: 2.5,
        intervalle_jours: 0,
        prochaine_revision: today
      }
    ],
    quiz: [],
    tentatives_quiz: [],
    mes_erreurs: [],
    epreuves: [
      {
        id: 1,
        utilisateur_id: demoUserId,
        cours_id: 1,
        matiere: 'Physique',
        titre: 'Sujet Type Bac — Mécanique du solide sur piste inclinée et tremplin',
        annee: '2025',
        origine: 'banque_locale',
        confiance: 'Banque locale vérifiée (Sujet fourni)',
        notions_couvertes: [1, 2, 3, 4],
        enonce: "ÉPREUVE DE PHYSIQUE (Durée conseillée : 2h — Barème : 20 points)\n\nExercice 1 — Descente sur plan incliné (10 points)\nUn skieur de masse m = 70 kg part sans vitesse initiale du sommet A d'une piste rectiligne inclinée d'un angle α = 20° par rapport à l'horizontale, de longueur AB = 100 m. On prend g = 9,8 m/s².\n1. (3 pts) En supposant les frottements négligeables, énoncer le Principe Fondamental de la Dynamique et déterminer l'accélération a du skieur.\n2. (3 pts) Calculer la vitesse v_B du skieur en bas de la piste B à l'aide du théorème de l'énergie cinétique.\n3. (4 pts) En réalité, une force de frottement constante f = 80 N s'oppose au mouvement. Déterminer la nouvelle vitesse réelle v'_B en B.\n\nExercice 2 — Ressort de sécurité et conservation de l'énergie (10 points)\nEn bas d'une piste horizontale sans frottement, un chariot de masse m = 5 kg arrivant à v = 4 m/s comprime un ressort horizontal de raideur k = 800 N/m.\n1. (4 pts) Donner l'expression de l'énergie mécanique du système {chariot + ressort}.\n2. (6 pts) Déterminer la compression maximale x_max du ressort au moment où le chariot s'arrête instantanément."
      }
    ],
    compositions: [],
    examens: [
      { id: 1, utilisateur_id: demoUserId, matiere: 'Physique', date_examen: addDaysISO(today, 6) }
    ],
    rappels: [
      { id: 1, utilisateur_id: demoUserId, type: 'etude_quotidienne', heure: '18:30', jours: ['L', 'M', 'Me', 'J', 'V'], message: '15 minutes de Physique pour garder ta série active !', actif: true }
    ],
    paiements: [],
    signalements: [],
    journal_ia: [],
    journal_cout: []
  };
}

class LocalStore {
  constructor() {
    this.data = loadStoreFromSqlite(DB_JSON_PATH, createInitialDemoState);
    let migrated = false;
    for (const u of (this.data.utilisateurs || [])) {
      if (u.prenom === 'Charles') {
        u.prenom = 'Apprenant';
        migrated = true;
      }
    }
    if (migrated) {
      saveStoreToSqlite(this.data);
    }
  }

  nextId(key) {
    if (!this.data.seq[key]) this.data.seq[key] = 1;
    const id = this.data.seq[key];
    this.data.seq[key] += 1;
    return id;
  }

  save() {
    saveStoreToSqlite(this.data);
  }
}

export const store = new LocalStore();

// Section 1.5 — Calculs exacts (Série, Maîtrise / Estimation de progression, Prochaine révision, Plan du jour)
export function computeStreak(utilisateurId) {
  const rows = store.data.activite_jours.filter(a => a.utilisateur_id === utilisateurId);
  const activeSet = new Set(
    rows.filter(r => (r.minutes_etude >= 5 || r.nb_quiz >= 1)).map(r => r.jour)
  );
  const today = todayISO();
  let streak = 0;
  let cursor = activeSet.has(today) ? today : addDaysISO(today, -1);
  while (activeSet.has(cursor)) {
    streak += 1;
    cursor = addDaysISO(cursor, -1);
  }
  const septDerniersJours = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDaysISO(today, -i);
    septDerniersJours.push({ jour: d, actif: activeSet.has(d) });
  }
  return { streak, septDerniersJours };
}

export function classifyProgression(prog) {
  if (!prog || !prog.nb_observations || prog.nb_observations === 0) {
    return { etat: 'non_evaluee', label: 'Non évaluée', maitrise: 0 };
  }
  if (prog.maitrise < 0.4 && prog.nb_observations >= 3) {
    return { etat: 'en_difficulte', label: 'En difficulté', maitrise: prog.maitrise };
  }
  if (prog.maitrise >= 0.75) {
    return { etat: 'maitrisee', label: 'Solide', maitrise: prog.maitrise };
  }
  return { etat: 'en_progression', label: 'En progression', maitrise: prog.maitrise };
}

export function nextRevisionIntervalDays(nbSuccesConsecutifs) {
  if (nbSuccesConsecutifs <= 0) return 1;
  const table = [1, 1, 3, 7, 14, 30];
  return table[Math.min(nbSuccesConsecutifs, table.length - 1)];
}

export function updateNotionMasteryAfterQuiz(utilisateurId, notionId, quizScore0to1) {
  const today = todayISO();
  let prog = store.data.progression_notions.find(
    p => p.utilisateur_id === utilisateurId && p.notion_id === notionId
  );
  if (!prog) {
    prog = {
      id: store.nextId('notion'),
      utilisateur_id: utilisateurId,
      notion_id: notionId,
      maitrise: 0,
      nb_observations: 0,
      nb_succes_consecutifs: 0,
      nb_erreurs: 0,
      derniere_revision: today,
      prochaine_revision: today
    };
    store.data.progression_notions.push(prog);
  }
  // Règle exacte 1.5 : nouvelle = 0,7 * ancienne + 0,3 * score
  prog.maitrise = Number((0.7 * prog.maitrise + 0.3 * quizScore0to1).toFixed(4));
  prog.nb_observations = (prog.nb_observations || 0) + 1;
  prog.derniere_revision = today;
  if (quizScore0to1 >= 0.7) {
    prog.nb_succes_consecutifs = (prog.nb_succes_consecutifs || 0) + 1;
    const days = nextRevisionIntervalDays(prog.nb_succes_consecutifs);
    prog.prochaine_revision = addDaysISO(today, days);
  } else {
    prog.nb_succes_consecutifs = 0;
    prog.nb_erreurs = (prog.nb_erreurs || 0) + 1;
    prog.prochaine_revision = addDaysISO(today, 1);
  }
  return prog;
}

export function updateFlashcardFSRS(carte, choix) {
  return reviewCardFSRS6(carte, choix, todayISO());
}

export function updateFlashcardSM2(carte, choix) {
  return reviewCardFSRS6(carte, choix, todayISO());
}

export function recordDailyActivity(utilisateurId, { addMinutes = 0, addQuiz = 0, addMessages = 0 }) {
  const today = todayISO();
  let row = store.data.activite_jours.find(
    a => a.utilisateur_id === utilisateurId && a.jour === today
  );
  if (!row) {
    row = { utilisateur_id: utilisateurId, jour: today, minutes_etude: 0, nb_quiz: 0, nb_messages: 0 };
    store.data.activite_jours.push(row);
  }
  row.minutes_etude += addMinutes;
  row.nb_quiz += addQuiz;
  row.nb_messages += addMessages;
  return row;
}

export function buildDailyPlan(utilisateurId, budgetMinutes = 60) {
  const today = todayISO();
  const userCours = store.data.cours.filter(c => c.utilisateur_id === utilisateurId && c.statut === 'pret');
  const coursMap = new Map(userCours.map(c => [c.id, c]));
  const dossiersMap = new Map(store.data.dossiers.map(d => [d.id, d]));
  const examens = store.data.examens.filter(e => e.utilisateur_id === utilisateurId);

  const candidates = [];
  for (const notion of store.data.notions) {
    const cours = coursMap.get(notion.cours_id);
    if (!cours) continue;
    const prog = store.data.progression_notions.find(
      p => p.utilisateur_id === utilisateurId && p.notion_id === notion.id
    ) || { maitrise: 0, nb_observations: 0, prochaine_revision: today };
    const due = !prog.prochaine_revision || prog.prochaine_revision <= today;
    const dossier = dossiersMap.get(cours.dossier_id);
    const matiere = dossier ? dossier.nom : 'Cours';
    const examSoon = examens.some(ex => ex.matiere.toLowerCase() === matiere.toLowerCase() && ex.date_examen <= addDaysISO(today, 7));
    candidates.push({
      notion,
      cours,
      matiere,
      maitrise: prog.maitrise || 0,
      nb_observations: prog.nb_observations || 0,
      due: due || examSoon
    });
  }

  candidates.sort((a, b) => {
    if (a.due !== b.due) return a.due ? -1 : 1;
    return a.maitrise - b.maitrise;
  });

  const tasks = [];
  let used = 0;
  for (const item of candidates) {
    const duration = item.maitrise > 0.6 ? 10 : 20;
    if (used + duration > budgetMinutes) continue;
    used += duration;
    tasks.push({
      notion_id: item.notion.id,
      cours_id: item.cours.id,
      matiere: item.matiere,
      titre: item.notion.titre,
      minutes: duration,
      maitrise: item.maitrise,
      statut: 'a_faire'
    });
  }
  return tasks;
}
