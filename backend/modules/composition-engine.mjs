// Module Composition Chronométrée : Correction Critériée, OCR Copies Manuscrites (Vision) & Synchronisation Cerveau
import { store, recordDailyActivity } from '../db.mjs';
import { appelerServiceIA, evaluateCompositionLocally } from '../ia.mjs';
import { ensureBrainCollections, recordLearningEvent } from '../brain-engine.mjs';
import { generateExhaustiveStepByStepCorrection } from './exam-studio-engine.mjs';

const SAFE_IMG_DATAURL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]{16,10000000}$/;

/** Normalise la grille officielle APC à 4 critères et calcule la règle des 2/3 des critères minimaux. */
export function computeApcRubricSummary(grilleApc = {}, fallbackNote20 = 0) {
  const n20 = Math.max(0, Math.min(20, Number(fallbackNote20 || 0)));
  const ratio = n20 / 20;
  const pick = (raw, label, defMax) => {
    const max = Math.max(1, Number(raw?.max || defMax));
    const hasExplicitNote = raw && raw.note !== undefined && raw.note !== null && !Number.isNaN(Number(raw.note));
    const note = Number(Math.max(0, Math.min(max, hasExplicitNote ? Number(raw.note) : ratio * max)).toFixed(2));
    return {
      critere: label,
      note,
      max,
      ratio: Number((note / max).toFixed(3)),
      minimal: defMax >= 5,
      appreciation: String(raw?.appreciation || (note / max >= 0.667 ? 'Critère validé (≥ 2/3)' : 'À consolider (< 2/3)')).trim()
    };
  };

  const pertinence = pick(grilleApc?.pertinence, 'Pertinence (compréhension de la tâche)', 6);
  const correction_outils = pick(grilleApc?.correction_outils, 'Correction & outils scientifiques', 6);
  const coherence = pick(grilleApc?.coherence, 'Cohérence & structuration', 5);
  const perfectionnement = pick(grilleApc?.perfectionnement, 'Perfectionnement (rigueur, unités SI, clarté)', 3);

  const minimalCriteria = [pertinence, correction_outils, coherence];
  const minimauxValides = minimalCriteria.filter(c => c.note / c.max >= (2 / 3) - 1e-6).length;
  const total_apc_sur_20 = Number((pertinence.note + correction_outils.note + coherence.note + perfectionnement.note).toFixed(2));

  return {
    pertinence,
    correction_outils,
    coherence,
    perfectionnement,
    minimaux_valides: minimauxValides,
    regle_deux_tiers_validee: minimauxValides >= 2,
    total_apc_sur_20
  };
}

/** Sauvegarde silencieuse du brouillon d'une composition en cours (anti-perte F5 / rafraîchissement). */
export function saveCompositionDraft(userId, compId, copieTexte) {
  ensureBrainCollections();
  const comp = store.data.compositions.find(
    c => c.id === Number(compId) && c.utilisateur_id === userId && (c.statut === 'en_cours' || c.statut === 'a_rendre')
  );
  if (!comp) return null;
  comp.copie_texte = String(copieTexte || '');
  comp.brouillon_sauve_le = new Date().toISOString();
  store.save();
  return comp;
}

