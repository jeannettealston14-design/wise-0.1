// Studio Modulaire Exercices Progressifs (1->5), Évaluations Multi-Formats (QCM vs QRC vs Texte à trous) & Carnet d'Erreurs
import { callGeminiFromBrowser } from './gemini-client.js';
import { buildLanguageDirective } from './i18n.js';
import { sensory } from './voice-engine.js';
import { icon } from './icons.js';
import { sanitizeLatexText } from './diagram-engine.js';
import { buildProgressiveExerciseLadder, saveLearnerCalibration } from './cognitive-engine.js';
import { setWiseMascotState } from './wise-mascot.js';
import { triggerWiseReaction } from './ui-polish.js';

const MATH_SYMBOLS_BAR = ['×10^', '²', '√', 'Δ', 'π', '°', '→', 'm/s', 'm/s²', 'Ω'];

function renderMathToolbarHtml(targetKey) {
  return `
    <div class="math-symbol-bar" role="group" aria-label="Symboles scientifiques rapides">
      ${MATH_SYMBOLS_BAR.map(sym => `<button type="button" class="math-sym-btn" data-insert-sym="${sym}" data-sym-target="${targetKey}">${sym}</button>`).join('')}
    </div>
  `;
}

function bindMathSymbolButtons(container, onModified) {
  container.querySelectorAll('[data-insert-sym]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetKey = btn.dataset.symTarget;
      const input = container.querySelector(`[data-exo-key="${targetKey}"], [data-qtext="${targetKey}"]`);
      if (!input) return;
      const sym = btn.dataset.insertSym || '';
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.value = input.value.slice(0, start) + sym + input.value.slice(end);
      const nextPos = start + sym.length;
      input.focus();
      try { input.setSelectionRange(nextPos, nextPos); } catch {}
      onModified?.(targetKey, input.value);
    });
  });
}

