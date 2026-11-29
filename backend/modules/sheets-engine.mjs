// Module Fiches Visuelles, Dossiers Cognitifs, Notes Personnelles & Export Markdown (Persistance SQLite)
import { store } from '../db.mjs';
import { ensureBrainCollections } from '../brain-engine.mjs';

export function getCourseStudioBundle(userId, coursId) {
  ensureBrainCollections();
  const cId = Number(coursId);
  return {
    visual_sheets: store.data.visual_sheets.filter(s => s.cours_id === cId),
    deep_dossiers: store.data.deep_dossiers.filter(d => d.cours_id === cId),
    notes_perso: store.data.notes_perso.filter(n => n.cours_id === cId && n.utilisateur_id === userId),
    resumes: store.data.resumes.filter(r => r.cours_id === cId),
    schemas: store.data.schemas.filter(s => s.cours_id === cId)
  };
}

export function upsertVisualSheet({ userId, coursId, notionId = null, tier = 2, data }) {
  ensureBrainCollections();
  const cId = Number(coursId);
  const nId = notionId ? Number(notionId) : null;
  const key = `${cId}_${nId || 'all'}_t${Number(tier) || 2}`;

  store.data.visual_sheets = store.data.visual_sheets.filter(s => s.cache_key !== key);
  const entry = {
    id: store.nextId('fiche'),
    cache_key: key,
    utilisateur_id: userId,
    cours_id: cId,
    notion_id: nId,
    tier: Number(tier) || 2,
    data,
    modifie_le: new Date().toISOString()
  };
  store.data.visual_sheets.unshift(entry);
  store.save();
  return entry;
}

export function upsertDeepDossier({ userId, coursId, notionId = null, tier = 2, data }) {
  ensureBrainCollections();
  const cId = Number(coursId);
  const nId = notionId ? Number(notionId) : null;
  const key = `${cId}_${nId || 'all'}_p${Number(tier) || 2}`;

  store.data.deep_dossiers = store.data.deep_dossiers.filter(d => d.cache_key !== key);
  const entry = {
    id: store.nextId('fiche'),
    cache_key: key,
    utilisateur_id: userId,
    cours_id: cId,
    notion_id: nId,
    tier: Number(tier) || 2,
    data,
    modifie_le: new Date().toISOString()
  };
  store.data.deep_dossiers.unshift(entry);
  store.save();
  return entry;
}

export function savePersonalNote({ userId, id = null, coursId, notionId = null, titre, contenu }) {
  ensureBrainCollections();
  if (id) {
    const existing = store.data.notes_perso.find(n => n.id === Number(id) && n.utilisateur_id === userId);
    if (existing) {
      existing.titre = String(titre || 'Note').trim();
      existing.contenu = String(contenu || '');
      existing.notion_id = notionId ? Number(notionId) : existing.notion_id;
      existing.modifie_le = new Date().toISOString();
      store.save();
      return { note: existing, created: false };
    }
  }
  const note = {
    id: store.nextId('fiche'),
    utilisateur_id: userId,
    cours_id: Number(coursId),
    notion_id: notionId ? Number(notionId) : null,
    titre: String(titre || 'Nouvelle fiche de notes').trim(),
    contenu: String(contenu || ''),
    modifie_le: new Date().toISOString()
  };
  store.data.notes_perso.unshift(note);
  store.save();
  return { note, created: true };
}

export function deletePersonalNote(userId, noteId) {
  ensureBrainCollections();
  const before = store.data.notes_perso.length;
  store.data.notes_perso = store.data.notes_perso.filter(
    n => !(n.id === Number(noteId) && n.utilisateur_id === userId)
  );
  if (store.data.notes_perso.length !== before) {
    store.save();
    return true;
  }
  return false;
}

export function buildCourseMarkdownExport({ cours, notions, userId }) {
  ensureBrainCollections();
  const bundle = getCourseStudioBundle(userId, cours.id);
  const lines = [
    `# ${cours.titre}`,
    '',
    `- Matière : ${cours.matiere_detectee || 'Cours'}`,
    `- Pages : ${cours.nb_pages || 1} | Chapitres : ${notions.length}`,
    ''
  ];

  lines.push('## Chapitres & Définitions Clés', '');
  for (const n of notions) {
    lines.push(`### ${n.titre} (Pages ${n.page_debut}–${n.page_fin})`);
    if (n.resume) lines.push(n.resume, '');
    if (Array.isArray(n.definitions) && n.definitions.length) {
      lines.push('**Définitions :**');
      for (const d of n.definitions) lines.push(`- ${typeof d === 'string' ? d : d.text}`);
      lines.push('');
    }
    if (Array.isArray(n.formules) && n.formules.length) {
      lines.push('**Relations & Formules :**');
      for (const f of n.formules) lines.push(`- \`${typeof f === 'string' ? f : f.text}\``);
      lines.push('');
    }
  }

  if (bundle.visual_sheets.length) {
    lines.push('## Fiches Visuelles Enregistrées', '');
    for (const s of bundle.visual_sheets) {
      const d = s.data || {};
      lines.push(`### ${d.titre || 'Fiche visuelle'}`);
      if (d.image_mentale) lines.push(`> ${d.image_mentale}`, '');
      for (const f of d.formules_cles || []) {
        lines.push(`- **${f.expression}** : ${f.sens_physique}`);
      }
      if (d.vrai_vs_faux?.a_retenir) lines.push(`- À retenir : ${d.vrai_vs_faux.a_retenir}`);
      if (d.vrai_vs_faux?.piege_a_eviter) lines.push(`- Piège fréquent : ${d.vrai_vs_faux.piege_a_eviter}`);
      lines.push('');
    }
  }

  if (bundle.notes_perso.length) {
    lines.push('## Notes Personnelles', '');
    for (const np of bundle.notes_perso) {
      lines.push(`### ${np.titre}`, '', np.contenu, '');
    }
  }

  return lines.join('\n');
}
