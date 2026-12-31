/* ==========================================================================
   INTERFACE TEXT
   One row per text, one column per language, so a language can never miss one.
   {name} is filled in by t(key, { name }), and "one|many" picks a form by {n}. Text inside a feature that has its
   own copy file stays there.
   ========================================================================== */
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.FlaptapI18n = factory().mount(global);
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';

  const LANGUAGES = ['en', 'ar', 'es', 'fr', 'de', 'tr'];

  const TEXT = {
    /* Navigation: the same name in the sidebar, the title, the path bar and the heading */
    navHome: ['Home', 'الرئيسية', 'Inicio', 'Accueil', 'Start', 'Ana Sayfa'],
    navGroupLearn: ['Learn', 'تعلّم', 'Aprender', 'Apprendre', 'Lernen', 'Öğren'],
    navGroupPractice: ['Practice', 'تدرّب', 'Practicar', 'Pratiquer', 'Üben', 'Pratik'],
    navGroupYou: ['You', 'أنت', 'Tú', 'Vous', 'Du', 'Sen'],
    navMediaHub: ['Media Hub', 'مركز الوسائط', 'Media Hub', 'Media Hub', 'Media Hub', 'Medya Merkezi'],
    navContentPlus: ['Content Plus', 'Content Plus', 'Content Plus', 'Content Plus', 'Content Plus', 'Content Plus'],
    navSpeaking: ['Speaking', 'التحدّث', 'Hablar', 'Parler', 'Sprechen', 'Konuşma'],
    navDialogue: ['Dialogues', 'الحوارات', 'Diálogos', 'Dialogues', 'Dialoge', 'Diyaloglar'],
    navPronunciation: ['Phonetics', 'الصوتيات', 'Fonética', 'Phonétique', 'Phonetik', 'Fonetik'],
    navThinkAloud: ['Think Aloud', 'فكّر بصوت عالٍ', 'Think Aloud', 'Think Aloud', 'Think Aloud', 'Sesli Düşün'],
    navPhrases: ['Phrases', 'العبارات', 'Frases', 'Expressions', 'Phrasen', 'İfadeler'],
    navExtractor: ['Phrase Miner', 'استخراج العبارات', 'Phrase Miner', 'Phrase Miner', 'Phrase Miner', 'İfade Çıkarıcı'],
    navLearningLibrary: ['Phrase Builder', 'بناء العبارات', 'Phrase Builder', 'Phrase Builder', 'Phrase Builder', 'İfade Üretici'],
    navPhraseLibrary: ['Phrase Library', 'مكتبة العبارات', 'Mis frases', 'Mes expressions', 'Meine Phrasen', 'İfade Arşivi'],
    navVocabulary: ['Vocabulary', 'المفردات', 'Vocabulario', 'Vocabulaire', 'Vokabeln', 'Kelimeler'],
    navHistory: ['Progress', 'التقدّم', 'Progreso', 'Progrès', 'Fortschritt', 'İlerleme'],
    navAiChat: ['AI Chat', 'محادثة AI', 'Chat IA', 'Chat IA', 'KI-Chat', 'YZ Sohbet'],
    navAiEngines: ['AI Engines', 'محركات الذكاء', 'Motores IA', 'Moteurs IA', 'KI-Modelle', 'YZ Motorları'],
    navSettings: ['Settings', 'الإعدادات', 'Ajustes', 'Réglages', 'Einstellungen', 'Ayarlar'],
    viewStorage: ['Storage', 'التخزين', 'Almacenamiento', 'Stockage', 'Speicher', 'Depolama'],
    viewData: ['Your Data', 'بياناتك', 'Tus datos', 'Vos données', 'Deine Daten', 'Verilerin'],

    /* Shell and account */
    streakUnit: ['day streak', 'أيام متتالية', 'días seguidos', 'jours de suite', 'Tage in Folge', 'gün üst üste'],
    signIn: ['Sign in', 'تسجيل الدخول', 'Iniciar sesión', 'Connexion', 'Anmelden', 'Giriş yap'],
    createAccount: ['Create account', 'إنشاء حساب', 'Crear cuenta', 'Créer un compte', 'Konto erstellen', 'Hesap oluştur'],
    signOut: ['Sign out', 'تسجيل الخروج', 'Cerrar sesión', 'Déconnexion', 'Abmelden', 'Çıkış yap'],
    accountTitle: ['Account', 'الحساب', 'Cuenta', 'Compte', 'Konto', 'Hesap'],
    authGateTitle: ['Sign in to continue', 'سجّل الدخول للمتابعة', 'Inicia sesión para continuar', 'Connectez-vous pour continuer', 'Zum Fortfahren anmelden', 'Devam etmek için giriş yap'],
    authGateDesc: [
      'Your action is saved and runs right after you sign in.',
      'حُفظ ما طلبته، وسيُنفَّذ فور تسجيل الدخول.',
      'Tu acción queda guardada y se ejecuta en cuanto inicies sesión.',
      'Votre action est gardée et s’exécute dès que vous êtes connecté.',
      'Deine Aktion ist gespeichert und läuft direkt nach dem Anmelden.',
      'İşlemin kaydedildi; giriş yapar yapmaz çalışır.',
    ],
    accountWhy: [
      'An account keeps your lessons, words and progress together.',
      'يجمع الحساب دروسك وكلماتك وتقدّمك في مكان واحد.',
      'Una cuenta reúne tus lecciones, palabras y progreso.',
      'Un compte réunit vos leçons, vos mots et vos progrès.',
      'Ein Konto hält Lektionen, Wörter und Fortschritt zusammen.',
      'Hesabın derslerini, kelimelerini ve ilerlemeni bir arada tutar.',
    ],
    tabProfile: ['Profile', 'الملف الشخصي', 'Perfil', 'Profil', 'Profil', 'Profil'],
    tabSecurity: ['Security', 'الأمان', 'Seguridad', 'Sécurité', 'Sicherheit', 'Güvenlik'],
    emailLabel: ['Email', 'البريد الإلكتروني', 'Correo', 'E-mail', 'E-Mail', 'E-posta'],
    passwordLabel: ['Password', 'كلمة المرور', 'Contraseña', 'Mot de passe', 'Passwort', 'Şifre'],
    passwordMinLabel: ['Password (8+ characters)', 'كلمة المرور (8 أحرف على الأقل)', 'Contraseña (mín. 8 caracteres)', 'Mot de passe (8 caractères min.)', 'Passwort (mind. 8 Zeichen)', 'Şifre (en az 8 karakter)'],
    nameLabel: ['Full name', 'الاسم الكامل', 'Nombre completo', 'Nom complet', 'Vollständiger Name', 'Ad soyad'],
    nativeLangLabel: ['Translation language', 'لغة الترجمة', 'Idioma de traducción', 'Langue de traduction', 'Übersetzungssprache', 'Çeviri dili'],
    save: ['Save', 'حفظ', 'Guardar', 'Enregistrer', 'Speichern', 'Kaydet'],
    currentPasswordLabel: ['Current password', 'كلمة المرور الحالية', 'Contraseña actual', 'Mot de passe actuel', 'Aktuelles Passwort', 'Mevcut şifre'],
    newPasswordLabel: ['New password (8+ characters)', 'كلمة مرور جديدة (8 أحرف على الأقل)', 'Nueva contraseña (mín. 8 caracteres)', 'Nouveau mot de passe (8 caractères min.)', 'Neues Passwort (mind. 8 Zeichen)', 'Yeni şifre (en az 8 karakter)'],
    updatePasswordBtn: ['Update password', 'تحديث كلمة المرور', 'Cambiar contraseña', 'Changer le mot de passe', 'Passwort ändern', 'Şifreyi güncelle'],
    activeSessionsHeading: ['Signed-in devices', 'الأجهزة المسجّلة', 'Dispositivos conectados', 'Appareils connectés', 'Angemeldete Geräte', 'Açık cihazlar'],
    revokeOtherSessionsBtn: ['Sign out others', 'إخراج الأجهزة الأخرى', 'Cerrar las demás', 'Déconnecter les autres', 'Andere abmelden', 'Diğerlerini kapat'],
    deleteAccountHeading: ['Delete account', 'حذف الحساب', 'Eliminar cuenta', 'Supprimer le compte', 'Konto löschen', 'Hesabı sil'],
    confirmDeleteAccount: [
      'This permanently deletes your account with every lesson, note and word. It cannot be undone.',
      'سيُحذف حسابك نهائياً مع كل الدروس والملاحظات والكلمات. لا يمكن التراجع عن ذلك.',
      'Se eliminará tu cuenta con todas las lecciones, notas y palabras. No se puede deshacer.',
      'Votre compte sera supprimé avec toutes vos leçons, notes et mots. C’est irréversible.',
      'Dein Konto wird mit allen Lektionen, Notizen und Wörtern gelöscht. Das ist endgültig.',
      'Hesabın tüm dersler, notlar ve kelimelerle birlikte kalıcı olarak silinir. Geri alınamaz.',
    ],

    /* Lessons */
    filterAll: ['All', 'الكل', 'Todo', 'Tout', 'Alle', 'Tümü'],
    searchPlaceholder: ['Search', 'بحث', 'Buscar', 'Rechercher', 'Suchen', 'Ara'],
    completedLabel: ['Completed', 'مكتمل', 'Completado', 'Terminé', 'Abgeschlossen', 'Tamamlandı'],
    markComplete: ['Mark complete', 'وضع علامة مكتمل', 'Marcar como completado', 'Marquer comme terminé', 'Als fertig markieren', 'Tamamlandı işaretle'],
    generating: ['Creating...', 'جارٍ الإنشاء...', 'Creando...', 'Création...', 'Wird erstellt...', 'Oluşturuluyor...'],
    trackVideo: ['Media', 'وسائط', 'Medios', 'Médias', 'Medien', 'Medya'],

    /* Media Hub */
    mediaSub: [
      'Turn a video, podcast or recording into a lesson you can repeat line by line.',
      'حوّل أي فيديو أو بودكاست أو تسجيل إلى درس تكرّره جملة بجملة.',
      'Convierte un vídeo, pódcast o grabación en una lección para repetir frase a frase.',
      'Transformez une vidéo, un podcast ou un enregistrement en leçon à répéter phrase par phrase.',
      'Mach aus Video, Podcast oder Aufnahme eine Lektion zum Nachsprechen, Satz für Satz.',
      'Bir videoyu, podcast’i ya da kaydı cümle cümle tekrar edeceğin bir derse dönüştür.',
    ],
    sourceLink: ['Link', 'رابط', 'Enlace', 'Lien', 'Link', 'Bağlantı'],
    sourceFile: ['File', 'ملف', 'Archivo', 'Fichier', 'Datei', 'Dosya'],
    urlPlaceholder: ['Paste a video, podcast or audio link', 'الصق رابط فيديو أو بودكاست أو ملف صوتي', 'Pega un enlace de vídeo, pódcast o audio', 'Collez un lien vidéo, podcast ou audio', 'Video-, Podcast- oder Audio-Link einfügen', 'Video, podcast veya ses bağlantısı yapıştır'],
    paste: ['Paste', 'لصق', 'Pegar', 'Coller', 'Einfügen', 'Yapıştır'],
    startLessonBtn: ['Open lesson', 'افتح الدرس', 'Abrir lección', 'Ouvrir la leçon', 'Lektion öffnen', 'Dersi aç'],
    dropTitle: ['Drop a file here, or choose one', 'أفلت ملفاً هنا أو اختر واحداً', 'Suelta un archivo aquí o elige uno', 'Déposez un fichier ici ou choisissez-en un', 'Datei hier ablegen oder auswählen', 'Dosyayı buraya bırak veya seç'],
    dropHint: ['Audio or video, up to 120 MB', 'صوت أو فيديو، حتى 120 ميغابايت', 'Audio o vídeo, hasta 120 MB', 'Audio ou vidéo, 120 Mo max.', 'Audio oder Video, bis 120 MB', 'Ses veya video, en fazla 120 MB'],
    lessonsPacingLabel: ['Line length', 'طول السطر', 'Largo de línea', 'Longueur des lignes', 'Zeilenlänge', 'Satır uzunluğu'],
    pacingShort: ['Short', 'قصيرة', 'Cortas', 'Courtes', 'Kurz', 'Kısa'],
    pacingNormal: ['Normal', 'عادية', 'Normal', 'Normales', 'Normal', 'Normal'],
    worksWith: [
      'YouTube, podcasts, TikTok, Instagram, X, Vimeo, SoundCloud',
      'يوتيوب والبودكاست وتيك توك وإنستغرام وX وفيميو وساوندكلاود',
      'YouTube, pódcasts, TikTok, Instagram, X, Vimeo, SoundCloud',
      'YouTube, podcasts, TikTok, Instagram, X, Vimeo, SoundCloud',
      'YouTube, Podcasts, TikTok, Instagram, X, Vimeo, SoundCloud',
      'YouTube, podcast, TikTok, Instagram, X, Vimeo, SoundCloud',
    ],
    cachedBadge: ['Already in your lessons', 'موجود في دروسك', 'Ya está en tus lecciones', 'Déjà dans vos leçons', 'Schon in deinen Lektionen', 'Derslerinde zaten var'],
    openCachedBtn: ['Open', 'افتح', 'Abrir', 'Ouvrir', 'Öffnen', 'Aç'],
    bypassCacheLabel: ['Read it again from the source', 'اقرأه من المصدر من جديد', 'Volver a leer la fuente', 'Relire depuis la source', 'Neu von der Quelle laden', 'Kaynaktan yeniden al'],
    libraryHeading: ['Your lessons', 'دروسك', 'Tus lecciones', 'Vos leçons', 'Deine Lektionen', 'Derslerin'],
    emptyLibraryTitle: ['No lessons yet', 'لا دروس بعد', 'Aún no hay lecciones', 'Pas encore de leçon', 'Noch keine Lektionen', 'Henüz ders yok'],
    emptyLibraryDesc: ['Paste a link above to open your first one.', 'الصق رابطاً في الأعلى لفتح أول درس.', 'Pega un enlace arriba para abrir la primera.', 'Collez un lien ci-dessus pour ouvrir la première.', 'Füge oben einen Link ein, um die erste zu öffnen.', 'İlkini açmak için yukarıya bir bağlantı yapıştır.'],
    gateLessonsTitle: ['Your lessons live in your account', 'دروسك محفوظة في حسابك', 'Tus lecciones están en tu cuenta', 'Vos leçons sont dans votre compte', 'Deine Lektionen sind in deinem Konto', 'Derslerin hesabında durur'],

    /* Dialogues and Phonetics */
    dialogueSub: ['Describe a situation and get a natural American conversation to listen to and repeat.', 'صِف موقفاً واحصل على محادثة أمريكية طبيعية تسمعها وتكرّرها.', 'Describe una situación y recibe una conversación americana natural para escuchar y repetir.', 'Décrivez une situation et obtenez une conversation américaine naturelle à écouter et répéter.', 'Beschreibe eine Situation und übe ein natürliches amerikanisches Gespräch.', 'Bir durum anlat; dinleyip tekrar edeceğin doğal bir Amerikan sohbeti al.'],
    dialoguePlaceholder: ['Describe the conversation you want to practice', 'صِف المحادثة التي تريد التدرّب عليها', 'Describe la conversación que quieres practicar', 'Décrivez la conversation à pratiquer', 'Beschreibe das Gespräch, das du üben willst', 'Pratik yapmak istediğin sohbeti anlat'],
    createDialogueBtn: ['Create dialogue', 'أنشئ حواراً', 'Crear diálogo', 'Créer le dialogue', 'Dialog erstellen', 'Diyalog oluştur'],
    dialogueHeading: ['Your dialogues', 'حواراتك', 'Tus diálogos', 'Vos dialogues', 'Deine Dialoge', 'Diyalogların'],
    emptyDialogueTitle: ['No dialogues yet', 'لا حوارات بعد', 'Aún no hay diálogos', 'Pas encore de dialogue', 'Noch keine Dialoge', 'Henüz diyalog yok'],
    emptyDialogueDesc: ['Describe a situation above to create your first one.', 'صِف موقفاً في الأعلى لإنشاء أول حوار.', 'Describe una situación arriba para crear el primero.', 'Décrivez une situation ci-dessus pour créer le premier.', 'Beschreibe oben eine Situation, um den ersten zu erstellen.', 'İlkini oluşturmak için yukarıda bir durum anlat.'],
    pronunciationSub: ['Pick a sound or rhythm and train it with mouth positions and spoken drills.', 'اختر صوتاً أو إيقاعاً وتدرّب عليه بوضعيات الفم وتمارين منطوقة.', 'Elige un sonido o ritmo y entrénalo con posiciones de la boca y ejercicios.', 'Choisissez un son ou un rythme et travaillez-le avec la position de la bouche.', 'Wähle einen Laut oder Rhythmus und trainiere ihn mit Mundstellung und Übungen.', 'Bir ses ya da ritim seç; ağız pozisyonu ve alıştırmalarla çalış.'],
    pronunciationPlaceholder: ['A sound, rhythm or linking pattern', 'صوت أو إيقاع أو نمط ربط', 'Un sonido, ritmo o enlace', 'Un son, un rythme ou une liaison', 'Ein Laut, Rhythmus oder eine Bindung', 'Bir ses, ritim ya da bağlama'],
    createWorkoutBtn: ['Create workout', 'أنشئ تمريناً', 'Crear ejercicio', 'Créer l’exercice', 'Training erstellen', 'Alıştırma oluştur'],
    pronunciationHeading: ['Your workouts', 'تمارينك', 'Tus ejercicios', 'Vos exercices', 'Deine Trainings', 'Alıştırmaların'],
    emptyPronunciationTitle: ['No workouts yet', 'لا تمارين بعد', 'Aún no hay ejercicios', 'Pas encore d’exercice', 'Noch keine Trainings', 'Henüz alıştırma yok'],
    emptyPronunciationDesc: ['Name a sound above to create your first one.', 'اكتب صوتاً في الأعلى لإنشاء أول تمرين.', 'Escribe un sonido arriba para crear el primero.', 'Indiquez un son ci-dessus pour créer le premier.', 'Nenne oben einen Laut, um das erste zu erstellen.', 'İlkini oluşturmak için yukarıya bir ses yaz.'],

    /* Vocabulary and review */
    vocabSub: ['Saved words and phrases, brought back right before you forget them.', 'الكلمات والعبارات المحفوظة، تعود إليك قبل أن تنساها.', 'Palabras y frases guardadas, de vuelta justo antes de olvidarlas.', 'Mots et expressions gardés, de retour juste avant l’oubli.', 'Gespeicherte Wörter und Phrasen, kurz bevor du sie vergisst.', 'Kaydettiğin kelime ve ifadeler, unutmadan hemen önce karşında.'],
    vocabFilterDue: ['Due', 'مستحقة', 'Pendientes', 'À revoir', 'Fällig', 'Zamanı gelen'],
    vocabFilterMastered: ['Mastered', 'متقنة', 'Dominadas', 'Maîtrisés', 'Gemeistert', 'Öğrenilen'],
    reviewDue: ['Review {n} due', 'راجع {n} مستحقة', 'Repasar {n}', 'Réviser {n}', '{n} fällige üben', '{n} kelimeyi tekrar et'],
    reviewAll: ['Practice all', 'تدرّب على الكل', 'Practicar todo', 'Tout pratiquer', 'Alle üben', 'Hepsini çalış'],
    emptyVocabTitle: ['No saved words yet', 'لا كلمات محفوظة بعد', 'Aún no hay palabras', 'Pas encore de mot', 'Noch keine Wörter', 'Henüz kelime yok'],
    emptyVocabDesc: ['Tap any word in a lesson to see its meaning and save it.', 'المس أي كلمة في درس لترى معناها وتحفظها.', 'Toca una palabra en una lección para ver su significado y guardarla.', 'Touchez un mot dans une leçon pour voir son sens et le garder.', 'Tippe in einer Lektion auf ein Wort, um es zu verstehen und zu speichern.', 'Bir derste kelimeye dokun; anlamını gör ve kaydet.'],
    gateVocabTitle: ['Your words live in your account', 'كلماتك محفوظة في حسابك', 'Tus palabras están en tu cuenta', 'Vos mots sont dans votre compte', 'Deine Wörter sind in deinem Konto', 'Kelimelerin hesabında durur'],
    clickToReveal: ['Show the meaning', 'أظهر المعنى', 'Ver el significado', 'Voir le sens', 'Bedeutung zeigen', 'Anlamı göster'],
    srsAgain: ['Forgot', 'نسيتها', 'La olvidé', 'Oublié', 'Vergessen', 'Unuttum'],
    srsGood: ['Remembered', 'تذكّرتها', 'La recordé', 'Retenu', 'Gewusst', 'Hatırladım'],
    srsEasy: ['Easy', 'سهلة', 'Fácil', 'Facile', 'Leicht', 'Kolay'],
    openInContext: ['Open in lesson', 'افتح في الدرس', 'Abrir en la lección', 'Ouvrir dans la leçon', 'In Lektion öffnen', 'Derste aç'],
    reviewDoneTitle: ['Review finished', 'انتهت المراجعة', 'Repaso terminado', 'Révision terminée', 'Wiederholung fertig', 'Tekrar bitti'],
    reviewDoneDesc: ['{good} of {n} remembered.', 'تذكّرت {good} من {n}.', 'Recordaste {good} de {n}.', '{good} sur {n} retenus.', '{good} von {n} gewusst.', '{n} kelimeden {good} tanesini hatırladın.'],
    done: ['Done', 'تم', 'Listo', 'Terminer', 'Fertig', 'Bitti'],

    /* Home */
    greetMorning: ['Good morning, {name}', 'صباح الخير يا {name}', 'Buenos días, {name}', 'Bonjour, {name}', 'Guten Morgen, {name}', 'Günaydın, {name}'],
    greetAfternoon: ['Good afternoon, {name}', 'مساء الخير يا {name}', 'Buenas tardes, {name}', 'Bon après-midi, {name}', 'Guten Tag, {name}', 'İyi günler, {name}'],
    greetEvening: ['Good evening, {name}', 'مساء الخير يا {name}', 'Buenas noches, {name}', 'Bonsoir, {name}', 'Guten Abend, {name}', 'İyi akşamlar, {name}'],
    minutesToday: ['{n} of {goal} min today', '{n} من {goal} دقيقة اليوم', '{n} de {goal} min hoy', '{n} sur {goal} min aujourd’hui', 'Heute {n} von {goal} Min.', 'Bugün {n} / {goal} dk'],
    goalReached: ['Goal reached: {n} min today', 'حققت الهدف: {n} دقيقة اليوم', 'Meta cumplida: {n} min hoy', 'Objectif atteint : {n} min', 'Ziel erreicht: heute {n} Min.', 'Hedef tamam: bugün {n} dk'],
    streakDays: ['{n}-day streak', '{n} أيام متتالية', '{n} días seguidos', '{n} jours de suite', '{n} Tage in Folge', '{n} gün üst üste'],
    streakNone: ['Practice today to start a streak', 'تدرّب اليوم لتبدأ سلسلة أيام', 'Practica hoy para empezar una racha', 'Pratiquez aujourd’hui pour lancer une série', 'Übe heute und starte eine Serie', 'Seri başlatmak için bugün çalış'],
    nextStep: ['Next step', 'الخطوة التالية', 'Siguiente paso', 'Prochaine étape', 'Nächster Schritt', 'Sıradaki adım'],
    nextReview: ['Review your words', 'راجع كلماتك', 'Repasa tus palabras', 'Révisez vos mots', 'Wörter wiederholen', 'Kelimelerini tekrar et'],
    nextReviewWhy: ['{n} due now, right before you forget them.', 'حان وقت {n} منها، قبل أن تنساها.', '{n} pendientes, justo antes de olvidarlas.', '{n} à revoir, juste avant l’oubli.', '{n} jetzt fällig, kurz bevor du sie vergisst.', '{n} kelimenin zamanı geldi, unutmadan hemen önce.'],
    nextContinue: ['Continue “{title}”', 'تابع «{title}»', 'Sigue con «{title}»', 'Reprenez « {title} »', 'Weiter mit „{title}“', '“{title}” ile devam et'],
    nextVideoWhy: ['{n} min left.', 'بقيت {n} دقيقة.', 'Quedan {n} min.', 'Encore {n} min.', 'Noch {n} Min.', '{n} dk kaldı.'],
    nextSpeak: ['Speak for five minutes', 'تحدّث خمس دقائق', 'Habla cinco minutos', 'Parlez cinq minutes', 'Sprich fünf Minuten', 'Beş dakika konuş'],
    nextSpeakWhy: ['You listened for {n} min this week and have not spoken yet.', 'استمعت {n} دقيقة هذا الأسبوع ولم تتحدّث بعد.', 'Esta semana escuchaste {n} min y aún no has hablado.', 'Vous avez écouté {n} min cette semaine sans parler.', 'Du hast diese Woche {n} Min. gehört, aber noch nicht gesprochen.', 'Bu hafta {n} dk dinledin ama henüz konuşmadın.'],
    nextWatch: ['Watch “{title}”', 'شاهد «{title}»', 'Mira «{title}»', 'Regardez « {title} »', '„{title}“ ansehen', '“{title}” izle'],
    nextWatchWhy: ['New from {name}.', 'جديد من {name}.', 'Nuevo de {name}.', 'Nouveau de {name}.', 'Neu von {name}.', '{name} yeni yayınladı.'],
    nextStart: ['Open your first video', 'افتح أول فيديو لك', 'Abre tu primer vídeo', 'Ouvrez votre première vidéo', 'Öffne dein erstes Video', 'İlk videonu aç'],
    nextStartWhy: ['Pick something you enjoy. Interest keeps you practicing.', 'اختر شيئاً تحبه؛ فالاهتمام يبقيك متمرّناً.', 'Elige algo que te guste. El interés te hace seguir.', 'Choisissez un sujet qui vous plaît : l’envie fait durer.', 'Nimm etwas, das dir gefällt. Interesse hält dich dran.', 'Sevdiğin bir şey seç; ilgi seni devam ettirir.'],
    startBtn: ['Start', 'ابدأ', 'Empezar', 'Commencer', 'Starten', 'Başla'],
    continueHeading: ['Continue', 'تابع', 'Continuar', 'Reprendre', 'Weitermachen', 'Devam et'],
    seeAll: ['See all', 'عرض الكل', 'Ver todo', 'Tout voir', 'Alle ansehen', 'Tümünü gör'],
    minutesLeft: ['{n} min left', 'بقيت {n} دقيقة', 'Quedan {n} min', 'Encore {n} min', 'Noch {n} Min.', '{n} dk kaldı'],
    doneOfTotal: ['{done} of {total}', '{done} من {total}', '{done} de {total}', '{done} sur {total}', '{done} von {total}', '{done} / {total}'],
    weekHeading: ['This week', 'هذا الأسبوع', 'Esta semana', 'Cette semaine', 'Diese Woche', 'Bu hafta'],
    freshHeading: ['New for you', 'جديد لك', 'Nuevo para ti', 'Nouveau pour vous', 'Neu für dich', 'Senin için yeni'],
    freshEmpty: ['Follow a channel in Content Plus and its new videos appear here.', 'تابع قناة في Content Plus لتظهر فيديوهاتها الجديدة هنا.', 'Sigue un canal en Content Plus y sus vídeos nuevos saldrán aquí.', 'Suivez une chaîne dans Content Plus : ses nouveautés s’affichent ici.', 'Folge in Content Plus einem Kanal; neue Videos erscheinen hier.', 'Content Plus’ta bir kanalı takip et; yeni videoları burada çıkar.'],
    englishHeading: ['English today', 'الإنجليزية اليوم', 'Inglés hoy', 'L’anglais aujourd’hui', 'Englisch heute', 'Bugünün İngilizcesi'],
    englishWord: ['Word of the day', 'كلمة اليوم', 'Palabra del día', 'Mot du jour', 'Wort des Tages', 'Günün kelimesi'],
    englishListen: ['Something to hear', 'شيء تسمعه', 'Algo para escuchar', 'À écouter', 'Zum Hören', 'Dinlemelik'],
    englishRead: ['About the language', 'عن اللغة', 'Sobre el idioma', 'Sur la langue', 'Über die Sprache', 'Dil üzerine'],
    introTitle: ['Learn English from videos you already enjoy', 'تعلّم الإنجليزية من الفيديوهات التي تحبها', 'Aprende inglés con vídeos que ya te gustan', 'Apprenez l’anglais avec les vidéos que vous aimez', 'Lerne Englisch mit Videos, die du magst', 'İngilizceyi sevdiğin videolarla öğren'],
    introDesc: ['Paste a link. Flaptap turns it into a lesson you can hear, repeat and remember.', 'الصق رابطاً، وسيحوّله Flaptap إلى درس تسمعه وتكرّره وتتذكّره.', 'Pega un enlace. Flaptap lo convierte en una lección para oír, repetir y recordar.', 'Collez un lien. Flaptap en fait une leçon à écouter, répéter et retenir.', 'Link einfügen. Flaptap macht daraus eine Lektion zum Hören, Nachsprechen und Merken.', 'Bir bağlantı yapıştır. Flaptap onu dinleyip tekrar edeceğin ve hatırlayacağın bir derse çevirir.'],

    /* Progress */
    progressSub: ['What you practiced, measured while you did it.', 'ما تدرّبت عليه، مقيساً أثناء التدريب.', 'Lo que practicaste, medido mientras lo hacías.', 'Ce que vous avez pratiqué, mesuré sur le moment.', 'Was du geübt hast, gemessen währenddessen.', 'Çalıştıkların, çalışırken ölçülen süreyle.'],
    skillListening: ['Listening', 'الاستماع', 'Escucha', 'Écoute', 'Hören', 'Dinleme'],
    skillSpeaking: ['Speaking', 'التحدّث', 'Habla', 'Parole', 'Sprechen', 'Konuşma'],
    skillRecall: ['Recall', 'التذكّر', 'Memoria', 'Mémoire', 'Erinnern', 'Hatırlama'],
    statToday: ['Today', 'اليوم', 'Hoy', 'Aujourd’hui', 'Heute', 'Bugün'],
    statStreak: ['Streak', 'أيام متتالية', 'Racha', 'Série', 'Serie', 'Seri'],
    statTotal: ['Total', 'المجموع', 'Total', 'Total', 'Gesamt', 'Toplam'],
    daysUnit: ['{n} day|{n} days', '{n} يوم', '{n} día|{n} días', '{n} jour|{n} jours', '{n} Tag|{n} Tage', '{n} gün'],
    minUnit: ['{n} min', '{n} د', '{n} min', '{n} min', '{n} Min.', '{n} dk'],
    hourUnit: ['{h} h {m} min', '{h} س {m} د', '{h} h {m} min', '{h} h {m} min', '{h} Std. {m} Min.', '{h} sa {m} dk'],
    goalOf: ['Goal: {n} min', 'الهدف: {n} دقيقة', 'Meta: {n} min', 'Objectif : {n} min', 'Ziel: {n} Min.', 'Hedef: {n} dk'],
    measuredSince: ['Time is measured since {date}. Older work counts as finished, without minutes.', 'يُقاس الوقت منذ {date}. ما قبله يُحسب منجزاً دون دقائق.', 'El tiempo se mide desde {date}. Lo anterior cuenta como hecho, sin minutos.', 'Le temps est mesuré depuis le {date}. L’ancien compte comme fait, sans minutes.', 'Zeit wird seit {date} gemessen. Älteres zählt als erledigt, ohne Minuten.', 'Süre {date} tarihinden beri ölçülüyor. Öncesi dakikasız, tamamlanmış sayılır.'],
    notMeasuredYet: ['Your time is measured from your first lesson, recording or review.', 'يبدأ قياس وقتك من أول درس أو تسجيل أو مراجعة.', 'Tu tiempo se mide desde la primera lección, grabación o repaso.', 'Votre temps est mesuré dès la première leçon, prise de son ou révision.', 'Deine Zeit zählt ab der ersten Lektion, Aufnahme oder Wiederholung.', 'Süren ilk ders, kayıt ya da tekrardan itibaren ölçülür.'],
    minutesPerDay: ['Minutes per day', 'الدقائق في اليوم', 'Minutos por día', 'Minutes par jour', 'Minuten pro Tag', 'Günlük dakika'],
    recallHeading: ['Memory', 'الذاكرة', 'Memoria', 'Mémoire', 'Gedächtnis', 'Hafıza'],
    recallRate: ['Remembered, last 30 days', 'ما تذكّرته في آخر 30 يوماً', 'Recordado, últimos 30 días', 'Retenu, 30 derniers jours', 'Gewusst, letzte 30 Tage', 'Hatırlanan, son 30 gün'],
    recallNone: ['No answers yet', 'لا إجابات بعد', 'Sin respuestas aún', 'Pas encore de réponse', 'Noch keine Antworten', 'Henüz yanıt yok'],
    wordsSaved: ['Words saved', 'كلمات محفوظة', 'Palabras guardadas', 'Mots gardés', 'Gespeicherte Wörter', 'Kayıtlı kelime'],
    wordsMastered: ['Words mastered', 'كلمات متقنة', 'Palabras dominadas', 'Mots maîtrisés', 'Gemeisterte Wörter', 'Öğrenilen kelime'],
    finishedHeading: ['Finished', 'ما أنجزته', 'Terminado', 'Terminé', 'Geschafft', 'Bitirilen'],
    videosFinished: ['Videos finished', 'فيديوهات مكتملة', 'Vídeos terminados', 'Vidéos terminées', 'Videos beendet', 'Biten video'],
    lessonsFinished: ['Lessons finished', 'دروس مكتملة', 'Lecciones terminadas', 'Leçons terminées', 'Lektionen beendet', 'Biten ders'],
    sentencesFinished: ['Sentences practiced', 'جمل تدرّبت عليها', 'Frases practicadas', 'Phrases pratiquées', 'Geübte Sätze', 'Çalışılan cümle'],
    activityHeading: ['Recent activity', 'آخر الأنشطة', 'Actividad reciente', 'Activité récente', 'Letzte Aktivität', 'Son etkinlik'],
    emptyActivityTitle: ['Nothing here yet', 'لا شيء هنا بعد', 'Aún no hay nada', 'Rien pour l’instant', 'Noch nichts da', 'Henüz bir şey yok'],
    emptyActivityDesc: ['Finish a video, a sentence or a review and it shows up here.', 'أكمل فيديو أو جملة أو مراجعة لتظهر هنا.', 'Termina un vídeo, una frase o un repaso y aparecerá aquí.', 'Terminez une vidéo, une phrase ou une révision : elle s’affichera ici.', 'Beende ein Video, einen Satz oder eine Wiederholung, dann steht es hier.', 'Bir video, cümle ya da tekrar bitir; burada görünür.'],
    gateProgressTitle: ['Sign in to see your progress', 'سجّل الدخول لترى تقدّمك', 'Inicia sesión para ver tu progreso', 'Connectez-vous pour voir vos progrès', 'Melde dich an, um deinen Fortschritt zu sehen', 'İlerlemeni görmek için giriş yap'],

    /* Phrase Library */
    phraseLibrarySub: ['Every phrase you extracted or created, in one place.', 'كل عبارة استخرجتها أو أنشأتها، في مكان واحد.', 'Todas las frases que extrajiste o creaste, en un solo lugar.', 'Toutes vos expressions extraites ou créées, au même endroit.', 'Alle Phrasen, die du extrahiert oder erstellt hast, an einem Ort.', 'Çıkardığın ya da oluşturduğun tüm ifadeler tek yerde.'],
    fromMiner: ['Extracted', 'مستخرجة', 'Extraídas', 'Extraites', 'Extrahiert', 'Çıkarılan'],
    fromBuilder: ['Created', 'منشأة', 'Creadas', 'Créées', 'Erstellt', 'Oluşturulan'],
    addToReview: ['Add to review', 'أضف إلى المراجعة', 'Añadir al repaso', 'Ajouter aux révisions', 'Zum Wiederholen', 'Tekrara ekle'],
    inReview: ['In review', 'في المراجعة', 'En repaso', 'En révision', 'Wird wiederholt', 'Tekrarda'],
    openSource: ['Open source', 'افتح المصدر', 'Abrir origen', 'Ouvrir la source', 'Quelle öffnen', 'Kaynağı aç'],
    emptyPhrasesTitle: ['No phrases yet', 'لا عبارات بعد', 'Aún no hay frases', 'Pas encore d’expression', 'Noch keine Phrasen', 'Henüz ifade yok'],
    emptyPhrasesDesc: ['Extract phrases from a video or article, or create a set on any topic.', 'استخرج عبارات من فيديو أو مقال، أو أنشئ مجموعة عن أي موضوع.', 'Extrae frases de un vídeo o artículo, o crea un grupo sobre un tema.', 'Extrayez des expressions d’une vidéo ou d’un article, ou créez-en sur un sujet.', 'Hol Phrasen aus einem Video oder Artikel, oder erstelle ein Set zu einem Thema.', 'Bir video ya da makaleden ifade çıkar veya bir konuda set oluştur.'],
    noMatches: ['Nothing matches', 'لا نتائج مطابقة', 'Sin resultados', 'Aucun résultat', 'Keine Treffer', 'Eşleşme yok'],
    showMore: ['Show more', 'عرض المزيد', 'Ver más', 'Afficher plus', 'Mehr anzeigen', 'Daha fazla'],

    /* Settings */
    settingsSub: ['How Flaptap works for you, and what it keeps.', 'كيف يعمل Flaptap لك، وما الذي يحتفظ به.', 'Cómo funciona Flaptap para ti y qué guarda.', 'Comment Flaptap travaille pour vous, et ce qu’il garde.', 'Wie Flaptap für dich arbeitet und was es behält.', 'Flaptap’in sana göre çalışması ve sakladıkları.'],
    tabPreferences: ['Preferences', 'التفضيلات', 'Preferencias', 'Préférences', 'Vorlieben', 'Tercihler'],
    goalHeading: ['Daily goal', 'الهدف اليومي', 'Meta diaria', 'Objectif du jour', 'Tagesziel', 'Günlük hedef'],
    goalHint: ['Minutes of listening, speaking and review.', 'دقائق الاستماع والتحدّث والمراجعة.', 'Minutos de escucha, habla y repaso.', 'Minutes d’écoute, de parole et de révision.', 'Minuten Hören, Sprechen und Wiederholen.', 'Dinleme, konuşma ve tekrar dakikaları.'],
    interfaceLanguage: ['Interface language', 'لغة الواجهة', 'Idioma de la interfaz', 'Langue de l’interface', 'Sprache der Oberfläche', 'Arayüz dili'],
    translationHint: ['Used for word meanings and lesson translations.', 'تُستخدم لمعاني الكلمات وترجمة الدروس.', 'Para significados y traducciones de lecciones.', 'Pour le sens des mots et la traduction des leçons.', 'Für Wortbedeutungen und Übersetzungen.', 'Kelime anlamları ve ders çevirileri için.'],
    appearance: ['Appearance', 'المظهر', 'Apariencia', 'Apparence', 'Darstellung', 'Görünüm'],
    themeLight: ['Light', 'فاتح', 'Claro', 'Clair', 'Hell', 'Açık'],
    themeDark: ['Dark', 'داكن', 'Oscuro', 'Sombre', 'Dunkel', 'Koyu'],
    englishHint: ['A word, a podcast episode and an article on Home, from Merriam-Webster, NPR and Language Log.', 'كلمة وحلقة بودكاست ومقال في الرئيسية، من Merriam-Webster وNPR وLanguage Log.', 'Una palabra, un episodio y un artículo en Inicio, de Merriam-Webster, NPR y Language Log.', 'Un mot, un épisode et un article sur l’Accueil, de Merriam-Webster, NPR et Language Log.', 'Ein Wort, eine Podcast-Folge und ein Artikel auf der Startseite, von Merriam-Webster, NPR und Language Log.', 'Ana sayfada bir kelime, bir podcast bölümü ve bir yazı: Merriam-Webster, NPR ve Language Log.'],
    enginesHint: ['Choose what answers your AI requests.', 'اختر ما يجيب على طلبات الذكاء الاصطناعي.', 'Elige quién responde a tus peticiones de IA.', 'Choisissez ce qui répond à vos demandes d’IA.', 'Wähle, was deine KI-Anfragen beantwortet.', 'YZ isteklerini neyin yanıtlayacağını seç.'],
    open: ['Open', 'افتح', 'Abrir', 'Ouvrir', 'Öffnen', 'Aç'],
    cacheHeading: ['Saved copies', 'النسخ المحفوظة', 'Copias guardadas', 'Copies gardées', 'Gespeicherte Kopien', 'Kayıtlı kopyalar'],
    cacheHint: ['Copies make lessons open at once. Clearing them keeps your lessons, notes and progress.', 'النسخ تجعل الدروس تُفتح فوراً. مسحها يُبقي دروسك وملاحظاتك وتقدّمك.', 'Las copias abren las lecciones al instante. Al borrarlas conservas lecciones, notas y progreso.', 'Les copies ouvrent les leçons aussitôt. Les effacer garde leçons, notes et progrès.', 'Kopien öffnen Lektionen sofort. Beim Löschen bleiben Lektionen, Notizen und Fortschritt.', 'Kopyalar dersleri anında açar. Silince derslerin, notların ve ilerlemen kalır.'],
    cacheTranscripts: ['Transcripts', 'النصوص', 'Transcripciones', 'Transcriptions', 'Transkripte', 'Metinler'],
    cacheCoach: ['Coach analyses', 'تحليلات المدرّب', 'Análisis del coach', 'Analyses du coach', 'Coach-Analysen', 'Koç analizleri'],
    cacheTranslations: ['Translations', 'الترجمات', 'Traducciones', 'Traductions', 'Übersetzungen', 'Çeviriler'],
    clear: ['Clear', 'مسح', 'Borrar', 'Effacer', 'Löschen', 'Temizle'],
    clearAll: ['Clear all', 'مسح الكل', 'Borrar todo', 'Tout effacer', 'Alles löschen', 'Tümünü temizle'],
    lessonsHeading: ['Lessons', 'الدروس', 'Lecciones', 'Leçons', 'Lektionen', 'Dersler'],
    sortRecent: ['Newest first', 'الأحدث أولاً', 'Más recientes', 'Plus récentes', 'Neueste zuerst', 'En yeni'],
    sortMostPracticed: ['Most practiced', 'الأكثر تدريباً', 'Más practicadas', 'Plus pratiquées', 'Am meisten geübt', 'En çok çalışılan'],
    sortLargest: ['Largest', 'الأكبر حجماً', 'Más grandes', 'Plus lourdes', 'Größte', 'En büyük'],
    selectAllLabel: ['Select all', 'تحديد الكل', 'Seleccionar todo', 'Tout sélectionner', 'Alle auswählen', 'Tümünü seç'],
    selectedCount: ['{n} selected', 'حُدّد {n}', '{n} seleccionadas', '{n} sélectionnées', '{n} ausgewählt', '{n} seçili'],
    clearCopies: ['Clear copies', 'مسح النسخ', 'Borrar copias', 'Effacer les copies', 'Kopien löschen', 'Kopyaları sil'],
    resetProgress: ['Reset progress', 'تصفير التقدّم', 'Reiniciar progreso', 'Remettre à zéro', 'Fortschritt zurücksetzen', 'İlerlemeyi sıfırla'],
    delete: ['Delete', 'حذف', 'Eliminar', 'Supprimer', 'Löschen', 'Sil'],
    exportHeading: ['Download your data', 'نزّل بياناتك', 'Descarga tus datos', 'Téléchargez vos données', 'Daten herunterladen', 'Verilerini indir'],
    exportHint: ['Lessons, words, notes and practice in one JSON file.', 'الدروس والكلمات والملاحظات والتدريب في ملف JSON واحد.', 'Lecciones, palabras, notas y práctica en un archivo JSON.', 'Leçons, mots, notes et pratique dans un fichier JSON.', 'Lektionen, Wörter, Notizen und Übungen in einer JSON-Datei.', 'Dersler, kelimeler, notlar ve çalışmalar tek JSON dosyasında.'],
    download: ['Download', 'تنزيل', 'Descargar', 'Télécharger', 'Herunterladen', 'İndir'],
    contentHeading: ['What is stored', 'ما هو محفوظ', 'Qué hay guardado', 'Ce qui est gardé', 'Was gespeichert ist', 'Saklananlar'],
    practiceData: ['Practice history', 'سجل التدريب', 'Historial de práctica', 'Historique', 'Übungsverlauf', 'Çalışma geçmişi'],
    sourcesData: ['Files and sources', 'الملفات والمصادر', 'Archivos y fuentes', 'Fichiers et sources', 'Dateien und Quellen', 'Dosyalar ve kaynaklar'],
    auditHeading: ['Deletion log', 'سجل الحذف', 'Registro de borrados', 'Journal des suppressions', 'Löschprotokoll', 'Silme günlüğü'],
    emptyAuditTitle: ['Nothing has been deleted', 'لم يُحذف شيء', 'No se ha borrado nada', 'Rien n’a été supprimé', 'Nichts wurde gelöscht', 'Hiçbir şey silinmedi'],
    resetHeading: ['Start over', 'ابدأ من جديد', 'Empezar de cero', 'Repartir de zéro', 'Neu anfangen', 'Baştan başla'],
    resetHint: ['Deletes every lesson, word, note and record. Your account stays.', 'يحذف كل الدروس والكلمات والملاحظات والسجلات. يبقى حسابك.', 'Borra lecciones, palabras, notas y registros. Tu cuenta se queda.', 'Supprime leçons, mots, notes et historique. Votre compte reste.', 'Löscht alle Lektionen, Wörter, Notizen und Einträge. Dein Konto bleibt.', 'Tüm dersleri, kelimeleri, notları ve kayıtları siler. Hesabın kalır.'],
    resetBtn: ['Reset workspace', 'إعادة ضبط المساحة', 'Reiniciar espacio', 'Réinitialiser', 'Alles zurücksetzen', 'Alanı sıfırla'],
    viewReview: ['Review', 'مراجعة', 'Repaso', 'Révision', 'Wiederholung', 'Tekrar'],
    platformAll: ['All platforms', 'كل المنصات', 'Todas las plataformas', 'Toutes les plateformes', 'Alle Plattformen', 'Tüm platformlar'],
    platformAudio: ['Podcasts and audio', 'بودكاست وصوت', 'Pódcasts y audio', 'Podcasts et audio', 'Podcasts und Audio', 'Podcast ve ses'],
    platformSocial: ['Social video', 'فيديو التواصل', 'Vídeo social', 'Vidéo sociale', 'Social-Video', 'Sosyal video'],
    platformUpload: ['Uploads', 'ملفات مرفوعة', 'Subidos', 'Fichiers importés', 'Hochgeladen', 'Yüklenenler'],
    statusAny: ['Any status', 'كل الحالات', 'Cualquier estado', 'Tous les états', 'Jeder Status', 'Tüm durumlar'],
    statusProgress: ['In progress', 'قيد التقدّم', 'En curso', 'En cours', 'In Arbeit', 'Devam ediyor'],
    statusChecked: ['Checked by AI', 'راجعه AI', 'Revisado por IA', 'Vérifié par l’IA', 'Von KI geprüft', 'AI kontrol etti'],
    statusUnchecked: ['Not checked', 'لم يُراجَع', 'Sin revisar', 'Non vérifié', 'Nicht geprüft', 'Kontrol edilmedi'],
    gateSettingsTitle: ['Sign in to change your settings', 'سجّل الدخول لتغيير إعداداتك', 'Inicia sesión para cambiar tus ajustes', 'Connectez-vous pour changer vos réglages', 'Melde dich an, um Einstellungen zu ändern', 'Ayarları değiştirmek için giriş yap'],
  };

  function mount(global) {
    const root = document.documentElement;
    let column = Math.max(0, LANGUAGES.indexOf(localStorage.getItem('flaptap_ui_lang') || 'en'));

    const t = (key, values) => {
      const row = TEXT[key];
      if (!row) return key;
      const [one, many = one] = row[column].split('|');
      const text = Number(values?.n) === 1 ? one : many;
      return values ? text.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole) : text;
    };

    /** Fills every marked element under `scope`. */
    function apply(scope = document) {
      scope.querySelectorAll('[data-i18n]').forEach((el) => {
        el.textContent = t(el.dataset.i18n);
      });
      scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
        el.placeholder = t(el.dataset.i18nPlaceholder);
      });
      scope.querySelectorAll('[data-i18n-label]').forEach((el) => {
        const text = t(el.dataset.i18nLabel);
        el.setAttribute('aria-label', text);
        if (el.dataset.tooltip) el.dataset.tooltip = text;
        else el.title = text;
      });
    }

    function setLanguage(language) {
      column = Math.max(0, LANGUAGES.indexOf(language));
      localStorage.setItem('flaptap_ui_lang', LANGUAGES[column]);
      root.lang = LANGUAGES[column];
      root.dir = LANGUAGES[column] === 'ar' ? 'rtl' : 'ltr';
      apply();
    }

    return { t, has: (key) => key in TEXT, apply, setLanguage, language: () => LANGUAGES[column], LANGUAGES };
  }

  return { TEXT, LANGUAGES, mount };
});
