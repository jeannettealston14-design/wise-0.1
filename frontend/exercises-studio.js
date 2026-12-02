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

function formatChapterOptionLabel(title, index) {
  const clean = String(title || '').replace(/\u0304/g, '').trim();
  if (/^(chapitre|module|partie|le[çc]on|unit[ée]|th[eè]me)\b/i.test(clean)) return clean;
  return `Chapitre ${index + 1} — ${clean}`;
}

/** Formate du texte pédagogique/scientifique au niveau de la Causerie (KaTeX + nettoyage PDF + gras). */
function formatPedagogicalMathHtml(rawText, ctx) {
  const cleaned = sanitizeLatexText(
    String(rawText ?? '')
      .replace(/\u0304/g, '')
      .replace(/\u2212/g, '-')
  );

  // Protège les expressions déjà délimitées ($...$ / $$...$$), puis convertit en LaTeX les exposants/indices/unités bruts (ex: 10^-11, m_A, N m^2 kg^-2)
  const stash = [];
  let masked = cleaned.replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, m => {
    const k = `@@MATHSEG_${stash.length}@@`;
    stash.push(m);
    return k;
  });

  masked = masked
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:\*|×|x)?\s*10\^\{?(-?\d+)\}?/gi, (_, a, exp) => `$${a}\\times 10^{${exp}}$`)
    .replace(/\b(10)\^\{?(-?\d+)\}?/g, (_, b, exp) => `$${b}^{${exp}}$`)
    .replace(/\b([a-zA-Z]{1,3})\^\{?(-?\d+)\}?/g, (_, u, exp) => `$${u}^{${exp}}$`)
    .replace(/\b([A-Za-z])_([A-Za-z0-9]{1,3})\b/g, (_, s, sub) => `$${s}_{${sub}}$`)
    .replace(/\b([A-Z])\s*=\s*([A-Za-z0-9_.\s/*^+-]{3,28})(?=[,;.\s)]|$)/g, (full, lhs, rhs) => {
      if (rhs.includes('@@') || !/[/*^_+-]|\s[A-Za-z]\b/.test(rhs)) return full;
      const texRhs = rhs.replace(/\*/g, '\\cdot ');
      return `$${lhs} = ${texRhs}$`;
    });

  stash.forEach((orig, idx) => {
    masked = masked.replace(`@@MATHSEG_${idx}@@`, orig);
  });

  return ctx.cleanText(masked)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="background:var(--bg-muted); padding:1px 5px; border-radius:4px; border:1px solid var(--border);">$1</code>')
    .replace(/\n/g, '<br/>');
}

