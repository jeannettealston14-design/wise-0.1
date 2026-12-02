// Studios Planning Hebdomadaire FSRS-6, Bibliothèque Documents & Calibrage Cognitif
import { renderKnownProfileHtml, renderAppearanceStudioSection } from './appearance-studio.js';
import { openAuthModal } from './auth-modal.js';
const _workCtx = {};

// ================= 6. PLANNING HEBDOMADAIRE PERSISTANT, EXAMENS & AUTO-PLANIFICATEUR FSRS-6 =================
export async function renderEditablePlanning(root, ctx = _workCtx) {
  if (ctx) Object.assign(_workCtx, ctx);
  const { state, api, icon, cleanText, escapeHtml, showToast, saveCustomSchedule, callGeminiFromBrowser, buildLanguageDirective, renderApp, sensory } = _workCtx;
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

        <div class="week-grid-desktop">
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
        </div>

        <div class="week-mobile-agenda" aria-label="Agenda hebdomadaire mobile">
          ${days.map(day => {
            const daySlots = state.schedule
              .filter(s => s.day === day)
              .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
            return `
              <div class="week-mobile-day-card">
                <div class="week-mobile-day-head">
                  <strong>${day}</strong>
                  <button type="button" class="btn-outline btn-xs" data-empty-day="${day}" data-empty-time="18:00" title="Ajouter une séance ${day}">${icon('plus', 12)} Ajouter</button>
                </div>
                ${daySlots.length ? daySlots.map(slot => `
                  <div class="week-mobile-slot ${slot.done ? 'done-slot' : 'active-slot'}">
                    <div class="week-mobile-slot-body" data-open-slot="${slot.id}">
                      <span class="subtle-badge">${escapeHtml(slot.time || '16:00')}</span>
                      <div style="min-width:0;">
                        <div style="font-weight:600; font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${cleanText(slot.subject)}</div>
                        <div style="font-size:11.5px; color:var(--text-muted);">${cleanText(slot.mechanism)}</div>
                      </div>
                    </div>
                    <div style="display:flex; gap:4px; align-items:center; flex-shrink:0;">
                      <button type="button" class="icon-btn-sm" data-toggle-done="${slot.id}" title="Marquer fait / à faire">${icon('checkCircle', 13)}</button>
                      <button type="button" class="icon-btn-sm" data-del-slot="${slot.id}" title="Retirer">${icon('x', 12)}</button>
                    </div>
                  </div>
                `).join('') : '<div style="font-size:12px; color:var(--text-muted);">Aucune séance prévue.</div>'}
              </div>
            `;
          }).join('')}
        </div>
      </section>
    </div>
  `;

  root.querySelector('#btn-auto-fsrs-plan')?.addEventListener('click', async () => {
    const res = await api('/api/planning/auto-fsrs', { method: 'POST', body: JSON.stringify({ budget_minutes: 90 }) });
    state.schedule = res.slots || [];
    saveCustomSchedule(state.schedule);
    sensory?.playEarcon?.('success');
    showToast('Planning généré selon vos révisions dues, erreurs actives et examens.');
    await renderEditablePlanning(root);
  });

  root.querySelector('#form-add-exam')?.addEventListener('submit', async e => {
    e.preventDefault();
    const matiere = root.querySelector('#ex-matiere-inp').value.trim();
    const date_examen = root.querySelector('#ex-date-inp').value;
    if (!matiere || !date_examen) return;
    const res = await api('/api/examens', { method: 'POST', body: JSON.stringify({ matiere, date_examen }) });
    if (res.examen) state.planningExams = [...(state.planningExams || []), res.examen];
    sensory?.playEarcon?.('success');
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

  root.querySelector('#plan-clear-all')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (btn.dataset.confirmClear !== '1') {
      btn.dataset.confirmClear = '1';
      btn.textContent = 'Confirmer ?';
      setTimeout(() => {
        if (btn.isConnected && btn.dataset.confirmClear === '1') {
          btn.dataset.confirmClear = '0';
          btn.textContent = 'Vider';
        }
      }, 3200);
      return;
    }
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

      <section class="card" id="bib-web-resources-card" style="margin-top:16px;">
        <div class="section-label">
          <span>${icon('search', 13)} Cours, épreuves, concours &amp; méthodologie APC en ligne</span>
          <span class="subtle-badge blue">Portails officiels &amp; annales</span>
        </div>
        <p style="font-size:12.5px; color:var(--text-muted); margin:6px 0 12px;">
          Recherche à la demande des cours complets, devoirs séquentiels, épreuves officielles, concours, corrigés et fiches méthodologie APC adaptés au programme de ton pays, puis importe-les dans WISE.
        </p>
        <form id="bib-web-search-form" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:8px; align-items:center;">
          <input id="bib-web-query" type="search" class="inp" style="height:36px;" value="${escapeHtml(state.bibWebQuery || '')}" placeholder="Ex: SVTEEHB Terminale D génétique, Maths Bac D, Concours ENSP..." />
          <select id="bib-web-type" class="inp" style="height:36px;" aria-label="Type de ressource">
            <option value="tout" ${(!state.bibWebType || state.bibWebType === 'tout') ? 'selected' : ''}>Tous types</option>
            <option value="cours" ${state.bibWebType === 'cours' ? 'selected' : ''}>Cours &amp; fiches</option>
            <option value="epreuve_officielle" ${state.bibWebType === 'epreuve_officielle' ? 'selected' : ''}>Examens officiels</option>
            <option value="epreuve_sequentielle" ${state.bibWebType === 'epreuve_sequentielle' ? 'selected' : ''}>Devoirs &amp; séquences</option>
            <option value="concours" ${state.bibWebType === 'concours' ? 'selected' : ''}>Concours &amp; corrigés</option>
            <option value="corrige" ${state.bibWebType === 'corrige' ? 'selected' : ''}>Corrigés &amp; barèmes</option>
            <option value="methodologie_apc" ${state.bibWebType === 'methodologie_apc' ? 'selected' : ''}>Méthode APC</option>
          </select>
          <input id="bib-web-niveau" type="text" class="inp" style="height:36px;" value="${escapeHtml(state.bibWebNiveau || state.user?.niveau || '')}" placeholder="Niveau (ex: Terminale D)" />
          <input id="bib-web-pays" type="text" list="bib-pays-list" class="inp" style="height:36px;" value="${escapeHtml(state.bibWebPays || state.user?.pays || 'Cameroun')}" placeholder="Pays" />
          <datalist id="bib-pays-list">
            <option value="Cameroun"></option>
            <option value="Sénégal"></option>
            <option value="Côte d'Ivoire"></option>
            <option value="Gabon"></option>
            <option value="Togo"></option>
            <option value="Bénin"></option>
            <option value="Burkina Faso"></option>
            <option value="Mali"></option>
            <option value="Guinée"></option>
            <option value="RDC"></option>
            <option value="Congo-Brazzaville"></option>
            <option value="Madagascar"></option>
            <option value="Maroc"></option>
            <option value="Tunisie"></option>
            <option value="Algérie"></option>
            <option value="France"></option>
            <option value="Nigeria"></option>
            <option value="Ghana"></option>
          </datalist>
          <button type="submit" id="bib-web-search-btn" class="btn-primary btn-sm" style="height:36px;">Rechercher</button>
        </form>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px;">
          <button type="button" class="btn-outline btn-xs" data-bib-preset="Cours complet SVTEEHB Terminale D Cameroun" data-bib-preset-type="cours">SVTEEHB Tle D</button>
          <button type="button" class="btn-outline btn-xs" data-bib-preset="Maths Bac D sujetexa camerecole corrigé" data-bib-preset-type="epreuve_officielle">Maths Bac D</button>
          <button type="button" class="btn-outline btn-xs" data-bib-preset="Méthodologie APC secondaire évaluation ressources compétences" data-bib-preset-type="methodologie_apc">Méthodologie APC</button>
          <button type="button" class="btn-outline btn-xs" data-bib-preset="Concours ENSP Polytechnique FMSB sujet corrigé" data-bib-preset-type="concours">Concours grandes écoles</button>
        </div>
        <div id="bib-web-results" style="margin-top:12px;">
          ${(() => {
            const resObj = state.bibWebResults;
            if (!resObj) {
              return `<div style="font-size:12px; color:var(--text-muted);">Lance une recherche pour extraire instantanément le contenu utile depuis les sites spécialisés de votre pays.</div>`;
            }
            const items = Array.isArray(resObj.ressources) ? resObj.ressources : [];
            const webLinks = Array.isArray(resObj.sources_web) ? resObj.sources_web : [];
            return `
              ${resObj.synthese_pedagogique ? `<div style="padding:8px 10px; border-radius:8px; background:var(--accent-soft); border:1px solid var(--accent-border); font-size:12.5px; margin-bottom:10px;">${escapeHtml(resObj.synthese_pedagogique)}</div>` : ''}
              ${resObj.portails_pays?.sites_annales_recommandes ? `<div style="font-size:11.5px; color:var(--text-muted); margin-bottom:8px;">Portails ciblés (${escapeHtml(resObj.portails_pays.pays)}) : ${escapeHtml(resObj.portails_pays.sites_annales_recommandes)}</div>` : ''}
              ${items.length === 0 ? `<div style="font-size:12.5px; color:var(--text-muted); margin-bottom:8px;">Aucune fiche extraite directement ; utilise les liens web vérifiés ci-dessous ou reformule ta requête.</div>` : ''}
              <div style="display:flex; flex-direction:column; gap:8px;">
                ${items.map((item, idx) => `
                  <article class="list-row" style="flex-direction:column; align-items:stretch; gap:6px;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
                      <div>
                        <strong>${cleanText(item.titre)}</strong>
                        <div style="font-size:11.5px; color:var(--text-muted);">
                          ${cleanText([item.source_nom, item.annee_session, item.pays, item.niveau].filter(Boolean).join(' • '))}
                          ${item.a_corrige ? ' • <strong style="color:var(--accent);">Corrigé inclus</strong>' : ''}
                        </div>
                      </div>
                      <span class="subtle-badge blue">${escapeHtml(item.type_ressource || 'ressource')}</span>
                    </div>
                    ${item.methodologie_apc ? `<div style="font-size:12px; padding:6px 8px; border-radius:6px; background:var(--bg-muted); border:1px solid var(--border);"><strong>Méthodologie APC :</strong> ${cleanText(item.methodologie_apc)}</div>` : ''}
                    <details>
                      <summary style="cursor:pointer; font-size:12px; font-weight:600; color:var(--accent);">Afficher l’extrait complet et le corrigé</summary>
                      <div style="font-size:12.5px; white-space:pre-wrap; margin-top:6px; line-height:1.45;">${escapeHtml(item.contenu_extrait || item.resume || '')}</div>
                      ${item.corrige_resume ? `<div style="font-size:12px; margin-top:6px; padding-top:6px; border-top:1px solid var(--border);"><strong>Corrigé / Barème :</strong> ${escapeHtml(item.corrige_resume)}</div>` : ''}
                    </details>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                      <button type="button" class="btn-primary btn-xs" data-bib-import-web="${idx}">Importer dans WISE</button>
                      ${/^https?:\/\//i.test(String(item.lien_source || '')) ? `<a href="${escapeHtml(item.lien_source)}" target="_blank" rel="noopener noreferrer" class="btn-outline btn-xs" style="text-decoration:none;">Ouvrir la source</a>` : ''}
                    </div>
                  </article>
                `).join('')}
              </div>
              ${webLinks.length ? `<div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:10px;">${webLinks.filter(w => /^https?:\/\//i.test(String(w?.lien || ''))).slice(0, 6).map(w => `<a class="subtle-badge" href="${escapeHtml(w.lien)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w.titre || 'Lien source')}</a>`).join('')}</div>` : ''}
            `;
          })()}
        </div>
      </section>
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
    if (b.dataset.confirmDel !== '1') {
      b.dataset.confirmDel = '1';
      b.textContent = 'Supprimer ?';
      b.style.color = 'var(--red, #dc2626)';
      setTimeout(() => {
        if (b.isConnected && b.dataset.confirmDel === '1') {
          b.dataset.confirmDel = '0';
          b.innerHTML = icon('x', 11);
          b.style.color = '';
        }
      }, 3200);
      return;
    }
    const id = Number(b.dataset.bibDel);
    await api(`/api/cours/${id}`, { method: 'DELETE' });
    state.visualSheetsCache = {};
    state.deepDossiersCache = {};
    state.exerciseLaddersCache = {};
    state.currentQuiz = null;
    state.quizAnswers = {};
    state.quizSubmitted = null;
    state.flashcards = [];
    if (state.activeCoursId === id) {
      state.activeCoursId = null;
      state.activeCoursData = null;
      state.activeNotionId = null;
    }
    await refreshCoreData();
    renderBibliotheque(root);
    showToast('Document retiré de la bibliothèque.');
  }));

  const runBibWebSearch = async () => {
    const query = String(root.querySelector('#bib-web-query')?.value || '').trim();
    const resource_type = String(root.querySelector('#bib-web-type')?.value || 'tout');
    const niveau = String(root.querySelector('#bib-web-niveau')?.value || '').trim();
    const pays = String(root.querySelector('#bib-web-pays')?.value || state.user?.pays || 'Cameroun').trim();
    if (query.length < 2) {
      showToast('Saisis au moins 2 caractères pour lancer la recherche en ligne.');
      return;
    }
    state.bibWebQuery = query;
    state.bibWebType = resource_type;
    state.bibWebNiveau = niveau;
    state.bibWebPays = pays;
    const btn = root.querySelector('#bib-web-search-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Recherche…'; }
    try {
      const data = await api('/api/cours/rechercher-en-ligne', {
        method: 'POST',
        body: JSON.stringify({ query, resource_type, niveau, pays })
      });
      state.bibWebResults = data;
      renderBibliotheque(root);
    } catch (err) {
      showToast(err?.message || 'Recherche en ligne indisponible.');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Rechercher'; }
    }
  };

  root.querySelector('#bib-web-search-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    await runBibWebSearch();
  });

  root.querySelectorAll('[data-bib-preset]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const qInp = root.querySelector('#bib-web-query');
      const tSel = root.querySelector('#bib-web-type');
      if (qInp) qInp.value = btn.dataset.bibPreset || '';
      if (tSel && btn.dataset.bibPresetType) tSel.value = btn.dataset.bibPresetType;
      await runBibWebSearch();
    });
  });

  root.querySelectorAll('[data-bib-import-web]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.bibImportWeb);
      const item = state.bibWebResults?.ressources?.[idx];
      if (!item) return;
      btn.disabled = true;
      btn.textContent = 'Import…';
      try {
        const textBody = [
          `# ${item.titre}`,
          item.source_nom ? `Source : ${item.source_nom}${item.annee_session ? ` (${item.annee_session})` : ''}` : '',
          item.methodologie_apc ? `\n## Méthodologie APC\n${item.methodologie_apc}` : '',
          `\n## Contenu extrait\n${item.contenu_extrait || item.resume || ''}`,
          item.corrige_resume ? `\n## Éléments de corrigé\n${item.corrige_resume}` : '',
          item.lien_source ? `\nLien source : ${item.lien_source}` : ''
        ].filter(Boolean).join('\n');
        await api('/api/cours', {
          method: 'POST',
          body: JSON.stringify({
            titre: String(item.titre || 'Ressource en ligne').slice(0, 120),
            dossier_id: 'auto',
            type_fichier: 'txt',
            pages_extraites: [{ page: 1, text: textBody.slice(0, 48000) }]
          })
        });
        await refreshCoreData();
        renderBibliotheque(root);
        showToast(`« ${item.titre} » importé en léger dans votre bibliothèque.`);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Importer dans WISE';
        showToast(err?.message || 'Import impossible.');
      }
    });
  });
}

