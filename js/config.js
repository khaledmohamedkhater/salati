/* ==========================================================================
   config.js — every fixed value in one place.
   If you ever want to change a default, change it here and nowhere else.
   ========================================================================== */

window.App = window.App || {};

App.config = {

  /* The only web service this stage uses. No key, no account, free. */
  API: 'https://api.aladhan.com/v1',

  /* 5 = Egyptian General Authority of Survey (the default in Egypt). */
  DEFAULT_METHOD: 5,

  /* The Kaaba in Makkah. Used to work out the qibla direction. */
  KAABA: { lat: 21.4224779, lng: 39.8251832 },

  /* Cities Khaled can choose when the phone location is not available. */
  CITIES: [
    { id: 'cairo',      ar: 'القاهرة',    lat: 30.0444, lng: 31.2357 },
    { id: 'alexandria', ar: 'الإسكندرية', lat: 31.2001, lng: 29.9187 },
    { id: 'giza',       ar: 'الجيزة',     lat: 30.0131, lng: 31.2089 },
    { id: 'mansoura',   ar: 'المنصورة',   lat: 31.0409, lng: 31.3785 },
    { id: 'assiut',     ar: 'أسيوط',      lat: 27.1809, lng: 31.1837 },
    { id: 'aswan',      ar: 'أسوان',      lat: 24.0889, lng: 32.8998 }
  ],

  /* The six times shown on the home screen, in the order they appear. */
  PRAYERS: [
    { key: 'Fajr',    ar: 'الفجر'  },
    { key: 'Sunrise', ar: 'الشروق' },
    { key: 'Dhuhr',   ar: 'الظهر'  },
    { key: 'Asr',     ar: 'العصر'  },
    { key: 'Maghrib', ar: 'المغرب' },
    { key: 'Isha',    ar: 'العشاء' }
  ],

  /* Arabic names of the Hijri months, in order (1 = Muharram). */
  HIJRI_MONTHS: [
    'محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة',
    'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'
  ],

  /* Arabic names for the calculation methods.
     If an id is missing here we show the English name that the API sends. */
  METHOD_AR: {
    0:  'الجعفري (الشيعة الإمامية)',
    1:  'جامعة العلوم الإسلامية — كراتشي',
    2:  'الجمعية الإسلامية لأمريكا الشمالية',
    3:  'رابطة العالم الإسلامي',
    4:  'أم القرى — مكة المكرمة',
    5:  'الهيئة المصرية العامة للمساحة',
    7:  'معهد الجيوفيزياء — جامعة طهران',
    8:  'منطقة الخليج',
    9:  'الكويت',
    10: 'قطر',
    11: 'سنغافورة',
    12: 'فرنسا',
    13: 'تركيا (ديانت)',
    14: 'روسيا',
    15: 'لجنة رؤية الهلال العالمية',
    16: 'دبي',
    17: 'ماليزيا (JAKIM)',
    18: 'تونس',
    19: 'الجزائر',
    20: 'إندونيسيا',
    21: 'المغرب',
    22: 'البرتغال',
    23: 'الأردن'
  },

  /* Used only if https://api.aladhan.com/v1/methods cannot be reached. */
  FALLBACK_METHODS: [5, 4, 3, 2, 1, 8, 9, 10, 13, 18, 21, 23],

  /* localStorage key names. The "salati." prefix keeps our data separate
     from anything else saved by the same browser. */
  KEYS: {
    settings: 'salati.settings',
    tasbih:   'salati.tasbih',
    cal:      'salati.cal.',     // + coordinates + method + month
    methods:  'salati.methods'
  },

  /* A saved month of prayer times is re-downloaded once a day,
     so the numbers stay fresh without calling the API on every visit. */
  CAL_TTL_MS: 24 * 60 * 60 * 1000,
  METHODS_TTL_MS: 7 * 24 * 60 * 60 * 1000
};
