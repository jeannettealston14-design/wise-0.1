// Studio Modulaire Fiches & Dossiers Cognitifs (Persistance SQLite, Notes Personnelles, Cartes FSRS & Export)
import { callGeminiFromBrowser } from './gemini-client.js';
import { buildLanguageDirective } from './i18n.js';
import { sensory } from './voice-engine.js';
import { icon, stripKeyboardEmojis } from './icons.js';
import { computeFsrsMetrics, buildLocalDeepCognitiveDossier } from './cognitive-engine.js';

export async function renderFichesAndDossiersHubModule(root, ctx) {
  const { state, api, cleanText, openUploadModal } = ctx;
  const d = await ctx.ensureActiveCourseLoaded();
  if (!d) {
    root.innerHTML = `<div class="page-wrap"><div class="card" style="text-align:center; padding:40px;"><button type="button" class="btn-primary" id="f-up">${icon('plus', 14)} Importer un PDF</button></div></div>`;
    root.querySelector('#f-up')?.addEventListener('click', openUploadModal);
    return;
  }

  // Hydrate les fiches visuelles, dossiers cognitifs et notes sauvegardés depuis SQLite
  try {
    const bundle = await api(`/api/cours/${d.cours.id}/studio`);
    for (const s of bundle.visual_sheets || []) {
      if (s.cache_key && s.data) state.visualSheetsCache[s.cache_key] = s.data;
    }
    for (const dp of bundle.deep_dossiers || []) {
      if (dp.cache_key && dp.data) state.deepDossiersCache[dp.cache_key] = dp.data;
    }
    d.notes_perso = bundle.notes_perso || d.notes_perso || [];
  } catch {}

  const allReady = state.bibliotheque.cours.filter(c => c.statut === 'pret');
  const notesCount = (d.notes_perso || []).length;

  root.innerHTML = `
    <div class="page-wrap">
      <div class="card" style="margin-bottom:14px; padding:12px 16px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          ${icon('bookOpen', 15)}
          <select id="fiches-course-sel" class="course-select-clean">
            ${allReady.map(c => `<option value="${c.id}" ${c.id === d.cours.id ? 'selected' : ''}>${cleanText(c.titre)}</option>`).join('')}
          </select>
          <select id="fiches-notion-sel" class="field" style="padding:5px 10px; border-radius:6px; background:var(--bg-muted); border:1px solid var(--border); font-size:12.5px;">
            ${d.notions.map((n, i) => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>Chapitre ${i + 1} — ${cleanText(n.titre)} (p. ${n.page_debut})</option>`).join('')}
          </select>
          <a href="/api/cours/${d.cours.id}/export-markdown" download="wise-cours-${d.cours.id}.md" class="btn-outline btn-xs" style="text-decoration:none;">
            ${icon('fileText', 12)} Export .md
          </a>
        </div>

        <div class="toolbar-segments">
          <button type="button" class="seg-item ${state.fichesMode === 'visuelles' ? 'active' : ''}" data-fmode="visuelles">${icon('layoutGrid', 13)} Fiches visuelles</button>
          <button type="button" class="seg-item ${state.fichesMode === 'dossiers' ? 'active' : ''}" data-fmode="dossiers">${icon('brain', 13)} Dossiers cognitifs</button>
          <button type="button" class="seg-item ${state.fichesMode === 'notes' ? 'active' : ''}" data-fmode="notes">${icon('fileText', 13)} Mes notes (${notesCount})</button>
          <button type="button" class="seg-item ${state.fichesMode === 'fsrs' ? 'active' : ''}" data-fmode="fsrs">${icon('layers', 13)} Cartes FSRS (${d.cartes_count})</button>
        </div>
      </div>

      <div id="fiches-hub-stage"></div>
    </div>
  `;

  root.querySelector('#fiches-course-sel')?.addEventListener('change', async e => {
    state.activeCoursId = Number(e.target.value);
    state.activeCoursData = null;
    state.activeNotionId = null;
    await renderFichesAndDossiersHubModule(root, ctx);
  });

  root.querySelector('#fiches-notion-sel')?.addEventListener('change', e => {
    state.activeNotionId = Number(e.target.value);
    renderFichesHubStageModule(root.querySelector('#fiches-hub-stage'), d, ctx);
  });

  root.querySelectorAll('[data-fmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.fichesMode = btn.dataset.fmode;
      renderFichesAndDossiersHubModule(root, ctx);
    });
  });

  renderFichesHubStageModule(root.querySelector('#fiches-hub-stage'), d, ctx);
}

export function renderFichesHubStageModule(stageEl, d, ctx) {
  if (!stageEl) return;
  const { state } = ctx;
  if (state.fichesMode === 'visuelles') {
    renderVisualChapterSheetModule(stageEl, d, ctx, true);
  } else if (state.fichesMode === 'dossiers') {
    renderDeepCognitiveDossierModule(stageEl, d, ctx, true);
  } else if (state.fichesMode === 'notes') {
    renderPersonalNotesEditor(stageEl, d, ctx);
  } else {
    renderFlashcardsCenterModule(stageEl, d, ctx);
  }
}

export async function renderVisualChapterSheetModule(box, d, ctx, hideSelector = false) {
  const { state, api, cleanText, escapeHtml, showToast, aller_a, renderMathInElementSafe, buildCognitiveAdaptationDirective } = ctx;
  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
  const cacheKey = `${d.cours.id}_${activeNotion?.id || 'all'}_t${state.calibration.currentTier}`;
  const sheet = state.visualSheetsCache[cacheKey];

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:12px;">
      ${hideSelector ? `
        <div style="display:flex; gap:6px; align-items:center;">
          <span class="subtle-badge blue">Double encodage (Paivio & Mayer)</span>
          ${sheet ? '<span class="subtle-badge green">Sauvegardée</span>' : ''}
          <button type="button" class="btn-outline btn-xs" id="vs-open-pdf">${icon('crosshair', 12)} Voir Page ${activeNotion?.page_debut || 1} dans le PDF</button>
        </div>
      ` : `
        <select id="vs-select-notion" class="field" style="padding:6px 10px; border-radius:6px; background:var(--bg-input); border:1px solid var(--border-strong); flex:1;">
          ${d.notions.map(n => `<option value="${n.id}" ${n.id === activeNotion?.id ? 'selected' : ''}>${cleanText(n.titre)} (p. ${n.page_debut})</option>`).join('')}
        </select>
      `}
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-primary btn-sm" id="btn-build-visual-sheet">${icon('sparkles', 13)} ${sheet ? 'Régénérer via Gemini' : 'Générer via Gemini'}</button>
        <button type="button" class="btn-outline btn-sm" id="btn-print-sheet">${icon('printer', 13)} Imprimer</button>
      </div>
    </div>
    <div id="visual-sheet-stage">
      ${sheet ? renderVisualSheetHtmlModule(sheet, ctx) : buildInstantVisualSheetPreviewModule(d, activeNotion, ctx)}
    </div>
  `;

  box.querySelector('#btn-print-sheet')?.addEventListener('click', () => window.print());
  box.querySelector('#vs-open-pdf')?.addEventListener('click', () => {
    aller_a({ notionId: activeNotion?.id, page: activeNotion?.page_debut || 1, extrait: activeNotion?.titre || '', force: true });
  });

  const mmdBox = box.querySelector('#vs-mermaid-box');
  if (sheet?.mermaid_code) renderMermaidInBoxModule(mmdBox, sheet.mermaid_code, escapeHtml);
  else if (mmdBox?.dataset?.mmd) renderMermaidInBoxModule(mmdBox, mmdBox.dataset.mmd, escapeHtml);
  renderMathInElementSafe(box.querySelector('#visual-sheet-stage'));

  box.querySelector('#vs-select-notion')?.addEventListener('change', e => {
    state.activeNotionId = Number(e.target.value);
    renderVisualChapterSheetModule(box, d, ctx, hideSelector);
  });

  box.querySelector('#btn-build-visual-sheet')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Génération…';
    try {
      const nObj = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
      const pagesSlice = d.cours.pages
        .filter(p => p.page >= (nObj?.page_debut || 1) && p.page <= Math.min((nObj?.page_debut || 1) + 4, d.cours.nb_pages))
        .map(p => `[Page ${p.page}]\n${p.text}`)
        .join('\n\n')
        .slice(0, 18000);

      const gemRes = await callGeminiFromBrowser({
        systemInstruction: `Synthétise cette leçon en une Fiche Visuelle à double encodage (Paivio & Mayer) haute densité, sans aucun emoji. Cite les pages sources.\n${buildCognitiveAdaptationDirective(state.calibration)}\n${buildLanguageDirective(state.lang)}`,
        userPrompt: `Chapitre : ${nObj?.titre || d.cours.titre}\nContenu PDF :\n${pagesSlice}`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            titre: { type: 'STRING' },
            image_mentale: { type: 'STRING' },
            analogie_express: { type: 'STRING' },
            formules_cles: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: { expression: { type: 'STRING' }, sens_physique: { type: 'STRING' } },
                required: ['expression', 'sens_physique']
              }
            },
            vrai_vs_faux: {
              type: 'OBJECT',
              properties: { a_retenir: { type: 'STRING' }, piege_a_eviter: { type: 'STRING' } },
              required: ['a_retenir', 'piege_a_eviter']
            },
            etapes_methode: { type: 'ARRAY', items: { type: 'STRING' } },
            mermaid_code: { type: 'STRING' },
            defi_flash: { type: 'STRING' }
          },
          required: ['titre', 'image_mentale', 'analogie_express', 'formules_cles', 'vrai_vs_faux', 'etapes_methode', 'defi_flash']
        }
      });

      state.visualSheetsCache[cacheKey] = gemRes.data;
      await api('/api/fiches-studio/visuelle', {
        method: 'POST',
        body: JSON.stringify({ cours_id: d.cours.id, notion_id: nObj?.id || null, tier: state.calibration.currentTier, data: gemRes.data })
      }).catch(() => {});

      sensory.playEarcon('success');
      renderVisualChapterSheetModule(box, d, ctx, hideSelector);
      showToast('Fiche visuelle générée et sauvegardée.');
    } catch {
      showToast('Fiche structurée directement depuis le chapitre.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkles', 13)} Régénérer via Gemini`;
    }
  });
}

function buildInstantVisualSheetPreviewModule(d, notion, ctx) {
  const startP = notion?.page_debut || 1;
  const endP = Math.min(d.cours.nb_pages, notion?.page_fin || startP + 4);
  const rawSlice = d.cours.pages.filter(p => p.page >= startP && p.page <= endP);
  const isTocLine = txt =>
    /^(?:[IVX]+\s+)?table des mati[èe]res|\bsommaire\b|\btable of contents\b/i.test(txt) ||
    /(?:\.\s*){3,}\d*\s*$/.test(txt) ||
    /^\d+(?:\.\d+){1,3}\s+.+\s+\d{1,3}\s*$/.test(txt);

  let lines = rawSlice
    .flatMap(p =>
      String(p.text || '')
        .split(/\n+/)
        .map(l => ({ page: p.page, text: l.trim().replace(/^Ñ\s*/, '') }))
    )
    .filter(x => x.text.length > 20 && !isTocLine(x.text));

  if (lines.length < 3 && d.cours.pages.length > endP) {
    const lessonFallback = d.cours.pages
      .filter(p => p.page > endP && !/(?:\.\s*){3,}/.test(String(p.text || '').slice(0, 300)))
      .slice(0, 4);
    const extra = lessonFallback
      .flatMap(p =>
        String(p.text || '')
          .split(/\n+/)
          .map(l => ({ page: p.page, text: l.trim().replace(/^Ñ\s*/, '') }))
      )
      .filter(x => x.text.length > 24 && !isTocLine(x.text));
    lines = [...lines, ...extra];
  }

  const extractedFormulas = (Array.isArray(notion?.formules) ? notion.formules : [])
    .map(f => (typeof f === 'string' ? f : f.text))
    .filter(f => !isTocLine(String(f || '')))
    .slice(0, 4);
  const extractedDefs = (Array.isArray(notion?.definitions) ? notion.definitions : [])
    .map(df => (typeof df === 'string' ? df : df.text))
    .filter(df => !isTocLine(String(df || '')))
    .slice(0, 3);
  const extractedLessons = Array.isArray(notion?.lecons) ? notion.lecons.slice(0, 4) : [];

  const matchedFormulaLines = lines
    .filter(x => /[=∑Δ²∧]|cos|sin|loi|théorème/i.test(x.text))
    .slice(0, 4)
    .map(x => ({ expression: x.text.slice(0, 105), sens_physique: `Page ${x.page} — relation clé extraite du chapitre.` }));

  const formulaEntries = [
    ...extractedFormulas.map(f => ({ expression: String(f).slice(0, 105), sens_physique: `Pages ${startP}–${endP} — relation structurante du cours.` })),
    ...matchedFormulaLines
  ].slice(0, 4);

  const safeTitle = String(notion?.titre || d.cours.titre).replace(/["[\]()]/g, '').slice(0, 34);
  const flowLabels = extractedLessons.length >= 2
    ? extractedLessons.map((l, idx) => `${idx + 1}. ${String(l.titre || l).slice(0, 26)}`)
    : [`1. Cadre (p.${startP})`, `2. ${safeTitle}`, '3. Relations & Preuves', '4. Cas pratique'];

  const mmd = `flowchart LR\n  ${flowLabels.map((lbl, i) => `N${i}["${lbl.replace(/"/g, '')}"]`).join(' --> ')}`;

  return renderVisualSheetHtmlModule({
    titre: notion?.titre || d.cours.titre,
    image_mentale: notion?.resume || extractedDefs[0] || lines.slice(0, 2).map(x => x.text).join(' — '),
    analogie_express: extractedDefs[0]
      ? `À partir du texte (p. ${startP}) : ${extractedDefs[0]}`
      : `Relier chaque notion de « ${notion?.titre || d.cours.titre} » à sa cause et à ses conditions d'application (pages ${startP} à ${endP}).`,
    formules_cles: formulaEntries.length
      ? formulaEntries
      : lines.slice(0, 3).map(x => ({ expression: x.text.slice(0, 105), sens_physique: `Repère clé (Page ${x.page})` })),
    vrai_vs_faux: {
      a_retenir: extractedDefs[1] || extractedDefs[0] || lines[0]?.text || `Maîtriser le mécanisme central de « ${notion?.titre || d.cours.titre} » (p. ${startP}).`,
      piege_a_eviter: 'Appliquer un résultat hors de ses hypothèses de validité ou confondre signe, unité et sens de variation.'
    },
    etapes_methode: extractedLessons.length >= 2
      ? extractedLessons.slice(0, 4).map(l => `${l.titre || l}${l.page ? ` (Page ${l.page})` : ''}`)
      : [
          `1. Poser le cadre et les données exactes du passage (Page ${startP}).`,
          `2. Relier la notion aux lois clés du chapitre sans sauter d’étape.`,
          `3. Vérifier la cohérence du résultat, le signe et les unités.`
        ],
    mermaid_code: mmd,
    defi_flash: `Restituer de mémoire les points directeurs de « ${notion?.titre || d.cours.titre} » (pages ${startP}–${endP}) puis cliquer sur « Générer via Gemini ».`
  }, ctx);
}

