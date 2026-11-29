// Moteur Graphify (inspiré de safishamsi/graphify)
// Transforme tout cours PDF en un graphe de connaissances interactif sans base vectorielle :
// extraction déterministe des notions/formules, détection de communautés thématiques,
// identification des « nœuds pivots » (forte centralité) et carte interactive reliée au PDF.

import { icon } from './icons.js';

const CLUSTER_PALETTE = [
  { name: 'Fondamentaux & Lois', light: '#0071e3', dark: '#38bdf8' },
  { name: 'Dynamique & Interactions', light: '#0d9488', dark: '#2dd4bf' },
  { name: 'Énergie & Conservation', light: '#b45309', dark: '#fbbf24' },
  { name: 'Champs & Ondes', light: '#0284c7', dark: '#7dd3fc' },
  { name: 'Méthodes & Applications', light: '#52525b', dark: '#a1a1aa' }
];

const STOP_WORDS = new Set([
  'dans', 'avec', 'pour', 'sans', 'sous', 'vers', 'chez', 'entre', 'cette', 'cela',
  'sont', 'etre', 'avoir', 'faire', 'plus', 'moins', 'tout', 'tous', 'toute', 'comme',
  'donc', 'alors', 'mais', 'elle', 'elles', 'leur', 'leurs', 'nous', 'vous', 'page',
  'cours', 'chapitre', 'exercice', 'question', 'soit', 'dont', 'peut', 'deux', 'trois'
]);

function extractKeywords(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(w => w.length >= 5 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildCourseKnowledgeGraph(coursData) {
  const cours = coursData.cours;
  const notions = coursData.notions || [];
  const pages = cours.pages || [];

  const nodes = [];
  const edges = [];

  // Nœud racine du document
  nodes.push({
    id: 'root',
    label: cours.titre.slice(0, 38),
    fullLabel: cours.titre,
    type: 'root',
    cluster: 0,
    page: 1,
    radius: 15,
    degree: 0
  });

  // Extraction des mots-clés et formules par notion
  const notionTokens = new Map();

  notions.forEach((n, idx) => {
    const sliceText = pages
      .filter(p => p.page >= n.page_debut && p.page <= Math.min(n.page_fin || n.page_debut, n.page_debut + 4))
      .map(p => p.text || '')
      .join('\n');

    const freq = new Map();
    for (const w of extractKeywords(`${n.titre} ${n.resume || ''} ${sliceText.slice(0, 3500)}`)) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }
    const topWords = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(e => e[0]);
    notionTokens.set(n.id, new Set(topWords));

    // Attribution déterministe de communauté thématique
    const joined = `${n.titre} ${topWords.join(' ')}`.toLowerCase();
    let cluster = idx % CLUSTER_PALETTE.length;
    if (/force|mouvement|newton|vitesse|cinematique|trajectoire/.test(joined)) cluster = 1;
    else if (/energie|travail|puissance|potentiel|therm/.test(joined)) cluster = 2;
    else if (/champ|electr|magnet|onde|oscill|induct/.test(joined)) cluster = 3;
    else if (/exercice|probleme|methode|corrig|application/.test(joined)) cluster = 4;
    else cluster = 0;

    const nodeId = `notion_${n.id}`;
    nodes.push({
      id: nodeId,
      notionId: n.id,
      label: n.titre.length > 28 ? `${n.titre.slice(0, 27)}…` : n.titre,
      fullLabel: n.titre,
      summary: n.resume || '',
      keywords: topWords.slice(0, 5),
      type: 'notion',
      cluster,
      page: n.page_debut || 1,
      mastery: n.progression?.pourcentage || 0,
      radius: 10.5,
      degree: 1
    });

    edges.push({ source: 'root', target: nodeId, kind: 'chapitre', weight: 1 });

    // Extraction d'une loi ou relation clé du chapitre (jusqu'à 1 par chapitre pour garder un graphe lisible)
    const formulaLine = sliceText
      .split(/\n+/)
      .map(l => l.trim())
      .find(l => l.length >= 8 && l.length <= 58 && (/[=∑Δ²]|cos|sin|loi|théorème|principe/i.test(l)));

    if (formulaLine && notions.length <= 28) {
      const fId = `law_${n.id}`;
      nodes.push({
        id: fId,
        notionId: n.id,
        label: formulaLine.length > 24 ? `${formulaLine.slice(0, 23)}…` : formulaLine,
        fullLabel: formulaLine,
        summary: `Relation ou loi repérée dans « ${n.titre} » (Page ${n.page_debut}).`,
        keywords: topWords.slice(0, 3),
        type: 'concept',
        cluster,
        page: n.page_debut || 1,
        radius: 6.5,
        degree: 1
      });
      edges.push({ source: nodeId, target: fId, kind: 'formule', weight: 0.8 });
    }
  });

  // Détection des ponts sémantiques inter-chapitres (façon Graphify Leiden / co-occurrence)
  for (let i = 0; i < notions.length; i++) {
    for (let j = i + 1; j < notions.length; j++) {
      const setA = notionTokens.get(notions[i].id) || new Set();
      const setB = notionTokens.get(notions[j].id) || new Set();
      const shared = [...setA].filter(x => setB.has(x));
      if (shared.length >= 2) {
        edges.push({
          source: `notion_${notions[i].id}`,
          target: `notion_${notions[j].id}`,
          kind: 'pont_semantique',
          sharedTerms: shared.slice(0, 3),
          weight: Math.min(3, shared.length)
        });
      }
    }
  }

  // Calcul des degrés et repérage des « Nœuds pivots » (God Nodes)
  const degreeMap = new Map(nodes.map(n => [n.id, 0]));
  for (const e of edges) {
    degreeMap.set(e.source, (degreeMap.get(e.source) || 0) + 1);
    degreeMap.set(e.target, (degreeMap.get(e.target) || 0) + 1);
  }
  for (const n of nodes) {
    n.degree = degreeMap.get(n.id) || 1;
    if (n.type === 'notion') {
      n.radius = Math.min(15, 8.5 + n.degree * 0.85);
    }
  }

  const godNodes = nodes
    .filter(n => n.type === 'notion')
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 4);

  const semanticBridges = edges.filter(e => e.kind === 'pont_semantique');

  return {
    meta: {
      outil: 'graphify-local-ast-semantic',
      cours_id: cours.id,
      titre: cours.titre,
      nb_pages: cours.nb_pages,
      nb_noeuds: nodes.length,
      nb_liens: edges.length,
      nb_ponts: semanticBridges.length
    },
    clusters: CLUSTER_PALETTE,
    godNodes,
    nodes,
    edges
  };
}

