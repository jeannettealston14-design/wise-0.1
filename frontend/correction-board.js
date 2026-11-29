// Moteur d'Affichage "Tableau Humain" Ultra-Détaillé (Équations KaTeX Grand Format + Explications Latérales + Schémas SVG)
import { renderScientificDiagramSvg, sanitizeLatexText, stripOuterMathDelimiters } from './diagram-engine.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTextWithInlineMath(str) {
  return esc(sanitizeLatexText(str)).replace(/\n/g, '<br />');
}

function renderDisplayEquation(rawLatex) {
  const pure = stripOuterMathDelimiters(rawLatex);
  if (!pure) return '';
  return `<div class="board-eq-block">$$${esc(pure)}$$</div>`;
}

function renderInlineEquation(rawLatex) {
  const pure = stripOuterMathDelimiters(rawLatex);
  if (!pure) return '';
  return `$${esc(pure)}$`;
}

function formatDataCellMath(rawVal) {
  const clean = sanitizeLatexText(rawVal);
  if (!clean) return '—';
  if (!clean.includes('$') && /\\(?:times|cdot|frac|text|mathrm|vec|Omega|mu|Delta|alpha|beta|pi)|[\^_]\{/.test(clean)) {
    return `$${esc(clean)}$`;
  }
  return formatTextWithInlineMath(clean);
}

/** Construit le HTML complet d'un corrigé "Tableau Humain" exhaustif étape par étape. */
export function renderHumanCorrectionBoard(corrige, { titleOverride = '', showPrintBtn = true } = {}) {
  if (!corrige || !Array.isArray(corrige.exercices)) {
    return '<div class="empty-hint">Aucun corrigé détaillé disponible pour le moment.</div>';
  }

  const title = titleOverride || corrige.titre_corrige || 'Corrigé détaillé pas-à-pas';

  return `
    <div class="correction-board" id="human-correction-board-root">
      <header class="board-header">
        <div>
          <span class="subtle-badge blue">${esc(corrige.niveau_et_norme || 'Méthode Professeur au Tableau')}</span>
          <h2 class="board-title">${esc(title)}</h2>
          <p class="board-summary">${formatTextWithInlineMath(corrige.resume_methodologique || '')}</p>
        </div>
        ${showPrintBtn ? `<button type="button" class="btn-outline btn-sm" id="btn-print-correction-board">Imprimer / PDF</button>` : ''}
      </header>

      ${corrige.exercices.map((ex, exIdx) => `
        <article class="board-exercise-card">
          <div class="board-ex-head">
            <div>
              <span class="subtle-badge green">${esc(ex.code || `Exercice ${exIdx + 1}`)}</span>
              <h3>${formatTextWithInlineMath(ex.titre || '')}</h3>
            </div>
            <span class="subtle-badge">${Number(ex.bareme_points || 0)} pts</span>
          </div>

          ${ex.enonce_rappel ? `<div class="board-enonce-rappel">${formatTextWithInlineMath(ex.enonce_rappel)}</div>` : ''}

          ${ex.schema_diagram ? renderScientificDiagramSvg(ex.schema_diagram) : ''}

          ${Array.isArray(ex.donnees_et_conversions) && ex.donnees_et_conversions.length ? `
            <div class="board-data-wrap">
              <div class="board-sub-caption">1. Données de l'énoncé &amp; Conversions en unités SI</div>
              <table class="board-data-table">
                <thead>
                  <tr>
                    <th>Grandeur</th>
                    <th>Symbole</th>
                    <th>Valeur brute</th>
                    <th>Valeur SI retenue</th>
                    <th>Remarque méthode</th>
                  </tr>
                </thead>
                <tbody>
                  ${ex.donnees_et_conversions.map(d => `
                    <tr>
                      <td>${formatTextWithInlineMath(d.grandeur || '')}</td>
                      <td><strong>${renderInlineEquation(d.symbole_latex || '')}</strong></td>
                      <td>${formatDataCellMath(d.valeur_brute || '—')}</td>
                      <td><strong>${formatDataCellMath(d.valeur_si || '')}</strong></td>
                      <td>${formatTextWithInlineMath(d.remarque || '')}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : ''}

          <div class="board-sub-caption">2. Résolution détaillée au tableau (Calculs à gauche • Méthodes &amp; Pièges à droite)</div>
          <div class="board-steps-list">
            ${(ex.etapes || []).map(st => `
              <div class="board-step-row">
                <div class="board-math-col">
                  <div class="board-step-title">
                    <span class="board-step-num">${Number(st.numero) || 1}</span>
                    <span>${formatTextWithInlineMath(st.titre_etape || 'Étape')}</span>
                  </div>
                  ${renderDisplayEquation(st.equation_latex)}
                  ${st.calcul_intermediaire_latex ? `
                    <div class="board-inter-label">Développement intermédiaire sans saut d'étape :</div>
                    ${renderDisplayEquation(st.calcul_intermediaire_latex)}
                  ` : ''}
                  ${st.resultat_encadre_latex ? `
                    <div class="board-result-box">
                      <span class="board-result-tag">Résultat encadré</span>
                      ${renderDisplayEquation(st.resultat_encadre_latex)}
                    </div>
                  ` : ''}
                </div>

                <div class="board-method-col">
                  <div class="board-method-block">
                    <div class="board-method-lbl">Explication de la méthode</div>
                    <p>${formatTextWithInlineMath(st.explication_methode || '')}</p>
                  </div>
                  ${st.methode_alternative ? `
                    <div class="board-alt-block">
                      <div class="board-alt-lbl">Méthode alternative</div>
                      <p>${formatTextWithInlineMath(st.methode_alternative)}</p>
                    </div>
                  ` : ''}
                  ${st.piege_a_eviter ? `
                    <div class="board-trap-block">
                      <div class="board-trap-lbl">Piège classique à éviter</div>
                      <p>${formatTextWithInlineMath(st.piege_a_eviter)}</p>
                    </div>
                  ` : ''}
                </div>
              </div>
            `).join('')}
          </div>

          ${ex.conclusion_redigee ? `
            <div class="board-conclusion-box">
              <div class="board-sub-caption">3. Rédaction modèle prête pour la copie d'examen</div>
              <div>${formatTextWithInlineMath(ex.conclusion_redigee)}</div>
            </div>
          ` : ''}
        </article>
      `).join('')}
    </div>
  `;
}

/** Applique KaTeX sur tout le Tableau Humain et active l'impression propre. */
export function hydrateCorrectionBoard(containerEl, renderMathFn) {
  if (!containerEl) return;
  if (typeof renderMathFn === 'function') {
    renderMathFn(containerEl);
  }
  const printBtn = containerEl.querySelector('#btn-print-correction-board');
  printBtn?.addEventListener('click', () => {
    window.print();
  });
}
