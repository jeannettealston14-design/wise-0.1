// Moteur léger d'internationalisation (i18n) pour Agent Pédagogue / WISE — zéro dépendance externe

export const SUPPORTED_LANGUAGES = [
  { code: 'fr', label: 'Français', bcp47: 'fr-FR', dir: 'ltr', aiName: 'French (Français)' },
  { code: 'en', label: 'English', bcp47: 'en-US', dir: 'ltr', aiName: 'English' },
  { code: 'es', label: 'Español', bcp47: 'es-ES', dir: 'ltr', aiName: 'Spanish (Español)' },
  { code: 'de', label: 'Deutsch', bcp47: 'de-DE', dir: 'ltr', aiName: 'German (Deutsch)' },
  { code: 'pt', label: 'Português', bcp47: 'pt-BR', dir: 'ltr', aiName: 'Portuguese (Português)' },
  { code: 'ar', label: 'العربية', bcp47: 'ar-SA', dir: 'rtl', aiName: 'Arabic (العربية)' },
  { code: 'auto', label: 'Auto (Langue libre)', bcp47: 'fr-FR', dir: 'ltr', aiName: 'the exact language used by the learner in their message' }
];

const SUPPORTED_CODES = new Set(SUPPORTED_LANGUAGES.map(l => l.code));