function renderVisualSheetHtmlModule(s, { cleanText, escapeHtml }) {
  return `
    <div class="sheet-grid">
      <div class="sheet-cell full tone-blue">
        <div class="section-label"><span class="tone-lbl-blue">${icon('lightbulb', 13)} Modèle mental de la leçon</span></div>
        <div style="font-weight:600; font-size:15.5px; margin-bottom:6px;">${cleanText(s.titre)}</div>
        <p style="margin:0; font-size:13.5px; line-height:1.6;">${cleanText(s.image_mentale)}</p>
        <div class="sheet-tip-box">
          <strong>Repère intuitif :</strong> ${cleanText(s.analogie_express)}
        </div>
      </div>

      <div class="sheet-cell full tone-teal">
        <div class="section-label"><span class="tone-lbl-teal">${icon('functionSquare', 13)} Éléments clés & Relations décodées</span></div>
        <div class="formula-grid">
          ${(s.formules_cles || []).map(f => `
            <div class="formula-item">
              <div style="font-weight:600; margin-bottom:3px;">${cleanText(f.expression)}</div>
              <div style="font-size:11.5px; color:var(--text-muted);">${cleanText(f.sens_physique)}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="sheet-cell tone-green">
        <div class="section-label"><span class="tone-lbl-green">${icon('checkCircle', 13)} Invariant à maîtriser</span></div>
        <p style="margin:0; font-size:13px; line-height:1.58;">${cleanText(s.vrai_vs_faux?.a_retenir || '')}</p>
      </div>

      <div class="sheet-cell tone-amber">
        <div class="section-label"><span class="tone-lbl-amber">${icon('alertTriangle', 13)} Biais & erreur fréquente</span></div>
        <p style="margin:0; font-size:13px; line-height:1.58;">${cleanText(s.vrai_vs_faux?.piege_a_eviter || '')}</p>
      </div>

      <div class="sheet-cell full tone-slate">
        <div class="section-label"><span>${icon('gitBranch', 13)} Architecture visuelle du chapitre</span></div>
        <div id="vs-mermaid-box" data-mmd="${escapeHtml(s.mermaid_code || '')}" style="padding:6px; overflow-x:auto;"></div>
      </div>

      <div class="sheet-cell full tone-green">
        <div class="section-label"><span class="tone-lbl-green">${icon('listChecks', 13)} Protocole opératoire</span></div>
        <ol class="method-step-list">
          ${(s.etapes_methode || []).map(et => `<li>${cleanText(et)}</li>`).join('')}
        </ol>
        <div class="sheet-recall-banner">
          <strong>Rappel actif :</strong> ${cleanText(s.defi_flash || '')}
        </div>
      </div>
    </div>
  `;
}

export async function renderDeepCognitiveDossierModule(box, d, ctx, inHub = false) {
  const { state, api, cleanText, showToast, aller_a, openContinuousVoiceCall, buildCognitiveAdaptationDirective } = ctx;
  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
  const cacheKey = `${d.cours.id}_${activeNotion?.id || 'all'}_p${state.calibration.currentTier}`;
  const persisted = state.deepDossiersCache[cacheKey];
  const dossier = persisted || buildLocalDeepCognitiveDossier(d, activeNotion, state.calibration);

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
      <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
        <span class="subtle-badge blue">${cleanText(dossier.calibrage)}</span>
        <span class="subtle-badge">${cleanText(dossier.plage_pages)}</span>
        ${persisted ? '<span class="subtle-badge green">Sauvegardé</span>' : ''}
        ${inHub ? `<button type="button" class="btn-outline btn-xs" id="dc-jump-pdf">${icon('crosshair', 12)} Cibler dans le PDF</button>` : ''}
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-primary btn-sm" id="btn-gen-deep-dossier">${icon('sparkles', 13)} Approfondir via Gemini</button>
        <button type="button" class="btn-outline btn-sm" id="btn-print-dossier">${icon('printer', 13)} Imprimer</button>
      </div>
    </div>

    <div class="sheet-grid">
      <div class="sheet-cell full tone-blue">
        <div class="section-label"><span class="tone-lbl-blue">${icon('brain', 13)} 1. Ancrage & Médiation Structurelle (Feuerstein MLE)</span></div>
        <div style="font-weight:600; font-size:15.5px; margin-bottom:6px;">${cleanText(dossier.titre)}</div>
        <p style="margin:0; font-size:13.5px; line-height:1.6;">${cleanText(dossier.ancrage_concret)}</p>
      </div>

      <div class="sheet-cell full tone-slate">
        <div class="section-label"><span>${icon('gitBranch', 13)} 2. Chaîne Déductive Complète (Origine & Structure de la Loi)</span></div>
        <ol class="method-step-list">
          ${(dossier.chaine_deductive || []).map(step => `<li>${cleanText(step)}</li>`).join('')}
        </ol>
      </div>

      <div class="sheet-cell full tone-teal">
        <div class="section-label"><span class="tone-lbl-teal">${icon('functionSquare', 13)} 3. Lois Fondamentales & Contrôle des Postulats</span></div>
        <div class="formula-grid">
          ${(dossier.relations_fondamentales || []).map(r => `
            <div class="formula-item">
              <div style="font-weight:600; margin-bottom:4px;">${cleanText(r.formule)}</div>
              <div style="font-size:11.5px; color:var(--text-muted);">${cleanText(r.condition_validite)}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="sheet-cell full tone-amber">
        <div class="section-label"><span class="tone-lbl-amber">${icon('shieldCheck', 13)} 4. Analyse des Hypothèses Concurrentes (Protocole Analytique Heuer ACH)</span></div>
        <div class="sheet-grid">
          ${(dossier.analyse_heuer_ach || []).map(item => `
            <div class="formula-item">
              <div style="font-size:12px; font-weight:600; color:var(--amber); margin-bottom:4px;">Piste biaisée : ${cleanText(item.hypothese_erronee)}</div>
              <div style="font-size:12px; color:var(--text-main);">Réfutation : ${cleanText(item.refutation_factuelle)}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="sheet-cell full tone-green">
        <div class="section-label"><span class="tone-lbl-green">${icon('layers', 13)} 5. Séquence à Estompage Progressif (Sweller & Kalyuga)</span></div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:8px;">
          <div class="formula-item">
            <div style="font-weight:600; font-size:12px; margin-bottom:4px;">Étape A • Guidage complet</div>
            <div style="font-size:12px; color:var(--text-muted);">${cleanText(dossier.estompage_sweller?.niveau_1_guide)}</div>
          </div>
          <div class="formula-item">
            <div style="font-weight:600; font-size:12px; margin-bottom:4px;">Étape B • Complétion partielle</div>
            <div style="font-size:12px; color:var(--text-muted);">${cleanText(dossier.estompage_sweller?.niveau_2_completion)}</div>
          </div>
          <div class="formula-item">
            <div style="font-weight:600; font-size:12px; margin-bottom:4px;">Étape C • Transfert abstrait</div>
            <div style="font-size:12px; color:var(--text-muted);">${cleanText(dossier.estompage_sweller?.niveau_3_transfert)}</div>
          </div>
        </div>
      </div>

      <div class="sheet-cell full tone-blue">
        <div class="section-label"><span class="tone-lbl-blue">${icon('graduationCap', 13)} 6. Défense Socratique Orale (Oxford Tutorial)</span></div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
          <p style="margin:0; font-size:13px; flex:1;">${cleanText(dossier.defense_oxford)}</p>
          <button type="button" class="btn-accent btn-sm" id="dc-defend-voice">${icon('waveform', 13)} Défendre à l'oral</button>
        </div>
      </div>
    </div>
  `;

  box.querySelector('#btn-print-dossier')?.addEventListener('click', () => window.print());
  box.querySelector('#dc-jump-pdf')?.addEventListener('click', () => {
    aller_a({ notionId: activeNotion?.id, page: activeNotion?.page_debut || 1, extrait: activeNotion?.titre || '', force: true });
  });
  box.querySelector('#dc-defend-voice')?.addEventListener('click', openContinuousVoiceCall);

  box.querySelector('#btn-gen-deep-dossier')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Analyse cognitive…';
    try {
      const startP = activeNotion?.page_debut || 1;
      const pagesSlice = d.cours.pages
        .filter(p => p.page >= startP && p.page <= Math.min(startP + 5, d.cours.nb_pages))
        .map(p => `[Page ${p.page}]\n${p.text}`)
        .join('\n\n')
        .slice(0, 20000);

      const gem = await callGeminiFromBrowser({
        systemInstruction: `Construis un Dossier Cognitif Approfondi de niveau avancé, sans aucun emoji, combinant Feuerstein, Richards Heuer (ACH), Sweller et Oxford.\n${buildCognitiveAdaptationDirective(state.calibration)}\n${buildLanguageDirective(state.lang)}`,
        userPrompt: `Chapitre : ${activeNotion?.titre || d.cours.titre}\nExtraits PDF :\n${pagesSlice}`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            titre: { type: 'STRING' },
            ancrage_concret: { type: 'STRING' },
            chaine_deductive: { type: 'ARRAY', items: { type: 'STRING' } },
            relations_fondamentales: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: { formule: { type: 'STRING' }, condition_validite: { type: 'STRING' } },
                required: ['formule', 'condition_validite']
              }
            },
            analyse_heuer_ach: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: { hypothese_erronee: { type: 'STRING' }, refutation_factuelle: { type: 'STRING' } },
                required: ['hypothese_erronee', 'refutation_factuelle']
              }
            },
            estompage_sweller: {
              type: 'OBJECT',
              properties: {
                niveau_1_guide: { type: 'STRING' },
                niveau_2_completion: { type: 'STRING' },
                niveau_3_transfert: { type: 'STRING' }
              },
              required: ['niveau_1_guide', 'niveau_2_completion', 'niveau_3_transfert']
            },
            defense_oxford: { type: 'STRING' }
          },
          required: ['titre', 'ancrage_concret', 'chaine_deductive', 'relations_fondamentales', 'analyse_heuer_ach', 'estompage_sweller', 'defense_oxford']
        }
      });

      const merged = { ...dossier, ...gem.data };
      state.deepDossiersCache[cacheKey] = merged;
      await api('/api/fiches-studio/dossier', {
        method: 'POST',
        body: JSON.stringify({ cours_id: d.cours.id, notion_id: activeNotion?.id || null, tier: state.calibration.currentTier, data: merged })
      }).catch(() => {});

      sensory.playEarcon('success');
      renderDeepCognitiveDossierModule(box, d, ctx, inHub);
      showToast('Dossier cognitif généré et sauvegardé.');
    } catch {
      showToast('Dossier cognitif structuré à partir des pages du cours.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkles', 13)} Approfondir via Gemini`;
    }
  });
}

function renderPersonalNotesEditor(box, d, ctx) {
  const { state, api, cleanText, escapeHtml, showToast } = ctx;
  const notes = d.notes_perso || [];
  const editing = notes.find(n => n.id === state.editingNoteId) || null;
  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];

  box.innerHTML = `
    <div class="bento-grid-2">
      <section class="card">
        <div class="section-label">
          <span>${icon('fileText', 13)} Rédiger une note de révision</span>
          ${editing ? `<button type="button" class="btn-outline btn-xs" id="note-new-btn">Nouvelle note</button>` : ''}
        </div>
        <form id="form-personal-note" style="display:flex; flex-direction:column; gap:10px;">
          <label class="field">
            <span>Titre de la fiche personnelle</span>
            <input id="note-title-inp" type="text" value="${escapeHtml(editing?.titre || `Méthode — ${activeNotion?.titre || d.cours.titre}`.slice(0, 70))}" required />
          </label>
          <label class="field">
            <span>Contenu structuré (formules, pièges, méthode personnelle)</span>
            <textarea id="note-body-inp" rows="9" class="exam-answer-pad" style="min-height:180px;" placeholder="Écris tes repères personnels sur ce chapitre…" required>${escapeHtml(editing?.contenu || '')}</textarea>
          </label>
          <div style="display:flex; gap:8px;">
            <button type="submit" class="btn-primary btn-sm">${icon('checkCircle', 13)} ${editing ? 'Mettre à jour la note' : 'Enregistrer la note'}</button>
          </div>
        </form>
      </section>

      <section class="card">
        <div class="section-label"><span>${icon('layers', 13)} Notes sauvegardées sur ce cours (${notes.length})</span></div>
        ${notes.length === 0
          ? `<div style="color:var(--text-muted); font-size:13px;">Aucune note personnelle sur ce document. Surligne un passage dans Étude PDF ou rédige ci-contre.</div>`
          : notes.map(n => `
              <div class="list-row" style="align-items:flex-start;">
                <div style="flex:1; min-width:0; cursor:pointer;" data-edit-note="${n.id}">
                  <div style="font-weight:600; font-size:13px;">${cleanText(n.titre)}</div>
                  <div style="font-size:12px; color:var(--text-muted); white-space:pre-wrap; margin-top:3px;">${cleanText(String(n.contenu || '').slice(0, 180))}</div>
                </div>
                <div style="display:flex; gap:4px;">
                  <button type="button" class="btn-outline btn-xs" data-edit-note="${n.id}">Éditer</button>
                  <button type="button" class="btn-outline btn-xs" data-del-note="${n.id}" title="Supprimer">${icon('x', 11)}</button>
                </div>
              </div>
            `).join('')
        }
      </section>
    </div>
  `;

  box.querySelector('#note-new-btn')?.addEventListener('click', () => {
    state.editingNoteId = null;
    renderPersonalNotesEditor(box, d, ctx);
  });

  box.querySelector('#form-personal-note')?.addEventListener('submit', async e => {
    e.preventDefault();
    const titre = box.querySelector('#note-title-inp').value.trim();
    const contenu = box.querySelector('#note-body-inp').value.trim();
    if (!titre || !contenu) return;
    const res = await api('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        id: state.editingNoteId || null,
        cours_id: d.cours.id,
        notion_id: state.activeNotionId || null,
        titre,
        contenu
      })
    });
    if (res.note) {
      d.notes_perso = [res.note, ...(d.notes_perso || []).filter(x => x.id !== res.note.id)];
      state.editingNoteId = null;
      sensory.playEarcon('success');
      showToast('Note enregistrée dans ta bibliothèque.');
      renderPersonalNotesEditor(box, d, ctx);
    }
  });

  box.querySelectorAll('[data-edit-note]').forEach(el => {
    el.addEventListener('click', () => {
      state.editingNoteId = Number(el.dataset.editNote);
      renderPersonalNotesEditor(box, d, ctx);
    });
  });

  box.querySelectorAll('[data-del-note]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delNote);
      await api(`/api/notes/${id}`, { method: 'DELETE' });
      d.notes_perso = (d.notes_perso || []).filter(x => x.id !== id);
      if (state.editingNoteId === id) state.editingNoteId = null;
      showToast('Note supprimée.');
      renderPersonalNotesEditor(box, d, ctx);
    });
  });
}

async function renderFlashcardsCenterModule(box, d, ctx) {
  const { state, api, cleanText, showToast, renderMathInElementSafe, refreshCoreData } = ctx;
  if (!state.flashcards.length || state.flashcards[0]?.cours_id !== d.cours.id) {
    const res = await api(`/api/cours/${d.cours.id}/cartes`);
    state.flashcards = res.cartes_seance || [];
    state.fcIndex = 0;
    state.fcFlipped = false;
  }
  const card = state.flashcards[state.fcIndex];
  const fsrs = card ? computeFsrsMetrics(card) : null;

  box.innerHTML = `
    <div style="max-width:640px; margin:0 auto;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; gap:6px; align-items:center;">
          <span style="font-weight:600; font-size:13px;">Carte ${state.flashcards.length ? state.fcIndex + 1 : 0} / ${state.flashcards.length}</span>
          ${fsrs ? `<span class="subtle-badge">FSRS • D:${fsrs.difficulty} • S:${fsrs.stability}j • R:${fsrs.retrievability}%</span>` : ''}
        </div>
        <button type="button" class="btn-outline btn-sm" id="fc-gen-ai">${icon('plus', 13)} Générer 10 cartes</button>
      </div>
      ${!card
        ? `<div class="card"><div style="color:var(--text-muted);">Aucune carte en attente pour cette séance.</div></div>`
        : `
          <div class="flashcard-box" id="fc-card-click">
            <span class="subtle-badge blue" style="margin-bottom:12px;">${state.fcFlipped ? 'Réponse' : 'Rappel actif'} • Page ${card.page_source || 1}</span>
            <div style="font-size:16px; font-weight:${state.fcFlipped ? '400' : '600'}; line-height:1.6;">
              ${cleanText(state.fcFlipped ? card.verso : card.recto)}
            </div>
          </div>
          ${state.fcFlipped
            ? `<div class="rating-grid">
                <button type="button" class="btn-danger" data-rate="a_revoir">Oublié (10m)</button>
                <button type="button" class="btn-outline" data-rate="difficile">Difficile (1j)</button>
                <button type="button" class="btn-outline" data-rate="bien">Consolidé (3j+)</button>
                <button type="button" class="btn-primary" data-rate="facile">Stable (7j+)</button>
              </div>`
            : `<div style="text-align:center; margin-top:12px;"><button type="button" class="btn-primary" id="fc-flip-btn">Vérifier la réponse</button></div>`
          }
        `
      }
    </div>
  `;

  box.querySelector('#fc-card-click')?.addEventListener('click', () => { state.fcFlipped = !state.fcFlipped; renderFlashcardsCenterModule(box, d, ctx); });
  box.querySelector('#fc-flip-btn')?.addEventListener('click', () => { state.fcFlipped = true; renderFlashcardsCenterModule(box, d, ctx); });
  renderMathInElementSafe(box);
  box.querySelector('#fc-gen-ai')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    await api(`/api/cours/${d.cours.id}/cartes`, { method: 'POST', body: JSON.stringify({ notion_id: state.activeNotionId }) });
    const res = await api(`/api/cours/${d.cours.id}/cartes`);
    state.flashcards = res.cartes_seance || [];
    state.fcIndex = 0;
    state.fcFlipped = false;
    renderFlashcardsCenterModule(box, d, ctx);
    showToast('Nouvelles cartes FSRS créées.');
  });
  box.querySelectorAll('[data-rate]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await api('/api/cartes/revision', { method: 'POST', body: JSON.stringify({ carte_id: card.id, choix: btn.dataset.rate, duree_minutes: 1 }) });
      if (btn.dataset.rate === 'a_revoir') state.flashcards.push(card);
      state.fcIndex = (state.fcIndex + 1) % Math.max(1, state.flashcards.length);
      state.fcFlipped = false;
      sensory.playEarcon('success');
      refreshCoreData().catch(() => {});
      renderFlashcardsCenterModule(box, d, ctx);
    });
  });
}

export async function renderMermaidInBoxModule(el, code, escapeHtml) {
  if (!el || !code) return;
  const cleaned = String(code).replace(/```mermaid|```/g, '').trim();
  const labels = [...cleaned.matchAll(/"([^"]{2,65})"/g)].map(m => m[1]);
  const nodes = (labels.length
    ? labels
    : cleaned.split(/\n+/).map(l => l.replace(/^flowchart\s+\w+|^mindmap/i, '').trim()).filter(Boolean)
  ).slice(0, 5);

  if (nodes.length >= 2) {
    const boxW = 158;
    const gap = 30;
    const h = 72;
    const padX = 8;
    const totalW = padX * 2 + nodes.length * boxW + (nodes.length - 1) * gap;
    const tones = [
      { fill: 'rgba(68, 129, 181, 0.14)', stroke: '#4481b5' },
      { fill: 'rgba(52, 135, 148, 0.14)', stroke: '#348794' },
      { fill: 'rgba(58, 139, 104, 0.14)', stroke: '#3a8b68' },
      { fill: 'rgba(184, 121, 46, 0.14)', stroke: '#b8792e' },
      { fill: 'rgba(68, 129, 181, 0.14)', stroke: '#4481b5' }
    ];

    const wrapLines = txt => {
      const words = String(txt).split(/\s+/);
      const out = [];
      let cur = '';
      for (const w of words) {
        if (cur && (cur.length + w.length + 1 > 21)) {
          out.push(cur);
          cur = w;
          if (out.length >= 2) break;
        } else {
          cur = cur ? `${cur} ${w}` : w;
        }
      }
      if (cur && out.length < 2) out.push(cur);
      return out.length ? out : [txt.slice(0, 21)];
    };

    el.innerHTML = `
      <svg viewBox="0 0 ${totalW} ${h}" style="width:100%; min-width:${Math.min(540, totalW)}px; height:auto; display:block;" role="img" aria-label="Schéma visuel de la leçon">
        <defs>
          <marker id="diag-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0,0.5 L6.5,3.5 L0,6.5 z" fill="#4481b5" />
          </marker>
        </defs>
        ${nodes.map((lbl, idx) => {
          const x = padX + idx * (boxW + gap);
          const t = tones[idx % tones.length];
          const lines = wrapLines(stripKeyboardEmojis(lbl));
          const arrowSvg = idx < nodes.length - 1
            ? `<line x1="${x + boxW + 2}" y1="${h / 2}" x2="${x + boxW + gap - 4}" y2="${h / 2}" stroke="#4481b5" stroke-width="1.8" marker-end="url(#diag-arrow)" />`
            : '';
          return `
            <g>
              <rect x="${x}" y="8" width="${boxW}" height="${h - 16}" rx="10" fill="${t.fill}" stroke="${t.stroke}" stroke-opacity="0.5" stroke-width="1.3" />
              <text x="${x + boxW / 2}" y="${lines.length > 1 ? 31 : 40}" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">
                ${lines.map((ln, li) => `<tspan x="${x + boxW / 2}" dy="${li === 0 ? 0 : 14}">${escapeHtml(ln)}</tspan>`).join('')}
              </text>
            </g>
            ${arrowSvg}
          `;
        }).join('')}
      </svg>
    `;
    return;
  }
  el.innerHTML = `<pre style="font-size:12px; color:var(--text-muted); margin:0;">${escapeHtml(cleaned)}</pre>`;
}
