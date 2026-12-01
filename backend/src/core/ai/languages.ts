/**
 * World language & dialect catalog for Flaptap translation surfaces.
 *
 * Every language with major spoken variants carries an explicit dialect list
 * (e.g. Arabic defaults to Egyptian `ar-eg`; English defaults to American
 * `en-us`). Languages without regional presets default to natural everyday
 * spoken phrasing (`tag === code`).
 */
export interface DialectOption {
  id: string;
  tag: string;
  name: string;
  native: string;
  promptStyle: string;
  isDefault?: boolean;
}

export interface LanguageOption {
  code: string;
  name: string;
  native: string;
  rtl?: boolean;
  defaultDialect?: string;
  dialects?: DialectOption[];
}

export interface ResolvedLanguage extends LanguageOption {
  dialect: string;
  dialectName: string;
  dialectNative: string;
  tag: string;
  displayLabel: string;
  promptStyle: string;
}

const RAW_LANGUAGES: LanguageOption[] = [
  {
    code: 'ar',
    name: 'Arabic',
    native: 'العربية',
    rtl: true,
    defaultDialect: 'eg',
    dialects: [
      {
        id: 'eg',
        tag: 'ar-eg',
        name: 'Egyptian',
        native: 'مصري',
        isDefault: true,
        promptStyle:
          'natural, polite, living Egyptian Arabic (عامية مصرية مهذبة وطبيعية) — authentic everyday Egyptian phrasing (كده، عشان، اللي، مش، دلوقتي، على طول، يلا) as if an articulate Egyptian creator said the exact same thought natively, without stiff MSA or robotic literal calques',
      },
      {
        id: 'msa',
        tag: 'ar-msa',
        name: 'Modern Standard',
        native: 'فصحى معاصرة',
        promptStyle:
          'clear, vibrant Contemporary Standard Arabic (فصحى معاصرة رشيقة وطبيعية) — active, natural phrasing with zero stiff bureaucratic or passive calques ("تم ... من قِبل")',
      },
      {
        id: 'gulf',
        tag: 'ar-gulf',
        name: 'Gulf',
        native: 'خليجي',
        promptStyle:
          'natural, polite Gulf Arabic (لهجة خليجية طبيعية ومهذبة) — authentic everyday Gulf vocabulary and flow (كذا، عشان، وش، الحين، واجد، مرّة، على طول) matching the speaker’s exact intent without distortion',
      },
      {
        id: 'lev',
        tag: 'ar-lev',
        name: 'Levantine',
        native: 'شامي',
        promptStyle:
          'natural, polite Levantine Arabic (لهجة شامية طبيعية ومهذبة) — authentic everyday Levantine phrasing (هيك، مشان، اللي، مو، هلأ، كتير، دوغري) matching the speaker’s exact meaning and tone',
      },
      {
        id: 'maghreb',
        tag: 'ar-maghreb',
        name: 'Maghrebi',
        native: 'مغاربي',
        promptStyle:
          'natural, clear Maghrebi Arabic (لهجة مغاربية واضحة ومهذبة) — authentic, widely understood Maghrebi phrasing in Arabic script matching the speaker’s exact intent and register',
      },
    ],
  },
  { code: 'af', name: 'Afrikaans', native: 'Afrikaans' },
  { code: 'ak', name: 'Akan', native: 'Akan' },
  { code: 'am', name: 'Amharic', native: 'አማርኛ' },
  { code: 'an', name: 'Aragonese', native: 'Aragonés' },
  { code: 'as', name: 'Assamese', native: 'অসমীয়া' },
  { code: 'ast', name: 'Asturian', native: 'Asturianu' },
  { code: 'ay', name: 'Aymara', native: 'Aymar aru' },
  { code: 'az', name: 'Azerbaijani', native: 'Azərbaycanca' },
  { code: 'ba', name: 'Bashkir', native: 'Башҡортса' },
  { code: 'bal', name: 'Balochi', native: 'بلوچی', rtl: true },
  { code: 'be', name: 'Belarusian', native: 'Беларуская' },
  { code: 'bem', name: 'Bemba', native: 'Ichibemba' },
  { code: 'ber', name: 'Tamazight', native: 'Tamaziɣt' },
  { code: 'bg', name: 'Bulgarian', native: 'Български' },
  { code: 'bi', name: 'Bislama', native: 'Bislama' },
  { code: 'bm', name: 'Bambara', native: 'Bamanankan' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'bo', name: 'Tibetan', native: 'བོད་སྐད' },
  { code: 'br', name: 'Breton', native: 'Brezhoneg' },
  { code: 'bs', name: 'Bosnian', native: 'Bosanski' },
  { code: 'ca', name: 'Catalan', native: 'Català' },
  { code: 'ceb', name: 'Cebuano', native: 'Cebuano' },
  { code: 'cgg', name: 'Kiga', native: 'Runyankore' },
  { code: 'chr', name: 'Cherokee', native: 'ᏣᎳᎩ' },
  { code: 'ckb', name: 'Sorani Kurdish', native: 'کوردی', rtl: true },
  { code: 'co', name: 'Corsican', native: 'Corsu' },
  { code: 'cs', name: 'Czech', native: 'Čeština' },
  { code: 'cy', name: 'Welsh', native: 'Cymraeg' },
  { code: 'da', name: 'Danish', native: 'Dansk' },
  { code: 'dag', name: 'Dagbani', native: 'Dagbani' },
  {
    code: 'de',
    name: 'German',
    native: 'Deutsch',
    defaultDialect: 'de',
    dialects: [
      {
        id: 'de',
        tag: 'de-de',
        name: 'Standard',
        native: 'Hochdeutsch',
        isDefault: true,
        promptStyle: 'natural, everyday spoken Standard German (Umgangssprache & Hochdeutsch) matching the speaker’s tone',
      },
      {
        id: 'at',
        tag: 'de-at',
        name: 'Austrian',
        native: 'Österreichisch',
        promptStyle: 'natural everyday Austrian German phrasing and vocabulary matching the speaker’s tone',
      },
      {
        id: 'ch',
        tag: 'de-ch',
        name: 'Swiss',
        native: 'Schweizerdeutsch',
        promptStyle: 'natural Swiss Standard German phrasing matching the speaker’s tone',
      },
    ],
  },
  { code: 'dv', name: 'Dhivehi', native: 'ދިވެހި', rtl: true },
  { code: 'dz', name: 'Dzongkha', native: 'རྫོང་ཁ' },
  { code: 'ee', name: 'Ewe', native: 'Eʋegbe' },
  { code: 'el', name: 'Greek', native: 'Ελληνικά' },
  {
    code: 'en',
    name: 'English',
    native: 'English',
    defaultDialect: 'us',
    dialects: [
      {
        id: 'us',
        tag: 'en-us',
        name: 'American',
        native: 'American English',
        isDefault: true,
        promptStyle: 'natural, idiomatic General American English matching everyday spoken cadence and phrasing',
      },
      {
        id: 'uk',
        tag: 'en-uk',
        name: 'British',
        native: 'British English',
        promptStyle: 'natural, idiomatic British English phrasing and spelling',
      },
      {
        id: 'au',
        tag: 'en-au',
        name: 'Australian',
        native: 'Australian English',
        promptStyle: 'natural, idiomatic Australian English phrasing',
      },
      {
        id: 'ca',
        tag: 'en-ca',
        name: 'Canadian',
        native: 'Canadian English',
        promptStyle: 'natural, idiomatic Canadian English phrasing',
      },
    ],
  },
  { code: 'eo', name: 'Esperanto', native: 'Esperanto' },
  {
    code: 'es',
    name: 'Spanish',
    native: 'Español',
    defaultDialect: 'latam',
    dialects: [
      {
        id: 'latam',
        tag: 'es-latam',
        name: 'Latin American',
        native: 'Latinoamérica',
        isDefault: true,
        promptStyle: 'natural, widely understood Latin American Spanish matching everyday spoken speech',
      },
      {
        id: 'es',
        tag: 'es-es',
        name: 'Spain',
        native: 'España',
        promptStyle: 'natural, idiomatic Peninsular (Spain) Spanish phrasing',
      },
      {
        id: 'mx',
        tag: 'es-mx',
        name: 'Mexican',
        native: 'México',
        promptStyle: 'natural, idiomatic Mexican Spanish phrasing',
      },
      {
        id: 'ar',
        tag: 'es-ar',
        name: 'Argentine',
        native: 'Rioplatense',
        promptStyle: 'natural, idiomatic Rioplatense (Argentine) Spanish phrasing',
      },
    ],
  },
  { code: 'et', name: 'Estonian', native: 'Eesti' },
  { code: 'eu', name: 'Basque', native: 'Euskara' },
  { code: 'fa', name: 'Persian', native: 'فارسی', rtl: true },
  { code: 'ff', name: 'Fulfulde', native: 'Fulfulde' },
  { code: 'fi', name: 'Finnish', native: 'Suomi' },
  { code: 'fil', name: 'Filipino', native: 'Filipino' },
  { code: 'fj', name: 'Fijian', native: 'Vosa Vakaviti' },
  { code: 'fo', name: 'Faroese', native: 'Føroyskt' },
  {
    code: 'fr',
    name: 'French',
    native: 'Français',
    defaultDialect: 'fr',
    dialects: [
      {
        id: 'fr',
        tag: 'fr-fr',
        name: 'France',
        native: 'France',
        isDefault: true,
        promptStyle: 'natural, modern conversational French (France) matching the speaker’s real tone',
      },
      {
        id: 'ca',
        tag: 'fr-ca',
        name: 'Canadian',
        native: 'Québécois',
        promptStyle: 'natural Canadian French (Québécois) phrasing matching the speaker’s tone',
      },
    ],
  },
  { code: 'fy', name: 'Frisian', native: 'Frysk' },
  { code: 'ga', name: 'Irish', native: 'Gaeilge' },
  { code: 'gd', name: 'Scottish Gaelic', native: 'Gàidhlig' },
  { code: 'gl', name: 'Galician', native: 'Galego' },
  { code: 'gn', name: 'Guarani', native: 'Avañe\'ẽ' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'ha', name: 'Hausa', native: 'Hausa' },
  { code: 'haw', name: 'Hawaiian', native: 'ʻŌlelo Hawaiʻi' },
  { code: 'he', name: 'Hebrew', native: 'עברית', rtl: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'hil', name: 'Hiligaynon', native: 'Hiligaynon' },
  { code: 'hmn', name: 'Hmong', native: 'Hmoob' },
  { code: 'hr', name: 'Croatian', native: 'Hrvatski' },
  { code: 'ht', name: 'Haitian Creole', native: 'Kreyòl ayisyen' },
  { code: 'hu', name: 'Hungarian', native: 'Magyar' },
  { code: 'hy', name: 'Armenian', native: 'Հայերեն' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'ig', name: 'Igbo', native: 'Igbo' },
  { code: 'ilo', name: 'Ilocano', native: 'Ilokano' },
  { code: 'is', name: 'Icelandic', native: 'Íslenska' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'iu', name: 'Inuktitut', native: 'ᐃᓄᒃᑎᑐᑦ' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'jv', name: 'Javanese', native: 'Basa Jawa' },
  { code: 'ka', name: 'Georgian', native: 'ქართული' },
  { code: 'kab', name: 'Kabyle', native: 'Taqbaylit' },
  { code: 'kk', name: 'Kazakh', native: 'Қазақша' },
  { code: 'km', name: 'Khmer', native: 'ខ្មែរ' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'ks', name: 'Kashmiri', native: 'کٲشُر', rtl: true },
  { code: 'ku', name: 'Kurdish', native: 'Kurdî' },
  { code: 'ky', name: 'Kyrgyz', native: 'Кыргызча' },
  { code: 'la', name: 'Latin', native: 'Latina' },
  { code: 'lb', name: 'Luxembourgish', native: 'Lëtzebuergesch' },
  { code: 'lg', name: 'Luganda', native: 'Luganda' },
  { code: 'ln', name: 'Lingala', native: 'Lingála' },
  { code: 'lo', name: 'Lao', native: 'ລາວ' },
  { code: 'lt', name: 'Lithuanian', native: 'Lietuvių' },
  { code: 'lu', name: 'Luba-Katanga', native: 'Kiluba' },
  { code: 'lv', name: 'Latvian', native: 'Latviešu' },
  { code: 'mai', name: 'Maithili', native: 'मैथिली' },
  { code: 'mg', name: 'Malagasy', native: 'Malagasy' },
  { code: 'mi', name: 'Māori', native: 'te reo Māori' },
  { code: 'mk', name: 'Macedonian', native: 'Македонски' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'mn', name: 'Mongolian', native: 'Монгол' },
  { code: 'mr', name: 'Marathi', native: 'मराठी' },
  { code: 'ms', name: 'Malay', native: 'Bahasa Melayu' },
  { code: 'mt', name: 'Maltese', native: 'Malti' },
  { code: 'my', name: 'Burmese', native: 'မြန်မာဘာသာ' },
  { code: 'ne', name: 'Nepali', native: 'नेपाली' },
  { code: 'nl', name: 'Dutch', native: 'Nederlands' },
  { code: 'no', name: 'Norwegian', native: 'Norsk' },
  { code: 'nso', name: 'Northern Sotho', native: 'Sesotho sa Leboa' },
  { code: 'nv', name: 'Navajo', native: 'Diné bizaad' },
  { code: 'ny', name: 'Chichewa', native: 'Chichewa' },
  { code: 'oc', name: 'Occitan', native: 'Occitan' },
  { code: 'oj', name: 'Ojibwe', native: 'Anishinaabemowin' },
  { code: 'om', name: 'Oromo', native: 'Afaan Oromoo' },
  { code: 'or', name: 'Odia', native: 'ଓଡ଼ିଆ' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'pap', name: 'Papiamento', native: 'Papiamentu' },
  { code: 'pl', name: 'Polish', native: 'Polski' },
  { code: 'ps', name: 'Pashto', native: 'پښتو', rtl: true },
  {
    code: 'pt',
    name: 'Portuguese',
    native: 'Português',
    defaultDialect: 'br',
    dialects: [
      {
        id: 'br',
        tag: 'pt-br',
        name: 'Brazilian',
        native: 'Brasil',
        isDefault: true,
        promptStyle: 'natural, idiomatic Brazilian Portuguese matching everyday spoken phrasing',
      },
      {
        id: 'pt',
        tag: 'pt-pt',
        name: 'European',
        native: 'Portugal',
        promptStyle: 'natural, idiomatic European Portuguese phrasing',
      },
    ],
  },
  { code: 'qu', name: 'Quechua', native: 'Runasimi' },
  { code: 'rm', name: 'Romansh', native: 'Rumantsch' },
  { code: 'rn', name: 'Kirundi', native: 'Ikirundi' },
  { code: 'ro', name: 'Romanian', native: 'Română' },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'rw', name: 'Kinyarwanda', native: 'Ikinyarwanda' },
  { code: 'sa', name: 'Sanskrit', native: 'संस्कृतम्' },
  { code: 'sd', name: 'Sindhi', native: 'سنڌي', rtl: true },
  { code: 'se', name: 'Northern Sami', native: 'Davvisámegiella' },
  { code: 'si', name: 'Sinhala', native: 'සිංහල' },
  { code: 'sk', name: 'Slovak', native: 'Slovenčina' },
  { code: 'sl', name: 'Slovenian', native: 'Slovenščina' },
  { code: 'sm', name: 'Samoan', native: 'Gagana Sāmoa' },
  { code: 'sn', name: 'Shona', native: 'chiShona' },
  { code: 'so', name: 'Somali', native: 'Soomaali' },
  { code: 'sq', name: 'Albanian', native: 'Shqip' },
  { code: 'sr', name: 'Serbian', native: 'Српски' },
  { code: 'ss', name: 'Swati', native: 'SiSwati' },
  { code: 'st', name: 'Southern Sotho', native: 'Sesotho' },
  { code: 'su', name: 'Sundanese', native: 'Basa Sunda' },
  { code: 'sv', name: 'Swedish', native: 'Svenska' },
  { code: 'sw', name: 'Swahili', native: 'Kiswahili' },
  { code: 'syr', name: 'Syriac', native: 'ܣܘܪܝܝܐ', rtl: true },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు' },
  { code: 'tg', name: 'Tajik', native: 'Тоҷикӣ' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
  { code: 'ti', name: 'Tigrinya', native: 'ትግርኛ' },
  { code: 'tk', name: 'Turkmen', native: 'Türkmençe' },
  { code: 'tl', name: 'Tagalog', native: 'Tagalog' },
  { code: 'tn', name: 'Tswana', native: 'Setswana' },
  { code: 'to', name: 'Tongan', native: 'Lea faka-Tonga' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe' },
  { code: 'ts', name: 'Tsonga', native: 'Xitsonga' },
  { code: 'tt', name: 'Tatar', native: 'Татарча' },
  { code: 'ug', name: 'Uyghur', native: 'ئۇيغۇرچە', rtl: true },
  { code: 'uk', name: 'Ukrainian', native: 'Українська' },
  { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true },
  { code: 'uz', name: 'Uzbek', native: 'Oʻzbekcha' },
  { code: 've', name: 'Venda', native: 'Tshivenda' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'wo', name: 'Wolof', native: 'Wolof' },
  { code: 'xh', name: 'Xhosa', native: 'isiXhosa' },
  { code: 'yi', name: 'Yiddish', native: 'ייִדיש', rtl: true },
  { code: 'yo', name: 'Yoruba', native: 'Yorùbá' },
  { code: 'yue', name: 'Cantonese', native: '廣東話' },
  {
    code: 'zh',
    name: 'Chinese',
    native: '中文',
    defaultDialect: 'cn',
    dialects: [
      {
        id: 'cn',
        tag: 'zh-cn',
        name: 'Simplified Mandarin',
        native: '简体中文',
        isDefault: true,
        promptStyle: 'natural, modern conversational Mandarin Chinese in Simplified characters',
      },
      {
        id: 'tw',
        tag: 'zh-tw',
        name: 'Traditional',
        native: '繁體中文',
        promptStyle: 'natural, modern conversational Mandarin Chinese in Traditional characters',
      },
    ],
  },
  { code: 'zu', name: 'Zulu', native: 'isiZulu' },
  // Additional regional and community languages with active written use.
  { code: 'ace', name: 'Acehnese', native: 'Basa Acèh' },
  { code: 'ban', name: 'Balinese', native: 'Basa Bali' },
  { code: 'bcl', name: 'Bikol', native: 'Bikol' },
  { code: 'bug', name: 'Buginese', native: 'ᨅᨔ ᨕᨘᨁᨗ' },
  { code: 'ch', name: 'Chamorro', native: 'Chamoru' },
  { code: 'cr', name: 'Cree', native: 'ᓀᐦᐃᔭᐍᐏᐣ' },
  { code: 'csb', name: 'Kashubian', native: 'Kaszëbsczi' },
  { code: 'dyu', name: 'Dyula', native: 'Julakan' },
  { code: 'fur', name: 'Friulian', native: 'Furlan' },
  { code: 'gaa', name: 'Ga', native: 'Ga' },
  { code: 'gv', name: 'Manx', native: 'Gaelg' },
  { code: 'hif', name: 'Fiji Hindi', native: 'Fiji Hindi' },
  { code: 'ik', name: 'Iñupiaq', native: 'Iñupiaq' },
  { code: 'kea', name: 'Kabuverdianu', native: 'Kabuverdianu' },
  { code: 'kg', name: 'Kongo', native: 'Kikongo' },
  { code: 'kl', name: 'Greenlandic', native: 'Kalaallisut' },
  { code: 'kw', name: 'Cornish', native: 'Kernewek' },
  { code: 'lad', name: 'Ladino', native: 'Ladino' },
  { code: 'li', name: 'Limburgish', native: 'Limburgs' },
  { code: 'lkt', name: 'Lakota', native: 'Lakȟótiyapi' },
  { code: 'mad', name: 'Madurese', native: 'Madhurâ' },
  { code: 'mh', name: 'Marshallese', native: 'Kajin M̧ajeļ' },
  { code: 'min', name: 'Minangkabau', native: 'Minangkabau' },
  { code: 'mus', name: 'Muscogee', native: 'Mvskoke' },
  { code: 'na', name: 'Nauruan', native: 'Dorerin Naoero' },
  { code: 'nah', name: 'Nahuatl', native: 'Nāhuatl' },
  { code: 'nds', name: 'Low German', native: 'Plattdüütsch' },
  { code: 'nqo', name: "N'Ko", native: 'ߒߞߏ', rtl: true },
  { code: 'pam', name: 'Kapampangan', native: 'Kapampangan' },
  { code: 'pau', name: 'Palauan', native: 'Tekoi er a Belau' },
  { code: 'rue', name: 'Rusyn', native: 'Русинськый' },
  { code: 'sc', name: 'Sardinian', native: 'Sardu' },
  { code: 'sco', name: 'Scots', native: 'Scots' },
  { code: 'sg', name: 'Sango', native: 'Sängö' },
  { code: 'shi', name: 'Tachelhit', native: 'Taclḥit' },
  { code: 'srn', name: 'Sranan Tongo', native: 'Sranantongo' },
  { code: 'szl', name: 'Silesian', native: 'Ślōnskŏ' },
  { code: 'tpi', name: 'Tok Pisin', native: 'Tok Pisin' },
  { code: 'tw', name: 'Twi', native: 'Twi' },
  { code: 'tzm', name: 'Central Atlas Tamazight', native: 'Tamaziɣt' },
  { code: 'war', name: 'Waray', native: 'Winaray' },
  { code: 'yua', name: 'Yucatec Maya', native: 'Màaya t\'àan' },
  { code: 'zgh', name: 'Standard Moroccan Tamazight', native: 'ⵜⴰⵎⴰⵣⵉⵖⵜ' },
];

const byCode = new Map<string, LanguageOption>();
for (const language of RAW_LANGUAGES) {
  if (!byCode.has(language.code)) {
    byCode.set(language.code, language);
  }
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = Array.from(byCode.values());
export const DEFAULT_LANGUAGE = 'ar';
export const DEFAULT_LANGUAGE_TAG = 'ar-eg';

const DIALECT_ALIASES: Record<string, Record<string, string>> = {
  ar: {
    eg: 'eg',
    egypt: 'eg',
    egyptian: 'eg',
    masri: 'eg',
    msa: 'msa',
    standard: 'msa',
    fusha: 'msa',
    gulf: 'gulf',
    khaleeji: 'gulf',
    sa: 'gulf',
    ae: 'gulf',
    lev: 'lev',
    levantine: 'lev',
    shami: 'lev',
    sy: 'lev',
    lb: 'lev',
    jo: 'lev',
    maghreb: 'maghreb',
    maghrebi: 'maghreb',
    ma: 'maghreb',
    dz: 'maghreb',
    tn: 'maghreb',
  },
  en: {
    us: 'us',
    american: 'us',
    uk: 'uk',
    gb: 'uk',
    british: 'uk',
    au: 'au',
    australian: 'au',
    ca: 'ca',
    canadian: 'ca',
  },
  es: {
    latam: 'latam',
    '419': 'latam',
    es: 'es',
    spain: 'es',
    mx: 'mx',
    mexico: 'mx',
    ar: 'ar',
    argentina: 'ar',
  },
  fr: {
    fr: 'fr',
    france: 'fr',
    ca: 'ca',
    quebec: 'ca',
    canadian: 'ca',
  },
  pt: {
    br: 'br',
    brazil: 'br',
    pt: 'pt',
    portugal: 'pt',
  },
  de: {
    de: 'de',
    at: 'at',
    ch: 'ch',
  },
  zh: {
    cn: 'cn',
    hans: 'cn',
    sg: 'cn',
    tw: 'tw',
    hant: 'tw',
    hk: 'tw',
  },
};

export function getLanguage(code?: string, explicitDialect?: string): ResolvedLanguage {
  const raw = String(code || '').trim().toLowerCase();
  const parts = raw ? raw.split(/[-_:]/) : [];
  const baseCandidate = parts[0] || DEFAULT_LANGUAGE;
  const lang = byCode.get(baseCandidate) || byCode.get(DEFAULT_LANGUAGE)!;

  const dialectInput = String(explicitDialect || parts[1] || '').trim().toLowerCase();
  const dialects = Array.isArray(lang.dialects) ? lang.dialects : [];

  if (dialects.length > 0) {
    const aliasMap = DIALECT_ALIASES[lang.code] || {};
    const mappedDialectId = aliasMap[dialectInput] || dialectInput;
    const chosen =
      dialects.find((d) => d.id === mappedDialectId) ||
      dialects.find((d) => d.id === lang.defaultDialect) ||
      dialects[0];
    return {
      ...lang,
      dialect: chosen.id,
      dialectName: chosen.name,
      dialectNative: chosen.native,
      tag: chosen.tag,
      displayLabel: `${lang.name} — ${chosen.name} (${chosen.native})`,
      promptStyle: chosen.promptStyle,
    };
  }

  return {
    ...lang,
    dialect: 'standard',
    dialectName: 'Everyday Spoken',
    dialectNative: lang.native,
    tag: lang.code,
    displayLabel: `${lang.name} (${lang.native})`,
    promptStyle: `natural, living everyday ${lang.name} (${lang.native}) matching the speaker’s real tone and conversational intent`,
  };
}

export const resolveLanguage = getLanguage;

export function isRtlLanguage(code: string | undefined): boolean {
  return Boolean(getLanguage(code).rtl);
}