export const TRANSLATIONS = {
  fr: {
    nav_home: 'Suivi',
    nav_study: 'Étude PDF',
    nav_sheets: 'Fiches & Dossiers',
    nav_exercises: 'Exercices & Quiz',
    nav_exam: 'Composition',
    nav_planning: 'Planning',
    nav_docs: 'Documents',
    nav_profile: 'Profil & Clé IA',
    btn_import_pdf: 'Importer un PDF',
    theme_night: 'Mode Nuit',
    theme_day: 'Mode Jour',
    theme_night_active: 'Mode Nuit actif',
    sound_on: 'Son',
    sound_muted: 'Muet',
    lang_label: 'Langue',
    lang_auto_desc: 'Réponse auto dans la langue de ta question',
    import_title: 'Importer un document',
    import_drop: 'Déposer un fichier PDF ou cliquer pour parcourir',
    import_doc_name: 'Nom du document',
    import_subject_auto_label: 'Matière (détection auto par défaut)',
    import_subject_auto_opt: 'Automatique (WISE analyse le document)',
    btn_cancel: 'Annuler',
    btn_import: 'Importer',
    tutor_label: 'Tuteur',
    btn_voice: 'Vocal',
    qa_step_by_step: 'Pas à pas',
    qa_analogy: 'Analogie terrain',
    qa_practice: "S'entraîner",
    qa_graph: 'Graphe',
    chat_placeholder: 'Poser une question sur le document…',
    btn_send: 'Envoyer',
    pdf_night: 'PDF Nuit',
    pdf_light: 'PDF Clair',
    exam_realtime: 'Épreuve chronométrée en temps réel',
    exam_import_pdf: 'Importer un sujet PDF',
    exam_start: 'Démarrer',
    exam_apc_gen_label: 'Générer un sujet officiel / adaptatif depuis le cours actif :',
    exam_apc_gen_btn: "Générer l'épreuve",
    profile_lang_title: "Langue de l'application & du tuteur",
    profile_lang_hint: 'Change librement la langue de l’interface, du tuteur IA, des fiches, des quiz et de la voix (même si le PDF est dans une autre langue).'
  },
  en: {
    nav_home: 'Dashboard',
    nav_study: 'PDF Study',
    nav_sheets: 'Sheets & Guides',
    nav_exercises: 'Practice & Quiz',
    nav_exam: 'Mock Exam',
    nav_planning: 'Schedule',
    nav_docs: 'Documents',
    nav_profile: 'Profile & AI Key',
    btn_import_pdf: 'Import PDF',
    theme_night: 'Dark Mode',
    theme_day: 'Light Mode',
    theme_night_active: 'Dark Mode on',
    sound_on: 'Sound',
    sound_muted: 'Muted',
    lang_label: 'Language',
    lang_auto_desc: 'Auto-reply in the language of your question',
    import_title: 'Import a document',
    import_drop: 'Drop a PDF file or click to browse',
    import_doc_name: 'Document title',
    import_subject_auto_label: 'Subject (auto-detected by default)',
    import_subject_auto_opt: 'Automatic (WISE analyzes document)',
    btn_cancel: 'Cancel',
    btn_import: 'Import',
    tutor_label: 'Tutor',
    btn_voice: 'Voice',
    qa_step_by_step: 'Step by step',
    qa_analogy: 'Real-life analogy',
    qa_practice: 'Practice',
    qa_graph: 'Graph',
    chat_placeholder: 'Ask a question about this document…',
    btn_send: 'Send',
    pdf_night: 'PDF Dark',
    pdf_light: 'PDF Light',
    exam_realtime: 'Real-time timed examination',
    exam_import_pdf: 'Import exam PDF',
    exam_start: 'Start exam',
    exam_apc_gen_label: 'Generate an official / adaptive exam from the active course:',
    exam_apc_gen_btn: 'Generate exam',
    profile_lang_title: 'App & AI Tutor Language',
    profile_lang_hint: 'Freely switch the UI, AI tutor, visual sheets, quizzes, and voice language (even when your PDF is in another language).'
  },
  es: {
    nav_home: 'Seguimiento',
    nav_study: 'Estudio PDF',
    nav_sheets: 'Fichas y Guías',
    nav_exercises: 'Práctica y Quiz',
    nav_exam: 'Simulacro',
    nav_planning: 'Agenda',
    nav_docs: 'Documentos',
    nav_profile: 'Perfil y Clave IA',
    btn_import_pdf: 'Importar PDF',
    theme_night: 'Modo Noche',
    theme_day: 'Modo Día',
    theme_night_active: 'Modo Noche activo',
    sound_on: 'Sonido',
    sound_muted: 'Silencio',
    lang_label: 'Idioma',
    lang_auto_desc: 'Respuesta automática en el idioma de tu pregunta',
    import_title: 'Importar documento',
    import_drop: 'Suelta un PDF o haz clic para explorar',
    import_doc_name: 'Nombre del documento',
    import_subject_auto_label: 'Materia (detección automática)',
    import_subject_auto_opt: 'Automático (WISE analiza el documento)',
    btn_cancel: 'Cancelar',
    btn_import: 'Importar',
    tutor_label: 'Tutor',
    btn_voice: 'Voz',
    qa_step_by_step: 'Paso a paso',
    qa_analogy: 'Analogía real',
    qa_practice: 'Practicar',
    qa_graph: 'Grafo',
    chat_placeholder: 'Haz una pregunta sobre el documento…',
    btn_send: 'Enviar',
    pdf_night: 'PDF Noche',
    pdf_light: 'PDF Claro',
    exam_realtime: 'Examen cronometrado en tiempo real',
    exam_import_pdf: 'Importar examen PDF',
    exam_start: 'Comenzar',
    exam_apc_gen_label: 'Generar una prueba oficial / adaptativa desde el curso activo:',
    exam_apc_gen_btn: 'Generar examen',
    profile_lang_title: 'Idioma de la aplicación y del tutor',
    profile_lang_hint: 'Cambia libremente el idioma de la interfaz, el tutor IA, las fichas y la voz, incluso si el PDF está en otro idioma.'
  },
  de: {
    nav_home: 'Übersicht',
    nav_study: 'PDF-Studium',
    nav_sheets: 'Lernkarten',
    nav_exercises: 'Übungen & Quiz',
    nav_exam: 'Prüfung',
    nav_planning: 'Zeitplan',
    nav_docs: 'Dokumente',
    nav_profile: 'Profil & KI-Key',
    btn_import_pdf: 'PDF importieren',
    theme_night: 'Nachtmodus',
    theme_day: 'Tagmodus',
    theme_night_active: 'Nachtmodus aktiv',
    sound_on: 'Ton',
    sound_muted: 'Stumm',
    lang_label: 'Sprache',
    lang_auto_desc: 'Automatische Antwort in der Sprache deiner Frage',
    import_title: 'Dokument importieren',
    import_drop: 'PDF hier ablegen oder klicken',
    import_doc_name: 'Dokumentname',
    import_subject_auto_label: 'Fach (automatische Erkennung)',
    import_subject_auto_opt: 'Automatisch (WISE analysiert das Dokument)',
    btn_cancel: 'Abbrechen',
    btn_import: 'Importieren',
    tutor_label: 'Tutor',
    btn_voice: 'Sprache',
    qa_step_by_step: 'Schritt für Schritt',
    qa_analogy: 'Praxis-Analogie',
    qa_practice: 'Üben',
    qa_graph: 'Wissensgraph',
    chat_placeholder: 'Stelle eine Frage zum Dokument…',
    btn_send: 'Senden',
    pdf_night: 'PDF Nacht',
    pdf_light: 'PDF Hell',
    exam_realtime: 'Zeitgesteuerte Echtzeit-Prüfung',
    exam_import_pdf: 'Prüfungs-PDF laden',
    exam_start: 'Starten',
    exam_apc_gen_label: 'Prüfungsentwurf aus dem aktuellen Kurs erstellen:',
    exam_apc_gen_btn: 'Prüfung erstellen',
    profile_lang_title: 'App- & KI-Tutor-Sprache',
    profile_lang_hint: 'Wähle frei die Sprache der Oberfläche, des KI-Tutors, der Lernzettel und der Sprachausgabe.'
  },
  pt: {
    nav_home: 'Painel',
    nav_study: 'Estudo PDF',
    nav_sheets: 'Fichas e Guias',
    nav_exercises: 'Exercícios e Quiz',
    nav_exam: 'Simulado',
    nav_planning: 'Agenda',
    nav_docs: 'Documentos',
    nav_profile: 'Perfil e Chave IA',
    btn_import_pdf: 'Importar PDF',
    theme_night: 'Modo Noite',
    theme_day: 'Modo Dia',
    theme_night_active: 'Modo Noite ativo',
    sound_on: 'Som',
    sound_muted: 'Mudo',
    lang_label: 'Idioma',
    lang_auto_desc: 'Resposta automática no idioma da tua pergunta',
    import_title: 'Importar documento',
    import_drop: 'Solte um PDF ou clique para escolher',
    import_doc_name: 'Nome do documento',
    import_subject_auto_label: 'Matéria (detecção automática)',
    import_subject_auto_opt: 'Automático (WISE analisa o documento)',
    btn_cancel: 'Cancelar',
    btn_import: 'Importar',
    tutor_label: 'Tutor',
    btn_voice: 'Voz',
    qa_step_by_step: 'Passo a passo',
    qa_analogy: 'Analogia prática',
    qa_practice: 'Praticar',
    qa_graph: 'Grafo',
    chat_placeholder: 'Faça uma pergunta sobre o documento…',
    btn_send: 'Enviar',
    pdf_night: 'PDF Noite',
    pdf_light: 'PDF Claro',
    exam_realtime: 'Prova cronometrada em tempo real',
    exam_import_pdf: 'Importar prova PDF',
    exam_start: 'Iniciar',
    exam_apc_gen_label: 'Gerar prova oficial / adaptativa a partir do curso ativo:',
    exam_apc_gen_btn: 'Gerar prova',
    profile_lang_title: 'Idioma da aplicação e do tutor',
    profile_lang_hint: 'Altere livremente o idioma da interface, tutor IA, fichas, quiz e voz, mesmo que o PDF esteja em outro idioma.'
  },
  ar: {
    nav_home: 'المتابعة',
    nav_study: 'دراسة PDF',
    nav_sheets: 'البطاقات والملخصات',
    nav_exercises: 'تمارين واختبار',
    nav_exam: 'امتحان تجريبي',
    nav_planning: 'الجدول الزمني',
    nav_docs: 'المستندات',
    nav_profile: 'الملف ومفتاح الذكاء',
    btn_import_pdf: 'استيراد PDF',
    theme_night: 'الوضع الليلي',
    theme_day: 'الوضع النهاري',
    theme_night_active: 'الوضع الليلي مفعل',
    sound_on: 'الصوت',
    sound_muted: 'صامت',
    lang_label: 'اللغة',
    lang_auto_desc: 'رد تلقائي بلغة سؤالك',
    import_title: 'استيراد مستند',
    import_drop: 'أسقط ملف PDF هنا أو انقر للاختيار',
    import_doc_name: 'اسم المستند',
    import_subject_auto_label: 'المادة (تحديد تلقائي افتراضياً)',
    import_subject_auto_opt: 'تلقائي (يحلل WISE المستند)',
    btn_cancel: 'إلغاء',
    btn_import: 'استيراد',
    tutor_label: 'المعلم الذكي',
    btn_voice: 'صوت',
    qa_step_by_step: 'خطوة بخطوة',
    qa_analogy: 'مثال عملي',
    qa_practice: 'تدرّب',
    qa_graph: 'الخريطة',
    chat_placeholder: 'اطرح سؤالاً حول هذا المستند…',
    btn_send: 'إرسال',
    pdf_night: 'PDF ليلي',
    pdf_light: 'PDF نهاري',
    exam_realtime: 'امتحان محدد بوقت حقيقي',
    exam_import_pdf: 'استيراد موضوع PDF',
    exam_start: 'بدء الامتحان',
    exam_apc_gen_label: 'إنشاء موضوع اختبار من الدرس النشط:',
    exam_apc_gen_btn: 'إنشاء الاختبار',
    profile_lang_title: 'لغة التطبيق والمعلم الذكي',
    profile_lang_hint: 'بدّل بحرية لغة الواجهة والمعلم الذكي والملخصات والاختبارات والصوت حتى لو كان ملف PDF بلغة أخرى.'
  }
};

