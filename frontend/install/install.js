/* ==========================================================================
   FLAPTAP INSTALL
   One button that installs the site as an app. Where the browser offers its
   own install window it opens at once; everywhere else the button shows the
   exact steps for this device. Hidden inside the installed app.
   ========================================================================== */

(function (global) {
  'use strict';

  /** Remembered so a browser tab does not offer the app a second time. */
  const INSTALLED_KEY = 'flaptap_app_installed';
  const button = document.getElementById('pwa-install-btn');

  const COPY = {
    en: {
      button: 'Install app',
      title: 'Install Flaptap',
      ios: ['Tap the Share button in the browser bar', 'Choose “Add to Home Screen”', 'Tap “Add”'],
      android: ['Open the browser menu (⋮), then “Save and share” if it is there', 'Choose “Install” or “Add to Home screen”', 'Tap “Install” or “Add”'],
      safari: ['Open the File menu', 'Choose “Add to Dock”', 'Click “Add”'],
      desktop: ['Open this page in Chrome or Edge', 'Click the install icon in the address bar', 'Click “Install”'],
    },
    ar: {
      button: 'تثبيت التطبيق',
      title: 'تثبيت Flaptap',
      ios: ['اضغط زر المشاركة في شريط المتصفح', 'اختر «إضافة إلى الشاشة الرئيسية»', 'اضغط «إضافة»'],
      android: ['افتح قائمة المتصفح (⋮)، ثم «حفظ ومشاركة» إن وُجدت', 'اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»', 'اضغط «تثبيت» أو «إضافة»'],
      safari: ['افتح قائمة «ملف»', 'اختر «إضافة إلى Dock»', 'اضغط «إضافة»'],
      desktop: ['افتح الصفحة في Chrome أو Edge', 'اضغط أيقونة التثبيت في شريط العنوان', 'اضغط «تثبيت»'],
    },
    es: {
      button: 'Instalar app',
      title: 'Instalar Flaptap',
      ios: ['Toca Compartir en la barra del navegador', 'Elige «Añadir a pantalla de inicio»', 'Toca «Añadir»'],
      android: ['Abre el menú del navegador (⋮) y luego «Guardar y compartir» si aparece', 'Elige «Instalar aplicación» o «Añadir a pantalla de inicio»', 'Toca «Instalar» o «Añadir»'],
      safari: ['Abre el menú Archivo', 'Elige «Añadir al Dock»', 'Haz clic en «Añadir»'],
      desktop: ['Abre esta página en Chrome o Edge', 'Haz clic en el icono de instalar de la barra de direcciones', 'Haz clic en «Instalar»'],
    },
    fr: {
      button: 'Installer l’app',
      title: 'Installer Flaptap',
      ios: ['Touchez Partager dans la barre du navigateur', 'Choisissez « Sur l’écran d’accueil »', 'Touchez « Ajouter »'],
      android: ['Ouvrez le menu du navigateur (⋮), puis « Enregistrer et partager » s’il apparaît', 'Choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil »', 'Touchez « Installer » ou « Ajouter »'],
      safari: ['Ouvrez le menu Fichier', 'Choisissez « Ajouter au Dock »', 'Cliquez sur « Ajouter »'],
      desktop: ['Ouvrez cette page dans Chrome ou Edge', 'Cliquez sur l’icône d’installation dans la barre d’adresse', 'Cliquez sur « Installer »'],
    },
    de: {
      button: 'App installieren',
      title: 'Flaptap installieren',
      ios: ['Tippe in der Browserleiste auf „Teilen“', 'Wähle „Zum Home-Bildschirm“', 'Tippe auf „Hinzufügen“'],
      android: ['Öffne das Browsermenü (⋮), dann „Speichern und teilen“, falls vorhanden', 'Wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“', 'Tippe auf „Installieren“ oder „Hinzufügen“'],
      safari: ['Öffne das Menü „Ablage“', 'Wähle „Zum Dock hinzufügen“', 'Klicke auf „Hinzufügen“'],
      desktop: ['Öffne diese Seite in Chrome oder Edge', 'Klicke in der Adressleiste auf das Installationssymbol', 'Klicke auf „Installieren“'],
    },
    tr: {
      button: 'Uygulamayı yükle',
      title: 'Flaptap’i yükle',
      ios: ['Tarayıcı çubuğunda Paylaş’a dokun', '“Ana Ekrana Ekle”yi seç', '“Ekle”ye dokun'],
      android: ['Tarayıcı menüsünü aç (⋮), varsa “Kaydet ve paylaş”a dokun', '“Uygulamayı yükle” veya “Ana ekrana ekle”yi seç', '“Yükle” veya “Ekle”ye dokun'],
      safari: ['Dosya menüsünü aç', '“Dock’a Ekle”yi seç', '“Ekle”ye tıkla'],
      desktop: ['Bu sayfayı Chrome veya Edge’de aç', 'Adres çubuğundaki yükleme simgesine tıkla', '“Yükle”ye tıkla'],
    },
  };

  const copy = () => COPY[document.documentElement.lang] || COPY.en;

  const isApp = () => global.matchMedia('(display-mode: standalone), (display-mode: minimal-ui)').matches || global.navigator.standalone === true;

  function platform() {
    const ua = global.navigator.userAgent;
    // An iPad introduces itself as a Mac; only its touch screen tells them apart.
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && global.navigator.maxTouchPoints > 1)) return 'ios';
    // With “Desktop site” on, an Android tablet introduces itself as Linux.
    if (/Android/.test(ua) || (/Linux/.test(ua) && global.navigator.maxTouchPoints > 1)) return 'android';
    if (/Macintosh/.test(ua) && /Version\/[\d.]+ Safari/.test(ua)) return 'safari';
    return 'desktop';
  }

  function sync() {
    const label = copy().button;
    button.querySelector('span').textContent = label;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.hidden = isApp() || (!global.__deferredPwaPrompt && localStorage.getItem(INSTALLED_KEY) === '1');
  }

  function showSteps() {
    const { title, ...steps } = copy();
    const content = document.createElement('div');
    content.className = 'install-steps';
    const heading = document.createElement('div');
    heading.className = 'install-head';
    heading.innerHTML = '<img src="/icon-maskable-192.png" alt="" width="44" height="44" /><strong></strong>';
    heading.querySelector('strong').textContent = title;
    content.append(heading);
    const list = document.createElement('ol');
    for (const step of steps[platform()]) list.append(Object.assign(document.createElement('li'), { textContent: step }));
    content.append(list);
    global.FlaptapPopup.open({ anchor: button, label: title, content });
  }

  async function install() {
    const prompt = global.__deferredPwaPrompt;
    if (!prompt) return void global.FlaptapPopup.toggle(button, showSteps);
    // The browser lets each offer be shown once; it sends a new one if this is dismissed.
    global.__deferredPwaPrompt = null;
    await prompt.prompt();
  }

  button.addEventListener('click', install);
  global.addEventListener('beforeinstallprompt', () => {
    localStorage.removeItem(INSTALLED_KEY);
    sync();
  });
  global.addEventListener('appinstalled', () => {
    localStorage.setItem(INSTALLED_KEY, '1');
    global.__deferredPwaPrompt = null;
    sync();
  });
  global.addEventListener('flaptap:ui-lang-changed', sync);
  if (global.__deferredPwaPrompt) localStorage.removeItem(INSTALLED_KEY);
  sync();
})(window);
