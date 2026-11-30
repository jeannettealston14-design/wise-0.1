// Studios Planning Hebdomadaire FSRS-6, Bibliothèque Documents & Calibrage Cognitif
const _workCtx = {};

// ================= 6. PLANNING HEBDOMADAIRE PERSISTANT, EXAMENS & AUTO-PLANIFICATEUR FSRS-6 =================
export async function renderEditablePlanning(root, ctx = _workCtx) {
  if (ctx) Object.assign(_workCtx, ctx);
  const { state, api, icon, cleanText, escapeHtml, showToast, saveCustomSchedule, callGeminiFromBrowser, buildLanguageDirective, renderApp } = _workCtx;
  const days = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  const allTimes = [...new Set([...state.scheduleHours, ...state.schedule.map(s => s.time)])].sort();
  const subjects = state.bibliotheque.dossiers.length
    ? state.bibliotheque.dossiers.map(d => d.nom)
    : ['Physique', 'Mathématiques'];
  const mechanisms = [
    'Étude PDF',
    'Fiche visuelle',
    'Dossier cognitif',
    'Exercices progressifs',
    'Cartes FSRS',
    'Quiz diagnostique',
    'Composition'
  ];

  const syncScheduleRemote = async () => {
    saveCustomSchedule(state.schedule);
    await api('/api/planning', {
      method: 'POST',
      body: JSON.stringify({ slots: state.schedule })
    }).catch(() => {});
  };

  const todayMs = Date.now();
  const exams = state.planningExams || [];

  root.innerHTML = `
    <div class="page-wrap">
      <div class="bento-grid-2" style="margin-bottom:16px;">
        <section class="card">
          <div class="section-label">
            <span>${icon('calendar', 13)} Construire mon planning de la semaine</span>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn-accent btn-xs" id="btn-auto-fsrs-plan">${icon('sparkles', 12)} Auto-planifier FSRS</button>
              <button type="button" class="btn-outline btn-xs" id="plan-clear-all">Vider</button>
            </div>
          </div>
          <form id="form-add-slot" style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
            <label class="field" style="min-width:95px;">
              <span>Jour</span>
              <select id="plan-day">
                ${days.map(d => `<option value="${d}">${d}</option>`).join('')}
              </select>
            </label>
            <label class="field" style="min-width:95px;">
              <span>Horaire</span>
              <input id="plan-time" type="time" value="16:00" required />
            </label>
            <label class="field" style="flex:1; min-width:130px;">
              <span>Matière ou objectif</span>
              <input id="plan-subj" type="text" list="plan-subj-list" value="${cleanText(subjects[0] || 'Physique')}" placeholder="Ex : Physique Chapitre 3" required />
              <datalist id="plan-subj-list">
                ${subjects.map(s => `<option value="${cleanText(s)}"></option>`).join('')}
              </datalist>
            </label>
            <label class="field" style="flex:1; min-width:145px;">
              <span>Mécanisme cognitif</span>
              <select id="plan-mech">
                ${mechanisms.map(m => `<option value="${m}">${m}</option>`).join('')}
              </select>
            </label>
            <button type="submit" class="btn-primary btn-sm">${icon('plus', 13)} Ajouter</button>
          </form>
        </section>

        <section class="card">
          <div class="section-label">
            <span>${icon('clock', 13)} Échéances d'examens & Compte à rebours (${exams.length})</span>
          </div>
          <form id="form-add-exam" style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
            <label class="field" style="flex:1; min-width:120px;">
              <span>Matière</span>
              <input id="ex-matiere-inp" type="text" value="${cleanText(subjects[0] || 'Physique')}" required />
            </label>
            <label class="field" style="min-width:135px;">
              <span>Date examen</span>
              <input id="ex-date-inp" type="date" required />
            </label>
            <button type="submit" class="btn-outline btn-sm">${icon('plus', 12)} Échéance</button>
          </form>
          <div>
            ${exams.length === 0
              ? `<div style="font-size:12px; color:var(--text-muted); margin-top:10px;">Aucune échéance configurée — ajoute une date pour prioriser tes créneaux.</div>`
              : exams.map(ex => {
                  const diffDays = Math.ceil((new Date(`${ex.date_examen}T12:00:00Z`).getTime() - todayMs) / 86400000);
                  const badgeTxt = diffDays > 0 ? `J-${diffDays}` : diffDays === 0 ? "Aujourd'hui" : 'Passé';
                  return `
                    <div class="exam-countdown-row">
                      <div>
                        <strong>${cleanText(ex.matiere)}</strong>
                        <span style="font-size:11.5px; color:var(--text-muted); margin-left:6px;">${escapeHtml(ex.date_examen)}</span>
                      </div>
                      <div style="display:flex; gap:6px; align-items:center;">
                        <span class="subtle-badge ${diffDays <= 7 && diffDays >= 0 ? 'amber' : 'blue'}">${badgeTxt}</span>
                        <button type="button" class="icon-btn-sm" data-del-exam="${ex.id}" title="Supprimer">${icon('x', 11)}</button>
                      </div>
                    </div>
                  `;
                }).join('')
            }
          </div>
        </section>
      </div>

      <section class="card">
        <div class="section-label">
          <span>Grille interactive (clique sur + pour ajouter ou sur une séance pour l'ouvrir)</span>
          <span class="subtle-badge">${state.schedule.filter(s => s.done).length} / ${state.schedule.length} effectuées</span>
        </div>

        <div class="week-grid">
          <div></div>
          ${days.map(d => `<div style="text-align:center; font-weight:600; font-size:11.5px; color:var(--text-muted);">${d}</div>`).join('')}

          ${allTimes.map(time => `
            <div style="font-size:11px; color:var(--text-muted); padding-top:14px; font-variant-numeric:tabular-nums;">${escapeHtml(time)}</div>
            ${days.map(day => {
              const slot = state.schedule.find(s => s.day === day && s.time === time);
              if (!slot) {
                return `
                  <button type="button" class="cal-slot empty-slot" data-empty-day="${day}" data-empty-time="${escapeHtml(time)}" title="Ajouter un créneau ${day} ${escapeHtml(time)}">
                    ${icon('plus', 12)}
                  </button>
                `;
              }
              return `
                <div class="cal-slot ${slot.done ? 'done-slot' : 'active-slot'}">
                  <div data-open-slot="${slot.id}">
                    <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${cleanText(slot.subject)}</div>
                    <div style="font-size:10.5px; color:var(--text-muted);">${cleanText(slot.mechanism)}</div>
                  </div>
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
                    <button type="button" class="icon-btn-sm" data-toggle-done="${slot.id}" title="Marquer fait / à faire" style="width:18px; height:18px;">
                      ${icon('checkCircle', 12)}
                    </button>
                    <button type="button" class="icon-btn-sm" data-del-slot="${slot.id}" title="Retirer" style="width:18px; height:18px;">
                      ${icon('x', 11)}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          `).join('')}
        </div>
      </section>
    </div>
  `;

  root.querySelector('#btn-auto-fsrs-plan')?.addEventListener('click', async () => {
    const res = await api('/api/planning/auto-fsrs', { method: 'POST', body: JSON.stringify({ budget_minutes: 90 }) });
    state.schedule = res.slots || [];
    saveCustomSchedule(state.schedule);
    sensory.playEarcon('success');
    showToast('Planning généré selon vos cartes FSRS dues, erreurs actives et examens.');
    await renderEditablePlanning(root);
  });

  root.querySelector('#form-add-exam')?.addEventListener('submit', async e => {
    e.preventDefault();
    const matiere = root.querySelector('#ex-matiere-inp').value.trim();
    const date_examen = root.querySelector('#ex-date-inp').value;
    if (!matiere || !date_examen) return;
    const res = await api('/api/examens', { method: 'POST', body: JSON.stringify({ matiere, date_examen }) });
    if (res.examen) state.planningExams = [...(state.planningExams || []), res.examen];
    sensory.playEarcon('success');
    showToast(`Examen ajouté : ${matiere} (${date_examen}).`);
    await renderEditablePlanning(root);
  });

  root.querySelectorAll('[data-del-exam]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delExam);
      await api(`/api/examens/${id}`, { method: 'DELETE' });
      state.planningExams = (state.planningExams || []).filter(x => x.id !== id);
      await renderEditablePlanning(root);
    });
  });

  root.querySelector('#form-add-slot')?.addEventListener('submit', async e => {
    e.preventDefault();
    const day = root.querySelector('#plan-day').value;
    const time = root.querySelector('#plan-time').value || '16:00';
    const subject = root.querySelector('#plan-subj').value.trim();
    const mechanism = root.querySelector('#plan-mech').value;
    if (!subject) return;

    state.schedule = state.schedule.filter(s => !(s.day === day && s.time === time));
    state.schedule.push({ id: `s_${Date.now()}`, day, time, subject, mechanism, done: false });
    await syncScheduleRemote();
    await renderEditablePlanning(root);
    showToast(`Créneau ajouté (${day} à ${time}).`);
  });

  root.querySelectorAll('[data-empty-day]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const day = btn.dataset.emptyDay;
      const time = btn.dataset.emptyTime;
      const subj = root.querySelector('#plan-subj').value.trim() || subjects[0] || 'Révision';
      const mech = root.querySelector('#plan-mech').value;
      state.schedule.push({ id: `s_${Date.now()}`, day, time, subject: subj, mechanism: mech, done: false });
      await syncScheduleRemote();
      await renderEditablePlanning(root);
    });
  });

  root.querySelectorAll('[data-toggle-done]').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      const s = state.schedule.find(x => x.id === btn.dataset.toggleDone);
      if (s) {
        s.done = !s.done;
        await syncScheduleRemote();
        await renderEditablePlanning(root);
      }
    });
  });

  root.querySelectorAll('[data-del-slot]').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      state.schedule = state.schedule.filter(x => x.id !== btn.dataset.delSlot);
      await syncScheduleRemote();
      await renderEditablePlanning(root);
    });
  });

  root.querySelectorAll('[data-open-slot]').forEach(el => {
    el.addEventListener('click', () => {
      const s = state.schedule.find(x => x.id === el.dataset.openSlot);
      if (!s) return;
      if (s.cours_id) state.activeCoursId = Number(s.cours_id);
      if (s.notion_id) state.activeNotionId = Number(s.notion_id);
      if (s.mechanism === 'Fiche visuelle') { state.view = 'fiches'; state.fichesMode = 'visuelles'; }
      else if (s.mechanism === 'Dossier cognitif') { state.view = 'fiches'; state.fichesMode = 'dossiers'; }
      else if (s.mechanism === 'Cartes FSRS') { state.view = 'fiches'; state.fichesMode = 'fsrs'; }
      else if (s.mechanism === 'Exercices progressifs') { state.view = 'exercices'; state.exoMode = 'progression'; }
      else if (s.mechanism === 'Quiz diagnostique') { state.view = 'exercices'; state.exoMode = 'quiz'; }
      else if (s.mechanism === 'Composition') { state.view = 'composition'; }
      else { state.view = 'etude'; state.readerTab = 'cours'; }
      renderApp();
    });
  });

  root.querySelector('#plan-clear-all')?.addEventListener('click', async () => {
    state.schedule = [];
    await syncScheduleRemote();
    await renderEditablePlanning(root);
  });
}

// ================= 7. DOCUMENTS PDF & IMAGES OCR =================
export function renderBibliotheque(root, ctx = _workCtx) {
  if (ctx) Object.assign(_workCtx, ctx);
  const { state, api, icon, cleanText, escapeHtml, showToast, refreshCoreData, renderApp, openUploadModal, executeResetAllCourses } = _workCtx;
  const { dossiers, cours } = state.bibliotheque;
  const qNorm = String(state.bibQuery || '').toLowerCase().trim();
  const baseCours = state.activeDossierId ? cours.filter(c => c.dossier_id === state.activeDossierId) : cours;
  const shownCours = qNorm
    ? baseCours.filter(c => c.titre.toLowerCase().includes(qNorm) || (c.matiere_detectee || '').toLowerCase().includes(qNorm))
    : baseCours;

  root.innerHTML = `
    <div class="page-wrap">
      <div class="bento-grid-2">
        <section class="card">
          <div class="section-label">
            <span>${icon('library', 13)} Documents indexés (${shownCours.length})</span>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
              <input type="search" id="bib-filter-inp" value="${escapeHtml(state.bibQuery || '')}" placeholder="Filtrer…" style="padding:4px 9px; border-radius:7px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:12px;" />
              ${cours.length ? `<button type="button" id="btn-reset-all-courses" class="btn-outline btn-xs" style="color:var(--red,#dc2626); border-color:var(--red-border,#dc2626);" title="Supprimer tous les cours pour repartir à zéro">${icon('x', 11)} Tout réinitialiser</button>` : ''}
            </div>
          </div>
          ${state.confirmResetAll && cours.length ? `
            <div class="danger-confirm-bar">
              <span><strong>Confirmer ?</strong> Supprimer définitivement les ${cours.length} cours, fiches et quiz associés pour repartir sur de nouveaux documents.</span>
              <div style="display:flex; gap:6px;">
                <button type="button" id="btn-cancel-reset-all" class="btn-outline btn-xs">Annuler</button>
                <button type="button" id="btn-confirm-reset-all" class="btn-primary btn-xs" style="background:var(--red,#dc2626); border-color:var(--red,#dc2626);">Confirmer la suppression des ${cours.length} cours</button>
              </div>
            </div>
          ` : ''}
          ${shownCours.length === 0
            ? `<div style="font-size:13px; color:var(--text-muted); padding:10px 0;">Aucun document correspondant.</div>`
            : shownCours.map(c => {
                const d = dossiers.find(x => x.id === c.dossier_id);
                return `
                  <div class="list-row">
                    <div style="display:flex; align-items:flex-start; gap:10px; min-width:0;">
                      <span style="color:var(--text-muted); margin-top:2px;">${icon('fileText', 16)}</span>
                      <div style="min-width:0;">
                        <div style="font-weight:500;">${cleanText(c.titre)}</div>
                        <div style="font-size:11.5px; color:var(--text-muted);">
                          ${cleanText(d?.nom || 'Cours')} • ${c.nb_pages} page(s) • ${c.nb_notions} chapitre(s) • ${c.maitrise_pct || 0}%
                        </div>
                      </div>
                    </div>
                    <div style="display:flex; gap:6px; flex-shrink:0;">
                      <button type="button" class="btn-outline btn-sm" data-bib-fiches="${c.id}">Fiches</button>
                      <button type="button" class="btn-primary btn-sm" data-bib-open="${c.id}">Étudier</button>
                      <button type="button" class="btn-outline btn-xs" data-bib-del="${c.id}" title="Supprimer">${icon('x', 11)}</button>
                    </div>
                  </div>
                `;
              }).join('')
          }
        </section>

        <section class="card" style="display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; border-style:dashed; cursor:pointer;" id="bib-big-drop">
          <div style="color:var(--text-muted); margin-bottom:8px;">${icon('uploadCloud', 28)}</div>
          <div style="font-weight:600; margin-bottom:4px;">Ajouter un PDF ou une photo de cours</div>
          <div style="font-size:12.5px; color:var(--text-muted); max-width:340px; margin-bottom:14px;">Manuels PDF (natifs ou scannés OCR Vision), photos de tableau/cahier ou texte jusqu'à 200 pages.</div>
          <button type="button" class="btn-primary btn-sm">Choisir un fichier ou photo</button>
        </section>
      </div>
    </div>
  `;

  root.querySelector('#bib-filter-inp')?.addEventListener('input', e => {
    state.bibQuery = e.target.value;
    renderBibliotheque(root);
    const inp = root.querySelector('#bib-filter-inp');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  });
  root.querySelector('#bib-big-drop')?.addEventListener('click', openUploadModal);
  root.querySelectorAll('[data-bib-open]').forEach(b => b.addEventListener('click', () => {
    state.activeCoursId = Number(b.dataset.bibOpen);
    state.activeCoursData = null;
    state.readerTab = 'cours';
    state.view = 'etude';
    renderApp();
  }));
  root.querySelectorAll('[data-bib-fiches]').forEach(b => b.addEventListener('click', () => {
    state.activeCoursId = Number(b.dataset.bibFiches);
    state.activeCoursData = null;
    state.view = 'fiches';
    renderApp();
  }));
  root.querySelector('#btn-reset-all-courses')?.addEventListener('click', () => {
    state.confirmResetAll = true;
    renderBibliotheque(root);
  });
  root.querySelector('#btn-cancel-reset-all')?.addEventListener('click', () => {
    state.confirmResetAll = false;
    renderBibliotheque(root);
  });
  root.querySelector('#btn-confirm-reset-all')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    await executeResetAllCourses();
  });

  root.querySelectorAll('[data-bib-del]').forEach(b => b.addEventListener('click', async () => {
    const id = Number(b.dataset.bibDel);
    await api(`/api/cours/${id}`, { method: 'DELETE' });
    if (state.activeCoursId === id) {
      state.activeCoursId = null;
      state.activeCoursData = null;
    }
    await refreshCoreData();
    renderBibliotheque(root);
    showToast('Document retiré de la bibliothèque.');
  }));
}

// ================= 8. CALIBRAGE ÂGE / PALIER COGNITIF (1->5), PROTOCOLES SCIENTIFIQUES & CLÉ GEMINI =================
export async function renderCognitiveAndSettings(root, ctx = _workCtx) {
  if (ctx) Object.assign(_workCtx, ctx);
  const { state, api, icon, cleanText, escapeHtml, showToast, t, AGE_BRACKETS, COGNITIVE_TIERS, COGNITIVE_PHASES, PROVEN_RESEARCH_PROTOCOLS, SUPPORTED_LANGUAGES, GEMINI_VOICE_PRESETS, saveLearnerCalibration, syncTopbarCalibrationBadge, applyUILanguage, getLanguageMeta, openOnboardingWizard, getOnboardingCtx, clearCachedKeyConfig, callGeminiFromBrowser, buildLanguageDirective, stripKeyboardEmojis, sensory, refreshCoreData, renderApp, populateVoicePicker } = _workCtx;
  const sante = await api('/api/sante');

  root.innerHTML = `
    <div class="page-wrap">
      <!-- Calibrage temps réel Âge & Palier de raisonnement -->
      <section class="card" style="margin-bottom:16px;">
        <div class="section-label">
          <span>${icon('sliders', 13)} Calibrage cognitif individuel (adaptation temps réel des explications & exercices)</span>
        </div>

        <div class="form-row-2" style="margin-bottom:14px;">
          <label class="field">
            <span>Tranche d'âge (adapte le vocabulaire et la taille des blocs en mémoire de travail)</span>
            <select id="cal-age-sel">
              ${AGE_BRACKETS.map(a => `<option value="${a.id}" ${a.id === state.calibration.ageId ? 'selected' : ''}>${escapeHtml(a.label)} — ${escapeHtml(a.vocab)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>Palier cible d'élévation cognitive</span>
            <select id="cal-target-sel">
              ${COGNITIVE_TIERS.filter(t => t.level >= 2).map(t => `<option value="${t.level}" ${t.level === state.calibration.targetTier ? 'selected' : ''}>Objectif : ${escapeHtml(t.shortLabel)}</option>`).join('')}
            </select>
          </label>
        </div>

        <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">Point de départ / Palier actuel (cliquer pour ajuster ; évolue automatiquement lors de la réussite des exercices progressifs) :</div>
        <div class="tier-stepper">
          ${COGNITIVE_TIERS.map(t => `
            <button type="button" class="tier-card ${state.calibration.currentTier === t.level ? 'active' : ''}" data-set-tier="${t.level}">
              <div style="font-weight:600; margin-bottom:3px;">Palier ${t.level}</div>
              <div style="font-size:11px; color:var(--text-muted); line-height:1.35;">${escapeHtml(t.title)}</div>
            </button>
          `).join('')}
        </div>
      </section>

      <section class="card" style="margin-bottom:16px;">
        <div class="section-label"><span>${icon('sparkles', 13)} Évolution cognitive en 4 phases fluides (interaction humaniste)</span></div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:10px;">
          ${COGNITIVE_PHASES.map(ph => `
            <div class="phase-detail-card">
              <div style="font-weight:600; font-size:13px; color:var(--accent); margin-bottom:4px;">${escapeHtml(ph.title)}</div>
              <div style="font-size:12px; color:var(--text-muted); line-height:1.5;">${escapeHtml(ph.desc)}</div>
            </div>
          `).join('')}
        </div>
      </section>

      <section class="card" style="margin-bottom:16px;">
        <div class="section-label"><span>${icon('globe', 13)} ${cleanText(t('profile_lang_title'))}</span></div>
        <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:10px;">${cleanText(t('profile_lang_hint'))}</div>
        <label class="field" style="max-width:340px;">
          <span>${cleanText(t('lang_label'))}</span>
          <select id="prof-lang-sel">
            ${SUPPORTED_LANGUAGES.map(l => `<option value="${escapeHtml(l.code)}" ${l.code === state.lang ? 'selected' : ''}>${cleanText(l.label)}</option>`).join('')}
          </select>
        </label>
      </section>

      <section class="card" style="margin-bottom:16px;">
        <div class="section-label"><span>${icon('volume2', 13)} Voix neuronale de WISE (aperçu instantané)</span></div>
        <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:10px;">Sélectionne et écoute la voix de ton tuteur avant tes séances PDF et appels vocaux.</div>
        <div style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">
          <label class="field" style="min-width:260px; flex:1; max-width:360px;">
            <span>Voix active</span>
            <select id="prof-voice-sel">
              ${(GEMINI_VOICE_PRESETS || []).map(v => `<option value="${escapeHtml(v.id)}" ${v.id === sensory.preferredVoiceURI ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}
            </select>
          </label>
          <button type="button" class="btn-outline btn-sm" id="btn-preview-profile-voice">${icon('volume2', 13)} <span>Écouter un extrait</span></button>
        </div>
      </section>

      <div class="bento-grid-2">
        <section class="card">
          <div class="section-label"><span>${icon('shieldCheck', 13)} Mécanismes scientifiques & thèses intégrés</span></div>
          ${PROVEN_RESEARCH_PROTOCOLS.map(p => `
            <div class="list-row" style="align-items:flex-start; flex-direction:column; gap:3px;">
              <div style="font-weight:600; font-size:12.5px;">${cleanText(p.mechanism)}</div>
              <div style="font-size:11px; color:var(--accent);">${cleanText(p.institution)}</div>
              <div style="font-size:12px; color:var(--text-muted);">${cleanText(p.evidence)}</div>
            </div>
          `).join('')}
        </section>

        <section class="card">
          <div class="section-label"><span>${icon('sliders', 13)} Cerveau Central WISE & Cache Cloud</span></div>
          <p style="font-size:12.5px; color:var(--text-muted); line-height:1.6; margin:0 0 12px;">
            Tes réglages d’âge, de palier (1 à 5) et de langue pilotent en direct le tuteur, les fiches et les épreuves. Tous les modules alimentent le Cerveau Central.
          </p>
          ${state.brainSnapshot ? `
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px; margin-bottom:14px;">
              <div class="formula-item">
                <div style="font-size:11px; color:var(--text-muted);">Préparation</div>
                <div style="font-size:16px; font-weight:700;">${state.brainSnapshot.readiness_score}%</div>
              </div>
              <div class="formula-item">
                <div style="font-size:11px; color:var(--text-muted);">Erreurs actives</div>
                <div style="font-size:16px; font-weight:700;">${state.brainSnapshot.open_errors_count}</div>
              </div>
              <div class="formula-item">
                <div style="font-size:11px; color:var(--text-muted);">Cache sémantique</div>
                <div style="font-size:16px; font-weight:700;">${state.brainSnapshot.cache_stats?.entries || 0} • ${state.brainSnapshot.cache_stats?.hit_rate_pct || 0}%</div>
              </div>
            </div>
          ` : ''}
          <details class="dev-accordion">
            <summary>Paramètres avancés (Développeur • Moteur IA local)</summary>
            <div style="font-size:12px; color:var(--text-muted); margin:10px 0;">
              Moteur actif : <strong>${cleanText(sante.type_cle)}</strong> • Modèle par défaut : <code>${cleanText(sante.modele_ia)}</code>
            </div>
            <form id="form-key-update" style="display:flex; flex-direction:column; gap:10px;">
              <label class="field">
                <span>Clé API (.env local — optionnelle si déjà configurée)</span>
                <input id="inp-new-key" type="password" placeholder="AIzaSy... ou AQ.Ab8..." />
              </label>
              <label class="field">
                <span>Modèle IA préféré</span>
                <input id="inp-new-model" type="text" value="${escapeHtml(sante.modele_ia)}" />
              </label>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="submit" class="btn-outline btn-sm">${icon('key', 13)} Enregistrer et vérifier</button>
                <button type="button" id="btn-reopen-onboarding" class="btn-outline btn-sm">${icon('sliders', 13)} Relancer l’assistant d’accueil (5 étapes)</button>
                <button type="button" id="btn-prof-reset-courses" class="btn-outline btn-sm" style="color:var(--red,#dc2626);">${icon('x', 13)} Réinitialiser mes cours</button>
              </div>
              <div id="key-test-feedback" style="font-size:12px;"></div>
            </form>
          </details>
        </section>
      </div>
    </div>
  `;

  root.querySelector('#cal-age-sel')?.addEventListener('change', e => {
    state.calibration.ageId = e.target.value;
    saveLearnerCalibration(state.calibration);
    syncTopbarCalibrationBadge();
    showToast('Calibrage d’âge mis à jour.');
  });

  root.querySelector('#cal-target-sel')?.addEventListener('change', e => {
    state.calibration.targetTier = Number(e.target.value);
    saveLearnerCalibration(state.calibration);
    syncTopbarCalibrationBadge();
    showToast(`Objectif fixé au Palier ${state.calibration.targetTier}.`);
  });

  root.querySelector('#prof-lang-sel')?.addEventListener('change', async e => {
    await applyUILanguage(e.target.value, true);
    renderApp();
    showToast(`${t('lang_label')} : ${getLanguageMeta(state.lang).label}`);
  });

  root.querySelector('#prof-voice-sel')?.addEventListener('change', e => {
    sensory.preferredVoiceURI = e.target.value;
    localStorage.setItem('ap_voice_uri', e.target.value);
    populateVoicePicker?.();
    showToast('Voix WISE mise à jour.');
  });

  root.querySelector('#btn-preview-profile-voice')?.addEventListener('click', e => {
    const btn = e.currentTarget;
    if (btn.classList.contains('playing')) {
      sensory.stopCurrentAudio();
      btn.classList.remove('playing');
      btn.innerHTML = `${icon('volume2', 13)} <span>Écouter un extrait</span>`;
      return;
    }
    const sel = root.querySelector('#prof-voice-sel');
    if (sel?.value) {
      sensory.preferredVoiceURI = sel.value;
      localStorage.setItem('ap_voice_uri', sel.value);
    }
    btn.classList.add('playing');
    btn.innerHTML = `${icon('pause', 13)} <span>Stop</span>`;
    sensory.speakStandalone('Bonjour, je suis WISE. Je t’explique ton cours pas à pas.', {
      onFinished: () => {
        if (btn.isConnected) {
          btn.classList.remove('playing');
          btn.innerHTML = `${icon('volume2', 13)} <span>Écouter un extrait</span>`;
        }
      }
    });
  });

  root.querySelectorAll('[data-set-tier]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.calibration.currentTier = Number(btn.dataset.setTier);
      if (state.calibration.targetTier < state.calibration.currentTier) {
        state.calibration.targetTier = Math.min(5, state.calibration.currentTier + 1);
      }
      saveLearnerCalibration(state.calibration);
      syncTopbarCalibrationBadge();
      renderCognitiveAndSettings(root);
      showToast(`Palier actif réglé sur ${state.calibration.currentTier}.`);
    });
  });

  root.querySelector('#btn-reopen-onboarding')?.addEventListener('click', () => {
    openOnboardingWizard(getOnboardingCtx(), { force: true });
  });
  root.querySelector('#btn-prof-reset-courses')?.addEventListener('click', () => {
    state.confirmResetAll = true;
    state.view = 'bibliotheque';
    renderApp();
  });

  root.querySelector('#form-key-update')?.addEventListener('submit', async e => {
    e.preventDefault();
    const api_key = root.querySelector('#inp-new-key').value.trim();
    const modele_ia = root.querySelector('#inp-new-model').value.trim();
    const fb = root.querySelector('#key-test-feedback');
    fb.textContent = 'Vérification auprès de Gemini…';
    const payload = { modele_ia, tester: false };
    if (api_key) payload.api_key = api_key;
    await api('/api/config/cle', { method: 'POST', body: JSON.stringify(payload) });
    clearCachedKeyConfig();
    try {
      const live = await callGeminiFromBrowser({
        systemInstruction: `Réponds en une courte phrase sobre.\n${buildLanguageDirective(state.lang)}`,
        userPrompt: 'Confirme la connexion.'
      });
      fb.style.color = 'var(--green)';
      fb.textContent = `Connecté (${live.modele}, ${live.duree_ms} ms) : ${stripKeyboardEmojis(live.rawText)}`;
      sensory.playEarcon('success');
    } catch (err) {
      fb.style.color = 'var(--amber)';
      fb.textContent = `Réponse : ${err.message}`;
    }
    await refreshCoreData();
  });
}