export function normalizeLanguageCode(code) {
  const c = String(code || '').toLowerCase().trim().slice(0, 4);
  if (SUPPORTED_CODES.has(c)) return c;
  const base = c.split(/[-_]/)[0];
  return SUPPORTED_CODES.has(base) ? base : 'fr';
}

export function getActiveLanguage() {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('ap_lang') : null;
    if (saved) return normalizeLanguageCode(saved);
  } catch {
    // Node / test fallback
  }
  return 'fr';
}

export function setActiveLanguage(code) {
  const norm = normalizeLanguageCode(code);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem('ap_lang', norm);
  } catch {}
  return norm;
}

export function getLanguageMeta(code = getActiveLanguage()) {
  const norm = normalizeLanguageCode(code);
  if (norm === 'auto') {
    let navLang = 'fr';
    try {
      if (typeof navigator !== 'undefined' && navigator.language) {
        const cand = navigator.language.split('-')[0].toLowerCase();
        if (TRANSLATIONS[cand]) navLang = cand;
      }
    } catch {}
    const base = SUPPORTED_LANGUAGES.find(l => l.code === navLang) || SUPPORTED_LANGUAGES[0];
    return { code: 'auto', uiCode: navLang, label: 'Auto (Langue libre)', bcp47: base.bcp47, dir: base.dir, aiName: 'the exact language used by the learner in their message' };
  }
  const found = SUPPORTED_LANGUAGES.find(l => l.code === norm) || SUPPORTED_LANGUAGES[0];
  return { ...found, uiCode: found.code };
}

export function t(key, fallback = '', explicitCode = null) {
  const meta = getLanguageMeta(explicitCode || getActiveLanguage());
  const dict = TRANSLATIONS[meta.uiCode] || TRANSLATIONS.fr;
  return dict[key] || TRANSLATIONS.fr[key] || fallback || key;
}

export function applyDocumentLanguage(code = getActiveLanguage()) {
  const meta = getLanguageMeta(code);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = meta.uiCode;
    document.documentElement.dir = meta.dir;
  }
  return meta;
}

export function buildLanguageDirective(code = getActiveLanguage()) {
  const norm = normalizeLanguageCode(code);
  if (norm === 'auto') {
    return 'LANGUAGE RULE: Always detect the exact language of the learner request and respond entirely in that same language. Preserve short verbatim document quotes in the source PDF language so citations stay exact.';
  }
  const meta = getLanguageMeta(norm);
  return `LANGUAGE RULE: Respond strictly in ${meta.aiName}, even if the uploaded document is written in another language. Keep exact short PDF quotes in their original language so citations remain verifiable.`;
}
