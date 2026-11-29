// Module Composition Chronométrée : Correction Critériée, OCR Copies Manuscrites (Vision) & Synchronisation Cerveau
import { store, recordDailyActivity } from '../db.mjs';
import { appelerServiceIA, evaluateCompositionLocally } from '../ia.mjs';
import { ensureBrainCollections, recordLearningEvent } from '../brain-engine.mjs';
import { generateExhaustiveStepByStepCorrection } from './exam-studio-engine.mjs';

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

/** Corrige une copie écrite OU photo manuscrite (Gemini Vision) et nourrit le Cerveau WISE. */
export async function gradeCompositionSubmission({
  user,
  comp,
  copieTexte = '',
  copieImageDataUrl = null,
  correctionNavigateur = null,
  langue = 'fr'
}) {
  ensureBrainCollections();
  const cleanText = String(copieTexte || '').trim();
  const hasPhoto = Boolean(copieImageDataUrl && String(copieImageDataUrl).startsWith('data:image'));

  if (!cleanText && !hasPhoto) {
    throw new Error('COPIE_VIDE');
  }

  comp.copie_texte = cleanText || 'Copie manuscrite remise en image pour correction Vision.';
  comp.copie_image_dataurl = hasPhoto ? copieImageDataUrl : null;
  comp.statut = 'en_correction';

  let finalCorrection = null;
  const ep = store.data.epreuves.find(e => e.id === comp.epreuve_id);
  const baremeContext = Array.isArray(ep?.bareme_detaille) && ep.bareme_detaille.length
    ? `\nBARÈME OFFICIEL DE L'ÉPREUVE :\n- ${ep.bareme_detaille.join('\n- ')}`
    : '';

  // Garde-fou anti-triche / anti-hallucination : si texte saisi sans photo et détecté charabia, forcer 0/20 honnête !
  const localEval = !hasPhoto ? evaluateCompositionLocally(comp.enonce, cleanText) : null;
  if (localEval && localEval.note_sur_20 === 0) {
    finalCorrection = {
      mention: 'Correction stricte WISE — aucun contenu pertinent détecté face au sujet.',
      ...localEval
    };
  } else if (correctionNavigateur && typeof correctionNavigateur === 'object') {
    finalCorrection = {
      mention: 'Correction indicative par IA — ne remplace pas la notation officielle d’un enseignant.',
      ...correctionNavigateur
    };
  } else {
    const iaRes = await appelerServiceIA({
      utilisateur: user,
      fonction: hasPhoto ? 'correction_composition_vision' : 'correction_composition',
      roleSysteme: `Tu es un correcteur rigoureux et juste d'examen (${comp.matiere || 'Académique'}). Ta correction est INDICATIVE.
RÈGLES DE NOTATION STRICTES ET HONNÊTES :
1. ${hasPhoto ? 'Lis attentivement la copie manuscrite sur la photo fournie, exercice par exercice, puis évalue les formules, calculs et justifications.' : 'Vérifie d’abord la pertinence réelle face à l’énoncé. Si la copie contient du charabia clavier ou est hors-sujet, attribue STRICTEMENT 0/20.'}
2. Évalue selon le barème officiel de l'épreuve s'il est fourni, ou selon 3 critères transparents sur 20 : Pertinence (/8), Exactitude scientifique & formules (/8), Clarté, étapes et unités SI (/4).
3. Détaille chaque ligne de \`bareme\` au format clair : « Critère ou Exercice : X / Y pts — justification ». Utilise du LaTeX propre ($...$) pour toute formule sans jamais afficher de caractères cassés.
4. Donne 3 conseils concrets et ZÉRO emoji. Rédige en langue : ${langue}.`,
      contexte: `SUJET D'ÉPREUVE :\n${comp.enonce}${baremeContext}\n\nCOPIE ÉCRITE :\n${cleanText || '[Voir photo manuscrite jointe]'}`,
      tache: hasPhoto
        ? 'Transcris brièvement ce que l’élève a écrit sur la feuille photographiée, note honnêtement sur 20 et détaille le barème.'
        : 'Corrige honnêtement cette copie sur 20 selon le barème et explique chaque point attribué ou retiré.',
      imageBase64: hasPhoto ? copieImageDataUrl : null,
      jsonSchema: {
        type: 'OBJECT',
        properties: {
          note_sur_20: { type: 'NUMBER' },
          bareme_estime: { type: 'BOOLEAN' },
          transcription_extrait: { type: 'STRING' },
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
            bareme: [
              'Lecture Vision hors ligne indisponible : 0 / 20 (attente analyse image)',
              'Pertinence & Exactitude : 0 / 16 pts',
              'Conseil : ajoute un résumé écrit ou reconnecte Gemini Vision'
            ],
            commentaires: ['La photo est bien jointe mais l’analyse OCR Vision nécessite la connexion Gemini active.'],
            points_forts: ['Copie manuscrite archivée dans le dossier d’examen'],
            erreurs_types: ['Lecture manuscrite non effectuée hors connexion'],
            conseils: ['Clique sur Corriger à nouveau une fois connecté ou saisis tes équations clés.']
          };
        }
        return evaluateCompositionLocally(comp.enonce, cleanText);
      }
    });

    finalCorrection = {
      mention: 'Correction indicative par IA — ne remplace pas la notation officielle d’un enseignant.',
      ...iaRes.data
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
