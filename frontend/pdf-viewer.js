// Lecteur PDF Visuel Haute Fidélité avec Défilement Continu, Couche Texte Sélectionnable & Ciblage Lumineux Direct sur le Document
import { icon } from './icons.js';

let pdfjsModulePromise = null;
const pdfDocCache = new Map(); // coursId -> { pdfDoc, numPages, firstViewport }

export async function loadPdfJsLib() {
  if (!pdfjsModulePromise) {
    pdfjsModulePromise = import('/vendor/pdfjs/pdf.min.mjs')
      .then(mod => {
        mod.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
        return mod;
      })
      .catch(() => null);
  }
  return pdfjsModulePromise;
}

function normalizeSearch(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class VisualDocumentViewer {
  constructor() {
    this.container = null;
    this.coursId = null;
    this.coursData = null;
    this.zoom = 1.0;
    this.currentPage = 1;
    this.totalPages = 1;
    this.observer = null;
    this.renderedPages = new Set();
    this.renderingPromises = new Map();
    this.onPageChange = null;
    this.activeCalloutEl = null;
    this.focusToken = 0;
  }

  destroy() {
    this.focusToken += 1;
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.renderedPages.clear();
    this.renderingPromises.clear();
    this.activeCalloutEl = null;
  }

  async getCachedPdfDoc(coursId, token) {
    if (pdfDocCache.has(coursId)) return pdfDocCache.get(coursId);
    const pdfjs = await loadPdfJsLib();
    if (!pdfjs) return null;

    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(`/api/cours/${coursId}/original`, { headers });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const pdfDoc = await pdfjs.getDocument({ data: buf }).promise;
    const firstPage = await pdfDoc.getPage(1);
    const firstViewport = firstPage.getViewport({ scale: 1 });
    const entry = { pdfDoc, numPages: pdfDoc.numPages, firstViewport };
    pdfDocCache.set(coursId, entry);
    return entry;
  }

  async mount({ container, coursData, token, initialPage = 1, onPageChange = null }) {
    this.destroy();
    this.container = container;
    this.coursData = coursData;
    this.coursId = coursData.cours.id;
    this.onPageChange = onPageChange;
    this.totalPages = coursData.cours.nb_pages || coursData.cours.pages?.length || 1;
    this.currentPage = Math.max(1, Math.min(this.totalPages, initialPage || 1));

    if (!container) return;

    if (coursData.has_original_pdf) {
      container.innerHTML = `
        <div class="pdf-loading-state">
          <div class="apple-spinner"></div>
          <div>Ouverture haute définition du document PDF (${this.totalPages} pages)…</div>
        </div>
      `;
      const cached = await this.getCachedPdfDoc(this.coursId, token).catch(() => null);
      if (cached) {
        this.totalPages = cached.numPages;
        await this.renderRealPdfStage(cached);
        if (initialPage > 1) this.scrollToPage(initialPage, 'auto');
        return;
      }
    }

    // Repli élégant de type Apple Pages pour les cours purement textuels
    this.renderTypesetFallbackStage();
    if (initialPage > 1) this.scrollToPage(initialPage, 'auto');
  }

  computePageScale(firstViewport) {
    const availWidth = Math.max(340, (this.container?.clientWidth || 680) - 52);
    const fitScale = Math.min(1.42, availWidth / firstViewport.width);
    return fitScale * this.zoom;
  }

  async renderRealPdfStage(cached) {
    if (!this.container) return;
    const scale = this.computePageScale(cached.firstViewport);
    const pageW = Math.round(cached.firstViewport.width * scale);
    const pageH = Math.round(cached.firstViewport.height * scale);

    const sheetsHtml = [];
    for (let p = 1; p <= cached.numPages; p++) {
      sheetsHtml.push(`
        <div class="pdf-page-sheet" data-page-card="${p}" style="width:${pageW}px; min-height:${pageH}px;">
          <canvas class="pdf-page-canvas"></canvas>
          <div class="pdf-text-layer"></div>
          <div class="pdf-callout-layer"></div>
          <div class="pdf-page-badge">Page ${p} / ${cached.numPages}</div>
        </div>
      `);
    }

    this.container.innerHTML = `<div class="pdf-continuous-stage">${sheetsHtml.join('')}</div>`;
    this.setupIntersectionObserver(cached);
    await this.ensurePageRendered(this.currentPage, cached);
  }

  setupIntersectionObserver(cached) {
    if (!this.container) return;
    this.observer = new IntersectionObserver(
      entries => {
        let topVisiblePage = null;
        let bestRatio = 0;
        for (const entry of entries) {
          const p = Number(entry.target.dataset.pageCard);
          if (entry.isIntersecting) {
            this.ensurePageRendered(p, cached);
            if (entry.intersectionRatio > bestRatio) {
              bestRatio = entry.intersectionRatio;
              topVisiblePage = p;
            }
          }
        }
        if (topVisiblePage && bestRatio >= 0.25 && topVisiblePage !== this.currentPage) {
          this.currentPage = topVisiblePage;
          if (this.onPageChange) this.onPageChange(this.currentPage, this.totalPages);
        }
      },
      { root: this.container, rootMargin: '750px 0px', threshold: [0.01, 0.35, 0.7] }
    );

    this.container.querySelectorAll('.pdf-page-sheet').forEach(el => this.observer.observe(el));
  }

  async ensurePageRendered(pageNumber, cachedOverride = null) {
    if (this.renderedPages.has(pageNumber)) return;
    if (this.renderingPromises.has(pageNumber)) return this.renderingPromises.get(pageNumber);

    const cached = cachedOverride || pdfDocCache.get(this.coursId);
    if (!cached || !this.container) return;

    const sheetEl = this.container.querySelector(`.pdf-page-sheet[data-page-card="${pageNumber}"]`);
    if (!sheetEl) return;

    const job = (async () => {
      try {
        const pdfjs = await loadPdfJsLib();
        const page = await cached.pdfDoc.getPage(pageNumber);
        const scale = this.computePageScale(cached.firstViewport);
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        sheetEl.style.width = `${Math.round(viewport.width)}px`;
        sheetEl.style.height = `${Math.round(viewport.height)}px`;
        sheetEl.style.minHeight = `${Math.round(viewport.height)}px`;

        const canvas = sheetEl.querySelector('.pdf-page-canvas');
        const textLayer = sheetEl.querySelector('.pdf-text-layer');
        if (!canvas || !textLayer) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.round(viewport.width)}px`;
        canvas.style.height = `${Math.round(viewport.height)}px`;

        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport }).promise;

        // Construction précise de la couche de texte positionnée (sélection + encadrement exact des notions)
        const textContent = await page.getTextContent();
        const frag = document.createDocumentFragment();
        for (const item of textContent.items) {
          const str = item.str || '';
          if (!str.trim()) continue;
          const tx = pdfjs.Util.transform(viewport.transform, item.transform);
          const fontHeight = Math.hypot(tx[2], tx[3]);
          const left = tx[4];
          const top = tx[5] - fontHeight * 0.86;
          const width = (item.width || 0) * scale;

          const span = document.createElement('span');
          span.className = 'pdf-text-span';
          span.textContent = str;
          span.style.left = `${left.toFixed(1)}px`;
          span.style.top = `${top.toFixed(1)}px`;
          span.style.fontSize = `${Math.max(9, fontHeight).toFixed(1)}px`;
          if (width > 4) span.style.width = `${width.toFixed(1)}px`;
          span.dataset.norm = normalizeSearch(str);
          frag.appendChild(span);
        }
        textLayer.innerHTML = '';
        textLayer.appendChild(frag);
        this.renderedPages.add(pageNumber);
      } catch {
        // Ignore si le conteneur a changé pendant le rendu
      } finally {
        this.renderingPromises.delete(pageNumber);
      }
    })();

    this.renderingPromises.set(pageNumber, job);
    return job;
  }

  renderTypesetFallbackStage() {
    if (!this.container || !this.coursData) return;
    const d = this.coursData;
    const pages = d.cours.pages || [];
    const scalePct = Math.round(this.zoom * 100);

    this.container.innerHTML = `
      <div class="pdf-continuous-stage">
        ${pages.map(p => {
          const notionsHere = d.notions.filter(n => n.page_debut === p.page);
          const paras = String(p.text || '').split(/\n{2,}/).filter(Boolean);
          return `
            <article class="pdf-page-sheet typeset-sheet" data-page-card="${p.page}" style="font-size:${scalePct}%;">
              <div class="pdf-callout-layer"></div>
              <div class="typeset-header">
                <span>${escapeHtml(d.cours.titre)}</span>
                <span>Page ${p.page} / ${pages.length}</span>
              </div>
              ${notionsHere.map(n => `<h3 class="typeset-chapter-title">${escapeHtml(n.titre)}</h3>`).join('')}
              ${paras.map(pr => `<p class="course-para" data-page="${p.page}">${escapeHtml(pr)}</p>`).join('')}
            </article>
          `;
        }).join('')}
      </div>
    `;

    if (this.container.dataset.fallbackScrollBound !== '1') {
      this.container.dataset.fallbackScrollBound = '1';
      this.container.addEventListener('scroll', () => {
        const mid = this.container.scrollTop + this.container.clientHeight * 0.35;
        for (const el of this.container.querySelectorAll('.pdf-page-sheet')) {
          if (el.offsetTop <= mid && el.offsetTop + el.offsetHeight >= mid) {
            const p = Number(el.dataset.pageCard);
            if (p !== this.currentPage) {
              this.currentPage = p;
              if (this.onPageChange) this.onPageChange(p, this.totalPages);
            }
            break;
          }
        }
      }, { passive: true });
    }
  }

  async setZoom(newZoom) {
    this.zoom = Math.max(0.75, Math.min(1.65, Number(newZoom.toFixed(2))));
    const keepPage = this.currentPage;
    this.renderedPages.clear();
    const cached = pdfDocCache.get(this.coursId);
    if (this.coursData?.has_original_pdf && cached) {
      await this.renderRealPdfStage(cached);
    } else {
      this.renderTypesetFallbackStage();
    }
    this.scrollToPage(keepPage, 'auto');
    return this.zoom;
  }

  scrollToPage(pageNumber, behavior = 'smooth') {
    if (!this.container) return null;
    const p = Math.max(1, Math.min(this.totalPages, Number(pageNumber) || 1));
    const sheetEl = this.container.querySelector(`.pdf-page-sheet[data-page-card="${p}"]`);
    if (!sheetEl) return null;
    this.currentPage = p;
    if (this.onPageChange) this.onPageChange(p, this.totalPages);
    const targetTop = Math.max(0, sheetEl.offsetTop - 16);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const normalizedBehavior = reduced ? 'instant' : (behavior === 'auto' ? 'instant' : behavior);
    this.container.scrollTo({ top: targetTop, behavior: normalizedBehavior });
    return sheetEl;
  }

  clearFocus() {
    this.focusToken += 1;
    if (!this.container) return;
    this.container.querySelectorAll('.pdf-focus-callout').forEach(el => el.remove());
    this.container.querySelectorAll('.pdf-span-tint, .highlighted-passage').forEach(el => {
      el.classList.remove('pdf-span-tint', 'highlighted-passage');
    });
    this.activeCalloutEl = null;
  }

  // Capture JPEG de la page PDF visible (schémas, courbes, figures vectorielles) pour l'analyse multimodale Gemini en direct
  async capturePageImageBase64(pageNumber = null) {
    if (!this.container) return null;
    const p = pageNumber || this.currentPage || 1;
    if (this.coursData?.has_original_pdf && pdfDocCache.has(this.coursId)) {
      await this.ensurePageRendered(p);
    }
    const sheetEl = this.container.querySelector(`.pdf-page-sheet[data-page-card="${p}"]`);
    const canvas = sheetEl?.querySelector('.pdf-page-canvas');
    if (!canvas || !canvas.width) return null;
    try {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.76);
      return dataUrl.split(',')[1] || null;
    } catch {
      return null;
    }
  }

  // Extrait une image PNG nette d'une zone précise du PDF (ou de la page entière recadrée) pour l'afficher en ligne dans l'explication
  async capturePageFigureDataUrl(pageNumber = null, boxPct = null) {
    if (!this.container) return null;
    const p = Math.max(1, Math.min(this.totalPages || 999, Number(pageNumber || this.currentPage || 1)));
    if (this.coursData?.has_original_pdf && pdfDocCache.has(this.coursId)) {
      await this.ensurePageRendered(p);
    }
    const sheetEl = this.container.querySelector(`.pdf-page-sheet[data-page-card="${p}"]`);
    const canvas = sheetEl?.querySelector('.pdf-page-canvas');
    if (!canvas || !canvas.width || !canvas.height) return null;

    const bx = Math.max(0, Math.min(92, Number(boxPct?.x ?? 3)));
    const by = Math.max(0, Math.min(92, Number(boxPct?.y ?? 6)));
    const bw = Math.max(8, Math.min(100 - bx, Number(boxPct?.w ?? 94)));
    const bh = Math.max(8, Math.min(100 - by, Number(boxPct?.h ?? 88)));

    const sx = Math.floor((bx / 100) * canvas.width);
    const sy = Math.floor((by / 100) * canvas.height);
    const sw = Math.max(32, Math.floor((bw / 100) * canvas.width));
    const sh = Math.max(32, Math.floor((bh / 100) * canvas.height));

    const maxOutW = 960;
    const ratio = sw > maxOutW ? maxOutW / sw : 1;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(1, Math.round(sw * ratio));
    outCanvas.height = Math.max(1, Math.round(sh * ratio));
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, outCanvas.width, outCanvas.height);
    try {
      return {
        dataUrl: outCanvas.toDataURL('image/png'),
        page: p,
        width: outCanvas.width,
        height: outCanvas.height
      };
    } catch {
      return null;
    }
  }

  isPageLowText(pageNumber = null) {
    const p = Number(pageNumber || this.currentPage || 1);
    const pages = this.coursData?.cours?.pages || [];
    const pObj = pages.find(x => Number(x.page) === p);
    return String(pObj?.text || '').replace(/\s+/g, '').length < 25;
  }

  // Défilement fluide d'abord vers la zone exacte, puis encadrement doux à l'arrivée (sans flèches)
  async focusAndFramePassage({ page = 1, extrait = '', notionTitle = '', boxPct = null, badgeText = '', onlyIfOutOfView = false }) {
    if (!this.container) return null;
    this.clearFocus();
    const token = ++this.focusToken;

    const targetPage = Math.max(1, Math.min(this.totalPages, Number(page) || 1));
    const sheetEl = this.container.querySelector(`.pdf-page-sheet[data-page-card="${targetPage}"]`);
    if (!sheetEl) return null;

    if (this.coursData?.has_original_pdf && pdfDocCache.has(this.coursId)) {
      await this.ensurePageRendered(targetPage);
    }

    const calloutLayer = sheetEl.querySelector('.pdf-callout-layer');
    const queryRaw = extrait || notionTitle || '';
    const queryWords = normalizeSearch(queryRaw)
      .split(' ')
      .filter(w => w.length >= 4)
      .slice(0, 10);

    // Cas 1 : Feuille textuelle (cours de démonstration sans binaire PDF)
    if (sheetEl.classList.contains('typeset-sheet')) {
      let matchedPara = null;
      const normEx = normalizeSearch(queryRaw).slice(0, 42);
      for (const pEl of sheetEl.querySelectorAll('.course-para, .typeset-chapter-title')) {
        const pNorm = normalizeSearch(pEl.textContent);
        if ((normEx && pNorm.includes(normEx)) || queryWords.some(w => pNorm.includes(w))) {
          matchedPara = pEl;
          break;
        }
      }
      const anchor = matchedPara || sheetEl.querySelector('.course-para') || sheetEl;
      anchor.classList.add('highlighted-passage');

      const anchorTop = sheetEl.offsetTop + (anchor !== sheetEl ? anchor.offsetTop : 0);
      const anchorBottom = anchorTop + (anchor !== sheetEl ? anchor.offsetHeight : 140);
      const viewTop = this.container.scrollTop;
      const viewBottom = viewTop + this.container.clientHeight;
      const alreadyVisible = anchorTop >= viewTop - 16 && anchorBottom <= viewBottom + 16;

      const desiredTop = Math.max(0, anchorTop - this.container.clientHeight * 0.26);
      const dist = (!onlyIfOutOfView || !alreadyVisible) ? Math.abs(viewTop - desiredTop) : 0;
      if (!onlyIfOutOfView || !alreadyVisible) {
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        this.container.scrollTo({ top: desiredTop, behavior: reduced ? 'instant' : 'smooth' });
        this.currentPage = targetPage;
        if (this.onPageChange) this.onPageChange(targetPage, this.totalPages);
      }

      if (calloutLayer && anchor !== sheetEl) {
        const box = document.createElement('div');
        box.className = 'pdf-focus-callout';
        box.style.top = `${Math.max(8, anchor.offsetTop - 8)}px`;
        box.style.left = `${Math.max(10, anchor.offsetLeft - 10)}px`;
        box.style.width = `${anchor.offsetWidth + 20}px`;
        box.style.height = `${anchor.offsetHeight + 16}px`;
        box.innerHTML = `<span class="pdf-focus-badge">${icon('crosshair', 12)} Passage ciblé • Page ${targetPage}</span>`;
        calloutLayer.appendChild(box);
        this.activeCalloutEl = box;
        setTimeout(() => {
          if (this.focusToken === token && box.isConnected) {
            box.classList.add('arrived');
          }
        }, dist < 40 ? 45 : 320);
      }

      return this.activeCalloutEl || anchor;
    }

    // Cas 2 : Vraie page PDF rendue sur <canvas> avec couche de spans positionnés
    const spans = Array.from(sheetEl.querySelectorAll('.pdf-text-span'));
    let matchedSpans = [];

    if (spans.length && queryWords.length) {
      // Fenêtre glissante sur les spans du PDF pour encadrer le bloc exact du passage
      const windowSize = Math.min(spans.length, 14);
      let bestScore = 0;
      let bestStart = 0;

      for (let i = 0; i < spans.length; i++) {
        const end = Math.min(spans.length, i + windowSize);
        const joined = spans.slice(i, end).map(s => s.dataset.norm || '').join(' ');
        let score = 0;
        for (const w of queryWords) {
          if (joined.includes(w)) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestStart = i;
        }
      }

      if (bestScore >= Math.min(2, queryWords.length)) {
        const candidateSlice = spans.slice(bestStart, Math.min(spans.length, bestStart + windowSize));
        // Restreint verticalement aux lignes proches pour un cadre net et élégant
        const baseTop = parseFloat(candidateSlice[0].style.top) || 0;
        matchedSpans = candidateSlice.filter(s => Math.abs((parseFloat(s.style.top) || 0) - baseTop) < 135);
      }
    }

    const sheetW = sheetEl.offsetWidth || 620;
    const sheetH = sheetEl.offsetHeight || 860;
    let boxTop = sheetH * 0.16;
    let boxLeft = sheetW * 0.07;
    let boxW = sheetW * 0.86;
    let boxH = Math.min(130, sheetH * 0.18);
    let hasPreciseTarget = false;

    if (boxPct && typeof boxPct.y === 'number' && typeof boxPct.h === 'number') {
      // Ciblage direct d'un schéma / figure / graphique détecté visuellement sur la page PDF
      hasPreciseTarget = true;
      boxLeft = Math.max(8, (Math.max(0, Math.min(85, boxPct.x ?? 8)) / 100) * sheetW);
      boxTop = Math.max(10, (Math.max(0, Math.min(88, boxPct.y)) / 100) * sheetH);
      boxW = Math.min(sheetW - boxLeft - 8, (Math.max(18, Math.min(92, boxPct.w ?? 82)) / 100) * sheetW);
      boxH = Math.min(sheetH - boxTop - 10, (Math.max(10, Math.min(65, boxPct.h)) / 100) * sheetH);
    } else if (matchedSpans.length) {
      hasPreciseTarget = true;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const s of matchedSpans) {
        s.classList.add('pdf-span-tint');
        const sx = parseFloat(s.style.left) || 0;
        const sy = parseFloat(s.style.top) || 0;
        const sw = s.offsetWidth || parseFloat(s.style.width) || 90;
        const sh = s.offsetHeight || parseFloat(s.style.fontSize) * 1.25 || 18;
        minX = Math.min(minX, sx);
        minY = Math.min(minY, sy);
        maxX = Math.max(maxX, sx + sw);
        maxY = Math.max(maxY, sy + sh);
      }

      const padX = 14;
      const padY = 10;
      boxLeft = Math.max(10, minX - padX);
      boxTop = Math.max(12, minY - padY);
      boxW = Math.min(sheetW - boxLeft - 10, Math.max(180, maxX - minX + padX * 2));
      boxH = Math.min(sheetH - boxTop - 12, Math.max(44, maxY - minY + padY * 2));
    }

    const absTop = sheetEl.offsetTop + boxTop;
    const absBottom = absTop + boxH;
    const viewTop = this.container.scrollTop;
    const viewBottom = viewTop + this.container.clientHeight;
    const alreadyVisible = absTop >= viewTop - 16 && absBottom <= viewBottom + 16;

    const desiredScroll = Math.max(0, absTop - this.container.clientHeight * 0.26);
    const dist = (!onlyIfOutOfView || !alreadyVisible) ? Math.abs(viewTop - desiredScroll) : 0;
    if (!onlyIfOutOfView || !alreadyVisible) {
      const targetScroll = hasPreciseTarget ? desiredScroll : Math.max(0, sheetEl.offsetTop - 8);
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      this.container.scrollTo({ top: targetScroll, behavior: reduced ? 'instant' : 'smooth' });
      this.currentPage = targetPage;
      if (this.onPageChange) this.onPageChange(targetPage, this.totalPages);
    }

    if (!hasPreciseTarget) {
      return sheetEl;
    }

    const callout = document.createElement('div');
    callout.className = 'pdf-focus-callout';
    callout.style.left = `${Math.round(boxLeft)}px`;
    callout.style.top = `${Math.round(boxTop)}px`;
    callout.style.width = `${Math.round(boxW)}px`;
    callout.style.height = `${Math.round(boxH)}px`;
    const lbl = badgeText || `Extrait source • Page ${targetPage}`;
    callout.innerHTML = `<span class="pdf-focus-badge">${icon('bookOpen', 12)} ${escapeHtml(lbl)}</span>`;

    if (calloutLayer) {
      calloutLayer.appendChild(callout);
      setTimeout(() => {
        if (this.focusToken === token && callout.isConnected) {
          callout.classList.add('arrived');
        }
      }, dist < 40 ? 45 : 320);
    }
    this.activeCalloutEl = callout;

    return callout;
  }
}

export const pdfViewer = new VisualDocumentViewer();

export async function fileToBase64NoHeader(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return { buf, b64: btoa(binary) };
}

export async function extractFilePages(file, onProgress) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (['mp3', 'wav', 'm4a', 'ogg', 'webm', 'aac'].includes(ext) || file.type?.startsWith('audio/')) {
    if (file.size > 18 * 1024 * 1024) {
      throw new Error('Fichier audio trop volumineux (limite 18 Mo).');
    }
    if (onProgress) onProgress(35, 'Préparation de la bande audio…');
    const { b64 } = await fileToBase64NoHeader(file);
    const mimeMap = { mp3: 'audio/mp3', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', webm: 'audio/webm', aac: 'audio/aac' };
    return { pages: [], audioBase64: b64, mimeType: file.type || mimeMap[ext] || 'audio/mp3', pdfBase64: null, type: 'audio' };
  }
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
    const { b64 } = await fileToBase64NoHeader(file);
    return { pages: [], imageBase64: b64, pdfBase64: null, type: 'image' };
  }
  if (ext === 'txt' || ext === 'md') {
    const txt = await file.text();
    const parts = txt.split(/\f|\n{4,}/).filter(Boolean);
    const pages = (parts.length ? parts : [txt]).slice(0, 200).map((t, idx) => ({ page: idx + 1, text: t }));
    return { pages, pdfBase64: null, type: ext };
  }

  const { buf, b64: pdfBase64 } = await fileToBase64NoHeader(file);

  const pdfjs = await loadPdfJsLib();
  if (pdfjs) {
    const pdf = await pdfjs.getDocument({ data: buf.slice(0) }).promise;
    const maxPages = Math.min(pdf.numPages, 200);
    const pages = [];
    for (let p = 1; p <= maxPages; p++) {
      if (onProgress) onProgress(Math.round(15 + (p / maxPages) * 45), `Lecture : page ${p} / ${maxPages}`);
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      let lastY = null;
      let pageText = '';
      for (const item of content.items) {
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) pageText += '\n';
        else if (pageText && !pageText.endsWith(' ') && !pageText.endsWith('\n')) pageText += ' ';
        pageText += item.str || '';
        lastY = y;
      }
      pages.push({ page: p, text: pageText.trim() });
    }

    const totalChars = pages.reduce((s, x) => s + x.text.replace(/\s+/g, '').length, 0);
    const scannedImages = [];
    if (totalChars < 35 && pdf.numPages >= 1) {
      const scanCap = Math.min(5, pdf.numPages);
      for (let sp = 1; sp <= scanCap; sp += 1) {
        if (onProgress) onProgress(52 + Math.round((sp / scanCap) * 14), `PDF scanné : capture OCR page ${sp}/${scanCap}…`);
        const pObj = await pdf.getPage(sp);
        const vp = pObj.getViewport({ scale: 1.4 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d');
        await pObj.render({ canvasContext: ctx, viewport: vp }).promise;
        const imgB64 = canvas.toDataURL('image/jpeg', 0.8).split(',')[1] || null;
        if (imgB64) scannedImages.push({ page: sp, image_base64: imgB64 });
      }
    }

    return {
      pages,
      pdfBase64,
      imageBase64: scannedImages[0]?.image_base64 || null,
      scannedImages,
      type: 'pdf'
    };
  }
  throw new Error('Module PDF indisponible, réessaie dans un instant.');
}
