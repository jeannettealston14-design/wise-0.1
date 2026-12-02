import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let cachedSnapshot = null;

function readJsonSnapshot() {
  if (cachedSnapshot) return cachedSnapshot;
  for (const name of ['donnees.json.backup-phase1', 'donnees.json']) {
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed?.cours) && parsed.cours.some(c => /simo/i.test(c.titre) && Array.isArray(c.pages) && c.pages.length >= 35)) {
        cachedSnapshot = parsed;
        return cachedSnapshot;
      }
    } catch {
      // Ignore corrupt backup and try next
    }
  }
  return null;
}

/**
 * Retourne le manuel SIMO (200 pages) depuis le store actif s'il est encore présent,
 * sinon depuis la sauvegarde de référence en lecture seule sans modifier la base live.
 */
export function getSimoFixture(store) {
  const liveSimo = store?.data?.cours?.find(
    c => /simo/i.test(c.titre) && Array.isArray(c.pages) && c.pages.length >= 35
  );
  if (liveSimo) {
    return {
      simo: liveSimo,
      notions: (store.data.notions || []).filter(n => n.cours_id === liveSimo.id),
      morceaux: (store.data.morceaux || []).filter(m => m.cours_id === liveSimo.id)
    };
  }

  const snap = readJsonSnapshot();
  const snapSimo = snap?.cours?.find(
    c => /simo/i.test(c.titre) && Array.isArray(c.pages) && c.pages.length >= 35
  );
  if (snapSimo) {
    return {
      simo: snapSimo,
      notions: (snap.notions || []).filter(n => n.cours_id === snapSimo.id),
      morceaux: (snap.morceaux || []).filter(m => m.cours_id === snapSimo.id)
    };
  }

  const fallback = store?.data?.cours?.[0] || null;
  return {
    simo: fallback,
    notions: fallback ? (store.data.notions || []).filter(n => n.cours_id === fallback.id) : [],
    morceaux: fallback ? (store.data.morceaux || []).filter(m => m.cours_id === fallback.id) : []
  };
}

/** Retourne le meilleur cours actif de l'utilisateur #1 pour les tests HTTP live. */
export function getActiveUser1Course(store) {
  const cours = store?.data?.cours || [];
  return (
    cours.find(c => c.utilisateur_id === 1 && /simo/i.test(c.titre) && c.statut === 'pret')
    || cours.find(c => c.utilisateur_id === 1 && c.statut === 'pret' && Array.isArray(c.pages) && c.pages.length >= 2)
    || cours.find(c => c.utilisateur_id === 1)
    || cours[0]
    || null
  );
}
