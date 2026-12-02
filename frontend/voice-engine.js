// Moteur Sensoriel & Voix Neuronale Humaine (Gemini 3.8 Flash TTS + Orbe 60fps + Barge-In)

export const GEMINI_VOICE_PRESETS = [
  { id: 'gemini:Sulafat', voice: 'Sulafat', label: 'Camille (Chaleureuse • IA)' },
  { id: 'gemini:Vindemiatrix', voice: 'Vindemiatrix', label: 'Claire (Douce • IA)' },
  { id: 'gemini:Gacrux', voice: 'Gacrux', label: 'Marc (Posé • IA)' },
  { id: 'gemini:Achird', voice: 'Achird', label: 'Léo (Amical • IA)' },
  { id: 'gemini:Kore', voice: 'Kore', label: 'Sofia (Claire • IA)' }
];

class SensoryEngine {
  constructor() {
    this.audioCtx = null;
    this.soundEnabled = true;
    this.activeCall = false;
    this.paused = false;
    this.state = 'idle'; // 'idle' | 'listening' | 'thinking' | 'speaking'
    this.recognition = null;
    this.micStream = null;
    this.analyser = null;
    this.animFrame = null;
    this.phase = 0;
    this.currentEnergy = 0.08;
    this.onUserUtterance = null;
    this.preferredVoiceURI = localStorage.getItem('ap_voice_uri') || 'gemini:Sulafat';
    this.languageBcp47 = 'fr-FR';
    this.bargeInInterval = null;
    this.currentAudio = null;
    this.speechSessionId = 0;
    this.speechFetcher = null;
    this.lastEngineMode = 'neural';
    this.recognitionRetries = 0;
  }

  setSpeechFetcher(fn) {
    this.speechFetcher = typeof fn === 'function' ? fn : null;
  }

  setLanguage(bcp47 = 'fr-FR') {
    this.languageBcp47 = String(bcp47 || 'fr-FR');
  }

