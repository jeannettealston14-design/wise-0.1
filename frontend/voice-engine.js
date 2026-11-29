// Moteur Sensoriel & Orbe Vocal Neuronal Continu (60fps Canvas + Conversation Mains-Libres + Barge-In + Voix Naturelle)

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
    this.preferredVoiceURI = localStorage.getItem('ap_voice_uri') || '';
    this.languageBcp47 = 'fr-FR';
    this.bargeInInterval = null;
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
        if (n.includes('natural') || n.includes('neural')) s += 100;
        if (n.includes('online')) s += 60;
        if (n.includes('denise') || n.includes('henri') || n.includes('eloise') || n.includes('vivienne') || n.includes('remy') || n.includes('jenny') || n.includes('aria') || n.includes('guy')) s += 50;
        if (n.includes('google')) s += 45;
        if (!v.localService) s += 25;
        if (n.includes('desktop')) s -= 60;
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

      // Halo sphérique sobre (teintes Apple Bleu Système & Cyan doux — zéro violet)
      const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.46);
      if (this.state === 'thinking') {
        bgGrad.addColorStop(0, 'rgba(0, 113, 227, 0.45)');
        bgGrad.addColorStop(0.65, 'rgba(56, 189, 248, 0.16)');
      } else if (this.state === 'speaking') {
        bgGrad.addColorStop(0, 'rgba(52, 199, 89, 0.48)');
        bgGrad.addColorStop(0.65, 'rgba(0, 113, 227, 0.2)');
      } else {
        bgGrad.addColorStop(0, 'rgba(0, 113, 227, 0.4)');
        bgGrad.addColorStop(0.65, 'rgba(14, 165, 233, 0.15)');
      }
      bgGrad.addColorStop(1, 'rgba(24, 24, 27, 0)');
      ctx.fillStyle = bgGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.46, 0, Math.PI * 2);
      ctx.fill();

      // 3 ondes sinusoïdales sobres (bleu Apple, argent et émeraude doux — zéro violet)
      const waves = [
        { color: 'rgba(10, 132, 255, 0.9)', freq: 2.2, speed: 1.0, amp: 1.0 },
        { color: 'rgba(52, 199, 89, 0.78)', freq: 3.1, speed: -1.3, amp: 0.75 },
        { color: 'rgba(228, 228, 231, 0.65)', freq: 1.6, speed: 0.8, amp: 0.6 }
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
    this.onStatusChange = onStatusChange;
    this.onUserUtterance = onUtterance;
    this.playEarcon('connect');
    await this.initMicAnalyser();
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
        this.setState('thinking', 'Analyse cognitive en cours…', `« ${spoken} »`);
        if (this.onUserUtterance) {
          await this.onUserUtterance(spoken);
        }
      } else {
        // Relance automatiquement l'écoute en continu sans jamais couper l'appel !
        setTimeout(() => {
          if (this.activeCall && !this.paused && this.state !== 'speaking' && this.state !== 'thinking') {
            this.listenNextTurn();
          }
        }, 320);
      }
    };

    rec.onerror = ev => {
      if (!this.activeCall || this.paused) return;
      if (ev.error === 'no-speech' || ev.error === 'aborted') {
        setTimeout(() => {
          if (this.activeCall && !this.paused && this.state === 'listening') this.listenNextTurn();
        }, 350);
      } else if (ev.error === 'not-allowed') {
        this.setState('idle', 'Micro non autorisé', 'Autorise le micro dans la barre d’adresse du navigateur.');
      }
    };

    try {
      rec.start();
    } catch {
      setTimeout(() => {
        if (this.activeCall && !this.paused) this.listenNextTurn();
      }, 500);
    }
  }

  // Lecture vocale naturelle par groupes de souffle + synchronisation phrase par phrase avec le PDF + reprise auto du micro !
  speakNatural(rawText, optionsOrCallback = null) {
    const opts = typeof optionsOrCallback === 'function'
      ? { onFinished: optionsOrCallback }
      : (optionsOrCallback || {});

    if (!this.activeCall || this.paused) {
      if (opts.onFinished) opts.onFinished();
      return;
    }

    const cleanText = String(rawText || '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}*#_`~>]/gu, '')
      .replace(/\[Page \d+\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!('speechSynthesis' in window) || !cleanText) {
      if (opts.onFinished) opts.onFinished();
      this.listenNextTurn();
      return;
    }

    window.speechSynthesis.cancel();
    const voice = this.pickBestVoice();

    const sentences = (cleanText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [cleanText])
      .map(s => s.trim())
      .filter(Boolean);
    let idx = 0;

    this.setState('speaking', 'Explication synchronisée au PDF…', sentences[0]?.slice(0, 90) || '');

    const speakNextSentence = () => {
      if (!this.activeCall || this.paused || idx >= sentences.length) {
        if (opts.onFinished) opts.onFinished();
        if (this.activeCall && !this.paused) {
          setTimeout(() => this.listenNextTurn(), 260);
        }
        return;
      }

      const currentIdx = idx;
      const part = sentences[idx++];
      this.setState('speaking', `Explication (${currentIdx + 1}/${sentences.length})`, part.slice(0, 96));
      if (opts.onSentenceStart) {
        try { opts.onSentenceStart(currentIdx, sentences.length, part); } catch {}
      }

      const utter = new SpeechSynthesisUtterance(part);
      utter.lang = voice?.lang || this.languageBcp47 || 'fr-FR';
      if (voice) utter.voice = voice;
      utter.rate = voice?.name?.toLowerCase().includes('natural') ? 1.02 : 1.05;
      utter.pitch = 1.01;

      utter.onend = () => speakNextSentence();
      utter.onerror = () => speakNextSentence();
      window.speechSynthesis.speak(utter);
    };

    speakNextSentence();
  }

  interruptAndListen() {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    this.paused = false;
    this.listenNextTurn();
  }

  togglePause() {
    this.paused = !this.paused;
    if (this.paused) {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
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
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    try { this.recognition?.abort(); } catch {}
    if (this.micStream) {
      this.micStream.getTracks().forEach(t => t.stop());
      this.micStream = null;
    }
  }
}

export const sensory = new SensoryEngine();