// ================= 8. CALIBRAGE ÂGE / PALIER COGNITIF (1->5), PROTOCOLES SCIENTIFIQUES & CLÉ GEMINI =================
export async function renderCognitiveAndSettings(root, ctx = _workCtx) {
  if (ctx) Object.assign(_workCtx, ctx);
  const { state, api, icon, cleanText, escapeHtml, showToast, t, AGE_BRACKETS, COGNITIVE_TIERS, COGNITIVE_PHASES, PROVEN_RESEARCH_PROTOCOLS, SUPPORTED_LANGUAGES, GEMINI_VOICE_PRESETS, saveLearnerCalibration, syncTopbarCalibrationBadge, applyUILanguage, getLanguageMeta, openOnboardingWizard, getOnboardingCtx, clearCachedKeyConfig, callGeminiFromBrowser, buildLanguageDirective, stripKeyboardEmojis, sensory, refreshCoreData, renderApp, populateVoicePicker } = _workCtx;
  const sante = await api('/api/sante');

  root.innerHTML = `
    <div class="page-wrap">
      <div class="studio-header">
        <div>
          <h1 class="studio-title">${icon('brain', 18)} Profil &amp; Apparence</h1>
          <p class="studio-subtitle">Identité cognitive, aperçu d’apparence en direct et préférences système</p>
        </div>
      </div>

      ${renderKnownProfileHtml(_workCtx)}
      <div id="appearance-studio-host"></div>

      <!-- Calibrage temps réel Âge & Palier de raisonnement -->
      <section class="card" style="margin-bottom:16px;">
        <div class="section-label">
          <span>${icon('sliders', 13)} Calibrage cognitif individuel (adaptation temps réel des explications & exercices)</span>
        </div>

        <div class="form-row-2" style="margin-bottom:14px;">
          <label class="field">
            <span>Tranche d'âge (adapte le vocabulaire et la densité des explications)</span>
            <select id="cal-age-sel">
              ${AGE_BRACKETS.map(a => `<option value="${a.id}" ${a.id === state.calibration.ageId ? 'selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}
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
        <div class="section-label"><span>${icon('globe', 13)} Pays, Programme National &amp; ${cleanText(t('profile_lang_title'))}</span></div>
        <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:10px;">
          Choisis ton pays pour orienter automatiquement la recherche d'annales officielles et le style des exercices vers ton ministère national (${cleanText(t('profile_lang_hint'))}).
        </div>
        <div style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">
          <label class="field" style="flex:1; min-width:210px; max-width:300px;">
            <span>Pays / Système éducatif</span>
            <input id="prof-pays-input" type="text" list="prof-pays-list" value="${escapeHtml(state.accueil?.utilisateur?.pays || state.sante?.pays || 'Cameroun')}" placeholder="Ex: Cameroun, France, Sénégal…" />
            <datalist id="prof-pays-list">
              ${['Cameroun', 'France', "Côte d'Ivoire", 'Sénégal', 'Maroc', 'Gabon', 'Togo', 'Bénin', 'RDC', 'Tunisie', 'Algérie', 'Belgique', 'Suisse', 'Canada'].map(p => `<option value="${escapeHtml(p)}"></option>`).join('')}
            </datalist>
          </label>
          <button type="button" class="btn-primary btn-sm" id="btn-save-prof-pays">${icon('checkCircle', 13)} Enregistrer le pays</button>
          <label class="field" style="min-width:210px; max-width:290px;">
            <span>${cleanText(t('lang_label'))}</span>
            <select id="prof-lang-sel">
              ${SUPPORTED_LANGUAGES.map(l => `<option value="${escapeHtml(l.code)}" ${l.code === state.lang ? 'selected' : ''}>${cleanText(l.label)}</option>`).join('')}
            </select>
          </label>
        </div>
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
          <div class="section-label"><span>${icon('sliders', 13)} Comprendre tes paliers (1 à 5) &amp; Gestion de ton espace</span></div>
          <p style="font-size:12.5px; color:var(--text-muted); line-height:1.6; margin:0 0 12px;">
            Les paliers 1 à 5 mesurent ton autonomie sur chaque leçon : du Palier 1 (bases et définitions claires) jusqu'au Palier 5 (résolution autonome de sujets complets d'examen). Tes succès aux quiz et exercices font évoluer automatiquement ce niveau.
          </p>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" id="btn-reopen-onboarding" class="btn-outline btn-sm">${icon('sliders', 13)} Relancer l’assistant d’accueil (5 étapes)</button>
            <button type="button" id="btn-prof-reset-courses" class="btn-outline btn-sm" style="color:var(--red,#dc2626);">${icon('x', 13)} Réinitialiser mes cours</button>
          </div>
        </section>
      </div>
    </div>
  `;

  renderAppearanceStudioSection(root.querySelector('#appearance-studio-host'), { ..._workCtx, openAuthModal });

  root.querySelector('#btn-save-prof-pays')?.addEventListener('click', async () => {
    const newPays = root.querySelector('#prof-pays-input')?.value?.trim() || 'Cameroun';
    await api('/api/utilisateur/profil', {
      method: 'POST',
      body: JSON.stringify({ pays: newPays })
    });
    if (state.accueil?.utilisateur) state.accueil.utilisateur.pays = newPays;
    showToast(`Pays configuré : ${newPays} (épreuves & exercices adaptés).`);
  });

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
  root.querySelector('#btn-open-auth-from-profile')?.addEventListener('click', () => {
    openAuthModal({
      state,
      api,
      escapeHtml,
      showToast,
      refreshCoreData,
      renderApp,
      sensory,
      onSwitchAccount: () => {
        state.activeCoursId = null;
        state.activeCoursData = null;
        state.visualSheetsCache = {};
        state.deepDossiersCache = {};
        state.exerciseLaddersCache = {};
        state.currentQuiz = null;
      }
    });
  });
  root.querySelector('#btn-prof-reset-courses')?.addEventListener('click', () => {
    state.confirmResetAll = true;
    state.view = 'bibliotheque';
    renderApp();
  });
}