/** Corrige une copie écrite OU plusieurs pages photos manuscrites (Gemini Vision) et nourrit le Cerveau WISE. */
export async function gradeCompositionSubmission({
  user,
  comp,
  copieTexte = '',
  copieImageDataUrl = null,
  copiesImagesDataUrls = [],
  langue = 'fr'
}) {
  ensureBrainCollections();
  const cleanText = String(copieTexte || '').trim();
  const rawCandidates = [
    ...(Array.isArray(copiesImagesDataUrls) ? copiesImagesDataUrls : []),
    ...(copieImageDataUrl ? [copieImageDataUrl] : [])
  ];
  const validImages = [];
  const seenImages = new Set();
  for (const item of rawCandidates) {
    const s = String(item || '').trim();
    if (!s || !SAFE_IMG_DATAURL_RE.test(s) || seenImages.has(s)) continue;
    seenImages.add(s);
    validImages.push(s);
    if (validImages.length >= 8) break;
  }
  const hasPhoto = validImages.length > 0;
  const horsDelaiConcours = Boolean(comp.mode_concours && comp.fin_prevue_ms && Date.now() > Number(comp.fin_prevue_ms) + 60000);
  comp.remise_hors_delai = horsDelaiConcours;

  if (!cleanText && !hasPhoto) {
    throw new Error('COPIE_VIDE');
  }

  comp.copie_texte = cleanText || `Copie manuscrite remise (${validImages.length} page(s) photo pour correction Vision).`;
  comp.copie_image_dataurl = validImages[0] || null;
  comp.copies_images_dataurls = validImages;
  comp.statut = 'en_correction';

  let finalCorrection = null;
  const ep = store.data.epreuves.find(e => e.id === comp.epreuve_id);
  const baremeContext = Array.isArray(ep?.bareme_detaille) && ep.bareme_detaille.length
    ? `\nBARÈME OFFICIEL DE L'ÉPREUVE :\n- ${ep.bareme_detaille.join('\n- ')}`
    : '';

  // Garde-fou anti-triche / anti-hallucination : notation 100% serveur (jamais soumise au client)
  const localEval = !hasPhoto ? evaluateCompositionLocally(comp.enonce, cleanText) : null;
  if (localEval && localEval.note_sur_20 === 0) {
    finalCorrection = {
      mention: horsDelaiConcours
        ? 'Remise hors délai Concours détectée — correction stricte WISE (0/20).'
        : 'Correction stricte WISE — aucun contenu pertinent détecté face au sujet.',
      ...localEval,
      grille_apc: computeApcRubricSummary({}, 0)
    };
  } else {
    const iaRes = await appelerServiceIA({
      utilisateur: user,
      fonction: hasPhoto ? 'correction_composition_vision' : 'correction_composition',
      roleSysteme: `Tu es un correcteur rigoureux et juste d'examen (${comp.matiere || 'Académique'}). Ta correction est INDICATIVE.
RÈGLES DE NOTATION STRICTES ET HONNÊTES :
1. ${hasPhoto ? `Lis attentivement les ${validImages.length} page(s) de copie manuscrite fournies dans l'ordre, exercice par exercice, puis évalue les formules, calculs et justifications.` : 'Vérifie d’abord la pertinence réelle face à l’énoncé. Si la copie contient du charabia clavier ou est hors-sujet, attribue STRICTEMENT 0/20.'}
2. Évalue selon la grille officielle APC à 4 critères totalisant 20 points :
   - \`pertinence\` (/6 pts) : compréhension de la consigne et adéquation des lois mobilisées
   - \`correction_outils\` (/6 pts) : exactitude des formules scientifiques, théorèmes et calculs
   - \`coherence\` (/5 pts) : enchaînement logique des étapes et interprétation des résultats
   - \`perfectionnement\` (/3 pts) : présentation, unités SI, chiffres significatifs et rigueur rédactionnelle
   (Si un barème officiel est fourni, reflète aussi chaque question dans \`bareme\`.)
3. Détaille chaque ligne de \`bareme\` au format clair : « Critère ou Exercice : X / Y pts — justification ». Utilise du LaTeX propre ($...$) pour toute formule sans jamais afficher de caractères cassés.
4. Donne 3 conseils concrets et ZÉRO emoji. Rédige en langue : ${langue}.`,
      contexte: `SUJET D'ÉPREUVE :\n${comp.enonce}${baremeContext}\n\nCOPIE ÉCRITE :\n${cleanText || `[Voir ${validImages.length} photo(s) manuscrite(s) jointe(s)]`}`,
      tache: hasPhoto
        ? 'Transcris brièvement ce que l’élève a écrit sur les feuilles photographiées, remplis la grille APC 4 critères sur 20 et détaille le barème.'
        : 'Corrige honnêtement cette copie sur 20 selon la grille APC 4 critères et le barème, en expliquant chaque point attribué ou retiré.',
      imageBase64: validImages.length > 1 ? validImages : (validImages[0] || null),
      jsonSchema: {
        type: 'OBJECT',
        properties: {
          note_sur_20: { type: 'NUMBER' },
          bareme_estime: { type: 'BOOLEAN' },
          transcription_extrait: { type: 'STRING' },
          grille_apc: {
            type: 'OBJECT',
            properties: {
              pertinence: { type: 'OBJECT', properties: { note: { type: 'NUMBER' }, max: { type: 'NUMBER' }, appreciation: { type: 'STRING' } } },
              correction_outils: { type: 'OBJECT', properties: { note: { type: 'NUMBER' }, max: { type: 'NUMBER' }, appreciation: { type: 'STRING' } } },
              coherence: { type: 'OBJECT', properties: { note: { type: 'NUMBER' }, max: { type: 'NUMBER' }, appreciation: { type: 'STRING' } } },
              perfectionnement: { type: 'OBJECT', properties: { note: { type: 'NUMBER' }, max: { type: 'NUMBER' }, appreciation: { type: 'STRING' } } }
            }
          },
          bareme: { type: 'ARRAY', items: { type: 'STRING' } },
          commentaires: { type: 'ARRAY', items: { type: 'STRING' } },
          points_forts: { type: 'ARRAY', items: { type: 'STRING' } },
          erreurs_types: { type: 'ARRAY', items: { type: 'STRING' } },
          conseils: { type: 'ARRAY', items: { type: 'STRING' } }
        },
        required: ['note_sur_20', 'bareme', 'commentaires', 'points_forts', 'erreurs_types', 'conseils']
      },
      fallbackFn: () => {
        if (hasPhoto && cleanText.length < 15) {
          return {
            note_sur_20: 0,
            bareme_estime: true,
            grille_apc: computeApcRubricSummary({}, 0),
            bareme: [
              `Lecture Vision hors ligne indisponible (${validImages.length} photo(s)) : 0 / 20`,
              'Pertinence & Exactitude : 0 / 16 pts',
              'Conseil : ajoute un résumé écrit ou reconnecte Gemini Vision'
            ],
            commentaires: ['Les photos sont bien jointes mais l’analyse OCR Vision nécessite la connexion Gemini active.'],
            points_forts: [`Copie manuscrite (${validImages.length} page(s)) archivée dans le dossier d’examen`],
            erreurs_types: ['Lecture manuscrite non effectuée hors connexion'],
            conseils: ['Clique sur Corriger à nouveau une fois connecté ou saisis tes équations clés.']
          };
        }
        const ev = evaluateCompositionLocally(comp.enonce, cleanText);
        return { ...ev, grille_apc: computeApcRubricSummary({}, ev.note_sur_20 || 0) };
      }
    });

    const computedApc = computeApcRubricSummary(iaRes.data?.grille_apc, iaRes.data?.note_sur_20 ?? 0);
    const mentionBase = horsDelaiConcours
      ? 'Copie remise hors délai Concours — correction indicative par IA (ne remplace pas un jury).'
      : 'Correction indicative par IA — ne remplace pas la notation officielle d’un enseignant.';

    finalCorrection = {
      mention: mentionBase,
      ...iaRes.data,
      grille_apc: computedApc
    };
  }

  comp.correction = finalCorrection;
  comp.statut = 'corrigee';
  comp.corrigee_le = new Date().toISOString();

  // Liaison directe avec le Cerveau : mise à jour de la maîtrise des notions couvertes + journal d'erreurs si note < 12
  const note20 = Number(finalCorrection.note_sur_20 ?? 0);
  if (ep && (ep.corrige_detaille || note20 > 0)) {
    if (!ep.corrige_detaille) {
      try {
        const resCorr = await generateExhaustiveStepByStepCorrection({
          user,
          epreuve: ep,
          copieEleve: cleanText,
          langue
        });
        ep.corrige_detaille = resCorr.corrige;
      } catch {
        // Générable à la demande depuis la vue Composition
      }
    }
    comp.corrige_detaille = ep.corrige_detaille || null;
  }
  const score01 = Math.max(0, Math.min(1, note20 / 20));
  const coveredIds = Array.isArray(ep?.notions_couvertes) && ep.notions_couvertes.length
    ? ep.notions_couvertes
    : store.data.notions.filter(n => n.cours_id === ep?.cours_id).slice(0, 2).map(n => n.id);

  for (const nId of coveredIds.slice(0, 3)) {
    recordLearningEvent(user.id, {
      type: 'composition',
      cours_id: ep?.cours_id || null,
      notion_id: nId,
      score_01: score01,
      title: `Composition « ${comp.titre_epreuve} » (${note20}/20)`,
      detail: (finalCorrection.erreurs_types || []).slice(0, 2).join(' ; ') || 'Copie corrigée.',
      votre_reponse: cleanText.slice(0, 180) || '[Copie photo]',
      bonne_reponse: (finalCorrection.conseils || [])[0] || 'Reprendre la méthodologie et les unités du corrigé.',
      page_source: 1
    });
  }
  if (!coveredIds.length) {
    recordLearningEvent(user.id, {
      type: 'composition',
      cours_id: ep?.cours_id || null,
      notion_id: null,
      score_01: score01,
      title: `Composition « ${comp.titre_epreuve} » (${note20}/20)`,
      detail: (finalCorrection.erreurs_types || []).slice(0, 2).join(' ; ') || 'Copie corrigée.',
      page_source: 1
    });
  }

  recordDailyActivity(user.id, { addMinutes: 20 });
  store.save();
  return comp;
}
