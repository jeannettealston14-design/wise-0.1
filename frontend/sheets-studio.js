// Studio Modulaire Fiches de Révision Haute Densité, Résumés & Fiches de Lecture A->Z, Notes & Cartes FSRS-6
import { icon, stripKeyboardEmojis } from './icons.js';
import { computeFsrsMetrics, buildLocalDeepCognitiveDossier } from './cognitive-engine.js';
import { renderScientificDiagramSvg, sanitizeLatexText, stripOuterMathDelimiters } from './diagram-engine.js';
import { callGeminiFromBrowser } from './gemini-client.js';
import { triggerWiseReaction } from './ui-polish.js';

function isTocLineClean(txt) {
  const s = String(txt || '').trim();
  return (
    /^(?:[IVX]+\s+)?table des mati[èe]res|\bsommaire\b|\btable of contents\b/i.test(s) ||
    /(?:\.\s*){3,}\d*\s*$/.test(s) ||
    /^\d+(?:\.\d+){1,3}\s+.+\s+\d{1,3}\s*$/.test(s)
  );
}

function formatRichSheetText(str, cleanText) {
  return cleanText(sanitizeLatexText(str || ''));
}

function formatSheetChapterLabel(title, idx, cleanText) {
  const cleaned = cleanText(title || `Chapitre ${idx + 1}`).trim();
  if (/^(?:chapitre|chapter|leçon|module|partie|section|unit[ée])\s+\d+/i.test(cleaned)) {
    return cleaned;
  }
  return `Chapitre ${idx + 1} — ${cleaned}`;
}

function renderSheetEquationBlock(rawLatex, escapeHtml) {
  const pure = stripOuterMathDelimiters(rawLatex);
  if (!pure) return '';
  return `<div class="formula-katex-big">$$${escapeHtml(pure)}$$</div>`;
}

function wireSheetRevealChecks(box) {
  box.querySelectorAll('[data-reveal-check]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = btn.dataset.revealCheck;
      const ansEl = box.querySelector(`[data-check-ans="${idx}"]`);
      if (!ansEl) return;
      const hidden = ansEl.classList.toggle('hidden');
      btn.setAttribute('aria-expanded', String(!hidden));
      btn.textContent = hidden ? 'Voir la réponse' : 'Masquer la réponse';
    });
  });
}