export async function renderExercisesAndQuizHubModule(root, ctx) {
  const { state, cleanText, openUploadModal } = ctx;
  const d = await ctx.ensureActiveCourseLoaded();
  if (!d) {
    root.innerHTML = `<div class="page-wrap"><div class="card" style="text-align:center; padding:40px;"><button type="button" class="btn-primary" id="ex-up">${icon('plus', 14)} Importer un PDF</button></div></div>`;
    root.querySelector('#ex-up')?.addEventListener('click', openUploadModal);
    return;
  }
  const allReady = state.bibliotheque.cours.filter(c => c.statut === 'pret');

  root.innerHTML = `
    <div class="page-wrap">
      <div class="card" style="margin-bottom:14px; padding:12px 16px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          ${icon('listChecks', 15)}
          <select id="exo-course-sel" class="course-select-clean">
            ${allReady.map(c => `<option value="${c.id}" ${c.id === d.cours.id ? 'selected' : ''}>${cleanText(c.titre)}</option>`).join('')}
          </select>
          <select id="exo-notion-sel" class="field" style="padding:5px 10px; border-radius:6px; background:var(--bg-muted); border:1px solid var(--border); font-size:12.5px;">
            ${d.notions.map((n, i) => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>Chapitre ${i + 1} — ${cleanText(n.titre)} (p. ${n.page_debut})</option>`).join('')}
          </select>
        </div>

        <div class="toolbar-segments">
          <button type="button" class="seg-item ${state.exoMode === 'progression' ? 'active' : ''}" data-emode="progression">${icon('activity', 13)} Échelons (${state.calibration.currentTier} → ${state.calibration.targetTier})</button>
          <button type="button" class="seg-item ${state.exoMode === 'quiz' ? 'active' : ''}" data-emode="quiz">${icon('checkCircle', 13)} Évaluation QCM / QRC / Trous</button>
          <button type="button" class="seg-item ${state.exoMode === 'erreurs' ? 'active' : ''}" data-emode="erreurs">${icon('alertTriangle', 13)} Carnet d'erreurs</button>
        </div>
      </div>

      <div id="exo-hub-stage"></div>
    </div>
  `;

  root.querySelector('#exo-course-sel')?.addEventListener('change', async e => {
    state.activeCoursId = Number(e.target.value);
    state.activeCoursData = null;
    state.activeNotionId = null;
    await renderExercisesAndQuizHubModule(root, ctx);
  });

  root.querySelector('#exo-notion-sel')?.addEventListener('change', e => {
    state.activeNotionId = Number(e.target.value);
    renderExoStageModule(root.querySelector('#exo-hub-stage'), d, ctx);
  });

  root.querySelectorAll('[data-emode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.exoMode = btn.dataset.emode;
      renderExercisesAndQuizHubModule(root, ctx);
    });
  });

  await renderExoStageModule(root.querySelector('#exo-hub-stage'), d, ctx);
}

async function renderExoStageModule(stageEl, d, ctx) {
  if (!stageEl) return;
  const { state, api, cleanText, escapeHtml, showToast, aller_a, refreshCoreData, syncTopbarCalibrationBadge, buildCognitiveAdaptationDirective } = ctx;

  if (state.exoMode === 'quiz') {
    renderMultiFormatQuizModule(stageEl, d, ctx);
    return;
  }
  if (state.exoMode === 'erreurs') {
    await renderErrorNotebookModule(stageEl, d, ctx);
    return;
  }

  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
  const ladderKey = `${d.cours.id}_${activeNotion?.id || 0}_p${state.calibration.currentTier}`;
  const ladder = state.exerciseLaddersCache[ladderKey] || buildProgressiveExerciseLadder(d, activeNotion, state.calibration);

  stageEl.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
      <div style="font-size:12.5px; color:var(--text-muted);">
        Entraînement progressif par paliers : chaque réponse est vérifiée strictement, archivée en base et ajuste votre maîtrise réelle.
      </div>
      <button type="button" class="btn-outline btn-sm" id="btn-gen-custom-ladder">${icon('sparkles', 13)} Générer 3 échelons via Gemini</button>
    </div>

    <div style="display:flex; flex-direction:column; gap:12px;">
      ${ladder.map(ex => {
        const key = `${ladderKey}_e${ex.echelon}`;
        const fb = state.exoFeedback[key];
        return `
          <section class="card">
            <div class="section-label">
              <span>Échelon ${ex.echelon} / 3 • ${cleanText(ex.type)} (Palier ${ex.palier_cible})</span>
              <button type="button" class="btn-outline btn-xs" data-exo-pdf="${ex.page_source}">${icon('crosshair', 12)} Page ${ex.page_source}</button>
            </div>
            <p style="font-weight:500; font-size:13.5px; margin:0 0 10px;">${cleanText(sanitizeLatexText(ex.enonce))}</p>
            <div style="padding:7px 10px; border-radius:6px; background:var(--bg-muted); font-size:12px; color:var(--text-muted); margin-bottom:10px;">
              <strong>Médiation cognitive :</strong> ${cleanText(sanitizeLatexText(ex.indice_mediation))}
            </div>
            ${renderMathToolbarHtml(key)}
            <textarea class="exo-ans-input exam-answer-pad" style="min-height:92px; margin-bottom:8px;" data-exo-key="${key}" rows="3" placeholder="Rédige ton raisonnement étape par étape…">${escapeHtml(state.exoDrafts[key] || '')}</textarea>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <button type="button" class="btn-primary btn-sm" data-eval-echelon="${ex.echelon}" data-exo-key="${key}">${icon('checkCircle', 13)} Évaluer strictement</button>
              <button type="button" class="btn-outline btn-sm" data-show-sol="${key}">Voir le corrigé structuré</button>
            </div>
            ${fb ? `
              <div style="margin-top:10px; padding:10px 12px; border-radius:6px; background:${fb.ok ? 'var(--green-soft)' : 'var(--amber-soft)'}; border:1px solid var(--border); font-size:12.5px; white-space:pre-wrap;">${cleanText(sanitizeLatexText(fb.text))}</div>
            ` : ''}
          </section>
        `;
      }).join('')}
    </div>
  `;

  stageEl.querySelectorAll('[data-exo-pdf]').forEach(b => {
    b.addEventListener('click', () => aller_a({ page: Number(b.dataset.exoPdf), notionId: activeNotion?.id, force: true }));
  });

  stageEl.querySelectorAll('.exo-ans-input').forEach(ta => {
    ta.addEventListener('input', () => { state.exoDrafts[ta.dataset.exoKey] = ta.value; });
  });
  bindMathSymbolButtons(stageEl, (k, val) => { state.exoDrafts[k] = val; });

  stageEl.querySelectorAll('[data-show-sol]').forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.showSol;
      const ex = ladder[idx];
      state.exoFeedback[k] = { ok: false, text: `Corrigé méthodique :\n${ex.solution_detaillee}` };
      renderExoStageModule(stageEl, d, ctx);
    });
  });

  stageEl.querySelectorAll('[data-eval-echelon]').forEach((btn, idx) => {
    btn.addEventListener('click', async () => {
      const k = btn.dataset.exoKey;
      const ex = ladder[idx];
      const draft = (state.exoDrafts[k] || '').trim();
      if (draft.length < 6) {
        showToast('Écris au moins quelques mots de raisonnement avant de valider.');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Évaluation stricte…';
      try {
        const evRes = await api('/api/exercices/evaluer', {
          method: 'POST',
          body: JSON.stringify({
            cours_id: d.cours.id,
            notion_id: activeNotion?.id || null,
            echelon: ex.echelon,
            enonce: ex.enonce,
            critere_reussite: ex.critere_reussite,
            solution_detaillee: ex.solution_detaillee,
            reponse_eleve: draft,
            langue: state.lang
          })
        });
        const r = evRes.result;
        state.exoFeedback[k] = {
          ok: Boolean(r.valide),
          text: `${r.valide ? 'Validé' : 'À reprendre'} (${Math.round((r.score_01 || 0) * 10)}/10)\n${r.diagnostic}\nConseil : ${r.prochaine_etape}`
        };

        if (r.valide && ex.echelon === 3 && state.calibration.currentTier < state.calibration.targetTier) {
          state.calibration.currentTier = Math.min(5, state.calibration.currentTier + 1);
          state.calibration.completedSteps += 1;
          saveLearnerCalibration(state.calibration);
          syncTopbarCalibrationBadge();
          showToast(`Progression cognitive : Palier ${state.calibration.currentTier} débloqué.`);
        }
        sensory.playEarcon(r.valide ? 'success' : 'tap');
        if (r.valide) {
          setWiseMascotState('bravo', 'Bravo', 3500);
          triggerWiseReaction({
            type: ex.echelon === 3 ? 'milestone' : 'success',
            title: ex.echelon === 3 ? 'Palier franchi !' : 'Bien joué !',
            subtitle: r.diagnostic || 'Raisonnement validé.',
            anchorEl: stageEl
          });
        } else {
          setWiseMascotState('hint', 'Indice', 2800);
          triggerWiseReaction({
            type: 'hint',
            title: 'On corrige ensemble',
            subtitle: r.prochaine_etape || 'Vérifie la piste ou le signe.',
            anchorEl: stageEl
          });
        }
        refreshCoreData().catch(() => {});
      } catch (err) {
        state.exoFeedback[k] = { ok: false, text: err.message };
      }
      renderExoStageModule(stageEl, d, ctx);
    });
  });

  stageEl.querySelector('#btn-gen-custom-ladder')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Création…';
    try {
      const startP = activeNotion?.page_debut || 1;
      const slice = d.cours.pages.filter(p => p.page >= startP && p.page <= startP + 3).map(p => p.text).join('\n').slice(0, 14000);
      const gem = await callGeminiFromBrowser({
        systemInstruction: `Crée exactement 3 exercices progressifs (Échelon 1 guidé, Échelon 2 semi-guidé, Échelon 3 transfert) ancrés sur cet extrait, sans emoji.\n${buildCognitiveAdaptationDirective(state.calibration)}\n${buildLanguageDirective(state.lang)}`,
        userPrompt: `Chapitre : ${activeNotion?.titre || d.cours.titre} (Page ${startP})\nContenu :\n${slice}`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            exercices: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  echelon: { type: 'INTEGER' },
                  palier_cible: { type: 'INTEGER' },
                  type: { type: 'STRING' },
                  enonce: { type: 'STRING' },
                  indice_mediation: { type: 'STRING' },
                  critere_reussite: { type: 'STRING' },
                  solution_detaillee: { type: 'STRING' }
                },
                required: ['echelon', 'palier_cible', 'type', 'enonce', 'indice_mediation', 'critere_reussite', 'solution_detaillee']
              }
            }
          },
          required: ['exercices']
        }
      });
      if (gem.data.exercices?.length) {
        state.exerciseLaddersCache[ladderKey] = gem.data.exercices.map(x => ({ ...x, page_source: startP }));
        renderExoStageModule(stageEl, d, ctx);
        showToast('Nouvelle échelle progressive générée.');
      }
    } catch {
      showToast('Échelle calibrée sur le chapitre actif.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkles', 13)} Générer 3 échelons via Gemini`;
    }
  });

  ctx.renderMathInElementSafe?.(stageEl);
}

function renderMultiFormatQuizModule(box, d, ctx) {
  const { state, api, cleanText, escapeHtml, renderMathInElementSafe, refreshCoreData, aller_a } = ctx;
  const qz = state.currentQuiz;
  const sub = state.quizSubmitted;
  const fmt = state.quizFormat || 'mixte';
  const formatDescriptions = {
    mixte: 'Alterne QCM (reconnaître), QRC rédigée (justifier) et Texte à trous (mémorisation exacte).',
    qcm: 'QCM Diagnostique : 4 propositions avec pièges réalistes pour tester la précision conceptuelle.',
    qrc: 'QRC (Réponse Courte Rédigée) : aucun choix proposé, tu formules la loi ou le calcul avec ses unités.',
    cloze: 'Texte à trous actif : complète le mot ou la relation exacte manquante issue de la leçon.'
  };

  box.innerHTML = `
    <div class="card" style="margin-bottom:14px;">
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">
        <select id="qz-scope" class="field" style="padding:6px 10px; border-radius:6px; background:var(--bg-input); border:1px solid var(--border-strong);">
          <option value="">Document entier</option>
          ${d.notions.map(n => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>${cleanText(n.titre)}</option>`).join('')}
        </select>
        <select id="qz-format" class="field" style="padding:6px 10px; border-radius:6px; background:var(--bg-input); border:1px solid var(--border-strong);">
          <option value="mixte" ${fmt === 'mixte' ? 'selected' : ''}>Mixte (QCM + QRC + Trous)</option>
          <option value="qcm" ${fmt === 'qcm' ? 'selected' : ''}>QCM uniquement (Choix multiples)</option>
          <option value="qrc" ${fmt === 'qrc' ? 'selected' : ''}>QRC uniquement (Réponse courte rédigée)</option>
          <option value="cloze" ${fmt === 'cloze' ? 'selected' : ''}>Texte à trous (Rappel formule/mot clé)</option>
        </select>
        <select id="qz-nb" class="field" style="padding:6px 10px; border-radius:6px; background:var(--bg-input); border:1px solid var(--border-strong);">
          <option value="6">6 questions</option>
          <option value="9">9 questions</option>
          <option value="12">12 questions</option>
        </select>
        <button type="button" class="btn-primary btn-sm" id="qz-start-btn">${icon('play', 13)} Générer & Démarrer</button>
      </div>
      <div id="qz-format-desc" style="font-size:12px; color:var(--text-muted);">${cleanText(formatDescriptions[fmt] || formatDescriptions.mixte)}</div>
    </div>

    ${!qz
      ? `<div class="card"><div style="color:var(--text-muted); font-size:13px;">Choisis le format ci-dessus pour distinguer l'entraînement par choix (QCM), par rédaction courte (QRC) ou par complétion exacte (Texte à trous).</div></div>`
      : `
        ${sub ? `
          <div class="card tone-blue" style="margin-bottom:12px;">
            <div style="font-weight:600; font-size:15px;">Score : ${sub.tentative.score_sur_20} / 20 (${sub.tentative.bonnes}/${sub.tentative.total} validées)</div>
            <div style="color:var(--text-muted); font-size:12.5px; margin-top:4px;">${cleanText(sub.recommandations.join(' • ') || 'Maîtrise et FSRS mis à jour.')}</div>
          </div>
        ` : ''}
        ${qz.questions.map((q, i) => {
          const chosen = state.quizAnswers[q.id] || '';
          const detailRow = sub?.details?.find(dRow => dRow.id === q.id);
          const qType = q.type || 'qcm';
          const hintLevel = Number(state.quizHints?.[q.id] || 0);
          const qBadge = qType === 'qrc' ? 'amber' : qType === 'cloze' ? 'green' : 'blue';

          return `
            <div class="card" style="margin-bottom:10px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:8px; flex-wrap:wrap;">
                <div style="display:flex; gap:6px; align-items:center;">
                  <span class="subtle-badge ${qBadge}">${cleanText(q.format_label || qType.toUpperCase())}</span>
                  <span class="subtle-badge">Question ${i + 1} • Page ${q.page_source}</span>
                </div>
                <div style="display:flex; gap:6px; align-items:center;">
                  ${!sub && (q.indice_1 || q.indice_2) ? `<button type="button" class="btn-outline btn-xs" data-qz-hint="${q.id}">${icon('lightbulb', 12)} Indice (${Math.min(2, hintLevel + 1)}/2)</button>` : ''}
                  <button type="button" class="btn-outline btn-xs" data-qz-jump="${q.page_source}">${icon('crosshair', 12)} Page ${q.page_source}</button>
                </div>
              </div>
              <p style="font-weight:500; margin:0 0 10px; white-space:pre-wrap;">${cleanText(sanitizeLatexText(q.enonce))}</p>

              ${hintLevel >= 1 && q.indice_1 ? `<div style="font-size:12px; padding:6px 10px; border-radius:6px; background:var(--bg-muted); margin-bottom:6px;"><strong>Indice 1 :</strong> ${cleanText(sanitizeLatexText(q.indice_1))}</div>` : ''}
              ${hintLevel >= 2 && q.indice_2 ? `<div style="font-size:12px; padding:6px 10px; border-radius:6px; background:var(--bg-muted); margin-bottom:8px;"><strong>Indice 2 :</strong> ${cleanText(sanitizeLatexText(q.indice_2))}</div>` : ''}

              ${qType === 'qcm' ? `
                ${(q.choix || []).map(ch => {
                  let cls = chosen === ch ? 'selected' : '';
                  if (sub) {
                    if (ch === q.bonne_reponse) cls = 'correct';
                    else if (chosen === ch) cls = 'wrong';
                  }
                  return `<button type="button" class="quiz-choice ${cls}" data-qid="${q.id}" data-ch="${escapeHtml(ch)}" ${sub ? 'disabled' : ''}>${cleanText(sanitizeLatexText(ch))}</button>`;
                }).join('')}
              ` : qType === 'cloze' ? `
                ${!sub ? renderMathToolbarHtml(String(q.id)) : ''}
                <input type="text" class="qz-text-input" data-qtext="${q.id}" value="${escapeHtml(chosen)}" placeholder="Saisis le mot ou terme exact manquant…" ${sub ? 'disabled' : ''} style="width:100%; padding:9px 12px; border-radius:8px; background:var(--bg-input); border:1px solid var(--border-strong);" />
              ` : `
                ${!sub ? renderMathToolbarHtml(String(q.id)) : ''}
                <textarea class="qz-text-input exam-answer-pad" style="min-height:86px;" data-qtext="${q.id}" rows="3" placeholder="Rédige ta réponse courte en précisant la loi, les grandeurs et l'unité attendue…" ${sub ? 'disabled' : ''}>${escapeHtml(chosen)}</textarea>
              `}

              ${sub && detailRow ? `
                <div style="margin-top:8px; padding:8px 10px; border-radius:8px; background:${detailRow.correct ? 'var(--green-soft)' : 'var(--amber-soft)'}; font-size:12px;">
                  <strong>${detailRow.correct ? 'Validé' : 'À consolider'} :</strong> ${cleanText(sanitizeLatexText(detailRow.feedback))}<br/>
                  <span style="color:var(--text-muted);">${cleanText(sanitizeLatexText(q.explication))}</span>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
        ${!sub ? `<button type="button" class="btn-primary" id="qz-finish-btn">${icon('checkCircle', 14)} Corriger & Enregistrer dans le Cerveau</button>` : ''}
      `
    }
  `;

  box.querySelector('#qz-format')?.addEventListener('change', e => {
    state.quizFormat = e.target.value;
    const desc = box.querySelector('#qz-format-desc');
    if (desc) desc.textContent = formatDescriptions[state.quizFormat] || '';
  });

  box.querySelector('#qz-start-btn')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    const notion_id = box.querySelector('#qz-scope').value || null;
    const nb_questions = Number(box.querySelector('#qz-nb').value);
    const format = box.querySelector('#qz-format').value || 'mixte';
    state.quizFormat = format;
    const res = await api('/api/quiz/generer', {
      method: 'POST',
      body: JSON.stringify({ cours_id: d.cours.id, notion_id, nb_questions, format, mode: 'entrainement', langue: state.lang })
    });
    state.currentQuiz = res.quiz;
    state.quizAnswers = {};
    state.quizHints = {};
    state.quizSubmitted = null;
    state.quizStartMs = Date.now();
    renderMultiFormatQuizModule(box, d, ctx);
  });

  box.querySelectorAll('.quiz-choice').forEach(b => b.addEventListener('click', () => {
    if (sub) return;
    state.quizAnswers[b.dataset.qid] = b.dataset.ch;
    renderMultiFormatQuizModule(box, d, ctx);
  }));

  box.querySelectorAll('.qz-text-input').forEach(inp => {
    inp.addEventListener('input', () => {
      state.quizAnswers[inp.dataset.qtext] = inp.value;
    });
  });
  bindMathSymbolButtons(box, (qid, val) => { state.quizAnswers[qid] = val; });

  box.querySelectorAll('[data-qz-hint]').forEach(b => {
    b.addEventListener('click', () => {
      if (!state.quizHints) state.quizHints = {};
      state.quizHints[b.dataset.qzHint] = Math.min(2, (state.quizHints[b.dataset.qzHint] || 0) + 1);
      setWiseMascotState('hint', 'Indice', 3200);
      renderMultiFormatQuizModule(box, d, ctx);
    });
  });

  box.querySelectorAll('[data-qz-jump]').forEach(b => b.addEventListener('click', () => aller_a({ page: Number(b.dataset.qzJump), force: true })));

  box.querySelector('#qz-finish-btn')?.addEventListener('click', async () => {
    const duree_s = Math.round((Date.now() - state.quizStartMs) / 1000);
    state.quizSubmitted = await api('/api/quiz/soumettre', {
      method: 'POST',
      body: JSON.stringify({ quiz_id: state.currentQuiz.id, reponses: state.quizAnswers, duree_s })
    });
    sensory.playEarcon('success');
    const scorePct = Number(state.quizSubmitted?.score_pct || 0);
    if (scorePct >= 60) {
      setWiseMascotState('bravo', 'Bravo', 3500);
      triggerWiseReaction({
        type: scorePct >= 85 ? 'milestone' : 'success',
        title: `Quiz validé — ${scorePct} %`,
        subtitle: 'Progression synchronisée dans FSRS-6.'
      });
    } else {
      setWiseMascotState('hint', 'Indice', 3200);
      triggerWiseReaction({
        type: 'hint',
        title: `Score ${scorePct} % — On consolide`,
        subtitle: 'Erreurs enregistrées dans le carnet ciblé.',
        anchorEl: box
      });
    }
    await refreshCoreData();
    renderMultiFormatQuizModule(box, d, ctx);
  });
  renderMathInElementSafe(box);
}

async function renderErrorNotebookModule(box, _d, ctx) {
  const { api, cleanText, showToast, aller_a, refreshCoreData } = ctx;
  const data = await api('/api/erreurs');
  const openList = data.erreurs || [];
  const fixedList = data.resolues || [];

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
      <div style="font-size:13px; color:var(--text-muted);">
        Chaque difficulté détectée dans vos quiz, exercices et compositions s'ajoute ici et crée une révision ciblée.
      </div>
      <span class="subtle-badge ${openList.length ? 'amber' : 'green'}">${openList.length} erreur(s) active(s) • ${fixedList.length} résolue(s)</span>
    </div>

    ${openList.length === 0
      ? `<div class="card"><div style="color:var(--green); font-weight:500;">Aucune erreur active en attente — toutes vos notions évaluées sont consolidées.</div></div>`
      : openList.map(err => `
          <section class="card" style="margin-bottom:10px;">
            <div class="section-label">
              <span class="tone-lbl-amber">${icon('alertTriangle', 13)} ${cleanText(err.notion_titre || 'Notion à revoir')}</span>
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn-outline btn-xs" data-err-pdf="${err.page_source || 1}" data-err-notion="${err.notion_id || ''}">${icon('crosshair', 12)} Page ${err.page_source || 1}</button>
                <button type="button" class="btn-primary btn-xs" data-err-resolve="${err.id}">${icon('checkCircle', 12)} J'ai compris</button>
              </div>
            </div>
            <div style="font-weight:500; font-size:13px; margin-bottom:6px;">${cleanText(err.enonce)}</div>
            <div style="font-size:12px; color:var(--amber); margin-bottom:4px;"><strong>Votre réponse :</strong> ${cleanText(err.votre_reponse)}</div>
            <div style="font-size:12px; color:var(--green); margin-bottom:4px;"><strong>Référence attendue :</strong> ${cleanText(err.bonne_reponse)}</div>
            ${err.explication ? `<div style="font-size:12px; color:var(--text-muted);">${cleanText(err.explication)}</div>` : ''}
          </section>
        `).join('')
    }
  `;

  box.querySelectorAll('[data-err-pdf]').forEach(btn => {
    btn.addEventListener('click', () => {
      aller_a({
        page: Number(btn.dataset.errPdf) || 1,
        notionId: btn.dataset.errNotion ? Number(btn.dataset.errNotion) : null,
        force: true
      });
    });
  });

  box.querySelectorAll('[data-err-resolve]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await api(`/api/erreurs/${encodeURIComponent(btn.dataset.errResolve)}/resoudre`, { method: 'POST' });
      sensory.playEarcon('success');
      showToast('Erreur marquée comme comprise — maîtrise mise à jour.');
      await refreshCoreData();
      await renderErrorNotebookModule(box, _d, ctx);
    });
  });
  ctx.renderMathInElementSafe?.(box);
}
