// Accueil IA & Tableau de bord d'apprentissage sobre (Design System 2026–2028)
import { icon } from './icons.js';
import { renderWiseOwlSvg } from './wise-mascot.js';

export function renderHomeHubModule(root, ctx) {
  const {
    state,
    api,
    cleanText,
    escapeHtml,
    COGNITIVE_TIERS,
    buildMasteryCurveSvg,
    launchPromptInStudy,
    renderApp,
    aller_a
  } = ctx;

  const a = state.accueil;
  const br = state.brainSnapshot;
  const shortDays = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const tierObj = COGNITIVE_TIERS.find(t => t.level === state.calibration.currentTier) || COGNITIVE_TIERS[1];
  const prenom = a.utilisateur?.prenom || 'Apprenant';
  const sysBadge = a.utilisateur?.systeme_educatif || state.userPrefs?.systeme || a.utilisateur?.pays || '';
  const goalView = state.userPrefs?.landingView || 'etude';
  const goalLabel = state.userPrefs?.ctaLabel || 'Étudier le PDF';
  const dateLabel = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const themes = Array.isArray(a.comprehension_themes) ? a.comprehension_themes : [];
  const matieresProg = Array.isArray(a.progression_matieres) ? a.progression_matieres : [];
  const filteredPlan = state.activeDossierId
    ? (a.plan_du_jour || []).filter(t => {
        const c = state.bibliotheque.cours.find(x => x.id === t.cours_id);
        return c?.dossier_id === state.activeDossierId;
      })
    : (a.plan_du_jour || []);

  const reco = br?.recommended_action || null;

  const shortcuts = [
    { id: 'explain', ico: 'bookOpen', title: 'Expliquer un cours', desc: 'Dialogue socratique ancré dans ton PDF actif' },
    { id: 'quiz', ico: 'listChecks', title: 'Générer un quiz', desc: 'Questions graduelles 3 paliers & CAS mathématique' },
    { id: 'summary', ico: 'fileText', title: 'Résumer un PDF', desc: 'Fiche de lecture A→Z, formules SI & schémas SVG' },
    { id: 'plan', ico: 'calendar', title: 'Planifier mes révisions', desc: 'Créneaux intelligents calés sur tes examens' },
    { id: 'fsrs', ico: 'layers', title: 'Réviser cartes FSRS', desc: 'Répétition espacée et détection d’illusions' },
    { id: 'exam', ico: 'clock', title: 'Composer une épreuve', desc: 'Conditions chronométrées & correction tableau' }
  ];

  root.innerHTML = `
    <div class="page-wrap home-hub-wrap">
      <section class="home-ai-hero">
        <div class="home-ai-aura" aria-hidden="true"></div>
        <div class="hero-welcome-bar">
          <div style="display:flex; align-items:center; gap:14px; min-width:0;">
            <span class="home-hero-owl" data-wise-mascot="idle" data-size="48">${renderWiseOwlSvg('idle', 48)}</span>
            <div style="min-width:0;">
              <h1 class="hero-greeting">Bonjour, ${cleanText(prenom)}</h1>
              <div class="hero-date-sub" style="text-transform:capitalize;">
                ${escapeHtml(dateLabel)} • ${escapeHtml(tierObj.shortLabel)}${sysBadge ? ` • ${cleanText(sysBadge)}` : ''}
              </div>
            </div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            ${br?.open_errors_count ? `<button type="button" class="btn-outline btn-sm" id="home-goto-errors">${icon('alertTriangle', 13)} ${br.open_errors_count} erreur(s)</button>` : ''}
            <button type="button" class="btn-primary btn-sm" id="home-goto-study" data-goal-view="${escapeHtml(goalView)}">${icon('bookOpen', 13)} ${cleanText(goalLabel)}</button>
          </div>
        </div>

        <div class="home-shortcut-grid" role="list" aria-label="Raccourcis d'apprentissage">
          ${shortcuts.map(sc => `
            <button type="button" class="shortcut-card" data-shortcut="${sc.id}" role="listitem">
              <div class="shortcut-card-head">
                <span class="shortcut-ico">${icon(sc.ico, 16)}</span>
                <span class="shortcut-arrow">${icon('arrowUpRight', 13)}</span>
              </div>
              <div class="shortcut-title">${sc.title}</div>
              <div class="shortcut-desc">${sc.desc}</div>
            </button>
          `).join('')}
        </div>
      </section>

      <div class="bento-kpi-strip">
        <div class="kpi-tile">
          <div class="kpi-tile-lbl">${icon('activity', 13)} Progression</div>
          <div class="kpi-tile-val">${br ? `${br.readiness_score}%` : '—'}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-tile-lbl">${icon('layers', 13)} Rétention FSRS</div>
          <div class="kpi-tile-val">${br ? br.due_flashcards_count : 0} dues</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-tile-lbl">${icon('flame', 13)} Série active</div>
          <div class="kpi-tile-val">${a.serie} j</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-tile-lbl">${icon('bookOpen', 13)} Cours prêts</div>
          <div class="kpi-tile-val">${a.nb_cours || 0}</div>
        </div>
      </div>

      ${reco ? `
        <section class="brain-reco-bar">
          <div style="display:flex; align-items:center; gap:10px; min-width:0;">
            <span class="subtle-badge blue">${icon('brain', 12)} Priorité du Cerveau WISE</span>
            <span style="font-size:13px; font-weight:500;">${cleanText(reco.label)}</span>
          </div>
          <button type="button" class="btn-accent btn-sm" id="home-launch-reco">${icon('arrowUpRight', 13)} Commencer maintenant</button>
        </section>
      ` : ''}

      <div class="bento-grid-2">
        <div style="display:flex; flex-direction:column; gap:16px;">
          <section class="card">
            <div class="section-label">
              <span>${icon('activity', 13)} Discipline &amp; Régularité</span>
              <span class="subtle-badge green">${a.serie} jour${a.serie > 1 ? 's' : ''}</span>
            </div>
            <div class="metric-large">${a.serie} jour${a.serie > 1 ? 's' : ''} d'entraînement</div>
            <div class="week-rings">
              ${a.sept_derniers_jours.map(d => {
                const label = shortDays[new Date(d.jour + 'T12:00:00Z').getUTCDay()];
                return `
                  <div class="day-col">
                    <span>${label}</span>
                    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
                      <circle cx="13" cy="13" r="10" fill="${d.actif ? 'var(--green-soft)' : 'var(--bg-muted)'}" stroke="${d.actif ? 'var(--green)' : 'var(--border-strong)'}" stroke-width="1.8" />
                      ${d.actif ? '<path d="M8.8 13.2l2.8 2.8 5.6-5.8" fill="none" stroke="var(--green)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />' : ''}
                    </svg>
                  </div>
                `;
              }).join('')}
            </div>
            <div style="display:flex; gap:6px; margin-top:14px; flex-wrap:wrap; align-items:center;">
              <button type="button" class="btn-outline btn-xs" id="home-goto-exos">${icon('listChecks', 12)} Exercices</button>
              <button type="button" class="btn-outline btn-xs" id="home-goto-plan">${icon('calendar', 12)} Planning</button>
              ${br ? `<span class="subtle-badge">${br.due_flashcards_count} carte(s) FSRS due(s)</span>` : ''}
              ${br?.fsrs_summary?.tracked_notions_count ? `<span class="subtle-badge blue">Rappel FSRS : ${br.fsrs_summary.avg_retrievability_pct}% • Stabilité moy. ${br.fsrs_summary.avg_stability_days}j</span>` : ''}
            </div>
          </section>

          <section class="card">
            <div class="section-label">
              <span>${icon('clock', 13)} Séquence prioritaire (${filteredPlan.length})</span>
              <div style="display:flex; gap:4px;">
                <button type="button" class="btn-outline btn-xs" id="home-plan-30">30 min</button>
                <button type="button" class="btn-outline btn-xs" id="home-plan-60">60 min</button>
              </div>
            </div>
            ${filteredPlan.length === 0
              ? `<div style="color:var(--text-muted); font-size:13px;">Aucune révision urgente dans cette matière.</div>`
              : filteredPlan.slice(0, 5).map(t => `
                  <div class="list-row">
                    <div>
                      <div style="font-weight:500; margin-bottom:3px;">${cleanText(t.titre)}</div>
                      <span class="subtle-badge">${cleanText(t.matiere)}</span>
                      <span style="font-size:11.5px; color:var(--text-muted); margin-left:6px;">${t.minutes} min</span>
                    </div>
                    <button type="button" class="btn-outline btn-sm" data-plan-cours="${t.cours_id}" data-plan-notion="${t.notion_id}">${icon('arrowUpRight', 13)} Lancer</button>
                  </div>
                `).join('')
            }
          </section>
        </div>

        <div style="display:flex; flex-direction:column; gap:16px;">
          <section class="card">
            <div class="section-label">
              <span>${icon('brain', 13)} Progression cognitive active</span>
              <button type="button" class="btn-outline btn-xs" id="home-cal-btn">Palier ${state.calibration.currentTier} → ${state.calibration.targetTier}</button>
            </div>
            ${typeof buildMasteryCurveSvg === 'function' ? buildMasteryCurveSvg(themes) : ''}
            ${matieresProg.map(m => `
              <div style="margin-bottom:10px;">
                <div style="display:flex; justify-content:space-between; font-size:12.5px; font-weight:500; margin-bottom:4px;">
                  <span>${cleanText(m.matiere)}</span>
                  <span style="color:var(--text-muted); font-variant-numeric:tabular-nums;">${m.etat === 'non_evaluee' ? 'Non évalué' : `${m.pourcentage}%`}</span>
                </div>
                <div class="prog-bar">
                  <div class="prog-fill blue" style="width:${m.etat === 'non_evaluee' ? 4 : Math.max(4, m.pourcentage)}%"></div>
                </div>
              </div>
            `).join('')}
            <div style="font-size:12.5px; color:var(--text-muted);">${escapeHtml(tierObj.desc)}</div>
          </section>

          <section class="card">
            <div class="section-label"><span>${icon('layers', 13)} Maîtrise par chapitre (${themes.length})</span></div>
            ${themes.slice(0, 6).map(th => {
              const tone = th.etat === 'non_evaluee' ? '' : (th.pourcentage < 45 ? 'amber' : 'green');
              const txt = th.etat === 'non_evaluee' ? 'Non évalué' : `${th.pourcentage}%`;
              return `
                <div class="list-row">
                  <div style="min-width:0; flex:1;">
                    <div style="font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${cleanText(th.titre)}</div>
                    <div style="font-size:11.5px; color:var(--text-muted);">${cleanText(th.matiere)}</div>
                  </div>
                  <span class="subtle-badge ${tone}">${txt}</span>
                </div>
              `;
            }).join('')}
          </section>
        </div>
      </div>

      <form id="home-ai-floating-bar" class="home-ai-input-bar">
        <span class="home-ai-bar-owl" aria-hidden="true">${icon('sparkles', 15)}</span>
        <input id="home-ai-prompt-input" type="text" placeholder="Pose une question à WISE sur ton cours actif, demande un quiz ou une fiche…" autocomplete="off" />
        <button type="submit" id="home-ai-send-btn" class="send-sq-btn" title="Envoyer à WISE">${icon('arrowUp', 15)}</button>
      </form>
    </div>
  `;

  root.querySelector('#home-goto-study')?.addEventListener('click', e => {
    state.view = e.currentTarget.dataset.goalView || 'etude';
    renderApp();
  });
  root.querySelector('#home-goto-exos')?.addEventListener('click', () => {
    state.view = 'exercices';
    renderApp();
  });
  root.querySelector('#home-goto-plan')?.addEventListener('click', () => {
    state.view = 'planning';
    renderApp();
  });
  root.querySelector('#home-goto-errors')?.addEventListener('click', () => {
    state.view = 'exercices';
    state.exoMode = 'erreurs';
    renderApp();
  });
  root.querySelector('#home-cal-btn')?.addEventListener('click', () => {
    state.view = 'cognitif';
    renderApp();
  });

  root.querySelectorAll('[data-shortcut]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const s = btn.dataset.shortcut;
      if (s === 'explain') {
        state.view = 'etude';
        state.readerTab = 'cours';
        await renderApp();
        setTimeout(() => document.getElementById('tutor-textarea')?.focus(), 80);
      } else if (s === 'quiz') {
        state.view = 'exercices';
        state.exoMode = 'quiz';
        await renderApp();
      } else if (s === 'summary') {
        state.view = 'fiches';
        state.fichesMode = 'dossiers';
        await renderApp();
      } else if (s === 'plan') {
        state.view = 'planning';
        await renderApp();
      } else if (s === 'fsrs') {
        state.view = 'fiches';
        state.fichesMode = 'fsrs';
        await renderApp();
      } else if (s === 'exam') {
        state.view = 'composition';
        await renderApp();
      }
    });
  });

  root.querySelector('#home-ai-floating-bar')?.addEventListener('submit', async ev => {
    ev.preventDefault();
    const inp = root.querySelector('#home-ai-prompt-input');
    const txt = String(inp?.value || '').trim();
    if (!txt) return;
    inp.value = '';
    if (typeof launchPromptInStudy === 'function') {
      await launchPromptInStudy(txt);
    } else {
      state.view = 'etude';
      await renderApp();
    }
  });

  root.querySelector('#home-launch-reco')?.addEventListener('click', () => {
    if (!reco) return;
    if (reco.cours_id) state.activeCoursId = Number(reco.cours_id);
    if (reco.notion_id) state.activeNotionId = Number(reco.notion_id);
    state.activeCoursData = null;
    if (reco.submode && reco.view === 'exercices') state.exoMode = reco.submode;
    if (reco.submode && reco.view === 'fiches') state.fichesMode = reco.submode;
    state.view = reco.view || 'etude';
    renderApp();
  });

  root.querySelector('#home-plan-30')?.addEventListener('click', async () => {
    state.accueil = await api('/api/accueil?minutes=30');
    renderHomeHubModule(root, ctx);
  });
  root.querySelector('#home-plan-60')?.addEventListener('click', async () => {
    state.accueil = await api('/api/accueil?minutes=60');
    renderHomeHubModule(root, ctx);
  });
  root.querySelectorAll('[data-plan-notion]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeCoursId = Number(btn.dataset.planCours);
      state.activeNotionId = Number(btn.dataset.planNotion);
      state.view = 'etude';
      state.readerTab = 'cours';
      aller_a({ notionId: state.activeNotionId, force: true });
    });
  });
}
