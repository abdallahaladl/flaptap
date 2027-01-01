/* ==========================================================================
   FLAPTAP LENSES — TEXT
   Every text of the Extract window, the study card, the item list and the filters.
   One row per text, one column per language, like the site's own table (shell/i18n.js):
   {name} is filled in, and "one|many" picks a form by {n}.
   ========================================================================== */
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.FlaptapLensText = factory();
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';

  const LANGUAGES = ['en', 'ar', 'es', 'fr', 'de', 'tr'];

  const TEXT = {
    /* Shared */
    close: ['Close', 'إغلاق', 'Cerrar', 'Fermer', 'Schließen', 'Kapat'],
    level: ['Level', 'المستوى', 'Nivel', 'Niveau', 'Niveau', 'Seviye'],
    learned: ['Learned', 'تعلّمتها', 'Aprendido', 'Appris', 'Gelernt', 'Öğrenildi'],
    markLearned: ['Mark as learned', 'علّمها كمُتقَنة', 'Marcar aprendido', 'Marquer appris', 'Abhaken', 'Öğrendim'],
    items: ['{n} item|{n} items', '{n} عنصر', '{n} elemento|{n} elementos', '{n} élément|{n} éléments', '{n} Eintrag|{n} Einträge', '{n} öğe'],
    failed: ['That did not work. Try again.', 'لم ينجح ذلك. حاول مرة أخرى.', 'No ha funcionado. Inténtalo de nuevo.', 'Cela n’a pas marché. Réessayez.', 'Das hat nicht geklappt. Versuch es noch einmal.', 'Olmadı. Tekrar dene.'],
    notReady: ['This lesson is still loading.', 'ما زال هذا الدرس قيد التحميل.', 'Esta lección aún se está cargando.', 'Cette leçon est encore en cours de chargement.', 'Diese Lektion lädt noch.', 'Bu ders hâlâ yükleniyor.'],

    /* Extract window */
    extract: ['Extract', 'استخراج', 'Extraer', 'Extraire', 'Extrahieren', 'Çıkar'],
    extractHint: ['Pick what to collect and how much of the video to read.', 'اختر ما تريد جمعه والجزء الذي يُقرأ من الفيديو.', 'Elige qué recoger y qué parte del vídeo leer.', 'Choisissez quoi relever et quelle partie de la vidéo lire.', 'Wähle, was gesammelt und wie viel vom Video gelesen wird.', 'Neyin toplanacağını ve videonun ne kadarının okunacağını seç.'],
    tabNew: ['New', 'جديد', 'Nueva', 'Nouvelle', 'Neu', 'Yeni'],
    tabHistory: ['History', 'السجل', 'Historial', 'Historique', 'Verlauf', 'Geçmiş'],
    partOfVideo: ['Part of the video', 'جزء الفيديو', 'Parte del vídeo', 'Partie de la vidéo', 'Teil des Videos', 'Videonun bölümü'],
    lenses: ['Lenses', 'العدسات', 'Lentes', 'Loupes', 'Linsen', 'Mercekler'],
    clear: ['Clear', 'مسح', 'Quitar', 'Effacer', 'Leeren', 'Temizle'],
    selectAll: ['Select all', 'تحديد الكل', 'Seleccionar todo', 'Tout sélectionner', 'Alle auswählen', 'Tümünü seç'],
    newLens: ['New lens', 'عدسة جديدة', 'Nueva lente', 'Nouvelle loupe', 'Neue Linse', 'Yeni mercek'],
    newLensHint: ['Describe it in your own words', 'صِفها بكلماتك', 'Descríbela con tus palabras', 'Décrivez-la avec vos mots', 'Beschreibe sie in eigenen Worten', 'Kendi sözlerinle anlat'],
    quickRanges: ['Quick ranges', 'مدد سريعة', 'Rangos rápidos', 'Plages rapides', 'Schnellauswahl', 'Hızlı aralıklar'],
    firstMinutes: ['First {n} min', 'أول {n} د', 'Primeros {n} min', '{n} premières min', 'Erste {n} Min.', 'İlk {n} dk'],
    fromHere: ['Next 5 min from here', '5 دقائق من هنا', '5 min desde aquí', '5 min à partir d’ici', '5 Min. ab hier', 'Buradan 5 dk'],
    wholeVideo: ['Whole video', 'الفيديو كله', 'Todo el vídeo', 'Toute la vidéo', 'Ganzes Video', 'Tüm video'],
    start: ['Start', 'البداية', 'Inicio', 'Début', 'Anfang', 'Başlangıç'],
    end: ['End', 'النهاية', 'Fin', 'Fin', 'Ende', 'Bitiş'],
    from: ['From', 'من', 'De', 'De', 'Von', 'Baş'],
    to: ['To', 'إلى', 'A', 'À', 'Bis', 'Son'],
    ofLength: ['of {time}', 'من {time}', 'de {time}', 'sur {time}', 'von {time}', '/ {time}'],
    doneHere: ['Done here', 'اكتمل هنا', 'Hecho aquí', 'Terminé ici', 'Hier fertig', 'Burada bitti'],
    leftHere: ['{time} left here', 'بقي {time} هنا', 'Faltan {time} aquí', 'Reste {time} ici', 'Hier noch {time}', 'Burada {time} kaldı'],
    found: ['{n} found', 'وُجد {n}', '{n} encontrados', '{n} trouvés', '{n} gefunden', '{n} bulundu'],
    coverHint: ['Finished part of the chosen range', 'الجزء المكتمل من المدى المختار', 'Parte terminada del rango elegido', 'Partie terminée de la plage choisie', 'Fertiger Teil der Auswahl', 'Seçilen aralığın biten kısmı'],
    editLens: ['Edit {name}', 'تعديل {name}', 'Editar {name}', 'Modifier {name}', '{name} bearbeiten', '{name} düzenle'],
    lensCount: ['{n} lens|{n} lenses', '{n} عدسة', '{n} lente|{n} lentes', '{n} loupe|{n} loupes', '{n} Linse|{n} Linsen', '{n} mercek'],
    requests: ['{n} AI request|{n} AI requests', '{n} طلب AI', '{n} petición de IA|{n} peticiones de IA', '{n} requête IA|{n} requêtes IA', '{n} KI-Anfrage|{n} KI-Anfragen', '{n} AI isteği'],
    about: ['about {items} in {requests}', 'نحو {items} في {requests}', 'unos {items} en {requests}', 'environ {items} en {requests}', 'etwa {items} in {requests}', '{requests} ile yaklaşık {items}'],
    alreadyRunning: ['An extraction is already running.', 'يوجد استخراج قيد التشغيل.', 'Ya hay una extracción en marcha.', 'Une extraction est déjà en cours.', 'Es läuft schon eine Extraktion.', 'Zaten süren bir çıkarma var.'],
    chooseLens: ['Choose at least one lens that is not finished here.', 'اختر عدسة واحدة على الأقل لم تكتمل هنا.', 'Elige al menos una lente que no esté terminada aquí.', 'Choisissez au moins une loupe non terminée ici.', 'Wähle mindestens eine Linse, die hier noch nicht fertig ist.', 'Burada bitmemiş en az bir mercek seç.'],
    thorough: ['Thorough', 'بعمق', 'A fondo', 'Approfondi', 'Gründlich', 'Ayrıntılı'],
    thoroughHint: ['Reads in shorter parts and looks a second time for what was missed. Finds a little more and takes longer.', 'يقرأ أجزاء أقصر ويراجع مرة ثانية ما فاته. يجد أكثر قليلاً ويستغرق وقتاً أطول.', 'Lee en partes más cortas y vuelve a buscar lo que faltó. Encuentra algo más y tarda más.', 'Lit par parties plus courtes et cherche une seconde fois ce qui a été manqué. Trouve un peu plus et prend plus de temps.', 'Liest in kürzeren Teilen und sucht ein zweites Mal nach Übersehenem. Findet etwas mehr und dauert länger.', 'Daha kısa bölümler okur ve kaçanlara ikinci kez bakar. Biraz daha fazla bulur, daha uzun sürer.'],
    starting: ['Starting', 'يبدأ', 'Empezando', 'Démarrage', 'Startet', 'Başlıyor'],
    rangeDone: ['Everything in this range is already finished.', 'كل شيء في هذا المدى مكتمل بالفعل.', 'Todo en este rango ya está terminado.', 'Tout est déjà terminé dans cette plage.', 'In diesem Bereich ist schon alles fertig.', 'Bu aralıktaki her şey zaten bitti.'],

    /* History */
    historyHint: ['What has been read so far. Finished parts are never read twice.', 'ما قُرئ حتى الآن. الأجزاء المكتملة لا تُقرأ مرتين.', 'Lo leído hasta ahora. Las partes terminadas nunca se leen dos veces.', 'Ce qui a été lu. Les parties terminées ne sont jamais relues.', 'Was bisher gelesen wurde. Fertige Teile werden nie zweimal gelesen.', 'Şimdiye kadar okunanlar. Biten bölümler iki kez okunmaz.'],
    clearResults: ['Clear results', 'مسح النتائج', 'Borrar resultados', 'Effacer les résultats', 'Ergebnisse löschen', 'Sonuçları temizle'],
    nothingYet: ['Nothing extracted yet.', 'لم يُستخرج شيء بعد.', 'Aún no se ha extraído nada.', 'Rien n’a encore été extrait.', 'Noch nichts extrahiert.', 'Henüz bir şey çıkarılmadı.'],
    pastRuns: ['Past extractions', 'عمليات سابقة', 'Extracciones anteriores', 'Extractions passées', 'Frühere Extraktionen', 'Önceki çıkarmalar'],
    deletedLens: ['Deleted lens', 'عدسة محذوفة', 'Lente eliminada', 'Loupe supprimée', 'Gelöschte Linse', 'Silinmiş mercek'],
    runRunning: ['Running', 'قيد التشغيل', 'En marcha', 'En cours', 'Läuft', 'Sürüyor'],
    runCompleted: ['Finished', 'اكتمل', 'Terminada', 'Terminée', 'Fertig', 'Bitti'],
    runPartial: ['Partly finished', 'اكتمل جزئياً', 'Terminada en parte', 'Terminée en partie', 'Teilweise fertig', 'Kısmen bitti'],
    runCancelled: ['Stopped', 'أُوقف', 'Detenida', 'Arrêtée', 'Gestoppt', 'Durduruldu'],
    runFailed: ['Failed', 'فشل', 'Fallida', 'Échouée', 'Fehlgeschlagen', 'Başarısız'],
    runInterrupted: ['Interrupted', 'انقطع', 'Interrumpida', 'Interrompue', 'Unterbrochen', 'Kesildi'],
    confirmClear: ['Clear everything “{name}” found in this lesson? Extracting it again uses new AI requests.', 'هل تمسح كل ما وجدته «{name}» في هذا الدرس؟ استخراجه مجدداً يستهلك طلبات AI جديدة.', '¿Borrar todo lo que «{name}» encontró en esta lección? Extraerlo otra vez usa nuevas peticiones de IA.', 'Effacer tout ce que « {name} » a trouvé dans cette leçon ? L’extraire à nouveau utilise de nouvelles requêtes IA.', 'Alles löschen, was „{name}“ in dieser Lektion gefunden hat? Erneutes Extrahieren braucht neue KI-Anfragen.', '“{name}” bu derste ne bulduysa silinsin mi? Yeniden çıkarmak yeni AI istekleri kullanır.'],

    /* Lens editor */
    editorHint: ['Say what you want to collect, in any language. AI turns it into precise instructions you can still change.', 'قل ما تريد جمعه بأي لغة. يحوّله AI إلى تعليمات دقيقة يمكنك تعديلها.', 'Di qué quieres recoger, en cualquier idioma. La IA lo convierte en instrucciones precisas que puedes cambiar.', 'Dites ce que vous voulez relever, dans n’importe quelle langue. L’IA en fait des consignes précises, modifiables.', 'Sag in einer beliebigen Sprache, was du sammeln willst. Die KI macht daraus genaue Anweisungen, die du ändern kannst.', 'Ne toplamak istediğini herhangi bir dilde söyle. AI bunu değiştirebileceğin net talimatlara çevirir.'],
    ideaLabel: ['What do you want to collect?', 'ماذا تريد أن تجمع؟', '¿Qué quieres recoger?', 'Que voulez-vous relever ?', 'Was willst du sammeln?', 'Ne toplamak istiyorsun?'],
    ideaExample: ['Example: the exact words creators use right before they disagree with someone', 'مثال: الكلمات التي يستخدمها صنّاع المحتوى قبل أن يخالفوا أحداً', 'Ejemplo: las palabras exactas que usan los creadores justo antes de llevar la contraria', 'Exemple : les mots exacts que les créateurs emploient juste avant de contredire quelqu’un', 'Beispiel: die genauen Worte, mit denen Creator einen Widerspruch einleiten', 'Örnek: içerik üreticilerin birine karşı çıkmadan hemen önce kullandığı sözler'],
    building: ['Writing instructions', 'يكتب التعليمات', 'Escribiendo instrucciones', 'Rédaction des consignes', 'Schreibt Anweisungen', 'Talimatlar yazılıyor'],
    rebuild: ['Rewrite with AI', 'أعد الكتابة بـ AI', 'Reescribir con IA', 'Réécrire avec l’IA', 'Mit KI neu schreiben', 'AI ile yeniden yaz'],
    build: ['Build with AI', 'أنشئها بـ AI', 'Crear con IA', 'Créer avec l’IA', 'Mit KI erstellen', 'AI ile oluştur'],
    writeMyself: ['Write it myself', 'سأكتبها بنفسي', 'Escribirla yo', 'L’écrire moi-même', 'Selbst schreiben', 'Kendim yazayım'],
    name: ['Name', 'الاسم', 'Nombre', 'Nom', 'Name', 'Ad'],
    length: ['Length', 'الطول', 'Longitud', 'Longueur', 'Länge', 'Uzunluk'],
    sizeWord: ['Single words', 'كلمات مفردة', 'Palabras sueltas', 'Mots isolés', 'Einzelne Wörter', 'Tek kelimeler'],
    sizePhrase: ['Short phrases', 'عبارات قصيرة', 'Frases cortas', 'Expressions courtes', 'Kurze Wendungen', 'Kısa ifadeler'],
    sizeOpening: ['How a sentence opens', 'بداية الجملة', 'Cómo empieza una frase', 'Début de phrase', 'Satzanfänge', 'Cümle başlangıçları'],
    sizeClause: ['Longer wording', 'صياغة أطول', 'Expresiones más largas', 'Formulations plus longues', 'Längere Formulierungen', 'Daha uzun ifadeler'],
    sizeSentence: ['Whole sentences', 'جمل كاملة', 'Frases completas', 'Phrases entières', 'Ganze Sätze', 'Tam cümleler'],
    colour: ['Colour', 'اللون', 'Color', 'Couleur', 'Farbe', 'Renk'],
    description: ['Description', 'الوصف', 'Descripción', 'Description', 'Beschreibung', 'Açıklama'],
    goal: ['Goal', 'الهدف', 'Objetivo', 'But', 'Ziel', 'Amaç'],
    goalHint: ['What counts as a match', 'ما الذي يُحتسب', 'Qué cuenta como acierto', 'Ce qui compte', 'Was als Treffer zählt', 'Ne eşleşme sayılır'],
    include: ['Include', 'يشمل', 'Incluir', 'Inclure', 'Einschließen', 'Dahil et'],
    exclude: ['Leave out', 'يستبعد', 'Dejar fuera', 'Exclure', 'Weglassen', 'Dışarıda bırak'],
    onePerLine: ['One per line', 'واحد في كل سطر', 'Uno por línea', 'Un par ligne', 'Eins pro Zeile', 'Her satıra bir tane'],
    groups: ['Groups', 'المجموعات', 'Grupos', 'Groupes', 'Gruppen', 'Gruplar'],
    byCommas: ['Separated by commas', 'مفصولة بفواصل', 'Separados por comas', 'Séparés par des virgules', 'Mit Kommas getrennt', 'Virgülle ayrılmış'],
    editorNote: ['Changing the length, goal, include, leave out or groups lets finished parts be read again. Name and colour do not.', 'تغيير الطول أو الهدف أو المشمول أو المستبعد أو المجموعات يتيح قراءة الأجزاء المكتملة مجدداً. الاسم واللون لا يفعلان.', 'Si cambias longitud, objetivo, inclusiones, exclusiones o grupos, las partes terminadas se pueden volver a leer. Nombre y color no influyen.', 'Changer la longueur, le but, les inclusions, les exclusions ou les groupes permet de relire les parties terminées. Pas le nom ni la couleur.', 'Änderst du Länge, Ziel, Einschlüsse, Ausschlüsse oder Gruppen, können fertige Teile neu gelesen werden. Name und Farbe ändern daran nichts.', 'Uzunluk, amaç, dahil edilenler, dışarıda kalanlar ya da gruplar değişirse biten bölümler yeniden okunabilir. Ad ve renk bunu etkilemez.'],
    deleteLens: ['Delete lens', 'حذف العدسة', 'Eliminar lente', 'Supprimer la loupe', 'Linse löschen', 'Merceği sil'],
    restoreLens: ['Restore original', 'استعادة الأصل', 'Restaurar original', 'Rétablir l’original', 'Original wiederherstellen', 'Özgün hâline döndür'],
    cancel: ['Cancel', 'إلغاء', 'Cancelar', 'Annuler', 'Abbrechen', 'İptal'],
    saveLens: ['Save lens', 'حفظ العدسة', 'Guardar lente', 'Enregistrer', 'Linse speichern', 'Merceği kaydet'],
    confirmDelete: ['Delete “{name}” and everything it found in all lessons? This cannot be undone.', 'هل تحذف «{name}» وكل ما وجدته في كل الدروس؟ لا يمكن التراجع.', '¿Eliminar «{name}» y todo lo que encontró en todas las lecciones? No se puede deshacer.', 'Supprimer « {name} » et tout ce qu’elle a trouvé dans toutes les leçons ? C’est irréversible.', '„{name}“ und alles, was in allen Lektionen gefunden wurde, löschen? Das lässt sich nicht rückgängig machen.', '“{name}” ve tüm derslerde buldukları silinsin mi? Bu geri alınamaz.'],

    /* Study card */
    listen: ['Listen', 'استمع', 'Escuchar', 'Écouter', 'Anhören', 'Dinle'],
    play: ['Play', 'تشغيل', 'Oír', 'Écouter', 'Hören', 'Oynat'],
    pause: ['Pause', 'إيقاف', 'Pausa', 'Pause', 'Pause', 'Duraklat'],
    whatToPlay: ['What to play', 'ما الذي يُشغَّل', 'Qué reproducir', 'Que lire', 'Was abgespielt wird', 'Ne oynatılsın'],
    phrase: ['Phrase', 'العبارة', 'Frase', 'Expression', 'Phrase', 'İfade'],
    sentence: ['Sentence', 'الجملة', 'Oración', 'Phrase', 'Satz', 'Cümle'],
    loop: ['Loop', 'تكرار', 'Repetir', 'Boucle', 'Loop', 'Döngü'],
    loopHint: ['Repeat what you play. Stays on for every item.', 'يكرر ما تشغّله، ويبقى مفعّلاً لكل العناصر.', 'Repite lo que oyes. Sigue activo en todos los elementos.', 'Répète ce que vous écoutez. Reste actif pour chaque élément.', 'Wiederholt, was du abspielst. Bleibt für alle Einträge an.', 'Oynattığını tekrarlar. Her öğede açık kalır.'],
    meaning: ['Meaning', 'المعنى', 'Significado', 'Sens', 'Bedeutung', 'Anlam'],
    example: ['Example', 'مثال', 'Ejemplo', 'Exemple', 'Beispiel', 'Örnek'],
    sound: ['Sound', 'النطق', 'Sonido', 'Son', 'Klang', 'Ses'],
    orSay: ['Or say', 'أو قل', 'O di', 'Ou dites', 'Oder sag', 'Ya da de'],
    aboutPhrase: ['About this phrase', 'عن هذه العبارة', 'Sobre esta frase', 'Sur cette expression', 'Zu dieser Wendung', 'Bu ifade hakkında'],
    foundHere: ['Found here', 'وُجد هنا', 'Encontrado aquí', 'Trouvé ici', 'Hier gefunden', 'Burada bulundu'],
    previousTime: ['Previous time it is said', 'المرة السابقة التي قيلت فيها', 'Vez anterior que se dice', 'Fois précédente où c’est dit', 'Vorige Stelle', 'Bir önceki söylenişi'],
    nextTime: ['Next time it is said', 'المرة التالية التي قيلت فيها', 'Siguiente vez que se dice', 'Prochaine fois où c’est dit', 'Nächste Stelle', 'Bir sonraki söylenişi'],
    saidInVideo: ['Said {n} times in this video', 'قيلت {n} مرة في هذا الفيديو', 'Se dice {n} veces en este vídeo', 'Dit {n} fois dans cette vidéo', '{n}-mal in diesem Video gesagt', 'Bu videoda {n} kez söyleniyor'],
    more: ['More', 'المزيد', 'Más', 'Plus', 'Mehr', 'Daha fazla'],
    moreActions: ['More actions', 'إجراءات أخرى', 'Más acciones', 'Autres actions', 'Weitere Aktionen', 'Diğer işlemler'],
    copyPhrase: ['Copy the phrase', 'نسخ العبارة', 'Copiar la frase', 'Copier l’expression', 'Wendung kopieren', 'İfadeyi kopyala'],
    copied: ['Copied.', 'تم النسخ.', 'Copiado.', 'Copié.', 'Kopiert.', 'Kopyalandı.'],
    removeItem: ['Remove from this video', 'إزالة من هذا الفيديو', 'Quitar de este vídeo', 'Retirer de cette vidéo', 'Aus diesem Video entfernen', 'Bu videodan kaldır'],
    doneOf: ['{done} of {total} {lens}', '{done} من {total} {lens}', '{done} de {total} {lens}', '{done} sur {total} {lens}', '{done} von {total} {lens}', '{done}/{total} {lens}'],
    savedWord: ['Saved to Vocabulary', 'محفوظة في المفردات', 'Guardado en Vocabulario', 'Enregistré dans Vocabulaire', 'Im Wortschatz gespeichert', 'Kelimelere kaydedildi'],
    saveWord: ['Save to Vocabulary', 'حفظ في المفردات', 'Guardar en Vocabulario', 'Enregistrer dans Vocabulaire', 'Im Wortschatz speichern', 'Kelimelere kaydet'],
    askAi: ['Ask AI about it', 'اسأل AI عنها', 'Preguntar a la IA', 'Demander à l’IA', 'Die KI dazu fragen', 'AI’a sor'],
    next: ['Next', 'التالي', 'Siguiente', 'Suivant', 'Weiter', 'Sonraki'],
    nextHint: ['Next item you have not learned', 'العنصر التالي الذي لم تتعلّمه', 'Siguiente elemento sin aprender', 'Prochain élément à apprendre', 'Nächster noch nicht gelernter Eintrag', 'Öğrenmediğin sonraki öğe'],
    writingCard: ['Writing the explanation', 'يكتب الشرح', 'Escribiendo la explicación', 'Rédaction de l’explication', 'Schreibt die Erklärung', 'Açıklama yazılıyor'],
    noCard: ['No explanation came back.', 'لم يصل أي شرح.', 'No llegó ninguna explicación.', 'Aucune explication reçue.', 'Es kam keine Erklärung zurück.', 'Açıklama gelmedi.'],
    tryAgain: ['Try again', 'حاول مرة أخرى', 'Reintentar', 'Réessayer', 'Erneut versuchen', 'Tekrar dene'],

    /* Rail, filters and list */
    hideLens: ['Hide {name} · {done} of {total} learned', 'إخفاء {name} · تعلّمت {done} من {total}', 'Ocultar {name} · {done} de {total} aprendidos', 'Masquer {name} · {done} sur {total} appris', '{name} ausblenden · {done} von {total} gelernt', '{name} gizle · {done}/{total} öğrenildi'],
    showLens: ['Show {name} · {done} of {total} learned', 'إظهار {name} · تعلّمت {done} من {total}', 'Mostrar {name} · {done} de {total} aprendidos', 'Afficher {name} · {done} sur {total} appris', '{name} einblenden · {done} von {total} gelernt', '{name} göster · {done}/{total} öğrenildi'],
    filter: ['Filter', 'تصفية', 'Filtrar', 'Filtrer', 'Filtern', 'Filtre'],
    filterHint: ['Filter by level and style', 'تصفية حسب المستوى والأسلوب', 'Filtrar por nivel y estilo', 'Filtrer par niveau et style', 'Nach Niveau und Stil filtern', 'Seviye ve üsluba göre filtrele'],
    list: ['Items', 'العناصر', 'Lista', 'Liste', 'Liste', 'Liste'],
    listHint: ['Show everything found as a list', 'عرض كل ما وُجد كقائمة', 'Ver todo lo encontrado en una lista', 'Afficher tout ce qui a été trouvé', 'Alles Gefundene als Liste zeigen', 'Bulunan her şeyi liste olarak göster'],
    learnedItems: ['Learned items', 'العناصر المتعلَّمة', 'Elementos aprendidos', 'Éléments appris', 'Gelernte Einträge', 'Öğrenilen öğeler'],
    learnedInVideo: ['{done} of {total} items learned in this video', 'تعلّمت {done} من {total} عنصر في هذا الفيديو', '{done} de {total} elementos aprendidos en este vídeo', '{done} éléments sur {total} appris dans cette vidéo', '{done} von {total} Einträgen in diesem Video gelernt', 'Bu videoda {total} öğeden {done} tanesi öğrenildi'],
    reading: ['Reading', 'يقرأ', 'Leyendo', 'Lecture', 'Liest', 'Okunuyor'],
    stop: ['Stop extracting', 'إيقاف الاستخراج', 'Detener la extracción', 'Arrêter l’extraction', 'Extraktion stoppen', 'Çıkarmayı durdur'],
    stopHint: ['Stop. What was found is kept.', 'إيقاف. يبقى ما وُجد محفوظاً.', 'Detener. Lo encontrado se conserva.', 'Arrêter. Ce qui a été trouvé est gardé.', 'Stoppen. Gefundenes bleibt erhalten.', 'Durdur. Bulunanlar saklanır.'],
    style: ['Style', 'الأسلوب', 'Estilo', 'Style', 'Stil', 'Üslup'],
    styleSlang: ['slang', 'عامية', 'jerga', 'argot', 'Slang', 'argo'],
    styleCasual: ['casual', 'يومي', 'informal', 'familier', 'locker', 'gündelik'],
    styleNeutral: ['neutral', 'محايد', 'neutro', 'neutre', 'neutral', 'nötr'],
    styleProfessional: ['professional', 'مهني', 'profesional', 'professionnel', 'beruflich', 'profesyonel'],
    styleAcademic: ['academic', 'أكاديمي', 'académico', 'académique', 'akademisch', 'akademik'],
    hideLearned: ['Hide learned', 'إخفاء ما تعلّمته', 'Ocultar aprendidos', 'Masquer les appris', 'Gelernte ausblenden', 'Öğrenilenleri gizle'],
    showAll: ['Show all', 'عرض الكل', 'Mostrar todo', 'Tout afficher', 'Alle zeigen', 'Tümünü göster'],
    sort: ['Sort', 'الترتيب', 'Ordenar', 'Trier', 'Sortieren', 'Sırala'],
    sortTime: ['In order', 'بالترتيب', 'En orden', 'Dans l’ordre', 'Der Reihe nach', 'Sırayla'],
    sortOften: ['Most said', 'الأكثر تكراراً', 'Más dichos', 'Les plus dits', 'Am häufigsten', 'En çok söylenen'],
    sortLevel: ['Hardest', 'الأصعب', 'Más difíciles', 'Les plus durs', 'Am schwersten', 'En zor'],
    saidTimes: ['said {n} times', 'قيلت {n} مرة', 'dichos {n} veces', 'dits {n} fois', '{n}-mal gesagt', '{n} kez söylendi'],
    noMatch: ['Nothing matches these filters.', 'لا شيء يطابق هذه التصفية.', 'Nada coincide con estos filtros.', 'Rien ne correspond à ces filtres.', 'Nichts passt zu diesen Filtern.', 'Bu filtrelere uyan bir şey yok.'],
    firstShown: ['Showing the first {n}. Filter by level or lens to see the rest.', 'يُعرض أول {n}. صفِّ حسب المستوى أو العدسة لرؤية الباقي.', 'Se muestran los primeros {n}. Filtra por nivel o lente para ver el resto.', 'Les {n} premiers sont affichés. Filtrez par niveau ou loupe pour voir le reste.', 'Die ersten {n} werden gezeigt. Filtere nach Niveau oder Linse, um den Rest zu sehen.', 'İlk {n} gösteriliyor. Kalanı görmek için seviyeye ya da merceğe göre filtrele.'],

    /* Messages */
    finished: ['Extraction finished: {items} found.', 'اكتمل الاستخراج: وُجد {items}.', 'Extracción terminada: {items}.', 'Extraction terminée : {items}.', 'Extraktion fertig: {items} gefunden.', 'Çıkarma bitti: {items} bulundu.'],
    stopped: ['Extraction stopped. {items} kept.', 'أُوقف الاستخراج. حُفظ {items}.', 'Extracción detenida. Se conservan {items}.', 'Extraction arrêtée. {items} gardés.', 'Extraktion gestoppt. {items} behalten.', 'Çıkarma durduruldu. {items} saklandı.'],
    partly: ['Some parts were not finished. {items} kept.', 'بعض الأجزاء لم تكتمل. حُفظ {items}.', 'Algunas partes no se terminaron. Se conservan {items}.', 'Certaines parties ne sont pas terminées. {items} gardés.', 'Einige Teile wurden nicht fertig. {items} behalten.', 'Bazı bölümler bitmedi. {items} saklandı.'],
    notDone: ['Extraction failed.', 'فشل الاستخراج.', 'La extracción ha fallado.', 'L’extraction a échoué.', 'Die Extraktion ist fehlgeschlagen.', 'Çıkarma başarısız oldu.'],
    retryRest: ['Try again to finish the rest.', 'حاول مرة أخرى لإكمال الباقي.', 'Inténtalo otra vez para terminar el resto.', 'Réessayez pour terminer le reste.', 'Versuch es noch einmal, um den Rest fertigzustellen.', 'Kalanı bitirmek için tekrar dene.'],
    limitUsed: ['This AI engine’s limit is used up. It resets in {wait}. You can switch to another engine now.', 'استُنفد حد محرك AI هذا. يتجدد بعد {wait}. يمكنك التبديل إلى محرك آخر الآن.', 'El límite de este motor de IA se ha agotado. Se renueva en {wait}. Puedes cambiar a otro motor ahora.', 'La limite de ce moteur IA est atteinte. Elle se renouvelle dans {wait}. Vous pouvez changer de moteur maintenant.', 'Das Limit dieser KI ist aufgebraucht. Es erneuert sich in {wait}. Du kannst jetzt zu einer anderen KI wechseln.', 'Bu AI motorunun sınırı doldu. {wait} sonra yenilenir. Şimdi başka bir motora geçebilirsin.'],
    days: ['{n} days', '{n} يوم', '{n} días', '{n} jours', '{n} Tagen', '{n} gün'],
    hours: ['{n} hour|{n} hours', '{n} ساعة', '{n} hora|{n} horas', '{n} heure|{n} heures', '{n} Stunde|{n} Stunden', '{n} saat'],
    underHour: ['under an hour', 'أقل من ساعة', 'menos de una hora', 'moins d’une heure', 'weniger als einer Stunde', 'bir saatten az'],
  };

  const language = () => (LANGUAGES.includes(document.documentElement.lang) ? document.documentElement.lang : 'en');

  function t(key, values) {
    const [one, many = one] = TEXT[key][LANGUAGES.indexOf(language())].split('|');
    const text = Number(values?.n) === 1 ? one : many;
    return values ? text.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole) : text;
  }

  return { TEXT, LANGUAGES, t, language };
});