export function mountGraphifyWorkspace({ container, coursData, onJumpToPdf, onAskTutor }) {
  if (!container || !coursData) return;
  const graph = buildCourseKnowledgeGraph(coursData);
  let selectedNode = graph.godNodes[0] || graph.nodes[0];
  let hoveredNode = null;
  let searchQuery = '';

  container.innerHTML = `
    <div class="graphify-layout">
      <div class="graphify-stage-wrap">
        <div class="graphify-toolbar">
          <div class="graphify-search-box">
            ${icon('crosshair', 14)}
            <input type="text" id="graphify-search-input" placeholder="Filtrer un concept, chapitre ou formule…" />
          </div>
          <div class="graphify-Toolbar-right">
            <button type="button" class="btn-outline btn-xs" id="graphify-reset-cam">Recentrer</button>
            <button type="button" class="btn-outline btn-xs" id="graphify-export-json">Exporter graph.json</button>
          </div>
        </div>
        <canvas id="graphify-canvas" class="graphify-canvas"></canvas>
        <div class="graphify-legend">
          ${graph.clusters.map((c, idx) => `
            <span class="graphify-legend-item">
              <span class="legend-dot" style="background:${c.light};"></span>
              ${escapeHtml(c.name)}
            </span>
          `).join('')}
        </div>
      </div>

      <aside class="graphify-inspector">
        <div class="inspector-section">
          <div class="inspector-kicker">Audit Graphify</div>
          <div class="graphify-metrics">
            <div><strong>${graph.meta.nb_noeuds}</strong><span>Nœuds</span></div>
            <div><strong>${graph.meta.nb_liens}</strong><span>Relations</span></div>
            <div><strong>${graph.meta.nb_ponts}</strong><span>Ponts</span></div>
          </div>
        </div>

        <div class="inspector-section" id="graphify-node-detail"></div>

        <div class="inspector-section">
          <div class="inspector-kicker">Nœuds pivots (forte centralité)</div>
          <div class="god-nodes-list">
            ${graph.godNodes.map(gn => `
              <button type="button" class="god-node-row" data-gn-id="${gn.id}">
                <span>${escapeHtml(gn.label)}</span>
                <span class="muted-tag">p. ${gn.page} • ${gn.degree} liens</span>
              </button>
            `).join('')}
          </div>
        </div>
      </aside>
    </div>
  `;

  const detailBox = container.querySelector('#graphify-node-detail');
  const canvas = container.querySelector('#graphify-canvas');
  const ctx = canvas.getContext('2d');

  function renderInspectorNode(node) {
    if (!node || !detailBox) return;
    const neighbors = graph.edges
      .filter(e => e.source === node.id || e.target === node.id)
      .map(e => {
        const otherId = e.source === node.id ? e.target : e.source;
        const other = graph.nodes.find(n => n.id === otherId);
        return { other, kind: e.kind, shared: e.sharedTerms };
      })
      .filter(x => x.other && x.other.type !== 'root')
      .slice(0, 4);

    detailBox.innerHTML = `
      <div class="inspector-kicker">Nœud sélectionné • Page ${node.page}</div>
      <div class="inspector-title">${escapeHtml(node.fullLabel)}</div>
      ${node.summary ? `<p class="inspector-desc">${escapeHtml(node.summary.slice(0, 160))}</p>` : ''}
      ${node.keywords?.length ? `
        <div class="inspector-tags">
          ${node.keywords.map(k => `<span class="subtle-badge">${escapeHtml(k)}</span>`).join('')}
        </div>
      ` : ''}
      ${neighbors.length ? `
        <div class="inspector-links-box">
          <div class="inspector-sub">Connexions détectées :</div>
          ${neighbors.map(nb => `
            <div class="inspector-link-line">
              <span>${escapeHtml(nb.other.label)}</span>
              <span class="muted-tag">p. ${nb.other.page}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
      <div class="inspector-actions">
        <button type="button" class="btn-primary btn-sm" id="btn-graph-jump">
          ${icon('fileText', 14)} Cibler dans le PDF (p. ${node.page})
        </button>
        <button type="button" class="btn-outline btn-sm" id="btn-graph-ask">
          ${icon('sparkles', 14)} Expliquer les liens
        </button>
      </div>
    `;

    detailBox.querySelector('#btn-graph-jump')?.addEventListener('click', () => {
      if (onJumpToPdf) onJumpToPdf({ page: node.page, notionId: node.notionId || null, extrait: node.fullLabel });
    });
    detailBox.querySelector('#btn-graph-ask')?.addEventListener('click', () => {
      if (onAskTutor) onAskTutor(`Explique-moi le concept « ${node.fullLabel} » (page ${node.page}) et comment il se relie aux autres chapitres du cours.`);
    });
  }

  renderInspectorNode(selectedNode);

  container.querySelectorAll('[data-gn-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const found = graph.nodes.find(n => n.id === btn.dataset.gnId);
      if (found) {
        selectedNode = found;
        renderInspectorNode(found);
        draw();
      }
    });
  });

  container.querySelector('#graphify-export-json')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(graph, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `graphify-cours-${coursData.cours.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Simulation physique force-directed légère et fluide
  let width = 600;
  let height = 460;
  let camX = 0;
  let camY = 0;
  let camScale = 1;

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    width = Math.max(320, rect.width);
    height = Math.max(340, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();

  const nodeById = new Map();
  graph.nodes.forEach((n, i) => {
    const angle = (i / Math.max(1, graph.nodes.length)) * Math.PI * 2;
    const dist = n.type === 'root' ? 0 : n.type === 'notion' ? 125 + (i % 3) * 28 : 195;
    n.x = width / 2 + Math.cos(angle) * dist;
    n.y = height / 2 + Math.sin(angle) * dist;
    n.vx = 0;
    n.vy = 0;
    nodeById.set(n.id, n);
  });

  // Pré-stabilisation rapide (90 itérations déterministes) pour éviter tout saut visuel
  for (let step = 0; step < 95; step++) {
    for (let i = 0; i < graph.nodes.length; i++) {
      const a = graph.nodes[i];
      for (let j = i + 1; j < graph.nodes.length; j++) {
        const b = graph.nodes[j];
        const dx = b.x - a.x || 0.1;
        const dy = b.y - a.y || 0.1;
        const d2 = Math.max(120, dx * dx + dy * dy);
        const rep = 1650 / d2;
        const d = Math.sqrt(d2);
        const fx = (dx / d) * rep;
        const fy = (dy / d) * rep;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }
    for (const e of graph.edges) {
      const a = nodeById.get(e.source);
      const b = nodeById.get(e.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const targetLen = e.kind === 'formule' ? 62 : e.kind === 'pont_semantique' ? 145 : 118;
      const k = (dist - targetLen) * 0.038;
      const fx = (dx / dist) * k;
      const fy = (dy / dist) * k;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }
    for (const n of graph.nodes) {
      if (n.type === 'root') {
        n.x = width / 2;
        n.y = height / 2;
        continue;
      }
      n.vx = (n.vx + (width / 2 - n.x) * 0.006) * 0.78;
      n.vy = (n.vy + (height / 2 - n.y) * 0.006) * 0.78;
      n.x += n.vx;
      n.y += n.vy;
    }
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - width / 2 - camX) / camScale + width / 2,
      y: (sy - height / 2 - camY) / camScale + height / 2
    };
  }

  function draw() {
    const isDark = document.documentElement.dataset.theme === 'slate' || document.documentElement.dataset.theme === 'dark';
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2 + camX, height / 2 + camY);
    ctx.scale(camScale, camScale);
    ctx.translate(-width / 2, -height / 2);

    const activeFocus = hoveredNode || selectedNode;
    const connectedIds = new Set();
    if (activeFocus) {
      connectedIds.add(activeFocus.id);
      for (const e of graph.edges) {
        if (e.source === activeFocus.id) connectedIds.add(e.target);
        if (e.target === activeFocus.id) connectedIds.add(e.source);
      }
    }

    // Liens
    for (const e of graph.edges) {
      const a = nodeById.get(e.source);
      const b = nodeById.get(e.target);
      if (!a || !b) continue;
      const highlighted = activeFocus && (e.source === activeFocus.id || e.target === activeFocus.id);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (e.kind === 'pont_semantique') {
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = highlighted
          ? (isDark ? '#38bdf8' : '#0071e3')
          : (isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(100, 116, 139, 0.24)');
        ctx.lineWidth = highlighted ? 2 : 1.15;
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = highlighted
          ? (isDark ? '#e4e4e7' : '#18181b')
          : (isDark ? 'rgba(161, 161, 170, 0.18)' : 'rgba(24, 24, 27, 0.12)');
        ctx.lineWidth = highlighted ? 1.8 : 1;
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Nœuds
    for (const n of graph.nodes) {
      const matchesFilter = !searchQuery || n.fullLabel.toLowerCase().includes(searchQuery);
      const dimmed = !matchesFilter || (hoveredNode && !connectedIds.has(n.id));
      const pal = CLUSTER_PALETTE[n.cluster % CLUSTER_PALETTE.length];
      const fill = n.type === 'root'
        ? (isDark ? '#fafafa' : '#18181b')
        : (isDark ? pal.dark : pal.light);

      ctx.globalAlpha = dimmed ? 0.22 : 1;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();

      if (selectedNode?.id === n.id || hoveredNode?.id === n.id) {
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = isDark ? '#ffffff' : '#09090b';
        ctx.stroke();
      }

      if (n.type !== 'concept' || camScale > 1.15 || selectedNode?.id === n.id) {
        ctx.font = n.type === 'root'
          ? '600 11.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif'
          : '500 10.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif';
        ctx.fillStyle = isDark ? '#e4e4e7' : '#18181b';
        ctx.textAlign = 'center';
        ctx.fillText(n.label, n.x, n.y + n.radius + 13);
      }
    }

    ctx.globalAlpha = 1;
    ctx.restore();
  }

  draw();

  // Interactions souris : clic, glisser un nœud, panoramique et zoom
  let draggingNode = null;
  let panning = false;
  let lastMouse = { x: 0, y: 0 };

  function hitTest(mx, my) {
    const w = screenToWorld(mx, my);
    for (let i = graph.nodes.length - 1; i >= 0; i--) {
      const n = graph.nodes[i];
      if (Math.hypot(w.x - n.x, w.y - n.y) <= n.radius + 5) return n;
    }
    return null;
  }

  canvas.addEventListener('mousedown', e => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    lastMouse = { x: mx, y: my };
    const hit = hitTest(mx, my);
    if (hit) {
      draggingNode = hit;
      selectedNode = hit;
      renderInspectorNode(hit);
      draw();
    } else {
      panning = true;
    }
  });

  canvas.addEventListener('mousemove', e => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (draggingNode) {
      const w = screenToWorld(mx, my);
      draggingNode.x = w.x;
      draggingNode.y = w.y;
      draw();
      return;
    }
    if (panning) {
      camX += mx - lastMouse.x;
      camY += my - lastMouse.y;
      lastMouse = { x: mx, y: my };
      draw();
      return;
    }
    const hit = hitTest(mx, my);
    if (hit !== hoveredNode) {
      hoveredNode = hit;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      draw();
    }
  });

  window.addEventListener('mouseup', () => {
    draggingNode = null;
    panning = false;
  });

  canvas.addEventListener('dblclick', e => {
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    if (hit && onJumpToPdf) {
      onJumpToPdf({ page: hit.page, notionId: hit.notionId || null, extrait: hit.fullLabel });
    }
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    camScale = Math.max(0.55, Math.min(2.4, camScale * factor));
    draw();
  }, { passive: false });

  container.querySelector('#graphify-reset-cam')?.addEventListener('click', () => {
    camX = 0;
    camY = 0;
    camScale = 1;
    draw();
  });

  container.querySelector('#graphify-search-input')?.addEventListener('input', e => {
    searchQuery = e.target.value.trim().toLowerCase();
    draw();
  });
}