export async function renderExercisesAndQuizHubModule(root, ctx) {
  const { state, cleanText, escapeHtml, openUploadModal } = ctx;
  const d = await ctx.ensureActiveCourseLoaded();
  if (!d) {
    root.innerHTML = `<div class="page-wrap"><div class="card" style="text-align:center; padding:40px;"><button type="button" class="btn-primary" id="ex-up">${icon('plus', 14)} Importer un PDF</button></div></div>`;
    root.querySelector('#ex-up')?.addEventListener('click', openUploadModal);
    return;
  }
  const allReady = state.bibliotheque.cours.filter(c => c.statut === 'pret');
  const activePays = state.accueil?.utilisateur?.pays || state.sante?.pays || 'Cameroun';
  const typedTopic = state.exoTopicQuery || '';

  root.innerHTML = `
    <div class="page-wrap">
      <div class="studio-header">
        <div>
          <h1 class="studio-title">Exercices &amp; Quiz</h1>
          <p class="studio-subtitle">Exercices d'accompagnement, sujets type Bac / Séquentiels (${cleanText(activePays)}) et quiz par paliers avec équations KaTeX.</p>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <select id="exo-course-sel" class="compact-select" aria-label="Choisir le cours">
            ${allReady.map(c => `<option value="${c.id}" ${c.id === d.cours.id ? 'selected' : ''}>${cleanText(c.titre)}</option>`).join('')}
          </select>
          <select id="exo-notion-sel" class="compact-select" aria-label="Choisir le chapitre">
            ${d.notions.map((n, i) => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>${cleanText(formatChapterOptionLabel(n.titre, i))} (p. ${n.page_debut})</option>`).join('')}
          </select>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:16px;">
        <div class="perplexity-prompt-bar" style="flex:1; min-width:260px;">
          ${icon('search', 15)}
          <input type="text" id="exo-topic-input" list="exo-topic-datalist" value="${escapeHtml(typedTopic)}" placeholder="Tape ta leçon, ton chapitre ou une notion (ex: Force gravitationnelle, Mitose)…" />
          <datalist id="exo-topic-datalist">
            ${d.notions.map(n => `<option value="${escapeHtml(String(n.titre || '').replace(/\u0304/g, ''))}"></option>`).join('')}
          </datalist>
          <button type="button" class="btn-primary btn-sm" id="exo-apply-topic-btn">${icon('sparkles', 13)} Cibler</button>
        </div>

        <div class="toolbar-segments">
          <button type="button" class="seg-item ${state.exoMode === 'progression' ? 'active' : ''}" data-emode="progression">${icon('activity', 13)} 3 Exercices</button>
          <button type="button" class="seg-item ${state.exoMode === 'quiz' ? 'active' : ''}" data-emode="quiz">${icon('checkCircle', 13)} Quiz progressif</button>
          <button type="button" class="seg-item ${state.exoMode === 'erreurs' ? 'active' : ''}" data-emode="erreurs">${icon('alertTriangle', 13)} Erreurs</button>
        </div>
      </div>

      <div id="exo-hub-stage"></div>
    </div>
  `;

  root.querySelector('#exo-course-sel')?.addEventListener('change', async e => {
    state.activeCoursId = Number(e.target.value);
    state.activeCoursData = null;
    state.activeNotionId = null;
    state.exoTopicQuery = '';
    await renderExercisesAndQuizHubModule(root, ctx);
  });

  root.querySelector('#exo-notion-sel')?.addEventListener('change', e => {
    state.activeNotionId = Number(e.target.value);
    renderExoStageModule(root.querySelector('#exo-hub-stage'), d, ctx);
  });

  const topicInput = root.querySelector('#exo-topic-input');
  topicInput?.addEventListener('input', e => {
    state.exoTopicQuery = e.target.value;
    const matched = d.notions.find(n => String(n.titre || '').toLowerCase().includes(String(e.target.value || '').trim().toLowerCase()));
    if (matched && String(e.target.value || '').trim().length >= 3) {
      state.activeNotionId = matched.id;
    }
  });
  topicInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      root.querySelector('#exo-apply-topic-btn')?.click();
    }
  });

  root.querySelector('#exo-apply-topic-btn')?.addEventListener('click', () => {
    state.exoTopicQuery = topicInput?.value?.trim() || '';
    if (state.exoMode === 'quiz') {
      renderMultiFormatQuizModule(root.querySelector('#exo-hub-stage'), d, ctx);
      root.querySelector('#qz-start-btn')?.click();
    } else {
      state.exoMode = 'progression';
      renderExoStageModule(root.querySelector('#exo-hub-stage'), d, ctx);
    }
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
  const typedTopic = String(state.exoTopicQuery || '').trim();
  const safeTopicSlug = typedTopic.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28);
  const activePays = state.accueil?.utilisateur?.pays || state.sante?.pays || 'Cameroun';
  const ladderKey = `${d.cours.id}_${activeNotion?.id || 0}_${safeTopicSlug}_p${state.calibration.currentTier}`;
  const ladder = state.exerciseLaddersCache[ladderKey] || buildProgressiveExerciseLadder(d, activeNotion, state.calibration, { typedTopic, pays: activePays });
  const officialExo = state.officialPickedExo || null;

  stageEl.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
      <div style="font-size:12.5px; color:var(--text-muted);">
        Progression en 3 types (${cleanText(activePays)}) : <strong>1. Compréhension</strong> → <strong>2. Approfondissement &amp; Calculs</strong> → <strong>3. Compétences APC</strong>.
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn-outline btn-sm" id="btn-fetch-official-exo">${icon('compass', 13)} Extraire un exercice officiel (Bac / Séquentiel)</button>
        <button type="button" class="btn-primary btn-sm" id="btn-gen-custom-ladder">${icon('sparkles', 13)} Générer 3 exercices (${cleanText(activePays)})</button>
      </div>
    </div>

    ${officialExo ? `
      <section class="card" style="margin-bottom:14px; border-color:var(--accent-border);">
        <div class="section-label">
          <span>${icon('compass', 13)} Exercice officiel extrait — ${cleanText(officialExo.titre)}</span>
          <div style="display:flex; gap:6px; align-items:center;">
            <span class="subtle-badge blue">${cleanText(officialExo.source_nom)} • ${cleanText(officialExo.annee_session)}</span>
            <button type="button" class="btn-outline btn-xs" id="btn-clear-official-exo">${icon('x', 12)}</button>
          </div>
        </div>
        <div style="font-size:13.5px; line-height:1.68; margin-bottom:10px;">${formatPedagogicalMathHtml(officialExo.enonce_complet, ctx)}</div>
        ${officialExo.lien_source ? `<a href="${escapeHtml(officialExo.lien_source)}" target="_blank" rel="noopener" class="btn-outline btn-xs">Voir source officielle</a>` : ''}
      </section>
    ` : ''}

    <div style="display:flex; flex-direction:column; gap:12px;">
      ${ladder.map(ex => {
        const key = `${ladderKey}_e${ex.echelon}`;
        const fb = state.exoFeedback[key];
        const toneBadge = ex.echelon === 3 ? 'amber' : ex.echelon === 2 ? 'blue' : 'green';
        return `
          <section class="card">
            <div class="section-label">
              <span class="subtle-badge ${toneBadge}">Type ${ex.echelon} / 3 • ${cleanText(ex.type)}</span>
              <button type="button" class="btn-outline btn-xs" data-exo-pdf="${ex.page_source}">${icon('crosshair', 12)} Page ${ex.page_source}</button>
            </div>
            <div style="font-weight:500; font-size:13.5px; line-height:1.65; margin:0 0 10px;">${formatPedagogicalMathHtml(ex.enonce, ctx)}</div>
            <div style="padding:7px 10px; border-radius:6px; background:var(--bg-muted); font-size:12px; line-height:1.55; color:var(--text-muted); margin-bottom:10px;">
              <strong>Médiation pédagogique :</strong> ${formatPedagogicalMathHtml(ex.indice_mediation, ctx)}
            </div>
            ${renderMathToolbarHtml(key)}
            <textarea class="exo-ans-input exam-answer-pad" style="min-height:92px; margin-bottom:8px;" data-exo-key="${key}" rows="3" placeholder="Rédige ton raisonnement étape par étape…">${escapeHtml(state.exoDrafts[key] || '')}</textarea>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <button type="button" class="btn-primary btn-sm" data-eval-echelon="${ex.echelon}" data-exo-key="${key}">${icon('checkCircle', 13)} Évaluer strictement</button>
              <button type="button" class="btn-outline btn-sm" data-show-sol="${key}">Voir le corrigé structuré</button>
            </div>
            ${fb ? `
              <div style="margin-top:10px; padding:10px 12px; border-radius:6px; background:${fb.ok ? 'var(--green-soft)' : 'var(--amber-soft)'}; border:1px solid var(--border); font-size:12.5px; line-height:1.6;">${formatPedagogicalMathHtml(fb.text, ctx)}</div>
            ` : ''}
          </section>
        `;
      }).join('')}
    </div>
  `;

  stageEl.querySelector('#btn-clear-official-exo')?.addEventListener('click', () => {
    state.officialPickedExo = null;
    renderExoStageModule(stageEl, d, ctx);
  });

  stageEl.querySelector('#btn-fetch-official-exo')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Recherche officielle…';
    try {
      const topicFocus = typedTopic || activeNotion?.titre || '';
      const res = await api('/api/epreuves/rechercher-en-ligne', {
        method: 'POST',
        body: JSON.stringify({
          matiere: d.cours.matiere_detectee || 'Physique',
          niveau: state.accueil?.utilisateur?.niveau || state.sante?.niveau || 'Terminale C/D',
          theme: topicFocus,
          pays: activePays,
          langue: state.lang
        })
      });
      const firstHit = (res.epreuves_en_ligne || []).find(x => String(x.enonce_complet || '').trim().length > 60);
      if (firstHit) {
        state.officialPickedExo = firstHit;
        showToast('Exercice officiel Bac / Séquentiel extrait avec succès.');
        renderExoStageModule(stageEl, d, ctx);
      } else {
        showToast('Aucune annale officielle exacte trouvée sur le web pour ce thème : clique sur « Générer 3 exercices ».');
      }
    } catch (err) {
      showToast(err.message || 'Recherche officielle indisponible hors ligne.');
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = `${icon('compass', 13)} Extraire un exercice officiel (Bac / Séquentiel)`;
      }
    }
  });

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
        } else {
          setWiseMascotState('hint', 'Indice', 2800);
        }
        refreshCoreData().catch(() => {});
      } catch (err) {
        state.exoFeedback[k] = { ok: false, text: err.message };
      }
      renderExoStageModule(stageEl, d, ctx);
      const fb = state.exoFeedback[k];
      const targetCard = stageEl.querySelectorAll('.card')[idx] || stageEl;
      if (fb) {
        triggerWiseReaction({
          type: fb.ok ? (ex.echelon === 3 ? 'milestone' : 'success') : 'hint',
          title: fb.ok ? (ex.echelon === 3 ? 'Palier franchi !' : 'Bien joué !') : 'On corrige ensemble',
          subtitle: fb.text.split('\n')[1] || fb.text,
          anchorEl: fb.ok ? targetCard : targetCard
        });
      }
    });
  });

  stageEl.querySelector('#btn-gen-custom-ladder')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Création…';
    try {
      const startP = activeNotion?.page_debut || 1;
      const slice = d.cours.pages.filter(p => p.page >= startP && p.page <= startP + 4).map(p => p.text).join('\n').slice(0, 15000);
      const topicFocus = typedTopic || activeNotion?.titre || d.cours.titre;
      const gem = await callGeminiFromBrowser({
        systemInstruction: `Crée exactement 3 exercices d'accompagnement conformes aux standards du secondaire (${activePays}) :
- Echelon 1 : Compréhension & Ressources (définitions, lois, savoirs simples type épreuve séquentielle / ministère).
- Echelon 2 : Approfondissement & Calculs guidés puis poussés (type Probatoire / Baccalauréat / Examen national).
- Echelon 3 : Situation-Problème Compétences (APC : contexte réel chiffré + tâches complexes + critères Pertinence / Outils / Cohérence).
Utilise du LaTeX propre ($...$) pour toute équation et zéro emoji.\n${buildCognitiveAdaptationDirective(state.calibration)}\n${buildLanguageDirective(state.lang)}`,
        userPrompt: `Pays / Cadre : ${activePays}\nLeçon / Chapitre ciblé : ${topicFocus} (Page ${startP})\nContenu du cours :\n${slice}`,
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
        showToast(`3 types d'exercices (${activePays}) générés.`);
      }
    } catch {
      showToast('Échelle calibrée sur la leçon active.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkles', 13)} Générer 3 exercices (${cleanText(activePays)})`;
    }
  });

  ctx.renderMathInElementSafe?.(stageEl);
}

function renderMultiFormatQuizModule(box, d, ctx) {
  const { state, api, cleanText, escapeHtml, renderMathInElementSafe, refreshCoreData, aller_a } = ctx;
  const qz = state.currentQuiz;
  const sub = state.quizSubmitted;
  const fmt = state.quizFormat || 'mixte';
  const activeLvl = state.quizLevel || 'progressif';
  const activePays = state.accueil?.utilisateur?.pays || state.sante?.pays || 'Cameroun';
  const typedTopic = state.exoTopicQuery || '';

  const levelDescriptions = {
    progressif: 'Parcours progressif (Niveau 1 Notions QCM → Niveau 2 Formules & Calculs → Niveau 3 Problèmes d’examen).',
    '1': 'Niveau 1 : Compréhension des notions fondamentales & QCM diagnostiques avant de passer aux calculs.',
    '2': 'Niveau 2 : Formules exactes, unités SI et premiers calculs guidés (QRC / complétion).',
    '3': `Niveau 3 : Calculs approfondis & problèmes complets (${activePays}).`
  };
  const formatDescriptions = {
    mixte: 'Alterne QCM (comprendre les notions) et QRC / Trous (écrire les formules & calculer).',
    qcm: 'QCM avec rendu mathématique clair pour valider la compréhension des notions.',
    qrc: 'QRC (Calcul / Réponse courte) : formule la loi, les calculs et unités SI.',
    cloze: 'Texte à trous actif : complète la relation ou le terme exact du cours.'
  };

  box.innerHTML = `
    <div class="card" style="margin-bottom:14px;">
      <div class="quiz-level-bar" style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
        <button type="button" class="seg-item ${activeLvl === '1' ? 'active' : ''}" data-qz-level="1">1. Notions &amp; QCM</button>
        <button type="button" class="seg-item ${activeLvl === '2' ? 'active' : ''}" data-qz-level="2">2. Formules &amp; Calculs</button>
        <button type="button" class="seg-item ${activeLvl === '3' ? 'active' : ''}" data-qz-level="3">3. Problèmes complets</button>
        <button type="button" class="seg-item ${activeLvl === 'progressif' ? 'active' : ''}" data-qz-level="progressif">Parcours Progressif (1→2→3)</button>
      </div>

      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">
        <select id="qz-scope" class="compact-select" style="flex:1.2; min-width:170px;">
          <option value="">Document entier</option>
          ${d.notions.map((n, i) => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>${cleanText(formatChapterOptionLabel(n.titre, i))}</option>`).join('')}
        </select>
        <select id="qz-format" class="compact-select" style="flex:1; min-width:170px;">
          <option value="mixte" ${fmt === 'mixte' ? 'selected' : ''}>Mixte (QCM → QRC → Trous)</option>
          <option value="qcm" ${fmt === 'qcm' ? 'selected' : ''}>QCM uniquement (Choix multiples)</option>
          <option value="qrc" ${fmt === 'qrc' ? 'selected' : ''}>QRC uniquement (Calculs &amp; Réponse)</option>
          <option value="cloze" ${fmt === 'cloze' ? 'selected' : ''}>Texte à trous (Formules/mots)</option>
        </select>
        <select id="qz-nb" class="compact-select" style="width:125px;">
          <option value="6" ${Number(state.quizCount) === 6 || !state.quizCount ? 'selected' : ''}>6 questions</option>
          <option value="9" ${Number(state.quizCount) === 9 ? 'selected' : ''}>9 questions</option>
          <option value="12" ${Number(state.quizCount) === 12 ? 'selected' : ''}>12 questions</option>
        </select>
        <label class="subtle-badge" style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; height:34px; padding:0 10px;">
          <input type="checkbox" id="qz-concours-chk" ${state.quizConcours ? 'checked' : ''} />
          <span>Concours (+1 / −0,25 / 0)</span>
        </label>
        <button type="button" class="btn-primary btn-sm" id="qz-start-btn">${icon('play', 13)} Générer &amp; Démarrer</button>
      </div>
      <div id="qz-format-desc" style="font-size:12px; color:var(--text-muted);">${cleanText(levelDescriptions[activeLvl] || formatDescriptions[fmt] || formatDescriptions.mixte)} ${typedTopic ? `• Leçon ciblée : « ${cleanText(typedTopic)} »` : ''}</div>
    </div>

    ${!qz
      ? `<div class="card"><div style="color:var(--text-muted); font-size:13px;">Tape ta leçon ci-dessus, choisis un palier (<strong>1. Notions QCM</strong> → <strong>2. Formules &amp; Calculs</strong> → <strong>3. Problèmes</strong>) puis lance le quiz.</div></div>`
      : `
        ${sub ? `
          <div class="card tone-blue" style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
            <div>
              <div style="font-weight:600; font-size:15px;">Score : ${sub.tentative.score_sur_20} / 20 (${sub.tentative.bonnes}/${sub.tentative.total} validées)</div>
              ${sub.tentative.bareme_concours ? `<div style="font-size:12px; color:var(--accent); font-weight:600; margin-top:3px;">Barème Concours (${sub.tentative.points_bruts} pts bruts) : +${sub.tentative.bonnes} bonnes • −${sub.tentative.mauvaises || 0} erreurs (−0,25) • ${sub.tentative.abstentions || 0} abstention(s) (0 pt)</div>` : ''}
              <div style="color:var(--text-muted); font-size:12.5px; margin-top:4px;">${cleanText(sub.recommandations.join(' • ') || 'Maîtrise et FSRS mis à jour.')}</div>
            </div>
            ${activeLvl === '1' || activeLvl === '2' ? `
              <button type="button" class="btn-primary btn-sm" id="qz-next-level-btn">${icon('arrowUpRight', 13)} Passer au Niveau ${Number(activeLvl) + 1} (${activeLvl === '1' ? 'Calculs guidés' : 'Problèmes'})</button>
            ` : ''}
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
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                  <span class="subtle-badge ${qBadge}">${cleanText(q.format_label || qType.toUpperCase())}</span>
                  <span class="subtle-badge">Question ${i + 1} • Page ${q.page_source}</span>
                </div>
                <div style="display:flex; gap:6px; align-items:center;">
                  ${!sub && (q.indice_1 || q.indice_2) ? `<button type="button" class="btn-outline btn-xs" data-qz-hint="${q.id}">${icon('lightbulb', 12)} Indice (${Math.min(2, hintLevel + 1)}/2)</button>` : ''}
                  <button type="button" class="btn-outline btn-xs" data-qz-jump="${q.page_source}">${icon('crosshair', 12)} Page ${q.page_source}</button>
                </div>
              </div>
              <div class="quiz-stem-math" style="font-weight:500; font-size:13.5px; line-height:1.65; margin:0 0 10px;">${formatPedagogicalMathHtml(q.enonce, ctx)}</div>

              ${hintLevel >= 1 && q.indice_1 ? `<div style="font-size:12px; line-height:1.55; padding:6px 10px; border-radius:6px; background:var(--bg-muted); margin-bottom:6px;"><strong>Indice 1 :</strong> ${formatPedagogicalMathHtml(q.indice_1, ctx)}</div>` : ''}
              ${hintLevel >= 2 && q.indice_2 ? `<div style="font-size:12px; line-height:1.55; padding:6px 10px; border-radius:6px; background:var(--bg-muted); margin-bottom:8px;"><strong>Indice 2 :</strong> ${formatPedagogicalMathHtml(q.indice_2, ctx)}</div>` : ''}

              ${qType === 'qcm' ? `
                ${(q.choix || []).map(ch => {
                  let cls = chosen === ch ? 'selected' : '';
                  if (sub) {
                    if (ch === q.bonne_reponse) cls = 'correct';
                    else if (chosen === ch) cls = 'wrong';
                  }
                  return `<button type="button" class="quiz-choice ${cls}" data-qid="${q.id}" data-ch="${escapeHtml(ch)}" ${sub ? 'disabled' : ''}>${formatPedagogicalMathHtml(ch, ctx)}</button>`;
                }).join('')}
                ${!sub && qz.bareme_concours ? `
                  <div style="margin-top:6px; display:flex; justify-content:flex-end;">
                    <button type="button" class="btn-outline btn-xs" data-qid-clear="${q.id}">Passer / S'abstenir (0 pt)</button>
                  </div>
                ` : ''}
              ` : qType === 'cloze' ? `
                ${!sub ? renderMathToolbarHtml(String(q.id)) : ''}
                <input type="text" class="qz-text-input" data-qtext="${q.id}" value="${escapeHtml(chosen)}" placeholder="Saisis le mot ou la relation exacte manquante…" ${sub ? 'disabled' : ''} style="width:100%; height:38px; padding:7px 12px; border-radius:8px; background:var(--bg-input); border:1px solid var(--border-strong);" />
              ` : `
                ${!sub ? renderMathToolbarHtml(String(q.id)) : ''}
                <textarea class="qz-text-input exam-answer-pad" style="min-height:86px;" data-qtext="${q.id}" rows="3" placeholder="Rédige ton raisonnement ou ton calcul étape par étape avec unités SI…" ${sub ? 'disabled' : ''}>${escapeHtml(chosen)}</textarea>
              `}

              ${sub && detailRow ? `
                <div style="margin-top:8px; padding:9px 11px; border-radius:8px; background:${detailRow.correct ? 'var(--green-soft)' : 'var(--amber-soft)'}; font-size:12.5px; line-height:1.6;">
                  <strong>${detailRow.correct ? 'Validé' : 'À consolider'} :</strong> ${formatPedagogicalMathHtml(detailRow.feedback, ctx)}<br/>
                  <span style="color:var(--text-muted);">${formatPedagogicalMathHtml(q.explication, ctx)}</span>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
        ${!sub ? `<button type="button" class="btn-primary" id="qz-finish-btn">${icon('checkCircle', 14)} Corriger &amp; Enregistrer dans le Cerveau</button>` : ''}
      `
    }
  `;

  box.querySelectorAll('[data-qz-level]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.quizLevel = btn.dataset.qzLevel;
      if (state.quizLevel === '1') state.quizFormat = 'qcm';
      else if (state.quizLevel === '2') state.quizFormat = 'qrc';
      else if (state.quizLevel === '3') state.quizFormat = 'qrc';
      else state.quizFormat = 'mixte';
      renderMultiFormatQuizModule(box, d, ctx);
    });
  });

  box.querySelector('#qz-concours-chk')?.addEventListener('change', e => {
    state.quizConcours = Boolean(e.target.checked);
  });

  box.querySelector('#qz-format')?.addEventListener('change', e => {
    state.quizFormat = e.target.value;
    const desc = box.querySelector('#qz-format-desc');
    if (desc) desc.textContent = formatDescriptions[state.quizFormat] || '';
  });

  box.querySelector('#qz-start-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Génération du quiz…';
    const notion_id = box.querySelector('#qz-scope').value || null;
    const nb_questions = Number(box.querySelector('#qz-nb').value);
    state.quizCount = nb_questions;
    const format = box.querySelector('#qz-format').value || 'mixte';
    state.quizFormat = format;
    state.quizConcours = Boolean(box.querySelector('#qz-concours-chk')?.checked);
    try {
      const res = await api('/api/quiz/generer', {
        method: 'POST',
        body: JSON.stringify({
          cours_id: d.cours.id,
          notion_id,
          sujet_libre: String(state.exoTopicQuery || '').trim(),
          niveau_quiz: state.quizLevel || 'progressif',
          pays: activePays,
          nb_questions,
          format,
          mode: state.quizConcours ? 'concours' : 'entrainement',
          bareme_concours: state.quizConcours,
          langue: state.lang
        })
      });
      state.currentQuiz = res.quiz;
      state.quizAnswers = {};
      state.quizHints = {};
      state.quizSubmitted = null;
      state.quizStartMs = Date.now();
      renderMultiFormatQuizModule(box, d, ctx);
    } catch (err) {
      showToast(err?.message || 'Impossible de générer le quiz.');
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });

  box.querySelector('#qz-next-level-btn')?.addEventListener('click', () => {
    const nextLvl = String(Math.min(3, (Number(activeLvl) || 1) + 1));
    state.quizLevel = nextLvl;
    state.quizFormat = nextLvl === '1' ? 'qcm' : 'qrc';
    renderMultiFormatQuizModule(box, d, ctx);
    box.querySelector('#qz-start-btn')?.click();
  });

  box.querySelectorAll('.quiz-choice').forEach(b => b.addEventListener('click', () => {
    if (sub) return;
    const qid = b.dataset.qid;
    state.quizAnswers[qid] = b.dataset.ch;
    box.querySelectorAll(`.quiz-choice[data-qid="${CSS.escape(qid)}"]`).forEach(choiceBtn => {
      choiceBtn.classList.toggle('selected', choiceBtn === b);
    });
    sensory?.playEarcon?.('tap');
  }));

  box.querySelectorAll('[data-qid-clear]').forEach(b => b.addEventListener('click', () => {
    if (sub) return;
    const qid = b.dataset.qidClear;
    delete state.quizAnswers[qid];
    box.querySelectorAll(`.quiz-choice[data-qid="${CSS.escape(qid)}"]`).forEach(choiceBtn => choiceBtn.classList.remove('selected'));
    sensory?.playEarcon?.('tap');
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
      body: JSON.stringify({
        quiz_id: state.currentQuiz.id,
        reponses: state.quizAnswers,
        duree_s,
        bareme_concours: Boolean(state.currentQuiz?.bareme_concours || state.quizConcours)
      })
    });
    sensory.playEarcon('success');
    const scorePct = Number(
      state.quizSubmitted?.score_pct
      ?? state.quizSubmitted?.tentative?.score_pct
      ?? Math.round((Number(state.quizSubmitted?.tentative?.score_sur_20 || 0) / 20) * 100)
    );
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
            <div style="font-weight:500; font-size:13px; line-height:1.55; margin-bottom:6px;">${formatPedagogicalMathHtml(err.enonce, ctx)}</div>
            <div style="font-size:12px; color:var(--amber); margin-bottom:4px;"><strong>Votre réponse :</strong> ${formatPedagogicalMathHtml(err.votre_reponse, ctx)}</div>
            <div style="font-size:12px; color:var(--green); margin-bottom:4px;"><strong>Référence attendue :</strong> ${formatPedagogicalMathHtml(err.bonne_reponse, ctx)}</div>
            ${err.explication ? `<div style="font-size:12px; color:var(--text-muted);">${formatPedagogicalMathHtml(err.explication, ctx)}</div>` : ''}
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
