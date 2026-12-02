// Studio Composition Chronométrée (Durée libre), Annales Officielles par Pays & Corrigé Tableau Humain
import { triggerWiseReaction } from './ui-polish.js';
const _compCtx = {};

/** Normalise et compresse toute photo (PNG/JPEG/WEBP) en JPEG haute lisibilité pour Gemini Vision. */
async function compressImageFileToJpeg(file, maxDim = 1600, quality = 0.86) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        const fallbackDataUrl = String(reader.result || '');
        resolve({
          dataUrl: fallbackDataUrl,
          base64: fallbackDataUrl.replace(/^data:[^;]+;base64,/i, '')
        });
      };
      img.onload = () => {
        let w = img.naturalWidth || img.width || 1200;
        let h = img.naturalHeight || img.height || 1600;
        if (Math.max(w, h) > maxDim) {
          const ratio = maxDim / Math.max(w, h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx2d = canvas.getContext('2d');
        ctx2d.fillStyle = '#ffffff';
        ctx2d.fillRect(0, 0, w, h);
        ctx2d.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve({
          dataUrl,
          base64: dataUrl.split(',')[1] || ''
        });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// ================= 5. COMPOSITION CHRONOMÉTRÉE (DURÉE LIBRE) + ÉPREUVES OFFICIELLES + TABLEAU HUMAIN =================
export async function loadAndRenderComposition(root, ctx = _compCtx) {
  if (ctx) Object.assign(_compCtx, ctx);
  const { state, api, icon, cleanText, escapeHtml, showToast, t, renderMathInElementSafe, sanitizeLatexText, renderScientificDiagramSvg, renderHumanCorrectionBoard, hydrateCorrectionBoard, extractFilePages, callGeminiFromBrowser, buildLanguageDirective, askNeuroCognitiveTutor, refreshCoreData, renderApp, sensory } = _compCtx;
  const targetCourseId = state.activeCoursId || state.bibliotheque.cours[0]?.id || null;
  const [data, protRes, courseDetails] = await Promise.all([
    api('/api/compositions'),
    state.apcPrototypes ? Promise.resolve({ prototypes: state.apcPrototypes }) : api('/api/epreuves/prototypes').catch(() => ({ prototypes: [] })),
    targetCourseId ? api(`/api/cours/${targetCourseId}`).catch(() => null) : Promise.resolve(null)
  ]);
  state.compositionsData = data;
  state.apcPrototypes = protRes.prototypes || [];
  state.examNotionsList = Array.isArray(courseDetails?.notions) ? courseDetails.notions : [];
  state.serverClockOffsetMs = data.heure_serveur - Date.now();
  const ongoing = data.compositions.find(c => c.statut === 'en_cours' || c.statut === 'a_rendre');
  state.activeComp = ongoing || null;
  renderCompositionStudio(root);
}

export async function requestStepByStepCorrectionForExam(examId, root, ctx = _compCtx) {
  if (ctx) Object.assign(_compCtx, ctx);
  const { state, api, showToast } = _compCtx;
  showToast('Construction du corrigé Tableau Humain étape par étape et schémas…');
  const res = await api(`/api/epreuves/${examId}/corrige-detaille`, {
    method: 'POST',
    body: JSON.stringify({ langue: state.lang })
  });
  state.activeBoardExamId = Number(examId);
  state.activeBoardCorrige = res.corrige;
  renderCompositionStudio(root);
  const boardEl = root.querySelector('#human-board-container');
  boardEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function renderCompositionStudio(root, ctx = _compCtx) {
  if (ctx) Object.assign(_compCtx, ctx);
  const { state, api, icon, cleanText, escapeHtml, showToast, t, renderMathInElementSafe, sanitizeLatexText, renderHumanCorrectionBoard, hydrateCorrectionBoard, extractFilePages, callGeminiFromBrowser, buildLanguageDirective, askNeuroCognitiveTutor, refreshCoreData, renderApp, sensory } = _compCtx;
  clearInterval(state.compInterval);
  const { epreuves, compositions } = state.compositionsData;
  const active = state.activeComp;
  const gradedList = compositions.filter(c => c.statut === 'corrigee');
  const shownGraded = (state.selectedGradedId && gradedList.find(c => c.id === state.selectedGradedId)) || gradedList[0] || null;

  if (active && (active.statut === 'en_cours' || active.statut === 'a_rendre')) {
    const savedLocal = localStorage.getItem(`wise_exam_draft_${active.id}`);
    const draftVal = state.examDrafts[active.id] ?? (savedLocal !== null ? savedLocal : (active.copie_texte ?? ''));
    const countWords = txt => (txt.trim() ? txt.trim().split(/\s+/).length : 0);
    const activeEpObj = epreuves.find(e => e.id === active.epreuve_id);

    root.innerHTML = `
      <div class="page-wrap">
        <div class="exam-bar">
          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
            <div id="comp-clock" class="exam-clock">${state.compPaused && !active.mode_concours ? 'EN PAUSE' : '04:00:00'}</div>
            <span class="subtle-badge ${active.mode_concours ? 'amber' : (state.compPaused ? 'blue' : 'amber')}">${active.mode_concours ? 'Mode Concours • Chrono serveur bloquant' : (state.compPaused ? 'Minuteur en pause' : "Conditions d'examen")}</span>
            <span class="subtle-badge blue">${cleanText(active.titre_epreuve)}</span>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span id="exam-word-count" class="subtle-badge">${countWords(draftVal)} mot(s)</span>
            ${active.mode_concours ? '' : `<button type="button" class="btn-outline btn-sm" id="btn-pause-comp">${icon(state.compPaused ? 'play' : 'pause', 13)} ${state.compPaused ? 'Reprendre' : 'Pause'}</button>`}
            ${state.confirmStopComp ? `
              <span id="comp-stop-confirm" class="inline-confirm-pill">
                <span>Arrêter l'épreuve ?</span>
                <button type="button" class="btn-primary btn-xs" id="btn-confirm-stop-comp">Oui, arrêter</button>
                <button type="button" class="btn-outline btn-xs" id="btn-cancel-stop-comp">Annuler</button>
              </span>
            ` : `
              <button type="button" class="btn-outline btn-sm" id="btn-stop-comp" style="color:var(--red,#dc2626); border-color:rgba(220,38,38,0.35);">${icon('x', 13)} Arrêter</button>
            `}
            <button type="button" class="btn-primary" id="btn-submit-exam-top">Remettre la copie</button>
          </div>
        </div>

        <div class="bento-grid-2">
          <div class="card">
            <div class="section-label">
              <span>Énoncé de l'épreuve</span>
              <div style="display:flex; gap:4px; align-items:center;">
                <button type="button" class="btn-outline btn-xs" id="exam-zoom-out">${icon('minus', 12)}</button>
                <span style="font-variant-numeric:tabular-nums;">${state.examZoom}%</span>
                <button type="button" class="btn-outline btn-xs" id="exam-zoom-in">${icon('plus', 12)}</button>
              </div>
            </div>
            ${activeEpObj?.schema_diagram ? renderScientificDiagramSvg(activeEpObj.schema_diagram) : ''}
            <div id="exam-enonce-body" style="font-size:${state.examZoom}%; line-height:1.75; white-space:pre-wrap;">${cleanText(sanitizeLatexText(active.enonce))}</div>
          </div>

          <div class="card">
            <div class="section-label">
              <span>Rédaction &amp; remise de la copie</span>
              <span id="exam-draft-saved-lbl" class="subtle-badge">Brouillon auto-sauvé</span>
            </div>
            <textarea id="exam-live-answer" class="exam-answer-pad" rows="13" placeholder="Rédige clairement tes réponses exercice par exercice (données, formule, raisonnement, unités) ou joins une photo de ta feuille manuscrite…">${escapeHtml(draftVal)}</textarea>

            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-top:8px;">
              <label class="btn-outline btn-sm" style="cursor:pointer;">
                ${icon('camera', 14)} Joindre photos / scans manuscrits (jusqu'à 8 pages)
                <input type="file" id="input-copy-photo" accept="image/*" multiple style="display:none;" />
              </label>
              <span id="copy-photo-status" style="font-size:12px; color:var(--green);">${(state.stagedCopyImages?.length || (state.stagedCopyImage ? 1 : 0)) ? `${state.stagedCopyImages?.length || 1} page(s) photo prête(s) pour Gemini Vision` : ''}</span>
            </div>
            ${(() => {
              const copyImgs = Array.isArray(state.stagedCopyImages) && state.stagedCopyImages.length
                ? state.stagedCopyImages
                : (state.stagedCopyImage ? [state.stagedCopyImage] : []);
              if (!copyImgs.length) return '';
              return `
                <div id="copy-photo-preview-box" style="margin-top:10px; padding:8px; border-radius:8px; background:var(--bg-muted); border:1px solid var(--border);">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; font-size:12px; color:var(--text-muted);">
                    <span>${copyImgs.length} / 8 page(s) manuscrite(s) compressée(s) en JPEG haute lisibilité</span>
                    <button type="button" class="btn-outline btn-xs" id="btn-clear-copy-photo">${icon('x', 12)} Tout retirer</button>
                  </div>
                  <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    ${copyImgs.map((imgUrl, idx) => `
                      <div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; padding:4px; border-radius:6px; background:var(--bg-surface); border:1px solid var(--border);">
                        <img class="copy-photo-thumb" src="${imgUrl}" alt="Page ${idx + 1}" style="max-height:84px; max-width:110px; border-radius:4px; object-fit:contain; background:#fff;" />
                        <div style="display:flex; align-items:center; gap:4px; font-size:11px;">
                          <span>Page ${idx + 1}</span>
                          <button type="button" class="btn-outline btn-xs" data-remove-copy-img="${idx}" title="Retirer cette page">${icon('x', 10)}</button>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                </div>
              `;
            })()}
          </div>
        </div>
      </div>
    `;

    renderMathInElementSafe(root.querySelector('#exam-enonce-body'));

    const answerTa = root.querySelector('#exam-live-answer');
    const wcBadge = root.querySelector('#exam-word-count');
    let draftTimer = null;
    answerTa?.addEventListener('input', () => {
      state.examDrafts[active.id] = answerTa.value;
      try { localStorage.setItem(`wise_exam_draft_${active.id}`, answerTa.value); } catch {}
      if (wcBadge) wcBadge.textContent = `${countWords(answerTa.value)} mot(s)`;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => {
        api(`/api/compositions/${active.id}/brouillon`, {
          method: 'POST',
          body: JSON.stringify({ copie_texte: answerTa.value })
        }).catch(() => {});
      }, 900);
    });

    const formatClock = sec => {
      const rem = Math.max(0, Math.floor(sec));
      const h = String(Math.floor(rem / 3600)).padStart(2, '0');
      const m = String(Math.floor((rem % 3600) / 60)).padStart(2, '0');
      const s = String(rem % 60).padStart(2, '0');
      return `${h}:${m}:${s}`;
    };

    const tick = () => {
      const el = document.getElementById('comp-clock');
      if (state.compPaused && !active.mode_concours) {
        if (el) el.textContent = formatClock(state.compPausedRemainingS ?? 0);
        return;
      }
      const rem = Math.max(0, Math.floor((active.fin_prevue_ms - (Date.now() + state.serverClockOffsetMs)) / 1000));
      if (el) el.textContent = formatClock(rem);
      if (active.mode_concours && rem <= 0 && !active._concoursExpiredLocked) {
        active._concoursExpiredLocked = true;
        clearInterval(state.compInterval);
        if (answerTa) answerTa.readOnly = true;
        const valNow = (answerTa?.value || '').trim();
        const hasImgs = (state.stagedCopyImages?.length || (state.stagedCopyImage ? 1 : 0)) > 0;
        if (valNow.length >= 10 || hasImgs) {
          root.querySelector('#btn-submit-exam-top')?.click();
        } else {
          showToast('Temps Concours écoulé ! Saisie verrouillée — remets ou annule la copie.');
        }
      }
    };
    tick();
    if (!state.compPaused || active.mode_concours) {
      state.compInterval = setInterval(tick, 1000);
    }

    root.querySelector('#btn-pause-comp')?.addEventListener('click', () => {
      if (active.mode_concours) return;
      if (!state.compPaused) {
        state.compPausedRemainingS = Math.max(0, Math.floor((active.fin_prevue_ms - (Date.now() + state.serverClockOffsetMs)) / 1000));
        state.compPaused = true;
      } else {
        const remMs = (state.compPausedRemainingS || 60) * 1000;
        active.fin_prevue_ms = Date.now() + state.serverClockOffsetMs + remMs;
        state.compPaused = false;
      }
      renderCompositionStudio(root);
    });

    root.querySelector('#btn-stop-comp')?.addEventListener('click', () => {
      state.confirmStopComp = true;
      renderCompositionStudio(root);
    });
    root.querySelector('#btn-cancel-stop-comp')?.addEventListener('click', () => {
      state.confirmStopComp = false;
      renderCompositionStudio(root);
    });
    root.querySelector('#btn-confirm-stop-comp')?.addEventListener('click', async () => {
      const currentDraft = root.querySelector('#exam-live-answer')?.value || '';
      await api(`/api/compositions/${active.id}/arreter`, {
        method: 'POST',
        body: JSON.stringify({ copie_texte: currentDraft })
      });
      clearInterval(state.compInterval);
      state.compPaused = false;
      state.compPausedRemainingS = null;
      state.confirmStopComp = false;
      state.activeComp = null;
      state.stagedCopyImage = null;
      state.stagedCopyImages = [];
      showToast('Composition arrêtée proprement.');
      await loadAndRenderComposition(root);
    });

    root.querySelector('#exam-zoom-in')?.addEventListener('click', () => {
      state.examZoom = Math.min(135, state.examZoom + 10);
      const bodyEl = root.querySelector('#exam-enonce-body');
      if (bodyEl) bodyEl.style.fontSize = `${state.examZoom}%`;
    });
    root.querySelector('#exam-zoom-out')?.addEventListener('click', () => {
      state.examZoom = Math.max(80, state.examZoom - 10);
      const bodyEl = root.querySelector('#exam-enonce-body');
      if (bodyEl) bodyEl.style.fontSize = `${state.examZoom}%`;
    });
    root.querySelector('#input-copy-photo')?.addEventListener('change', async e => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      try {
        const current = Array.isArray(state.stagedCopyImages)
          ? [...state.stagedCopyImages]
          : (state.stagedCopyImage ? [state.stagedCopyImage] : []);
        const remainingSlots = Math.max(0, 8 - current.length);
        const batch = files.slice(0, remainingSlots);
        if (!batch.length) {
          showToast('Maximum 8 pages photo déjà atteintes.');
          return;
        }
        showToast(`Compression haute lisibilité de ${batch.length} page(s)…`);
        for (const f of batch) {
          const { dataUrl } = await compressImageFileToJpeg(f, 1600, 0.86);
          if (dataUrl) current.push(dataUrl);
        }
        state.stagedCopyImages = current.slice(0, 8);
        state.stagedCopyImage = state.stagedCopyImages[0] || null;
        renderCompositionStudio(root);
        showToast(`${state.stagedCopyImages.length} page(s) manuscrite(s) prête(s) pour Vision OCR.`);
      } catch (err) {
        showToast(err.message || 'Impossible de charger les photos.');
      }
    });
    root.querySelectorAll('[data-remove-copy-img]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeCopyImg);
        const current = Array.isArray(state.stagedCopyImages)
          ? [...state.stagedCopyImages]
          : (state.stagedCopyImage ? [state.stagedCopyImage] : []);
        current.splice(idx, 1);
        state.stagedCopyImages = current;
        state.stagedCopyImage = current[0] || null;
        renderCompositionStudio(root);
      });
    });
    root.querySelector('#btn-clear-copy-photo')?.addEventListener('click', () => {
      state.stagedCopyImage = null;
      state.stagedCopyImages = [];
      renderCompositionStudio(root);
    });

    root.querySelector('#btn-submit-exam-top')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const copie_texte = root.querySelector('#exam-live-answer').value.trim();
      const copyImgs = Array.isArray(state.stagedCopyImages) && state.stagedCopyImages.length
        ? state.stagedCopyImages
        : (state.stagedCopyImage ? [state.stagedCopyImage] : []);
      if (copie_texte.length < 10 && !copyImgs.length) {
        showToast('Rédige la copie ou joins au moins une photo avant la remise.');
        return;
      }
      btn.disabled = true;
      btn.textContent = copyImgs.length ? `Lecture Vision (${copyImgs.length} p.) & Correction…` : 'Correction stricte…';

      try {
        const graded = await api(`/api/compositions/${active.id}/rendre`, {
          method: 'POST',
          body: JSON.stringify({
            copie_texte: copie_texte || '',
            copie_image_dataurl: copyImgs[0] || null,
            copies_images_dataurls: copyImgs,
            langue: state.lang
          })
        });
        delete state.examDrafts[active.id];
        localStorage.removeItem(`wise_exam_draft_${active.id}`);
        state.activeComp = null;
        state.stagedCopyImage = null;
        state.stagedCopyImages = [];
        state.compPaused = false;
        state.compPausedRemainingS = null;
        state.selectedGradedId = graded.composition?.id || null;
        if (graded.composition?.corrige_detaille) {
          state.activeBoardCorrige = graded.composition.corrige_detaille;
          state.activeBoardExamId = graded.composition.epreuve_id;
        }
        sensory.playEarcon('success');
        const noteSur20 = Number(graded.composition?.correction?.note_sur_20 ?? 0);
        triggerWiseReaction({
          type: noteSur20 >= 14 ? 'milestone' : noteSur20 >= 10 ? 'success' : 'hint',
          title: `Copie corrigée : ${noteSur20}/20`,
          subtitle: noteSur20 >= 10 ? 'Excellente progression — consulte le corrigé Tableau Humain.' : 'Reprise ciblée prête dans le Tableau Humain.'
        });
        await refreshCoreData();
        await loadAndRenderComposition(root);
      } catch (err) {
        showToast(err.message || 'Erreur lors de l’envoi ou de la correction.');
        if (btn.isConnected) {
          btn.disabled = false;
          btn.textContent = 'Remettre la copie';
        }
      }
    });
    return;
  }

  const protos = state.apcPrototypes || [];
  const prefProtoId = state.userPrefs?.protoId || '';
  const selectedProto = protos.find(p => p.id === prefProtoId) || protos[0] || null;
  const previewEp = state.generatedPreviewExam;
  const activeCourse = state.bibliotheque.cours.find(c => c.id === state.activeCoursId) || state.bibliotheque.cours[0] || null;
  const notionsList = state.examNotionsList || [];
  const activePays = state.accueil?.utilisateur?.pays || state.sante?.pays || 'Cameroun';
  const defaultMinutes = Number(state.customCompMinutes || previewEp?.duree_recommandee_min || selectedProto?.duree_recommandee_min || 180);
  const activeCompTab = ['composer', 'annales', 'generer'].includes(state.compTab) ? state.compTab : 'composer';

  root.innerHTML = `
    <div class="page-wrap">
      <div class="studio-header">
        <div>
          <h1 class="studio-title">Composition &amp; Annales</h1>
          <p class="studio-subtitle">Épreuves chronométrées, recherche officielle par pays (${cleanText(activePays)}) et correction Tableau Humain.</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <label class="btn-outline btn-sm" style="cursor:pointer;" title="PDF, Texte ou Photo d'épreuve / corrigé papier">
            ${icon('uploadCloud', 13)} Photo / PDF (épreuve ou corrigé)
            <input type="file" id="comp-import-pdf" accept=".pdf,.txt,.png,.jpg,.jpeg,.webp,image/*" style="display:none;" />
          </label>
          <button type="button" class="btn-outline btn-sm" id="btn-toggle-manual-exam">${icon('fileText', 13)} Coller texte / URL</button>
        </div>
      </div>

      ${state.showManualExamForm ? `
        <div id="manual-exam-panel" class="card" style="margin-bottom:16px; background:var(--bg-muted);">
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
            <input type="text" id="inp-manual-url" placeholder="Coller l'URL d'une annale en ligne (https://...)" style="flex:2; height:36px; min-width:220px; padding:7px 10px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:12.5px;" />
            <button type="button" class="btn-outline btn-sm" id="btn-import-exam-url">Importer l'URL</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
            <input type="text" id="inp-manual-titre" placeholder="Titre de l'épreuve (ex: Bac Blanc Chimie)" style="flex:2; height:36px; min-width:200px; padding:7px 10px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:12.5px;" />
            <input type="text" id="inp-manual-matiere" placeholder="Matière" value="${cleanText(activeCourse?.matiere_detectee || 'Physique')}" style="flex:1; height:36px; min-width:120px; padding:7px 10px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:12.5px;" />
          </div>
          <textarea id="inp-manual-enonce" rows="4" placeholder="Colle ici l'énoncé complet de ton épreuve, TD ou concours..." style="width:100%; padding:9px 11px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:13px; margin-bottom:8px;"></textarea>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn-primary btn-sm" id="btn-save-manual-explain">Enregistrer &amp; Corriger étape par étape</button>
            <button type="button" class="btn-outline btn-sm" id="btn-save-manual-compose">Enregistrer pour composer</button>
          </div>
        </div>
      ` : ''}

      <div class="studio-mode-tabs" role="tablist" aria-label="Modes Composition">
        <button type="button" class="studio-mode-tab ${activeCompTab === 'composer' ? 'active' : ''}" data-comp-tab="composer">${icon('clock', 14)} Composer (${epreuves.length})</button>
        <button type="button" class="studio-mode-tab ${activeCompTab === 'annales' ? 'active' : ''}" data-comp-tab="annales">${icon('compass', 14)} Épreuves officielles</button>
        <button type="button" class="studio-mode-tab ${activeCompTab === 'generer' ? 'active' : ''}" data-comp-tab="generer">${icon('sparkles', 14)} Générateur de secours</button>
      </div>

      ${activeCompTab === 'composer' ? `
        <section class="card" style="margin-bottom:18px;">
          <div class="section-label">
            <span>Lancer une épreuve chronométrée</span>
            <span class="subtle-badge">${cleanText(activePays)}</span>
          </div>
          <form id="form-launch-4h" style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">
            <label class="field" style="flex:2; min-width:220px;">
              <span>Épreuve disponible</span>
              <select id="sel-epreuve">
                ${epreuves.length
                  ? epreuves.map(ep => `<option value="${ep.id}" ${previewEp?.id === ep.id ? 'selected' : ''}>${cleanText(ep.matiere)} — ${cleanText(ep.titre)}</option>`).join('')
                  : '<option value="" disabled selected>Aucune épreuve importée — cherche une épreuve officielle ou génère</option>'
                }
              </select>
            </label>
            <div class="field" style="flex:1.25; min-width:255px;">
              <span>Minuteur personnalisé (minutes)</span>
              <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                <input type="number" id="inp-comp-duree-min" min="5" max="300" step="5" value="${defaultMinutes}" style="width:76px;" />
                <div class="duration-chip-row" style="margin-top:0;">
                  ${[20, 60, 120, 180, 240].map(m => `<button type="button" class="duration-chip ${defaultMinutes === m ? 'active' : ''}" data-preset-min="${m}">${m >= 60 ? `${m / 60}h` : `${m}m`}</button>`).join('')}
                </div>
              </div>
            </div>
            <button type="submit" class="btn-primary" id="btn-start-comp-main" ${epreuves.length ? '' : 'disabled'}>${icon('play', 13)} ${cleanText(t('exam_start'))}</button>
            <button type="button" class="btn-accent" id="btn-explain-selected-exam" ${epreuves.length ? '' : 'disabled'}>${icon('sparkles', 13)} Corriger étape par étape</button>
            <label class="subtle-badge" style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; height:36px; padding:0 10px;">
              <input type="checkbox" id="chk-comp-concours" ${state.compModeConcours ? 'checked' : ''} />
              <span>Mode Concours strict (sans pause)</span>
            </label>
          </form>
        </section>
      ` : ''}

      ${activeCompTab === 'annales' ? `
        <section class="card" style="margin-bottom:18px;">
          <div class="section-label">
            <span>Épreuves officielles vérifiées selon le pays (énoncés exacts en priorité)</span>
          </div>
          <div style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
            <label class="field" style="flex:1; min-width:155px;">
              <span>Pays / Institutions</span>
              <input type="text" id="inp-comp-pays" list="comp-pays-datalist" value="${escapeHtml(activePays)}" placeholder="Cameroun, France, Sénégal…" />
              <datalist id="comp-pays-datalist">
                ${['Cameroun', 'France', "Côte d'Ivoire", 'Sénégal', 'Maroc', 'Gabon', 'Togo', 'Bénin', 'RDC', 'Tunisie', 'Algérie', 'Belgique', 'Suisse', 'Canada'].map(p => `<option value="${escapeHtml(p)}"></option>`).join('')}
              </datalist>
            </label>
            <label class="field" style="flex:1; min-width:130px;">
              <span>Matière</span>
              <input type="text" id="inp-online-matiere" value="${cleanText(activeCourse?.matiere_detectee || 'Physique')}" />
            </label>
            <label class="field" style="flex:1; min-width:130px;">
              <span>Niveau / Examen</span>
              <input type="text" id="inp-online-niveau" value="${escapeHtml(state.accueil?.utilisateur?.niveau || state.sante?.niveau || 'Terminale C/D')}" />
            </label>
            <label class="field" style="flex:1.4; min-width:180px;">
              <span>Chapitre / Thème</span>
              <input type="text" id="inp-online-theme" placeholder="Ex: Force gravitationnelle, Mitose, Cinématique…" />
            </label>
            <button type="button" class="btn-primary" id="btn-search-online-exams">${icon('search', 13)} Chercher épreuve officielle</button>
          </div>

          ${state.onlineSearchMeta && state.onlineSearchMeta.fallback_recommended ? `
            <div style="margin-top:12px; padding:10px 12px; border-radius:8px; background:var(--amber-soft); border:1px solid var(--amber); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; font-size:12.5px;">
              <span>Aucune épreuve officielle exacte trouvée sur le web pour ce thème en <strong>${cleanText(activePays)}</strong>. Tu peux lancer le générateur conforme de secours :</span>
              ${state.bibliotheque.cours.length ? `<button type="button" class="btn-accent btn-sm" id="btn-fallback-generate-exam">${icon('sparkles', 13)} Générer une épreuve conforme</button>` : ''}
            </div>
          ` : ''}

          ${state.onlineExamResults.length ? `
            <div class="online-exam-grid">
              ${state.onlineExamResults.map((ex, idx) => `
                <div class="online-exam-card">
                  <div>
                    <div style="display:flex; justify-content:space-between; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:4px;">
                      <span class="subtle-badge blue">${cleanText(ex.source_nom)}</span>
                      <span class="subtle-badge green">${cleanText(ex.pays || activePays)} • ${cleanText(ex.annee_session)}</span>
                    </div>
                    <strong style="font-size:13px; display:block; margin-bottom:4px;">${cleanText(ex.titre)}</strong>
                    <div style="font-size:12px; color:var(--text-muted); line-height:1.5;">${cleanText(ex.resume || ex.enonce_complet.slice(0, 150))}</div>
                    ${ex.corrige_pro_apercu ? `<div style="margin-top:6px; font-size:11.5px; color:var(--green);"><strong>Barème / Corrigé pro :</strong> ${cleanText(ex.corrige_pro_apercu)}</div>` : ''}
                  </div>
                  <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
                    ${ex.enonce_complet ? `<button type="button" class="btn-primary btn-xs" data-online-compose="${idx}">Composer</button>` : ''}
                    ${ex.enonce_complet ? `<button type="button" class="btn-accent btn-xs" data-online-explain="${idx}">Corriger étape par étape</button>` : ''}
                    ${ex.lien_source ? `<a href="${escapeHtml(ex.lien_source)}" target="_blank" rel="noopener" class="btn-outline btn-xs">Ouvrir source</a>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </section>
      ` : ''}

      ${activeCompTab === 'generer' ? `
        <section class="card" style="margin-bottom:18px;">
          <div class="section-label">
            <span>Générateur de secours conforme au programme (${cleanText(activePays)})</span>
          </div>
          ${protos.length && state.bibliotheque.cours.length ? `
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <select id="sel-apc-proto" class="compact-select" style="flex:2; min-width:240px;">
                ${protos.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === selectedProto?.id ? 'selected' : ''}>${cleanText(p.code_officiel)} — ${cleanText(p.titre)}</option>`).join('')}
              </select>
              <input type="text" id="inp-apc-niveau" placeholder="Classe / Filière (ex: Tle D, L2)" value="${cleanText(state.accueil?.utilisateur?.niveau || state.sante?.niveau || '')}" style="flex:1; height:36px; min-width:130px; padding:7px 10px; border-radius:8px; background:var(--bg-input); border:1px solid var(--border-strong); font-size:12px;" />
              <select id="sel-apc-ciblage" class="compact-select" style="flex:1; min-width:165px;">
                <option value="faibles">Cibler mes notions fragiles</option>
                <option value="tout">Tout le cours (hors sommaire)</option>
                ${notionsList.length ? '<option value="chapitres">Chapitre spécifique</option>' : ''}
              </select>
              ${notionsList.length ? `
                <select id="sel-apc-chapter" class="compact-select hidden" style="flex:1; min-width:180px;">
                  ${notionsList.map(n => `<option value="${n.id}">${cleanText(n.titre)} (p.${n.page_debut})</option>`).join('')}
                </select>
              ` : ''}
              <button type="button" class="btn-primary btn-sm" id="btn-gen-apc-epreuve">${icon('sparkles', 13)} Générer &amp; Auditer 20/20</button>
            </div>
            <div id="apc-proto-preview" class="apc-proto-preview">
              ${selectedProto ? `
                <strong>${cleanText(selectedProto.ministere)}</strong> (${cleanText(selectedProto.cycle)} • ${selectedProto.duree_recommandee_min} min)
                <ul style="margin:5px 0 0; padding-left:18px; color:var(--text-muted);">
                  ${selectedProto.structure_officielle.map(s => `<li><strong>${cleanText(s.partie)}</strong> : ${cleanText(s.detail)}</li>`).join('')}
                </ul>
              ` : ''}
            </div>
          ` : `<div style="font-size:13px; color:var(--text-muted);">Importe d'abord un document de cours dans Documents pour activer la génération normée de secours.</div>`}
        </section>
      ` : ''}

      <!-- 4. APERÇU DE L'ÉPREUVE GÉNÉRÉE OU IMPORTÉE (AVEC AUDIT + KATEX + SCHÉMA) -->
      ${previewEp ? `
        <section class="card tone-blue" style="margin-bottom:18px; border-color:var(--accent-border);">
          <div class="section-label" style="flex-wrap:wrap; gap:8px;">
            <span style="color:var(--accent);">${icon('sparkles', 13)} Épreuve prête : ${cleanText(previewEp.titre)}</span>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              ${previewEp.audit_conformite ? `
                <span class="${previewEp.audit_conformite.conforme ? 'audit-badge-ok' : 'audit-badge-warn'}">
                  ${previewEp.audit_conformite.conforme ? 'Conforme' : 'À vérifier'} • ${previewEp.audit_conformite.score_conformite}% • ${previewEp.audit_conformite.total_points_detecte}/20 pts
                </span>
              ` : ''}
              <button type="button" class="btn-accent btn-sm" id="btn-explain-generated-now">${icon('sparkles', 13)} Corriger étape par étape</button>
              <button type="button" class="btn-primary btn-sm" id="btn-start-generated-now">${icon('play', 13)} Démarrer cette composition</button>
            </div>
          </div>
          ${previewEp.audit_conformite ? `
            <details style="margin-bottom:10px; font-size:12px;">
              <summary style="cursor:pointer; color:var(--text-muted);">Voir le rapport d'audit de conformité automatique (${previewEp.excluded_toc_pages?.length || 0} page(s) de sommaire exclue(s))</summary>
              <ul style="margin:6px 0 0; padding-left:18px;">
                ${(previewEp.audit_conformite.verifications || []).map(v => `<li><strong>${v.ok ? '[OK]' : '[ALERTE]'} ${cleanText(v.label)}</strong> : ${cleanText(v.detail)}</li>`).join('')}
              </ul>
            </details>
          ` : ''}
          ${previewEp.schema_diagram ? renderScientificDiagramSvg(previewEp.schema_diagram) : ''}
          <div id="generated-exam-preview-body" class="exam-preview-sheet">${cleanText(sanitizeLatexText(previewEp.enonce))}</div>
        </section>
      ` : ''}

      <!-- 5. TABLEAU HUMAIN EXHAUSTIF ÉTAPE PAR ÉTAPE -->
      <div id="human-board-container">
        ${state.activeBoardCorrige ? renderHumanCorrectionBoard(state.activeBoardCorrige) : ''}
      </div>

      ${gradedList.length > 1 ? `
        <div class="toolbar-segments" style="margin:18px 0 12px; flex-wrap:wrap;">
          ${gradedList.slice(0, 6).map(g => `
            <button type="button" class="seg-item ${shownGraded?.id === g.id ? 'active' : ''}" data-pick-graded="${g.id}">
              ${cleanText(String(g.titre_epreuve || 'Copie').slice(0, 26))} • ${Number(g.correction?.note_sur_20 ?? 0)}/20
            </button>
          `).join('')}
        </div>
      ` : ''}

      ${shownGraded ? renderGradedSplitView(shownGraded) : ''}
    </div>
  `;

  // Application KaTeX immédiate sur l'aperçu, le Tableau Humain et le compte-rendu (corrige les équations brutes !)
  renderMathInElementSafe(root.querySelector('#generated-exam-preview-body'));
  renderMathInElementSafe(root.querySelector('#graded-split-root'));
  if (state.activeBoardCorrige) {
    hydrateCorrectionBoard(root.querySelector('#human-board-container'), renderMathInElementSafe);
  }

  root.querySelectorAll('[data-pick-graded]').forEach(b => {
    b.addEventListener('click', () => {
      state.selectedGradedId = Number(b.dataset.pickGraded);
      renderCompositionStudio(root);
    });
  });

  const protoSel = root.querySelector('#sel-apc-proto');
  const protoPreviewBox = root.querySelector('#apc-proto-preview');
  protoSel?.addEventListener('change', () => {
    const chosen = protos.find(p => p.id === protoSel.value);
    if (!chosen || !protoPreviewBox) return;
    protoPreviewBox.innerHTML = `
      <strong>${cleanText(chosen.ministere)}</strong> (${cleanText(chosen.cycle)} • ${chosen.duree_recommandee_min} min)
      <ul style="margin:5px 0 0; padding-left:18px; color:var(--text-muted);">
        ${chosen.structure_officielle.map(s => `<li><strong>${cleanText(s.partie)}</strong> : ${cleanText(s.detail)}</li>`).join('')}
      </ul>
    `;
  });

  const ciblageSel = root.querySelector('#sel-apc-ciblage');
  const chapSel = root.querySelector('#sel-apc-chapter');
  ciblageSel?.addEventListener('change', () => {
    if (chapSel) chapSel.classList.toggle('hidden', ciblageSel.value !== 'chapitres');
  });

  root.querySelector('#btn-toggle-manual-exam')?.addEventListener('click', () => {
    state.showManualExamForm = !state.showManualExamForm;
    renderCompositionStudio(root);
  });

  root.querySelector('#btn-import-exam-url')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const urlVal = root.querySelector('#inp-manual-url')?.value?.trim();
    if (!urlVal) return showToast('Colle une URL https:// complète.');
    btn.disabled = true;
    btn.textContent = 'Importation…';
    try {
      const imp = await api('/api/epreuves/importer-url', {
        method: 'POST',
        body: JSON.stringify({ url: urlVal, matiere: root.querySelector('#inp-manual-matiere')?.value || 'Annale en ligne' })
      });
      state.generatedPreviewExam = imp.epreuve;
      state.showManualExamForm = false;
      showToast('Annale importée avec succès.');
      await loadAndRenderComposition(root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Importer l'URL";
    }
  });

  const saveManualExam = async (explainImmediately = false) => {
    const enonceVal = root.querySelector('#inp-manual-enonce')?.value?.trim();
    const titreVal = root.querySelector('#inp-manual-titre')?.value?.trim() || 'Épreuve envoyée par l’élève';
    const matiereVal = root.querySelector('#inp-manual-matiere')?.value?.trim() || 'Épreuve libre';
    if (!enonceVal || enonceVal.length < 20) return showToast('Colle l’énoncé complet de ton épreuve.');
    const imp = await api('/api/epreuves', {
      method: 'POST',
      body: JSON.stringify({ titre: titreVal, matiere: matiereVal, enonce: enonceVal })
    });
    state.generatedPreviewExam = imp.epreuve;
    state.showManualExamForm = false;
    await loadAndRenderComposition(root);
    if (explainImmediately && imp.epreuve?.id) {
      await requestStepByStepCorrectionForExam(imp.epreuve.id, root);
    }
  };
  root.querySelector('#btn-save-manual-explain')?.addEventListener('click', () => saveManualExam(true));
  root.querySelector('#btn-save-manual-compose')?.addEventListener('click', () => saveManualExam(false));

  root.querySelector('#btn-explain-selected-exam')?.addEventListener('click', async e => {
    const selId = Number(root.querySelector('#sel-epreuve')?.value);
    if (!selId) return showToast('Sélectionne ou envoie d’abord une épreuve.');
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Résolution au tableau…';
    try {
      await requestStepByStepCorrectionForExam(selId, root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#btn-explain-generated-now')?.addEventListener('click', async e => {
    if (!previewEp?.id) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Résolution au tableau…';
    try {
      await requestStepByStepCorrectionForExam(previewEp.id, root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#btn-view-graded-board')?.addEventListener('click', async e => {
    if (!shownGraded?.epreuve_id) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      if (shownGraded.corrige_detaille) {
        state.activeBoardExamId = shownGraded.epreuve_id;
        state.activeBoardCorrige = shownGraded.corrige_detaille;
        renderCompositionStudio(root);
        root.querySelector('#human-board-container')?.scrollIntoView({ behavior: 'smooth' });
      } else {
        await requestStepByStepCorrectionForExam(shownGraded.epreuve_id, root);
      }
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelectorAll('[data-preset-min]').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = Number(btn.dataset.presetMin) || 120;
      state.customCompMinutes = m;
      const inp = root.querySelector('#inp-comp-duree-min');
      if (inp) inp.value = String(m);
      root.querySelectorAll('[data-preset-min]').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  root.querySelector('#inp-comp-duree-min')?.addEventListener('input', e => {
    const val = Math.min(300, Math.max(5, Number(e.target.value) || 60));
    state.customCompMinutes = val;
    root.querySelectorAll('[data-preset-min]').forEach(b => b.classList.toggle('active', Number(b.dataset.presetMin) === val));
  });

  root.querySelector('#inp-comp-pays')?.addEventListener('change', async e => {
    const pVal = String(e.target.value || '').trim() || 'Cameroun';
    await api('/api/utilisateur/profil', { method: 'POST', body: JSON.stringify({ pays: pVal }) });
    if (state.accueil?.utilisateur) state.accueil.utilisateur.pays = pVal;
    showToast(`Pays sélectionné : ${pVal}`);
    renderCompositionStudio(root);
  });

  root.querySelectorAll('[data-comp-tab]').forEach(tabBtn => {
    tabBtn.addEventListener('click', () => {
      state.compTab = tabBtn.dataset.compTab;
      renderCompositionStudio(root);
    });
  });

  root.querySelector('#btn-fallback-generate-exam')?.addEventListener('click', () => {
    state.compTab = 'generer';
    renderCompositionStudio(root);
    root.querySelector('#btn-gen-apc-epreuve')?.click();
  });

  root.querySelector('#chk-comp-concours')?.addEventListener('change', e => {
    state.compModeConcours = Boolean(e.target.checked);
  });

  root.querySelector('#btn-start-generated-now')?.addEventListener('click', async () => {
    if (!previewEp) return;
    const customMin = Number(root.querySelector('#inp-comp-duree-min')?.value || state.customCompMinutes || previewEp.duree_recommandee_min || 120);
    const modeConcours = Boolean(root.querySelector('#chk-comp-concours')?.checked ?? state.compModeConcours);
    const res = await api('/api/compositions/demarrer', {
      method: 'POST',
      body: JSON.stringify({ epreuve_id: previewEp.id, duree_minutes: customMin, mode_concours: modeConcours })
    });
    state.compPaused = false;
    state.compPausedRemainingS = null;
    state.generatedPreviewExam = null;
    state.activeComp = res.composition;
    await loadAndRenderComposition(root);
  });

  root.querySelector('#form-launch-4h')?.addEventListener('submit', async e => {
    e.preventDefault();
    const epreuve_id = Number(root.querySelector('#sel-epreuve').value);
    if (!epreuve_id) return showToast('Importe ou génère d’abord une épreuve.');
    const duree_minutes = Math.min(300, Math.max(5, Number(root.querySelector('#inp-comp-duree-min')?.value || 180)));
    const mode_concours = Boolean(root.querySelector('#chk-comp-concours')?.checked ?? state.compModeConcours);
    state.compModeConcours = mode_concours;
    const res = await api('/api/compositions/demarrer', { method: 'POST', body: JSON.stringify({ epreuve_id, duree_minutes, mode_concours }) });
    state.compPaused = false;
    state.compPausedRemainingS = null;
    state.generatedPreviewExam = null;
    state.activeComp = res.composition;
    await loadAndRenderComposition(root);
  });

  root.querySelector('#btn-gen-apc-epreuve')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const protoId = root.querySelector('#sel-apc-proto')?.value || 'proto_minesec_apc_sciences';
    const modeCiblage = root.querySelector('#sel-apc-ciblage')?.value || 'faibles';
    const chVal = root.querySelector('#sel-apc-chapter')?.value;
    const classeNiveau = root.querySelector('#inp-apc-niveau')?.value?.trim() || '';
    const pays = root.querySelector('#inp-comp-pays')?.value?.trim() || state.accueil?.utilisateur?.pays || 'Cameroun';
    const targetCoursId = state.activeCoursId || state.bibliotheque.cours[0]?.id;
    if (!targetCoursId) return showToast('Importe d’abord un document de cours.');
    btn.disabled = true;
    btn.textContent = 'Génération & Audit 20/20…';
    try {
      const genRes = await api('/api/epreuves/generer-apc', {
        method: 'POST',
        body: JSON.stringify({
          cours_id: targetCoursId,
          prototype_id: protoId,
          mode_ciblage: modeCiblage,
          notion_ids: modeCiblage === 'chapitres' && chVal ? [Number(chVal)] : [],
          classe_niveau: classeNiveau,
          pays,
          langue: state.lang
        })
      });
      state.generatedPreviewExam = genRes.epreuve || null;
      sensory.playEarcon('success');
      showToast(`Épreuve prête (${genRes.audit?.score_conformite ?? 100}% conforme) : démarrer ou corriger étape par étape.`);
      await loadAndRenderComposition(root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#btn-search-online-exams')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Recherche officielle…';
    const pays = root.querySelector('#inp-comp-pays')?.value?.trim() || state.accueil?.utilisateur?.pays || 'Cameroun';
    try {
      const res = await api('/api/epreuves/rechercher-en-ligne', {
        method: 'POST',
        body: JSON.stringify({
          matiere: root.querySelector('#inp-online-matiere')?.value || 'Physique',
          niveau: root.querySelector('#inp-online-niveau')?.value || 'Terminale',
          theme: root.querySelector('#inp-online-theme')?.value || '',
          pays,
          langue: state.lang
        })
      });
      state.onlineExamResults = res.epreuves_en_ligne || [];
      state.onlineSearchMeta = {
        official_found: Boolean(res.official_found),
        fallback_recommended: Boolean(res.fallback_recommended),
        pays
      };
      renderCompositionStudio(root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelectorAll('[data-online-compose], [data-online-explain]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.onlineCompose ?? btn.dataset.onlineExplain);
      const item = state.onlineExamResults[idx];
      if (!item?.enonce_complet) return;
      const explainOnly = btn.hasAttribute('data-online-explain');
      const imp = await api('/api/epreuves', {
        method: 'POST',
        body: JSON.stringify({
          titre: `${item.titre} (${item.source_nom})`,
          matiere: item.matiere || item.niveau || 'Annale officielle',
          enonce: item.enonce_complet
        })
      });
      if (explainOnly) {
        await loadAndRenderComposition(root);
        await requestStepByStepCorrectionForExam(imp.epreuve.id, root);
      } else {
        const res = await api('/api/compositions/demarrer', {
          method: 'POST',
          body: JSON.stringify({ epreuve_id: imp.epreuve.id, duree_minutes: item.duree_minutes || 120 })
        });
        state.activeComp = res.composition;
        await loadAndRenderComposition(root);
      }
    });
  });

  root.querySelector('#comp-import-pdf')?.addEventListener('change', async e => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const isImg = /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name) || f.type.startsWith('image/');
    try {
      let imp;
      if (isImg) {
        showToast('Lecture Vision OCR de ta photo d’épreuve / corrigé…');
        const { base64 } = await compressImageFileToJpeg(f, 1600, 0.86);
        imp = await api('/api/epreuves/importer-photo', {
          method: 'POST',
          body: JSON.stringify({
            titre: f.name.replace(/\.[^.]+$/, ''),
            matiere: 'Épreuve photo élève',
            image_base64: base64,
            langue: state.lang
          })
        });
      } else {
        showToast('Lecture du sujet PDF…');
        const { pages } = await extractFilePages(f);
        imp = await api('/api/epreuves', {
          method: 'POST',
          body: JSON.stringify({
            titre: f.name.replace(/\.[^.]+$/, ''),
            matiere: 'Épreuve importée',
            enonce: pages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n')
          })
        });
      }
      state.generatedPreviewExam = imp.epreuve || null;
      await loadAndRenderComposition(root);
      showToast('Épreuve ajoutée : tu peux composer dessus ou lancer le Corrigé étape par étape.');
    } catch (err) {
      showToast(err.message);
    }
  });

  root.querySelector('#btn-debrief-tutor')?.addEventListener('click', () => {
    if (!shownGraded) return;
    state.view = 'etude';
    renderApp().then(() => {
      askNeuroCognitiveTutor(`Analysons ma copie (${shownGraded.correction?.note_sur_20}/20) sur « ${shownGraded.titre_epreuve} » étape par étape.`, false);
    });
  });
}

function renderGradedSplitView(comp) {
  const { icon, cleanText, escapeHtml, sanitizeLatexText } = _compCtx;
  const c = comp.correction || {};
  const noteVal = Number(c.note_sur_20 ?? 0);
  const noteTone = noteVal >= 12 ? 'green' : noteVal >= 8 ? 'blue' : 'amber';
  const apc = c.grille_apc || null;
  const apcRows = apc
    ? [apc.pertinence, apc.correction_outils, apc.coherence, apc.perfectionnement].filter(Boolean)
    : [];
  const copyGallery = Array.isArray(comp.copies_images_dataurls) && comp.copies_images_dataurls.length
    ? comp.copies_images_dataurls
    : (comp.copie_image_dataurl ? [comp.copie_image_dataurl] : []);
  const safeCopyGallery = copyGallery.filter(u => /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(String(u || '')));

  return `
    <div id="graded-split-root" class="bento-grid-2">
      <section class="card">
        <div class="section-label">
          <span>Compte rendu de correction</span>
          <span class="subtle-badge ${noteTone}">${noteVal} / 20</span>
        </div>
        <div style="font-weight:600; margin-bottom:10px;">${cleanText(comp.titre_epreuve)}</div>

        ${apcRows.length ? `
          <div style="margin-bottom:14px; padding:10px 12px; border-radius:10px; background:var(--bg-muted); border:1px solid var(--border);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
              <strong style="font-size:12.5px;">Grille officielle APC (4 critères)</strong>
              <span class="subtle-badge ${apc.regle_deux_tiers_validee ? 'green' : 'amber'}">
                Règle des 2/3 : ${apc.regle_deux_tiers_validee ? `Acquise (${apc.minimaux_valides}/3 minimaux)` : `Non acquise (${apc.minimaux_valides}/3 minimaux)`}
              </span>
            </div>
            ${apcRows.map(row => {
              const pct = Math.min(100, Math.max(0, Math.round((Number(row.note || 0) / Math.max(1, Number(row.max || 1))) * 100)));
              return `
                <div style="margin-bottom:7px;">
                  <div style="display:flex; justify-content:space-between; font-size:12px; gap:8px;">
                    <span>${cleanText(row.critere)}</span>
                    <strong>${Number(row.note).toFixed(1)} / ${row.max}</strong>
                  </div>
                  <div class="prog-bar" style="margin:3px 0;"><div class="prog-fill ${pct >= 67 ? 'green' : 'blue'}" style="width:${Math.max(2, pct)}%"></div></div>
                  <div style="font-size:11px; color:var(--text-muted);">${cleanText(sanitizeLatexText(row.appreciation))}</div>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}

        ${(c.bareme || []).map(b => {
          const m = String(b).match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
          const pct = m && Number(m[2]) > 0
            ? Math.min(100, Math.max(0, Math.round((Number(m[1].replace(',', '.')) / Number(m[2].replace(',', '.'))) * 100)))
            : Math.round((noteVal / 20) * 100);
          return `
            <div style="margin-bottom:10px;">
              <div style="font-size:12.5px; margin-bottom:4px; line-height:1.5;">${cleanText(sanitizeLatexText(b))}</div>
              <div class="prog-bar"><div class="prog-fill blue" style="width:${Math.max(2, pct)}%"></div></div>
            </div>
          `;
        }).join('')}

        <div style="font-size:12px; font-weight:600; margin:12px 0 6px;">Points maîtrisés</div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${(c.points_forts || []).map(pf => `<span class="subtle-badge green">${cleanText(sanitizeLatexText(pf))}</span>`).join('')}
        </div>

        <div style="font-size:12px; font-weight:600; margin:12px 0 6px;">Critères / Axes à corriger</div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${(c.erreurs_types || []).map(er => `<span class="subtle-badge amber">${cleanText(sanitizeLatexText(er))}</span>`).join('')}
        </div>

        <ol style="margin:12px 0 14px; padding-left:18px; font-size:13px; line-height:1.65;">
          ${(c.conseils || []).map(cs => `<li>${cleanText(sanitizeLatexText(cs))}</li>`).join('')}
        </ol>

        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn-accent btn-sm" id="btn-view-graded-board">${icon('sparkles', 13)} Voir le Corrigé Tableau Humain complet</button>
          <button type="button" class="btn-outline btn-sm" id="btn-debrief-tutor">Reprendre les erreurs avec le tuteur</button>
        </div>
      </section>

      <section class="card">
        <div class="section-label"><span>Copie remise${safeCopyGallery.length ? ` (${safeCopyGallery.length} page(s))` : ''}</span></div>
        ${safeCopyGallery.length ? `
          <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:10px;">
            ${safeCopyGallery.map((imgUrl, idx) => `<img src="${escapeHtml(imgUrl)}" alt="Copie page ${idx + 1}" style="width:100%; border-radius:8px;" />`).join('')}
          </div>
        ` : ''}
        ${c.transcription_extrait ? `<div style="font-size:12.5px; padding:8px 10px; border-radius:6px; background:var(--bg-muted); margin-bottom:10px; line-height:1.55;"><strong>Lecture Vision :</strong> ${cleanText(sanitizeLatexText(c.transcription_extrait))}</div>` : ''}
        <div class="copy-sheet">
          <div style="white-space:pre-wrap;">${cleanText(sanitizeLatexText(comp.copie_texte))}</div>
        </div>
      </section>
    </div>
  `;
}