  ensureAudioContext() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this.audioCtx = new Ctx();
    }
    if (this.audioCtx?.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  // Micro-effets acoustiques subtils (Calm Sensory Earcons — Web Audio API pur, zéro fichier lourd)
  playEarcon(type = 'tap') {
    if (!this.soundEnabled) return;
    try {
      const ctx = this.ensureAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'tap') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(680, now + 0.045);
        gain.gain.setValueAtTime(0.025, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
        osc.start(now);
        osc.stop(now + 0.055);
      } else if (type === 'connect') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.18);
        gain.gain.setValueAtTime(0.045, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        osc.start(now);
        osc.stop(now + 0.3);
      } else if (type === 'success') {
        [523.25, 659.25, 783.99].forEach((freq, i) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = 'triangle';
          o.frequency.setValueAtTime(freq, now + i * 0.07);
          g.gain.setValueAtTime(0.035, now + i * 0.07);
          g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.07 + 0.22);
          o.connect(g);
          g.connect(ctx.destination);
          o.start(now + i * 0.07);
          o.stop(now + i * 0.07 + 0.24);
        });
      }
    } catch {
      // Silencieux si bloqué par politique autoplay
    }
  }

  // Sélection intelligente des meilleures voix neuronales selon la langue active
  getRankedVoicesForLanguage(bcp47 = this.languageBcp47) {
    if (!('speechSynthesis' in window)) return [];
    const all = window.speechSynthesis.getVoices();
    const base = String(bcp47 || 'fr-FR').split(/[-_]/)[0].toLowerCase();
    const matched = all.filter(v => {
      const langLow = String(v.lang || '').toLowerCase();
      return langLow === base || langLow.startsWith(`${base}-`) || langLow.startsWith(`${base}_`);
    });
    const pool = matched.length ? matched : all;
    return pool.sort((a, b) => {
      const score = v => {
        let s = 0;
        const n = v.name.toLowerCase();
        if (n.includes('natural') || n.includes('neural')) s += 120;
        if (n.includes('online')) s += 70;
        if (n.includes('denise') || n.includes('henri') || n.includes('eloise') || n.includes('vivienne') || n.includes('remy') || n.includes('jenny') || n.includes('aria') || n.includes('guy')) s += 55;
        if (n.includes('google')) s += 50;
        if (!v.localService) s += 30;
        if (n.includes('desktop') || n.includes('hortense') || n.includes('paul') || n.includes('julie') || n.includes('sapi')) s -= 120;
        return s;
      };
      return score(b) - score(a);
    });
  }

  getRankedFrenchVoices() {
    return this.getRankedVoicesForLanguage(this.languageBcp47);
  }

  pickBestVoice() {
    const voices = this.getRankedVoicesForLanguage(this.languageBcp47);
    if (this.preferredVoiceURI) {
      const found = voices.find(v => v.voiceURI === this.preferredVoiceURI);
      if (found) return found;
    }
    return voices[0] || null;
  }

  // Orbe acoustique animé 60fps type Siri / Gemini Live (Images 2 & 3)
  startOrbAnimation(canvas) {
    if (!canvas) return;
    cancelAnimationFrame(this.animFrame);
    const ctx = canvas.getContext('2d');

    const render = () => {
      if (!this.activeCall) return;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      ctx.clearRect(0, 0, w, h);

      let targetEnergy = 0.12;
      if (this.analyser && (this.state === 'listening' || this.state === 'speaking')) {
        const data = new Uint8Array(this.analyser.frequencyBinCount);
        this.analyser.getByteFrequencyData(data);
        const avg = data.slice(0, 24).reduce((s, v) => s + v, 0) / 24;
        targetEnergy = Math.max(0.16, Math.min(1.0, avg / 115));
      } else if (this.state === 'speaking') {
        targetEnergy = 0.42 + 0.28 * Math.abs(Math.sin(this.phase * 2.3));
      } else if (this.state === 'thinking') {
        targetEnergy = 0.28 + 0.12 * Math.sin(this.phase * 4);
      }
      this.currentEnergy += (targetEnergy - this.currentEnergy) * 0.22;
      this.phase += 0.055;

      // Halo sphérique apaisant (Bleu dilué & Sauge douce — zéro violet)
      const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.46);
      if (this.state === 'thinking') {
        bgGrad.addColorStop(0, 'rgba(68, 129, 181, 0.42)');
        bgGrad.addColorStop(0.65, 'rgba(52, 135, 148, 0.16)');
      } else if (this.state === 'speaking') {
        bgGrad.addColorStop(0, 'rgba(58, 139, 104, 0.46)');
        bgGrad.addColorStop(0.65, 'rgba(68, 129, 181, 0.18)');
      } else {
        bgGrad.addColorStop(0, 'rgba(68, 129, 181, 0.38)');
        bgGrad.addColorStop(0.65, 'rgba(58, 139, 104, 0.15)');
      }
      bgGrad.addColorStop(1, 'rgba(24, 34, 46, 0)');
      ctx.fillStyle = bgGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.46, 0, Math.PI * 2);
      ctx.fill();

      // 3 ondes sinusoïdales sobres (bleu dilué, vert sauge et blanc cassé — zéro violet)
      const waves = [
        { color: 'rgba(106, 164, 212, 0.9)', freq: 2.2, speed: 1.0, amp: 1.0 },
        { color: 'rgba(94, 184, 146, 0.82)', freq: 3.1, speed: -1.3, amp: 0.75 },
        { color: 'rgba(246, 244, 239, 0.65)', freq: 1.6, speed: 0.8, amp: 0.6 }
      ];

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.42, 0, Math.PI * 2);
      ctx.clip();

      for (const wv of waves) {
        ctx.beginPath();
        for (let x = 4; x <= w - 4; x += 2) {
          const norm = (x - cx) / (w * 0.42);
          const envelope = Math.max(0, 1 - norm * norm);
          const y =
            cy +
            Math.sin(norm * Math.PI * wv.freq + this.phase * wv.speed * 2.2) *
              (h * 0.28) *
              this.currentEnergy *
              wv.amp *
              envelope;
          if (x === 4) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = wv.color;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      ctx.restore();

      // Anneau extérieur subtil
      ctx.strokeStyle = this.state === 'speaking' ? 'rgba(52, 211, 153, 0.65)' : 'rgba(96, 165, 250, 0.48)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.42, 0, Math.PI * 2);
      ctx.stroke();

      this.animFrame = requestAnimationFrame(render);
    };

    render();
  }

  async initMicAnalyser() {
    if (this.micStream) return;
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = this.ensureAudioContext();
      if (ctx) {
        const src = ctx.createMediaStreamSource(this.micStream);
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 128;
        src.connect(this.analyser);
      }
    } catch {
      // Continue même sans flux WebAudio si SpeechRecognition seul est géré
    }
  }

  // Démarre une vraie conversation bidirectionnelle continue mains-libres
  async startContinuousSession({ canvasEl, onStatusChange, onUtterance }) {
    this.activeCall = true;
    this.paused = false;
    this.recognitionRetries = 0;
    this.onStatusChange = onStatusChange;
    this.onUserUtterance = onUtterance;
    this.playEarcon('connect');
    // Sur Windows/Chromium, garder getUserMedia ouvert bloque parfois SpeechRecognition (audio-capture) :
    // l'orbe reste animé à 60 fps sans verrouiller le micro système.
    this.analyser = null;
    this.startOrbAnimation(canvasEl);
    this.listenNextTurn();
  }

  setState(newState, title, subtitle) {
    this.state = newState;
    if (this.onStatusChange) this.onStatusChange(newState, title, subtitle);
  }

  listenNextTurn() {
    if (!this.activeCall || this.paused) return;
    if ('speechSynthesis' in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      this.setState('idle', 'Mode vocal assisté', 'Tape ta question ou utilise Chrome/Edge pour le micro continu.');
      return;
    }

    try {
      if (this.recognition) {
        this.recognition.onend = null;
        this.recognition.abort();
      }
    } catch {}

    const rec = new SpeechRec();
    rec.lang = this.languageBcp47 || 'fr-FR';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    this.recognition = rec;

    let finalTxt = '';
    let interimTxt = '';

    this.setState('listening', 'À ton écoute en continu…', 'Parle naturellement — je te réponds puis je t’écoute à nouveau.');

    rec.onresult = ev => {
      this.recognitionRetries = 0;
      interimTxt = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const chunk = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalTxt += chunk + ' ';
        else interimTxt += chunk;
      }
      const shown = (finalTxt + interimTxt).trim();
      if (shown) this.setState('listening', 'Je t’écoute…', `« ${shown} »`);
    };

    rec.onend = async () => {
      if (!this.activeCall || this.paused) return;
      const spoken = (finalTxt || interimTxt).trim();
      if (spoken.length >= 2) {
        this.recognitionRetries = 0;
        this.setState('thinking', 'Analyse cognitive en cours…', `« ${spoken} »`);
        if (this.onUserUtterance) {
          try {
            await this.onUserUtterance(spoken);
          } catch {
            this.setState('listening', 'Micro prêt', 'Réponse interrompue — tu peux reparler.');
            setTimeout(() => {
              if (this.activeCall && !this.paused) this.listenNextTurn();
            }, 350);
          }
        }
      } else {
        // Relance automatiquement l'écoute en continu sans jamais couper l'appel !
        setTimeout(() => {
          if (this.activeCall && !this.paused && this.state !== 'speaking' && this.state !== 'thinking') {
            this.listenNextTurn();
          }
        }, 280);
      }
    };

    rec.onerror = ev => {
      if (!this.activeCall || this.paused) return;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        this.setState('idle', 'Micro non autorisé', 'Autorise le micro dans la barre d’adresse du navigateur.');
        return;
      }
      this.recognitionRetries = Math.min(4, (this.recognitionRetries || 0) + 1);
      const delayMs = this.recognitionRetries === 1 ? 300 : (this.recognitionRetries === 2 ? 750 : 1400);
      if (ev.error === 'network' || ev.error === 'audio-capture') {
        this.setState('listening', 'Reconnexion micro…', 'Patiente une seconde puis reparle.');
      }
      setTimeout(() => {
        if (this.activeCall && !this.paused && (this.state === 'listening' || this.state === 'idle')) {
          this.listenNextTurn();
        }
      }, delayMs);
    };

    try {
      rec.start();
    } catch {
      setTimeout(() => {
        if (this.activeCall && !this.paused) this.listenNextTurn();
      }, 500);
    }
  }

  cleanSpeechText(rawText) {
    let base = String(rawText || '');
    const boardIdx = base.search(/\[TABLEAU_ECRAN\]/i);
    if (boardIdx >= 0) {
      const spokenLead = base.slice(0, boardIdx).trim();
      base = spokenLead.length >= 12 ? spokenLead : base.replace(/\[TABLEAU_ECRAN\]/gi, ' ');
    }
    return base
      .replace(/```wise-diagram[\s\S]*?```/gi, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\[(?:PAGE_PDF|Page)\s*\d+\]/gi, ' ')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\$\$([^$]+)\$\$/g, ' $1 ')
      .replace(/\$([^$]+)\$/g, ' $1 ')
      .replace(/\\d?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, ' $1 sur $2 ')
      .replace(/\\(?:overrightarrow|vec)\s*\{([^{}]+)\}/g, ' vecteur $1 ')
      .replace(/\\sqrt\s*\{([^{}]+)\}/g, ' racine carrée de $1 ')
      .replace(/10\s*\^\s*\{?(-?\d+)\}?/g, (_, exp) => ` dix puissance ${exp.startsWith('-') ? `moins ${exp.slice(1)}` : exp} `)
      .replace(/\bm\s*\/\s*s(?:\s*\^\s*2|²)/gi, ' mètres par seconde carré ')
      .replace(/\bm\s*\/\s*s\b/gi, ' mètres par seconde ')
      .replace(/\bkm\s*\/\s*h\b/gi, ' kilomètres par heure ')
      .replace(/(\d+(?:[.,]\d+)?)\s*°/g, '$1 degrés ')
      .replace(/\\Delta|Δ/g, ' delta ')
      .replace(/\\sum|∑/g, ' somme de ')
      .replace(/\\approx|≈/g, ' environ égal à ')
      .replace(/\\neq|≠/g, ' différent de ')
      .replace(/\\leq|≤/g, ' inférieur ou égal à ')
      .replace(/\\geq|≥/g, ' supérieur ou égal à ')
      .replace(/\\wedge|∧/g, ' vectoriel ')
      .replace(/\\cdot|·|\\times|×/g, ' fois ')
      .replace(/->|→|⇒/g, ' donne ')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}*#_`~>\\]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  groupNaturalChunks(cleanText, maxLen = 280) {
    const sentences = (cleanText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [cleanText])
      .map(s => s.trim())
      .filter(Boolean);
    const chunks = [];
    let cur = '';
    for (const s of sentences) {
      if (cur && (cur.length + s.length + 1 > maxLen)) {
        chunks.push(cur);
        cur = s;
      } else {
        cur = cur ? `${cur} ${s}` : s;
      }
    }
    if (cur) chunks.push(cur);
    return chunks.length ? chunks : [cleanText];
  }

  stopCurrentAudio() {
    this.speechSessionId += 1;
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch {}
      this.currentAudio = null;
    }
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }

  playAudioBase64(b64, mimeType = 'audio/wav', sessionId) {
    return new Promise((resolve, reject) => {
      if (sessionId !== this.speechSessionId) return resolve(false);
      const audio = new Audio(`data:${mimeType};base64,${b64}`);
      this.currentAudio = audio;
      const done = ok => {
        if (this.currentAudio === audio) this.currentAudio = null;
        resolve(ok);
      };
      audio.onended = () => done(true);
      audio.onerror = () => {
        if (this.currentAudio === audio) this.currentAudio = null;
        reject(new Error('AUDIO_PLAYBACK_ERROR'));
      };
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(err => {
          if (this.currentAudio === audio) this.currentAudio = null;
          reject(err);
        });
      }
    });
  }

  // Lecture vocale naturelle : priorité Voix Neuronale Humaine Gemini 3.8 Flash TTS, repli local hors-ligne
  async speakNatural(rawText, optionsOrCallback = null) {
    const opts = typeof optionsOrCallback === 'function'
      ? { onFinished: optionsOrCallback }
      : (optionsOrCallback || {});
    const standalone = Boolean(opts.standalone);

    if (!standalone && (!this.activeCall || this.paused)) {
      if (opts.onFinished) opts.onFinished();
      return;
    }

    const cleanText = this.cleanSpeechText(rawText);
    if (!cleanText) {
      if (opts.onFinished) opts.onFinished();
      if (!standalone) this.listenNextTurn();
      return;
    }

    this.stopCurrentAudio();
    const mySession = this.speechSessionId;
    // Découpage en blocs de 520 car. avec préchargement du bloc N+1 pendant la lecture du bloc N
    const chunks = this.groupNaturalChunks(cleanText, 520);
    const pref = this.preferredVoiceURI || 'gemini:Sulafat';
    const isGeminiVoice = pref.startsWith('gemini:') || pref === '';
    const geminiVoiceName = pref.startsWith('gemini:') ? pref.slice(7) : 'Sulafat';
    const langShort = String(this.languageBcp47 || 'fr-FR').split(/[-_]/)[0].toLowerCase();
    let spokenChunksCount = 0;

    const fetchWithRetry = async part => {
      let lastErr;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          return await this.speechFetcher({ text: part, voice: geminiVoiceName, lang: langShort });
        } catch (err) {
          lastErr = err;
          if (attempt === 0) {
            await new Promise(r => setTimeout(r, 300));
            if (mySession !== this.speechSessionId) return null;
          }
        }
      }
      throw lastErr || new Error('GEMINI_TTS_UNAVAILABLE');
    };

    if (isGeminiVoice && this.speechFetcher) {
      try {
        this.lastEngineMode = 'neural';
        this.setState('speaking', 'Voix neuronale humaine…', chunks[0]?.slice(0, 92) || '');

        let pendingPromise = fetchWithRetry(chunks[0]);

        for (let i = 0; i < chunks.length; i++) {
          if (mySession !== this.speechSessionId || (!standalone && (!this.activeCall || this.paused))) return;
          const part = chunks[i];
          const ttsRes = await pendingPromise;
          if (mySession !== this.speechSessionId || (!standalone && (!this.activeCall || this.paused))) return;

          if (!ttsRes?.audio_base64) {
            throw new Error('NO_GEMINI_AUDIO');
          }

          // Lance le préchargement du morceau suivant en parallèle de l'écoute courante
          pendingPromise = (i + 1 < chunks.length)
            ? fetchWithRetry(chunks[i + 1]).catch(() => null)
            : null;

          this.setState('speaking', chunks.length > 1 ? `Voix WISE (${i + 1}/${chunks.length})` : 'Voix WISE', part.slice(0, 96));
          if (opts.onSentenceStart) {
            try { opts.onSentenceStart(i, chunks.length, part); } catch {}
          }
          await this.playAudioBase64(ttsRes.audio_base64, ttsRes.mime_type || 'audio/wav', mySession);
          spokenChunksCount = i + 1;
        }

        if (opts.onFinished) opts.onFinished();
        if (!standalone && this.activeCall && !this.paused && mySession === this.speechSessionId) {
          setTimeout(() => this.listenNextTurn(), 200);
        }
        return;
      } catch {
        if (mySession !== this.speechSessionId) return;
      }
    }

    const remainingText = chunks.slice(spokenChunksCount).join(' ').trim();
    if (!remainingText || !('speechSynthesis' in window)) {
      if (opts.onFinished) opts.onFinished();
      if (!standalone) this.listenNextTurn();
      return;
    }

    const voice = this.pickBestVoice();
    const isNaturalLocal = /natural|neural|online|google/i.test(voice?.name || '');
    // Ne jamais basculer automatiquement sur une voix mécanique Windows/SAPI si l'utilisateur attend une voix humaine Gemini
    if (isGeminiVoice && (!voice || !isNaturalLocal)) {
      this.lastEngineMode = 'text_only_no_robotic_sapi';
      this.setState(
        'idle',
        'Voix neuronale momentanément indisponible',
        'Explication complète affichée au tableau (voix mécanique bloquée).'
      );
      if (opts.onVoiceFallback) {
        try { opts.onVoiceFallback({ reason: 'robotic_voice_blocked' }); } catch {}
      }
      if (opts.onFinished) opts.onFinished();
      if (!standalone && this.activeCall && !this.paused && mySession === this.speechSessionId) {
        setTimeout(() => this.listenNextTurn(), 420);
      }
      return;
    }

    this.lastEngineMode = isNaturalLocal ? 'local_natural' : 'local_basic';
    const sentences = (remainingText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [remainingText])
      .map(s => s.trim())
      .filter(Boolean);
    let idx = 0;

    this.setState(
      'speaking',
      isNaturalLocal ? 'Voix secours hors-ligne (locale)' : 'Voix secours basique (Gemini TTS saturé)',
      sentences[0]?.slice(0, 90) || ''
    );

    const speakNextSentence = () => {
      if (mySession !== this.speechSessionId || (!standalone && (!this.activeCall || this.paused)) || idx >= sentences.length) {
        if (opts.onFinished) opts.onFinished();
        if (!standalone && this.activeCall && !this.paused && mySession === this.speechSessionId) {
          setTimeout(() => this.listenNextTurn(), 260);
        }
        return;
      }

      const currentIdx = idx;
      const part = sentences[idx++];
      this.setState(
        'speaking',
        `${isNaturalLocal ? 'Voix locale' : 'Secours basique'} (${currentIdx + 1}/${sentences.length})`,
        part.slice(0, 96)
      );
      if (opts.onSentenceStart) {
        try { opts.onSentenceStart(currentIdx, sentences.length, part); } catch {}
      }

      const utter = new SpeechSynthesisUtterance(part);
      utter.lang = voice?.lang || this.languageBcp47 || 'fr-FR';
      if (voice) utter.voice = voice;
      utter.rate = isNaturalLocal ? 1.0 : 0.94;
      utter.pitch = 1.0;

      utter.onend = () => speakNextSentence();
      utter.onerror = () => speakNextSentence();
      window.speechSynthesis.speak(utter);
    };

    speakNextSentence();
  }

  speakStandalone(rawText, options = {}) {
    return this.speakNatural(rawText, { ...options, standalone: true });
  }

  interruptAndListen() {
    this.stopCurrentAudio();
    this.paused = false;
    this.listenNextTurn();
  }

  togglePause() {
    this.paused = !this.paused;
    if (this.paused) {
      this.stopCurrentAudio();
      try { this.recognition?.abort(); } catch {}
      this.setState('idle', 'Appel en pause', 'Appuie sur Reprendre dès que tu es prêt.');
    } else {
      this.listenNextTurn();
    }
    return this.paused;
  }

  hangup() {
    this.activeCall = false;
    this.paused = false;
    cancelAnimationFrame(this.animFrame);
    this.stopCurrentAudio();
    try { this.recognition?.abort(); } catch {}
    if (this.micStream) {
      this.micStream.getTracks().forEach(t => t.stop());
      this.micStream = null;
    }
  }
}

export const sensory = new SensoryEngine();