function renderStudyDeepBlocksHtml(s, ctx, opts = {}) {
  const { cleanText, escapeHtml } = ctx;
  const formulaTitle = opts.formulaTitle || "Formulaire Décodé (Équations, Unités SI &amp; Mode d'emploi)";
  return `
    ${Array.isArray(s.tableau_comparatif) && s.tableau_comparatif.length ? `
      <section class="study-section-card">
        <div class="section-label"><span>${icon('layers', 13)} Distinctions Clés &amp; Comparatif Rapide</span></div>
        <div style="overflow-x:auto;">
          <table class="sheet-compare-table">
            <thead>
              <tr><th>Critère</th><th>À retenir / Cas principal</th><th>Contraste / Cas opposé</th></tr>
            </thead>
            <tbody>
              ${s.tableau_comparatif.map(r => `
                <tr>
                  <td><strong>${formatRichSheetText(r.critere || '', cleanText)}</strong></td>
                  <td>${formatRichSheetText(r.cas_a || '', cleanText)}</td>
                  <td>${formatRichSheetText(r.cas_b || '', cleanText)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    ` : ''}

    ${Array.isArray(s.formulaire_decode) && s.formulaire_decode.length ? `
      <section class="study-section-card">
        <div class="section-label"><span class="tone-lbl-teal">${icon('functionSquare', 13)} ${formulaTitle}</span></div>
        <div class="formula-decode-grid">
          ${s.formulaire_decode.map(f => `
            <div class="formula-decode-card">
              <div style="font-weight:700; font-size:13.5px; color:var(--text-main);">${formatRichSheetText(f.titre_loi || 'Loi clé', cleanText)}</div>
              ${renderSheetEquationBlock(f.equation_latex || '', escapeHtml)}
              <div style="font-size:12.5px; line-height:1.55;"><strong>Variables &amp; SI :</strong> ${formatRichSheetText(f.variables_unites || '', cleanText)}</div>
              ${f.quand_utiliser ? `<div style="font-size:12.5px; line-height:1.55; color:var(--text-muted);"><strong>Quand l'utiliser :</strong> ${formatRichSheetText(f.quand_utiliser, cleanText)}</div>` : ''}
              ${f.piege_classique ? `<div style="font-size:12px; color:#b45309; background:var(--amber-soft); padding:6px 8px; border-radius:6px;"><strong>Piège :</strong> ${formatRichSheetText(f.piege_classique, cleanText)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}

    ${Array.isArray(s.definitions_essentielles) && s.definitions_essentielles.length ? `
      <section class="study-section-card">
        <div class="section-label"><span class="tone-lbl-green">${icon('bookOpen', 13)} Définitions Clés &amp; Ancrage dans le Cours</span></div>
        <div style="display:flex; flex-direction:column; gap:10px;">
          ${s.definitions_essentielles.map(df => `
            <div class="formula-item" style="display:flex; justify-content:space-between; gap:12px; align-items:flex-start;">
              <div style="flex:1;">
                <div style="font-weight:700; font-size:13.5px; margin-bottom:3px;">${formatRichSheetText(df.terme || '', cleanText)}</div>
                <div style="font-size:13px; line-height:1.6;">${formatRichSheetText(df.definition_claire || '', cleanText)}</div>
                ${df.exemple_concret ? `<div style="font-size:12px; color:var(--text-muted); margin-top:4px;"><em>Exemple :</em> ${formatRichSheetText(df.exemple_concret, cleanText)}</div>` : ''}
              </div>
              ${df.page_source ? `<button type="button" class="btn-outline btn-xs" data-sheet-page="${df.page_source}" data-sheet-extrait="${cleanText(df.terme || '')}">${icon('crosshair', 11)} p.${df.page_source}</button>` : ''}
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}

    ${s.exemple_resolu_pas_a_pas && (s.exemple_resolu_pas_a_pas.enonce || (s.exemple_resolu_pas_a_pas.etapes_latex || []).length) ? `
      <section class="study-section-card">
        <div class="section-label"><span class="tone-lbl-blue">${icon('listChecks', 13)} Exemple Type Résolu Pas-à-Pas</span></div>
        <div style="font-size:13.5px; line-height:1.6; margin-bottom:8px;"><strong>Énoncé :</strong> ${formatRichSheetText(s.exemple_resolu_pas_a_pas.enonce || '', cleanText)}</div>
        ${s.exemple_resolu_pas_a_pas.donnees_si ? `<div style="font-size:12.5px; color:var(--text-muted); margin-bottom:8px;"><strong>Données SI :</strong> ${formatRichSheetText(s.exemple_resolu_pas_a_pas.donnees_si, cleanText)}</div>` : ''}
        <div style="display:flex; flex-direction:column; gap:6px;">
          ${(s.exemple_resolu_pas_a_pas.etapes_latex || []).map(st => renderSheetEquationBlock(st, escapeHtml) || `<div style="font-size:13px;">${formatRichSheetText(st, cleanText)}</div>`).join('')}
        </div>
        ${s.exemple_resolu_pas_a_pas.conclusion ? `<div style="margin-top:8px; padding:8px 10px; border-radius:6px; background:var(--green-soft); font-size:13px;"><strong>Conclusion :</strong> ${formatRichSheetText(s.exemple_resolu_pas_a_pas.conclusion, cleanText)}</div>` : ''}
      </section>
    ` : ''}

    ${(Array.isArray(s.pieges_examen) && s.pieges_examen.length) || (Array.isArray(s.auto_test_flash) && s.auto_test_flash.length) ? `
      <div class="bento-grid-2">
        ${Array.isArray(s.pieges_examen) && s.pieges_examen.length ? `
          <section class="study-section-card tone-amber">
            <div class="section-label"><span class="tone-lbl-amber">${icon('alertTriangle', 13)} Pièges fréquents en examen</span></div>
            <ul style="margin:0; padding-left:18px; font-size:13px; line-height:1.65;">
              ${s.pieges_examen.map(p => `<li>${formatRichSheetText(p, cleanText)}</li>`).join('')}
            </ul>
          </section>
        ` : ''}

        ${Array.isArray(s.auto_test_flash) && s.auto_test_flash.length ? `
          <section class="study-section-card tone-green">
            <div class="section-label"><span class="tone-lbl-green">${icon('checkCircle', 13)} Mini Auto-Test (Mémorisation active)</span></div>
            <div style="display:flex; flex-direction:column; gap:10px;">
              ${s.auto_test_flash.map((qa, idx) => `
                <div class="flash-check-item">
                  <div style="font-size:13px; font-weight:600; margin-bottom:5px;">${idx + 1}. ${formatRichSheetText(qa.question || '', cleanText)}</div>
                  <div class="flash-check-answer hidden" data-check-ans="${idx}">${formatRichSheetText(qa.reponse_cachee || '', cleanText)} ${qa.page_source ? `<span class="subtle-badge">p.${qa.page_source}</span>` : ''}</div>
                  <button type="button" class="btn-outline btn-xs" data-reveal-check="${idx}" aria-expanded="false">Voir la réponse</button>
                </div>
              `).join('')}
            </div>
          </section>
        ` : ''}
      </div>
    ` : ''}
  `;
}

function formatStudySynthesisToMarkdown(sheetObj) {
  if (!sheetObj) return '';
  const planLines = (sheetObj.plan_structure || []).map(sec => {
    const bullets = Array.isArray(sec.points_cles) && sec.points_cles.length
      ? `\n${sec.points_cles.map(pk => `  - ${pk}`).join('\n')}`
      : '';
    return `- **${sec.numero || ''} ${sec.titre_section || 'Section'}** : ${sec.synthese_claire || ''}${bullets}`;
  });
  const defLines = (sheetObj.definitions_essentielles || []).map(
    df => `- **${df.terme || 'Terme'}** : ${df.definition_claire || ''}${df.exemple_concret ? ` *(Ex : ${df.exemple_concret})*` : ''}`
  );
  const formLines = (sheetObj.formulaire_decode || []).map(
    f => `- **${f.titre_loi || 'Loi'}** : $$${stripOuterMathDelimiters(f.equation_latex || '')}$$ — ${f.variables_unites || ''}${f.quand_utiliser ? ` | *Usage :* ${f.quand_utiliser}` : ''}${f.piege_classique ? ` | *Piège :* ${f.piege_classique}` : ''}`
  );
  const prioLines = (sheetObj.priorites_examen || []).map(
    p => `- [${p.niveau_priorite || 'Utile'}] ${p.point}`
  );
  const ex = sheetObj.exemple_resolu_pas_a_pas;
  const exBlock = ex && (ex.enonce || (ex.etapes_latex || []).length)
    ? `\n### Exemple résolu pas-à-pas\n**Énoncé :** ${ex.enonce || ''}${ex.donnees_si ? `\n*Données SI :* ${ex.donnees_si}` : ''}\n${(ex.etapes_latex || []).map(s => `- ${s}`).join('\n')}${ex.conclusion ? `\n**Conclusion :** ${ex.conclusion}` : ''}`
    : '';
  const trapLines = (sheetObj.pieges_examen || []).map(t => `- ${t}`);

  return [
    sheetObj.resume_executif || sheetObj.ancrage_concret || '',
    sheetObj.analogie_intuition ? `\n**Intuition :** ${sheetObj.analogie_intuition}` : '',
    planLines.length ? `\n### Plan approfondi\n${planLines.join('\n')}` : '',
    defLines.length ? `\n### Définitions rigoureuses\n${defLines.join('\n')}` : '',
    formLines.length ? `\n### Formulaire & Relations SI\n${formLines.join('\n')}` : '',
    exBlock,
    prioLines.length ? `\n### Priorités aux examens\n${prioLines.join('\n')}` : '',
    trapLines.length ? `\n### Pièges critiques à éviter\n${trapLines.join('\n')}` : ''
  ].filter(Boolean).join('\n').trim();
}

async function saveStudySynthesisAsNote(d, sheetObj, ctx, notionId = null) {
  const { api, showToast, refreshCoreData } = ctx;
  if (!d?.cours?.id || !sheetObj) return;
  const body = formatStudySynthesisToMarkdown(sheetObj);

  const res = await api('/api/notes', {
    method: 'POST',
    body: JSON.stringify({
      cours_id: d.cours.id,
      notion_id: notionId || null,
      titre: String(sheetObj.titre || d.cours.titre).slice(0, 95),
      contenu: body.slice(0, 8000)
    })
  });
  if (res.note) {
    d.notes_perso = [res.note, ...(d.notes_perso || [])];
    if (ctx.sensory) ctx.sensory.playEarcon('success');
    showToast('Synthèse approfondie enregistrée dans Mes notes.');
    refreshCoreData().catch(() => {});
  }
}

export async function renderFichesAndDossiersHubModule(root, ctx) {
  const { state, api, cleanText, openUploadModal } = ctx;
  const d = await ctx.ensureActiveCourseLoaded();
  if (!d) {
    root.innerHTML = `<div class="page-wrap"><div class="card" style="text-align:center; padding:40px;"><button type="button" class="btn-primary" id="f-up">${icon('plus', 14)} Importer un PDF</button></div></div>`;
    root.querySelector('#f-up')?.addEventListener('click', openUploadModal);
    return;
  }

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
      <div class="studio-header">
        <div>
          <h1 class="studio-title">${icon('layers', 18)} Fiches &amp; Dossiers</h1>
          <p class="studio-subtitle">${cleanText(d.cours.titre)} • ${d.notions.length} chapitre(s) • ${notesCount} note(s) • ${d.cartes_count || 0} carte(s)</p>
        </div>
        <a href="/api/cours/${d.cours.id}/export-markdown" download="wise-cours-${d.cours.id}.md" class="btn-outline btn-xs" style="text-decoration:none;">
          ${icon('fileText', 12)} Export .md
        </a>
      </div>

      <div class="card" style="margin-bottom:14px; padding:10px 14px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          ${icon('bookOpen', 14)}
          <select id="fiches-course-sel" class="compact-select">
            ${allReady.map(c => `<option value="${c.id}" ${c.id === d.cours.id ? 'selected' : ''}>${cleanText(c.titre)}</option>`).join('')}
          </select>
          <select id="fiches-notion-sel" class="compact-select">
            ${d.notions.map((n, i) => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>${formatSheetChapterLabel(n.titre, i, cleanText)} (p. ${n.page_debut})</option>`).join('')}
          </select>
        </div>

        <div class="toolbar-segments">
          <button type="button" class="seg-item ${state.fichesMode === 'visuelles' ? 'active' : ''}" data-fmode="visuelles">${icon('layoutGrid', 13)} Fiche de révision</button>
          <button type="button" class="seg-item ${state.fichesMode === 'dossiers' ? 'active' : ''}" data-fmode="dossiers">${icon('bookOpen', 13)} Résumé &amp; Fiche de lecture</button>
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
      root.querySelectorAll('[data-fmode]').forEach(b => {
        b.classList.toggle('active', b === btn);
      });
      renderFichesHubStageModule(root.querySelector('#fiches-hub-stage'), d, ctx);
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
  const { state, api, cleanText, escapeHtml, showToast, aller_a, renderMathInElementSafe } = ctx;
  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
  const cacheKey = `${d.cours.id}_${activeNotion?.id || 'all'}_t${state.calibration.currentTier}`;
  const sheet = state.visualSheetsCache[cacheKey];

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:12px;">
      ${hideSelector ? `
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <span class="subtle-badge blue">Fiche d'examen haute densité</span>
          ${sheet ? '<span class="subtle-badge green">Synthèse IA prête</span>' : '<span class="subtle-badge">Aperçu instantané hors sommaire</span>'}
          <button type="button" class="btn-outline btn-xs" id="vs-open-pdf">${icon('crosshair', 12)} Voir Page ${activeNotion?.page_debut || 1} dans le PDF</button>
        </div>
      ` : `
        <select id="vs-select-notion" class="compact-select" style="flex:1; min-width:220px;">
          ${d.notions.map((n, i) => `<option value="${n.id}" ${n.id === activeNotion?.id ? 'selected' : ''}>${formatSheetChapterLabel(n.titre, i, cleanText)} (p. ${n.page_debut})</option>`).join('')}
        </select>
      `}
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn-primary btn-sm" id="btn-build-visual-sheet">${icon('sparkles', 13)} ${sheet ? 'Régénérer la fiche (IA)' : 'Générer avec priorité examens (IA)'}</button>
        <button type="button" class="btn-outline btn-sm" id="btn-save-sheet-note">${icon('fileText', 13)} Sauvegarder en note</button>
        <button type="button" class="btn-outline btn-sm" id="btn-print-sheet">${icon('printer', 13)} Imprimer</button>
      </div>
    </div>
    <div id="visual-sheet-stage">
      ${sheet ? renderRichStudySheetHtml(sheet, ctx) : buildInstantVisualSheetPreviewModule(d, activeNotion, ctx)}
    </div>
  `;

  box.querySelector('#btn-print-sheet')?.addEventListener('click', () => window.print());
  box.querySelector('#btn-save-sheet-note')?.addEventListener('click', async () => {
    const payload = sheet || {
      titre: `Fiche — ${activeNotion?.titre || d.cours.titre}`,
      resume_executif: activeNotion?.resume || `Points essentiels de ${activeNotion?.titre || d.cours.titre}.`
    };
    await saveStudySynthesisAsNote(d, payload, ctx, activeNotion?.id);
  });
  box.querySelector('#vs-open-pdf')?.addEventListener('click', () => {
    aller_a({ notionId: activeNotion?.id, page: activeNotion?.page_debut || 1, extrait: activeNotion?.titre || '', force: true });
  });

  box.querySelectorAll('[data-sheet-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      aller_a({ notionId: activeNotion?.id, page: Number(btn.dataset.sheetPage) || 1, extrait: btn.dataset.sheetExtrait || '', force: true });
    });
  });

  wireSheetRevealChecks(box);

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
    const origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Synthèse & infographie en cours…';
    try {
      const nObj = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
      const res = await api('/api/fiches-studio/generer-fiche', {
        method: 'POST',
        body: JSON.stringify({
          cours_id: d.cours.id,
          notion_id: nObj?.id || null,
          mode: 'fiche_revision',
          longueur: 'detaille',
          tier: state.calibration.currentTier,
          forcer: Boolean(sheet),
          langue: state.lang
        })
      });
      if (res.fiche) {
        state.visualSheetsCache[cacheKey] = res.fiche;
      }
      if (ctx.sensory) ctx.sensory.playEarcon('success');
      await renderVisualChapterSheetModule(box, d, ctx, hideSelector);
      showToast('Fiche de révision générée sans sommaire et sauvegardée.');
    } catch (err) {
      showToast(err.message || 'Erreur lors de la synthèse de la fiche.');
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });
}

function buildInstantVisualSheetPreviewModule(d, notion, ctx) {
  const startP = notion?.page_debut || 1;
  const endP = Math.min(d.cours.nb_pages || 1, notion?.page_fin || startP + 4);
  const rawSlice = (d.cours.pages || []).filter(p => p.page >= startP && p.page <= endP);

  let lines = rawSlice
    .flatMap(p =>
      String(p.text || '')
        .split(/\n+/)
        .map(l => ({ page: p.page, text: l.trim().replace(/^Ñ\s*/, '') }))
    )
    .filter(x => x.text.length > 22 && !isTocLineClean(x.text));

  if (lines.length < 3 && (d.cours.pages || []).length > 0) {
    const lessonFallback = d.cours.pages
      .filter(p => !/(?:\.\s*){4,}/.test(String(p.text || '').slice(0, 350)))
      .slice(0, 5);
    const extra = lessonFallback
      .flatMap(p =>
        String(p.text || '')
          .split(/\n+/)
          .map(l => ({ page: p.page, text: l.trim().replace(/^Ñ\s*/, '') }))
      )
      .filter(x => x.text.length > 24 && !isTocLineClean(x.text));
    lines = [...lines, ...extra];
  }

  const extractedFormulas = (Array.isArray(notion?.formules) ? notion.formules : [])
    .map(f => (typeof f === 'string' ? f : f.text))
    .filter(f => !isTocLineClean(String(f || '')))
    .slice(0, 4);
  const extractedDefs = (Array.isArray(notion?.definitions) ? notion.definitions : [])
    .map(df => (typeof df === 'string' ? df : df.text))
    .filter(df => !isTocLineClean(String(df || '')))
    .slice(0, 4);
  const extractedLessons = Array.isArray(notion?.lecons) ? notion.lecons.slice(0, 4) : [];

  const matchedFormulaLines = lines
    .filter(x => /[=∑Δ²∧]|\b(?:cos|sin|tan|ln|log)\s*\(|loi|théorème/i.test(x.text))
    .slice(0, 4)
    .map(x => ({
      titre_loi: `Relation (Page ${x.page})`,
      equation_latex: x.text.slice(0, 120),
      variables_unites: `Grandeurs extraites à la page ${x.page}.`,
      quand_utiliser: 'Clique sur « Générer la fiche complète (IA) » pour décoder toutes les variables et unités SI.',
      piege_classique: 'Vérifier les conditions de validité du cours.'
    }));

  const formulaDecoded = [
    ...extractedFormulas.map((f, i) => ({
      titre_loi: `Formule clé ${i + 1}`,
      equation_latex: String(f).slice(0, 120),
      variables_unites: `Pages ${startP}–${endP} du document.`,
      quand_utiliser: 'Clique sur « Générer la fiche complète (IA) » pour obtenir le mode d’emploi détaillé.',
      piege_classique: 'Toujours vérifier la cohérence des unités SI.'
    })),
    ...matchedFormulaLines
  ].slice(0, 4);

  const schemaDiagram = {
    type: 'concept_map',
    titre: `Carte mentale — ${notion?.titre || d.cours.titre}`,
    legende: 'Aperçu immédiat depuis les pages de leçon (sommaire exclu).',
    config: {
      center: String(notion?.titre || d.cours.titre).slice(0, 26),
      nodes: extractedLessons.length >= 2
        ? extractedLessons.map(l => ({ label: String(l.titre || l).slice(0, 20), detail: `Page ${l.page || startP}` }))
        : [
            { label: 'Notions clés', detail: `Pages ${startP}–${endP}` },
            { label: 'Formules & SI', detail: `${formulaDecoded.length} repère(s)` },
            { label: 'Exemple', detail: 'Application' },
            { label: 'Pièges', detail: 'Vérification' }
          ]
    }
  };

  return renderRichStudySheetHtml({
    titre: notion?.titre || d.cours.titre,
    resume_executif: notion?.resume || extractedDefs[0] || lines.slice(0, 2).map(x => x.text).join(' — ') || `Aperçu prêt pour « ${notion?.titre || d.cours.titre} ».`,
    objectifs_maitrise: extractedLessons.length
      ? extractedLessons.map(l => `${l.titre || l} (Page ${l.page || startP})`)
      : [`Identifier les concepts centraux des pages ${startP} à ${endP}.`],
    definitions_essentielles: (extractedDefs.length ? extractedDefs : lines.slice(0, 3).map(x => x.text)).map((txt, i) => ({
      terme: `Point essentiel ${i + 1}`,
      definition_claire: txt,
      exemple_concret: '',
      page_source: lines[i]?.page || startP
    })),
    formulaire_decode: formulaDecoded.length ? formulaDecoded : [],
    schema_diagram: schemaDiagram,
    pieges_examen: ['Clique sur « Générer la fiche complète (IA) » ci-dessus pour produire la fiche haute densité complète avec formules KaTeX, exemple résolu et auto-test.'],
    auto_test_flash: []
  }, ctx);
}

function renderRichStudySheetHtml(s, ctx) {
  const { cleanText, escapeHtml } = ctx;
  // Support rétro-compatible si d'anciennes fiches Phase 3/4 existent déjà en SQLite
  if (!s.formulaire_decode && !s.plan_structure && (s.image_mentale || s.formules_cles)) {
    return `
      <div class="sheet-grid">
        <div class="sheet-cell full tone-blue">
          <div class="section-label"><span class="tone-lbl-blue">${icon('lightbulb', 13)} Synthèse</span></div>
          <div style="font-weight:600; font-size:15.5px; margin-bottom:6px;">${cleanText(s.titre)}</div>
          <p style="margin:0; font-size:13.5px; line-height:1.6;">${formatRichSheetText(s.image_mentale, cleanText)}</p>
        </div>
        <div class="sheet-cell full tone-teal">
          <div class="section-label"><span class="tone-lbl-teal">${icon('functionSquare', 13)} Formules &amp; Notions</span></div>
          <div class="formula-grid">
            ${(s.formules_cles || []).map(f => `
              <div class="formula-item">
                <div style="font-weight:600; margin-bottom:3px;">${formatRichSheetText(f.expression, cleanText)}</div>
                <div style="font-size:12px; color:var(--text-muted);">${formatRichSheetText(f.sens_physique, cleanText)}</div>
              </div>
            `).join('')}
          </div>
        </div>
        ${s.mermaid_code ? `
          <div class="sheet-cell full tone-slate">
            <div class="section-label"><span>${icon('gitBranch', 13)} Architecture visuelle</span></div>
            <div id="vs-mermaid-box" data-mmd="${escapeHtml(s.mermaid_code)}" style="padding:6px; overflow-x:auto;"></div>
          </div>
        ` : ''}
      </div>
    `;
  }

  return `
    <div class="study-sheet-doc">
      <section class="study-hero-card">
        <div class="section-label">
          <span class="tone-lbl-blue">${icon('lightbulb', 13)} L'essentiel à retenir</span>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            ${s.duree_lecture_min ? `<span class="subtle-badge">~${Number(s.duree_lecture_min)} min</span>` : ''}
            ${Array.isArray(s.pages_sources) && s.pages_sources.length ? `<span class="subtle-badge">Pages PDF : ${s.pages_sources.join(', ')}</span>` : ''}
          </div>
        </div>
        <h2 style="margin:4px 0 8px; font-size:18px; letter-spacing:-0.015em;">${cleanText(s.titre)}</h2>
        <p style="margin:0 0 10px; font-size:14px; line-height:1.68;">${formatRichSheetText(s.resume_executif || '', cleanText)}</p>
        ${s.analogie_intuition ? `
          <div class="sheet-intuition-box">
            <strong>${icon('brain', 13)} Intuition &amp; Moyen mnémotechnique :</strong> ${formatRichSheetText(s.analogie_intuition, cleanText)}
          </div>
        ` : ''}
        ${Array.isArray(s.objectifs_maitrise) && s.objectifs_maitrise.length ? `
          <div style="display:flex; flex-direction:column; gap:5px; margin-top:10px;">
            ${s.objectifs_maitrise.map(o => `<div style="font-size:13px; display:flex; align-items:flex-start; gap:7px;">${icon('checkCircle', 14)} <span>${formatRichSheetText(o, cleanText)}</span></div>`).join('')}
          </div>
        ` : ''}
      </section>

      ${(Array.isArray(s.priorites_examen) && s.priorites_examen.length) ? `
        <section class="study-section-card sheet-exam-priority-card">
          <div class="section-label">
            <span class="tone-lbl-blue">${icon('award', 13)} Hiérarchie des Priorités aux Examens (Annales Officielles)</span>
            ${(Array.isArray(s.sources_annales) && s.sources_annales.length) ? `<span class="subtle-badge green">${s.sources_annales.length} source(s) web vérifiée(s)</span>` : ''}
          </div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${s.priorites_examen.map(p => {
              const lvl = String(p.niveau_priorite || 'Utile');
              const tone = /incontournable/i.test(lvl) ? 'green' : /secondaire/i.test(lvl) ? '' : 'blue';
              return `
                <div class="formula-item" style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
                  <div style="flex:1; min-width:210px;">
                    <div style="font-weight:600; font-size:13px;">${formatRichSheetText(p.point || '', cleanText)}</div>
                    <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${formatRichSheetText(p.type_question_officielle || '', cleanText)}</div>
                  </div>
                  <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                    <span class="subtle-badge ${tone}">${cleanText(lvl)}</span>
                    ${p.frequence_annales ? `<span class="subtle-badge">${cleanText(p.frequence_annales)}</span>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
          ${(Array.isArray(s.sources_annales) && s.sources_annales.length) ? `
            <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:10px;">
              ${s.sources_annales.map(src => `<a href="${escapeHtml(src.lien)}" target="_blank" rel="noopener" class="citation-btn">${icon('arrowUpRight', 12)} ${cleanText(String(src.titre || 'Annale').slice(0, 32))}</a>`).join('')}
            </div>
          ` : ''}
        </section>
      ` : ''}

      ${s.schema_diagram ? renderScientificDiagramSvg(s.schema_diagram) : ''}

      ${renderStudyDeepBlocksHtml(s, ctx, { formulaTitle: "Formulaire Décodé (Équations, Unités SI &amp; Mode d'emploi)" })}
    </div>
  `;
}

export async function renderDeepCognitiveDossierModule(box, d, ctx, inHub = false) {
  const { state, api, cleanText, escapeHtml, showToast, aller_a, openContinuousVoiceCall, renderMathInElementSafe } = ctx;
  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
  const scope = state.resumeScope === 'cours' ? null : activeNotion;
  const lengthMode = state.resumeLength === 'court' ? 'court' : 'detaille';
  const cacheKey = `${d.cours.id}_${scope?.id || 'all'}_p${state.calibration.currentTier}_${lengthMode}`;
  const persisted = state.deepDossiersCache[cacheKey] || state.deepDossiersCache[`${d.cours.id}_${activeNotion?.id || 'all'}_p${state.calibration.currentTier}`];

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
      <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
        <select id="res-scope-sel" class="compact-select">
          <option value="chapitre" ${state.resumeScope !== 'cours' ? 'selected' : ''}>Chapitre actif</option>
          <option value="cours" ${state.resumeScope === 'cours' ? 'selected' : ''}>Cours entier</option>
        </select>
        <select id="res-len-sel" class="compact-select">
          <option value="detaille" ${lengthMode === 'detaille' ? 'selected' : ''}>Résumé complet A→Z</option>
          <option value="court" ${lengthMode === 'court' ? 'selected' : ''}>Synthèse courte</option>
        </select>
        ${persisted ? '<span class="subtle-badge green">Sauvegardé</span>' : ''}
        ${inHub ? `<button type="button" class="btn-outline btn-xs" id="dc-jump-pdf">${icon('crosshair', 12)} Cibler dans le PDF</button>` : ''}
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn-primary btn-sm" id="btn-gen-deep-dossier">${icon('sparkles', 13)} ${persisted ? 'Actualiser le résumé (IA)' : 'Générer le résumé structuré (IA)'}</button>
        <button type="button" class="btn-outline btn-sm" id="btn-save-dossier-note">${icon('fileText', 13)} Sauvegarder en note</button>
        <button type="button" class="btn-accent btn-sm" id="dc-defend-voice">${icon('waveform', 13)} Réviser à l'oral</button>
        <button type="button" class="btn-outline btn-sm" id="btn-print-dossier">${icon('printer', 13)} Imprimer</button>
      </div>
    </div>

    <div id="resume-reader-stage">
      ${persisted && (persisted.plan_structure || persisted.formulaire_decode)
        ? renderReadingPlanHtml(persisted, ctx)
        : (persisted
            ? renderLegacyDossierHtml(persisted, ctx)
            : renderReadingPlanPlaceholder(d, scope, ctx))}
    </div>
  `;

  box.querySelector('#res-scope-sel')?.addEventListener('change', e => {
    state.resumeScope = e.target.value;
    renderDeepCognitiveDossierModule(box, d, ctx, inHub);
  });
  box.querySelector('#res-len-sel')?.addEventListener('change', e => {
    state.resumeLength = e.target.value;
    renderDeepCognitiveDossierModule(box, d, ctx, inHub);
  });
  box.querySelector('#btn-print-dossier')?.addEventListener('click', () => window.print());
  box.querySelector('#btn-save-dossier-note')?.addEventListener('click', async () => {
    const payload = persisted || buildLocalDeepCognitiveDossier(d, scope || d.notions[0], state.calibration);
    await saveStudySynthesisAsNote(d, {
      ...payload,
      titre: payload.titre || `Résumé — ${scope?.titre || d.cours.titre}`
    }, ctx, scope?.id);
  });
  box.querySelector('#dc-jump-pdf')?.addEventListener('click', () => {
    aller_a({ notionId: activeNotion?.id, page: activeNotion?.page_debut || 1, extrait: activeNotion?.titre || '', force: true });
  });
  box.querySelector('#dc-defend-voice')?.addEventListener('click', openContinuousVoiceCall);

  box.querySelectorAll('[data-sheet-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      aller_a({ notionId: activeNotion?.id, page: Number(btn.dataset.sheetPage) || 1, extrait: btn.dataset.sheetExtrait || '', force: true });
    });
  });

  wireSheetRevealChecks(box);
  renderMathInElementSafe(box.querySelector('#resume-reader-stage'));

  box.querySelector('#btn-gen-deep-dossier')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Génération du résumé structuré…';
    try {
      const res = await api('/api/fiches-studio/generer-fiche', {
        method: 'POST',
        body: JSON.stringify({
          cours_id: d.cours.id,
          notion_id: scope?.id || null,
          mode: 'resume_cours',
          longueur: lengthMode,
          tier: state.calibration.currentTier,
          forcer: Boolean(persisted),
          langue: state.lang
        })
      });
      if (res.fiche) {
        state.deepDossiersCache[cacheKey] = res.fiche;
      }
      if (ctx.sensory) ctx.sensory.playEarcon('success');
      await renderDeepCognitiveDossierModule(box, d, ctx, inHub);
      showToast('Résumé de cours structuré et sauvegardé.');
    } catch (err) {
      showToast(err.message || 'Impossible de générer le résumé pour le moment.');
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });
}

function renderReadingPlanPlaceholder(d, scope, ctx) {
  const { cleanText } = ctx;
  const legacy = buildLocalDeepCognitiveDossier(d, scope || d.notions[0], ctx.state.calibration);
  return `
    <div class="study-sheet-doc">
      <section class="study-hero-card">
        <div class="section-label"><span class="tone-lbl-blue">${icon('bookOpen', 13)} Aperçu rapide du document</span></div>
        <h2 style="margin:4px 0 8px; font-size:17.5px;">${cleanText(scope?.titre || d.cours.titre)}</h2>
        <p style="margin:0 0 10px; font-size:13.5px; line-height:1.65;">${formatRichSheetText(legacy.ancrage_concret, cleanText)}</p>
        <div style="font-size:12.5px; color:var(--text-muted);">
          Clique sur <strong>« Générer le résumé structuré (IA) »</strong> pour obtenir le plan complet section par section, les formules KaTeX décodées, le schéma de synthèse et l’exemple résolu (sans aucune pollution du sommaire).
        </div>
      </section>
      ${renderLegacyDossierHtml(legacy, ctx)}
    </div>
  `;
}

function renderReadingPlanHtml(r, ctx) {
  const { cleanText, escapeHtml } = ctx;
  return `
    <div class="study-sheet-doc">
      <section class="study-hero-card">
        <div class="section-label">
          <span class="tone-lbl-blue">${icon('bookOpen', 13)} Résumé &amp; Fiche de Lecture Structurée</span>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            ${r.duree_lecture_min ? `<span class="subtle-badge">~${Number(r.duree_lecture_min)} min</span>` : ''}
            ${Array.isArray(r.pages_sources) && r.pages_sources.length ? `<span class="subtle-badge">Pages PDF : ${r.pages_sources.join(', ')}</span>` : ''}
          </div>
        </div>
        <h2 style="margin:4px 0 8px; font-size:18px;">${cleanText(r.titre)}</h2>
        <p style="margin:0; font-size:14px; line-height:1.7;">${formatRichSheetText(r.resume_executif || '', cleanText)}</p>
        ${r.analogie_intuition ? `<div class="sheet-intuition-box" style="margin-top:10px;"><strong>${icon('brain', 13)} Intuition :</strong> ${formatRichSheetText(r.analogie_intuition, cleanText)}</div>` : ''}
      </section>

      ${r.schema_diagram ? renderScientificDiagramSvg(r.schema_diagram) : ''}

      ${Array.isArray(r.plan_structure) && r.plan_structure.length ? `
        <section class="study-section-card">
          <div class="section-label"><span>${icon('gitBranch', 13)} Développement Structuré Section par Section</span></div>
          <div style="display:flex; flex-direction:column; gap:12px;">
            ${r.plan_structure.map(sec => `
              <div class="formula-item" style="padding:12px 14px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                  <strong style="font-size:14px;">${Number(sec.numero) || 1}. ${formatRichSheetText(sec.titre_section || '', cleanText)}</strong>
                  ${sec.page_source ? `<button type="button" class="btn-outline btn-xs" data-sheet-page="${sec.page_source}" data-sheet-extrait="${cleanText(sec.titre_section || '')}">${icon('crosshair', 11)} Page ${sec.page_source}</button>` : ''}
                </div>
                <p style="margin:0 0 8px; font-size:13.5px; line-height:1.68;">${formatRichSheetText(sec.synthese_claire || '', cleanText)}</p>
                ${Array.isArray(sec.points_cles) && sec.points_cles.length ? `
                  <ul style="margin:0; padding-left:18px; font-size:12.5px; color:var(--text-muted); line-height:1.55;">
                    ${sec.points_cles.map(pk => `<li>${formatRichSheetText(pk, cleanText)}</li>`).join('')}
                  </ul>
                ` : ''}
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

      ${renderStudyDeepBlocksHtml(r, ctx, { formulaTitle: 'Lois, Formules &amp; Mécanismes Clés' })}
    </div>
  `;
}

function renderLegacyDossierHtml(dossier, { cleanText }) {
  return `
    <div class="sheet-grid">
      <div class="sheet-cell full tone-slate">
        <div class="section-label"><span>${icon('gitBranch', 13)} Points clés extraits</span></div>
        <ol class="method-step-list">
          ${(dossier.chaine_deductive || []).map(step => `<li>${formatRichSheetText(step, cleanText)}</li>`).join('')}
        </ol>
      </div>
      <div class="sheet-cell full tone-teal">
        <div class="section-label"><span class="tone-lbl-teal">${icon('functionSquare', 13)} Relations &amp; Conditions de validité</span></div>
        <div class="formula-grid">
          ${(dossier.relations_fondamentales || []).map(r => `
            <div class="formula-item">
              <div style="font-weight:600; margin-bottom:4px;">${formatRichSheetText(r.formule, cleanText)}</div>
              <div style="font-size:12px; color:var(--text-muted);">${formatRichSheetText(r.condition_validite, cleanText)}</div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderPersonalNotesEditor(box, d, ctx) {
  const { state, api, cleanText, escapeHtml, showToast, renderMathInElementSafe } = ctx;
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
            <span>Contenu structuré (supporte les formules $...$ et $$...$$)</span>
            <textarea id="note-body-inp" rows="9" class="exam-answer-pad" style="min-height:180px;" placeholder="Écris tes repères personnels sur ce chapitre…" required>${escapeHtml(editing?.contenu || '')}</textarea>
          </label>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="submit" class="btn-primary btn-sm">${icon('checkCircle', 13)} ${editing ? 'Mettre à jour la note' : 'Enregistrer la note'}</button>
            <button type="button" class="btn-outline btn-sm" id="btn-deepen-note-ia">${icon('sparkles', 13)} Approfondir &amp; Structurer (IA)</button>
          </div>
        </form>
      </section>

      <section class="card" id="personal-notes-saved-list">
        <div class="section-label"><span>${icon('layers', 13)} Notes sauvegardées sur ce cours (${notes.length})</span></div>
        ${notes.length === 0
          ? `<div style="color:var(--text-muted); font-size:13px;">Aucune note personnelle sur ce document. Surligne un passage dans Étude PDF, rédige un brouillon puis clique sur « Approfondir &amp; Structurer (IA) ».</div>`
          : notes.map(n => `
              <div class="list-row" style="align-items:flex-start;">
                <div style="flex:1; min-width:0; cursor:pointer;" data-edit-note="${n.id}">
                  <div style="display:flex; justify-content:space-between; gap:8px; align-items:center;">
                    <span style="font-weight:600; font-size:13px;">${cleanText(n.titre)}</span>
                    <span class="subtle-badge">${String(n.contenu || '').length} car.</span>
                  </div>
                  <div style="font-size:12.5px; color:var(--text-muted); white-space:pre-wrap; margin-top:4px; line-height:1.55;">${formatRichSheetText(String(n.contenu || '').slice(0, 420), cleanText)}${String(n.contenu || '').length > 420 ? '…' : ''}</div>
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

  renderMathInElementSafe(box.querySelector('#personal-notes-saved-list'));

  box.querySelector('#note-new-btn')?.addEventListener('click', () => {
    state.editingNoteId = null;
    renderPersonalNotesEditor(box, d, ctx);
  });

  box.querySelector('#btn-deepen-note-ia')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const titleInp = box.querySelector('#note-title-inp');
    const bodyInp = box.querySelector('#note-body-inp');
    const draftTitle = (titleInp?.value || activeNotion?.titre || d.cours.titre || '').trim();
    const draftBody = (bodyInp?.value || '').trim();
    const startP = activeNotion?.page_debut || 1;
    const endP = Math.min(d.cours.nb_pages || startP + 6, activeNotion?.page_fin || startP + 6);
    const sourceSlice = (d.cours.pages || [])
      .filter(p => p.page >= startP && p.page <= endP)
      .map(p => `[Page ${p.page}]\n${String(p.text || '').split('\n').filter(l => !isTocLineClean(l)).join('\n')}`)
      .join('\n\n')
      .slice(0, 7000);

    btn.disabled = true;
    const origLabel = btn.innerHTML;
    btn.textContent = 'Approfondissement en cours…';

    try {
      let deepened = '';
      const llmFn = ctx.callGeminiFromBrowser || callGeminiFromBrowser;
      try {
        const aiRes = await llmFn({
          fonction: 'approfondissement_notes',
          systemInstruction:
            "Tu es un professeur agrégé et chercheur en pédagogie cognitive. Transforme des notes brutes ou un thème de cours en notes d'étude extrêmement approfondies, rigoureuses et directement exploitables en examen (zéro phrase creuse, zéro résumé de surface). Utilise Markdown structuré + formules LaTeX propres ($...$ et $$...$$). Inclus systématiquement : (1) Mécanismes profonds & logique causale (pourquoi et comment), (2) Définitions formelles + domaine de validité, (3) Formules & relations clés avec unités SI, (4) Un exemple concret ou numérique résolu étape par étape sans saut, (5) Pièges d'examen & nuances critiques.",
          userPrompt:
            `Cours : ${d.cours.titre}\nChapitre : ${activeNotion?.titre || 'Général'} (pages ${startP}–${endP})\nTitre de note : ${draftTitle}\n` +
            (draftBody ? `\nBrouillon / notes actuelles à enrichir :\n${draftBody}\n` : '\nAucun brouillon : produis une note maîtresse complète sur ce chapitre.\n') +
            `\nExtrait fidèle du document PDF :\n${sourceSlice || activeNotion?.resume || ''}`,
          temperature: 0.35
        });
        deepened = String(aiRes?.rawText || (typeof aiRes?.data === 'string' ? aiRes.data : '') || '').trim();
      } catch {
        // Bascule fiable sur le moteur structuré backend si le relais direct n'est pas configuré
      }

      if (deepened.length < 120) {
        const res = await api('/api/fiches-studio/generer-fiche', {
          method: 'POST',
          body: JSON.stringify({
            cours_id: d.cours.id,
            notion_id: activeNotion?.id || null,
            mode: 'resume_cours',
            longueur: 'detaille',
            tier: state.calibration.currentTier,
            langue: state.lang
          })
        });
        const fromFiche = formatStudySynthesisToMarkdown(res.fiche);
        deepened = draftBody ? `${draftBody}\n\n---\n\n${fromFiche}` : fromFiche;
      }

      if (bodyInp && deepened) {
        bodyInp.value = deepened.slice(0, 8000);
        bodyInp.focus();
        if (ctx.sensory) ctx.sensory.playEarcon('success');
        showToast('Note approfondie et structurée — pense à cliquer sur Enregistrer.');
      } else {
        showToast('Impossible d’approfondir cette note pour le moment.');
      }
    } catch (err) {
      showToast(err.message || 'Erreur lors de l’approfondissement de la note.');
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = origLabel;
      }
    }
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
      if (ctx.sensory) ctx.sensory.playEarcon('success');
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
  if (!state.fsrsSessionStats) {
    state.fsrsSessionStats = { reviewed: 0, correct: 0, illusions: 0 };
  }
  const shouldLoadDeck = state.fcCourseId !== d.cours.id;
  if (shouldLoadDeck) {
    try {
      const res = await api(`/api/cours/${d.cours.id}/cartes`);
      state.flashcards = res.cartes_seance || [];
      state.fcCourseId = d.cours.id;
      state.fcIndex = 0;
      state.fcFlipped = false;
      state.fcConfidence = null;
      if (typeof res.total_cartes === 'number') d.cartes_count = res.total_cartes;
    } catch (err) {
      state.flashcards = [];
      showToast(err.message || 'Impossible de charger les cartes FSRS.');
    }
  }
  const card = state.flashcards[state.fcIndex];
  const fsrs = card ? computeFsrsMetrics(card) : null;
  const st = state.fsrsSessionStats;
  const recallPct = st.reviewed > 0 ? Math.round((st.correct / st.reviewed) * 100) : 100;

  box.innerHTML = `
    <div style="max-width:640px; margin:0 auto;">
      <div class="fsrs-session-telemetry">
        <span class="fsrs-stat-pill">Révisées : <strong>${st.reviewed}</strong></span>
        <span class="fsrs-stat-pill">Taux rappel réel : <strong>${st.reviewed ? `${recallPct}%` : '—'}</strong></span>
        <span class="fsrs-stat-pill ${st.illusions > 0 ? 'warn' : ''}">Illusions détectées : <strong>${st.illusions}</strong></span>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <span style="font-weight:600; font-size:13px;">Carte ${state.flashcards.length ? state.fcIndex + 1 : 0} / ${state.flashcards.length}</span>
          ${fsrs ? `<span class="subtle-badge">FSRS-6 • D:${fsrs.difficulty} • Stabilité : ${fsrs.stability}j • Rappel : ${fsrs.retrievability}%</span>` : ''}
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn-outline btn-sm" id="fc-reload-deck">${icon('refreshCw', 13)} Recharger</button>
          <button type="button" class="btn-outline btn-sm" id="fc-gen-ai">${icon('plus', 13)} Générer 10 cartes IA</button>
        </div>
      </div>
      ${!card
        ? `
          <div class="card" style="text-align:center; padding:26px 20px;">
            <div style="font-weight:600; font-size:15px; margin-bottom:6px;">${st.reviewed > 0 ? 'Séance FSRS terminée !' : 'Aucune carte en attente sur ce cours'}</div>
            <div style="color:var(--text-muted); font-size:13px; margin-bottom:14px;">
              ${st.reviewed > 0
                ? `Tu as complété cette série (${st.correct}/${st.reviewed} rappels réussis). Génère de nouvelles cartes ciblées sur le chapitre actif ou recharge ton paquet.`
                : 'Génère 10 cartes mémoire FSRS-6 ancrées dans ce chapitre pour démarrer le rappel actif.'}
            </div>
            <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
              <button type="button" class="btn-primary btn-sm" id="fc-gen-empty-ai">${icon('sparkles', 13)} Générer 10 cartes ciblées (IA)</button>
              <button type="button" class="btn-outline btn-sm" id="fc-reload-empty">${icon('refreshCw', 13)} Recharger le paquet</button>
            </div>
          </div>
        `
        : `
          <button type="button" class="flashcard-box" id="fc-card-click" aria-pressed="${state.fcFlipped}">
            <span class="subtle-badge blue" style="margin-bottom:12px;">${state.fcFlipped ? 'Réponse &amp; Explication' : 'Rappel actif'} • Page ${card.page_source || 1}</span>
            <div style="font-size:16px; font-weight:${state.fcFlipped ? '400' : '600'}; line-height:1.62;">
              ${formatRichSheetText(state.fcFlipped ? card.verso : card.recto, cleanText)}
            </div>
          </button>
          ${state.fcFlipped
            ? `
              ${state.fcConfidence ? `<div style="text-align:center; margin-top:8px; font-size:12px; color:var(--text-muted);">Confiance déclarée avant réponse : <strong>${cleanText(state.fcConfidence)}</strong></div>` : ''}
              <div class="rating-grid">
                <button type="button" class="btn-danger" data-rate="a_revoir">Oublié (10m)</button>
                <button type="button" class="btn-outline" data-rate="difficile">Difficile (1j)</button>
                <button type="button" class="btn-outline" data-rate="bien">Consolidé (3j+)</button>
                <button type="button" class="btn-primary" data-rate="facile">Stable (7j+)</button>
              </div>
            `
            : `
              <div style="text-align:center; margin-top:12px;">
                <div style="font-size:12px; color:var(--text-muted); margin-bottom:7px;">Évalue ta certitude avant de retourner la carte :</div>
                <div class="confidence-row">
                  <button type="button" class="btn-outline btn-sm" data-fc-conf="Je ne sais pas">Je ne sais pas</button>
                  <button type="button" class="btn-outline btn-sm" data-fc-conf="Je crois savoir">Je crois savoir</button>
                  <button type="button" class="btn-primary btn-sm" data-fc-conf="Je sais">Je sais</button>
                </div>
              </div>
            `
          }
        `
      }
    </div>
  `;

  box.querySelector('#fc-card-click')?.addEventListener('click', () => {
    state.fcFlipped = !state.fcFlipped;
    renderFlashcardsCenterModule(box, d, ctx);
  });
  box.querySelectorAll('[data-fc-conf]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.fcConfidence = btn.dataset.fcConf;
      state.fcFlipped = true;
      renderFlashcardsCenterModule(box, d, ctx);
    });
  });

  renderMathInElementSafe(box);

  const reloadDeck = async btn => {
    const orig = btn.innerHTML;
    btn.disabled = true;
    try {
      const res = await api(`/api/cours/${d.cours.id}/cartes`);
      state.flashcards = res.cartes_seance || [];
      state.fcCourseId = d.cours.id;
      state.fcIndex = 0;
      state.fcFlipped = false;
      state.fcConfidence = null;
      if (typeof res.total_cartes === 'number') d.cartes_count = res.total_cartes;
      await renderFlashcardsCenterModule(box, d, ctx);
      showToast(`${state.flashcards.length} carte(s) chargée(s).`);
    } catch (err) {
      showToast(err.message || 'Erreur lors du rechargement des cartes.');
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = orig;
      }
    }
  };
  box.querySelector('#fc-reload-deck')?.addEventListener('click', e => reloadDeck(e.currentTarget));
  box.querySelector('#fc-reload-empty')?.addEventListener('click', e => reloadDeck(e.currentTarget));

  const generateCards = async btn => {
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Création FSRS…';
    try {
      const postRes = await api(`/api/cours/${d.cours.id}/cartes`, {
        method: 'POST',
        body: JSON.stringify({ notion_id: state.activeNotionId, langue: state.lang })
      });
      const res = await api(`/api/cours/${d.cours.id}/cartes`);
      state.flashcards = res.cartes_seance || [];
      state.fcCourseId = d.cours.id;
      state.fcIndex = 0;
      state.fcFlipped = false;
      state.fcConfidence = null;
      if (typeof postRes.total === 'number') d.cartes_count = postRes.total;
      await renderFlashcardsCenterModule(box, d, ctx);
      const addedCount = Array.isArray(postRes.nouvelles_cartes) ? postRes.nouvelles_cartes.length : 0;
      showToast(addedCount > 0 ? `${addedCount} nouvelle(s) carte(s) FSRS créée(s).` : 'Paquet FSRS synchronisé et prêt.');
      refreshCoreData().catch(() => {});
    } catch (err) {
      showToast(err.message || 'Impossible de générer les cartes FSRS.');
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = orig;
      }
    }
  };
  box.querySelector('#fc-gen-ai')?.addEventListener('click', e => generateCards(e.currentTarget));
  box.querySelector('#fc-gen-empty-ai')?.addEventListener('click', e => generateCards(e.currentTarget));

  box.querySelectorAll('[data-rate]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const rate = btn.dataset.rate;
      const hadIllusion = (state.fcConfidence === 'Je sais' || state.fcConfidence === 'Je crois savoir') && rate === 'a_revoir';
      box.querySelectorAll('[data-rate]').forEach(b => { b.disabled = true; });
      try {
        await api('/api/cartes/revision', { method: 'POST', body: JSON.stringify({ carte_id: card.id, choix: rate, duree_minutes: 1 }) });
        state.fsrsSessionStats.reviewed += 1;
        if (rate !== 'a_revoir') state.fsrsSessionStats.correct += 1;
        if (hadIllusion) state.fsrsSessionStats.illusions += 1;
        state.flashcards.splice(state.fcIndex, 1);
        if (rate === 'a_revoir') state.flashcards.push(card);
        state.fcIndex = state.flashcards.length ? state.fcIndex % state.flashcards.length : 0;
        state.fcFlipped = false;
        state.fcConfidence = null;
        if (ctx.sensory) ctx.sensory.playEarcon('success');
        if (rate === 'a_revoir') {
          triggerWiseReaction({
            type: 'hint',
            title: hadIllusion ? 'Illusion repérée !' : 'On la revoit bientôt',
            subtitle: 'Carte replacée en fin de file.',
            anchorEl: box
          });
        } else {
          const curStreak = state.fsrsSessionStats.correct;
          triggerWiseReaction({
            type: curStreak >= 3 && curStreak % 3 === 0 ? 'milestone' : 'success',
            title: rate === 'facile' ? 'Maîtrise solide !' : 'Bien retenu !',
            subtitle: `Session FSRS : ${curStreak}/${state.fsrsSessionStats.reviewed}`,
            streak: curStreak
          });
        }
        if (hadIllusion) showToast('Illusion de maîtrise détectée : carte reprogrammée pour aujourd’hui.');
        refreshCoreData().catch(() => {});
        await renderFlashcardsCenterModule(box, d, ctx);
      } catch (err) {
        box.querySelectorAll('[data-rate]').forEach(b => { b.disabled = false; });
        showToast(err.message || 'Erreur lors de la mise à jour FSRS.');
      }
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
