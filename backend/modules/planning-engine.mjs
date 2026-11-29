// Module Planning Hebdomadaire Persistant, Compte à Rebours d'Examens & Rétro-Planning FSRS-6
import { store, todayISO, buildDailyPlan } from '../db.mjs';
import { ensureBrainCollections } from '../brain-engine.mjs';

const DEFAULT_WEEKLY_SLOTS = [
  { id: 's1', day: 'Lun', time: '16:00', subject: 'Physique', mechanism: 'Étude PDF', done: false },
  { id: 's2', day: 'Mer', time: '16:00', subject: 'Physique', mechanism: 'Exercices progressifs', done: false },
  { id: 's3', day: 'Sam', time: '09:00', subject: 'Physique', mechanism: 'Composition', done: false }
];

export function getPlanningState(userId) {
  ensureBrainCollections();
  const slots = Array.isArray(store.data.custom_schedules[userId])
    ? store.data.custom_schedules[userId]
    : DEFAULT_WEEKLY_SLOTS;
  const examens = (store.data.examens || [])
    .filter(e => e.utilisateur_id === userId)
    .sort((a, b) => String(a.date_examen || '').localeCompare(String(b.date_examen || '')));
  const planDuJour = buildDailyPlan(userId, 60);
  return { slots, examens, plan_du_jour: planDuJour };
}

export function savePlanningSlots(userId, rawSlots = []) {
  ensureBrainCollections();
  const allowedDays = new Set(['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']);
  const sanitized = (Array.isArray(rawSlots) ? rawSlots : [])
    .filter(s => s && allowedDays.has(s.day) && s.time && s.subject)
    .slice(0, 42)
    .map((s, idx) => ({
      id: String(s.id || `s_${Date.now()}_${idx}`),
      day: String(s.day),
      time: String(s.time).slice(0, 5),
      subject: String(s.subject).trim().slice(0, 90),
      mechanism: String(s.mechanism || 'Étude PDF').trim().slice(0, 50),
      done: Boolean(s.done),
      cours_id: s.cours_id ? Number(s.cours_id) : null,
      notion_id: s.notion_id ? Number(s.notion_id) : null
    }));

  store.data.custom_schedules[userId] = sanitized;
  store.save();
  return sanitized;
}

export function addExamDate(userId, { matiere, date_examen, titre = '' }) {
  ensureBrainCollections();
  const cleanMatiere = String(matiere || '').trim();
  const cleanDate = String(date_examen || '').trim().slice(0, 10);
  if (!cleanMatiere || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error('Matière et date d’examen valides (AAAA-MM-JJ) requises.');
  }
  const ex = {
    id: store.nextId('examen'),
    utilisateur_id: userId,
    matiere: cleanMatiere.slice(0, 60),
    titre: String(titre || `Épreuve de ${cleanMatiere}`).trim().slice(0, 100),
    date_examen: cleanDate
  };
  store.data.examens.push(ex);
  store.save();
  return ex;
}

export function deleteExamDate(userId, examId) {
  ensureBrainCollections();
  const before = store.data.examens.length;
  store.data.examens = store.data.examens.filter(
    e => !(e.id === Number(examId) && e.utilisateur_id === userId)
  );
  if (store.data.examens.length !== before) {
    store.save();
    return true;
  }
  return false;
}

/** Auto-remplit les créneaux disponibles de la semaine à partir de FSRS-6, erreurs ouvertes et examens proches. */
export function autoGenerateSmartWeeklyPlan(userId, budgetMinutes = 90) {
  ensureBrainCollections();
  const dailyTasks = buildDailyPlan(userId, Math.max(40, Number(budgetMinutes) || 90));
  const openErrors = store.data.mes_erreurs.filter(e => e.utilisateur_id === userId && !e.resolue);
  const days = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const hours = ['16:00', '18:00', '10:00'];

  const generated = [];
  if (openErrors.length > 0) {
    generated.push({
      id: `auto_err_${Date.now()}`,
      day: 'Lun',
      time: '16:00',
      subject: `${openErrors[0].notion_titre || 'Révisions'} (${openErrors.length} erreur(s))`,
      mechanism: 'Exercices progressifs',
      done: false,
      cours_id: openErrors[0].cours_id || null,
      notion_id: openErrors[0].notion_id || null
    });
  }

  dailyTasks.slice(0, 5).forEach((t, idx) => {
    const slotIdx = generated.length;
    const day = days[slotIdx % days.length];
    const time = hours[Math.floor(slotIdx / days.length) % hours.length];
    const mech = t.maitrise < 0.35
      ? 'Étude PDF'
      : t.maitrise < 0.65
        ? 'Fiche visuelle'
        : 'Cartes FSRS';
    generated.push({
      id: `auto_${t.notion_id}_${idx}_${Date.now()}`,
      day,
      time,
      subject: `${t.matiere} • ${t.titre.slice(0, 38)}`,
      mechanism: mech,
      done: false,
      cours_id: t.cours_id,
      notion_id: t.notion_id
    });
  });

  // Ajoute une simulation blanche samedi matin si des examens arrivent ou cours prêts existants
  const hasReadyCourse = store.data.cours.some(c => c.utilisateur_id === userId && c.statut === 'pret');
  if (hasReadyCourse) {
    const exams = store.data.examens.filter(e => e.utilisateur_id === userId && e.date_examen >= todayISO());
    const topSubj = exams[0]?.matiere || dailyTasks[0]?.matiere || 'Physique';
    generated.push({
      id: `auto_comp_${Date.now()}`,
      day: 'Sam',
      time: '08:00',
      subject: `${topSubj} • Composition blanche`,
      mechanism: 'Composition',
      done: false
    });
  }

  const saved = savePlanningSlots(userId, generated);
  return saved;
}
