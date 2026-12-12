import { type BundledLocale, isBundledLocale } from '@/i18n'

/**
 * Appearance › Loading screen: the section title and the four screens' names.
 *
 * Its own module rather than a field on `appearance-advanced-copy.ts` because this
 * section carries four options of its own; keeping them together means one place to
 * edit when a screen is added or retired. Both modules are typed against every
 * bundled locale, so a new one has to be filled in here to compile.
 */
export interface LoadingScreenCopy {
  title: string
  description: string
  options: Record<'berserk' | 'hexdump' | 'terminal' | 'rain', string>
}

const COPY: Record<BundledLocale, LoadingScreenCopy> = {
  en: {
    title: 'Loading screen',
    description: 'What the app shows while it connects to your gateway.',
    options: {
      berserk: 'Berserk mark',
      hexdump: 'Hex dump',
      terminal: 'Framed terminal',
      rain: 'Glyph rain'
    }
  },
  fr: {
    title: 'Écran de chargement',
    description: 'Ce que l’app affiche pendant la connexion à votre passerelle.',
    options: {
      berserk: 'Marque Berserk',
      hexdump: 'Vidage hexadécimal',
      terminal: 'Terminal encadré',
      rain: 'Pluie de glyphes'
    }
  },
  de: {
    title: 'Ladebildschirm',
    description: 'Was die App während der Verbindung mit deinem Gateway zeigt.',
    options: {
      berserk: 'Berserk-Zeichen',
      hexdump: 'Hex-Dump',
      terminal: 'Gerahmtes Terminal',
      rain: 'Glyphenregen'
    }
  },
  es: {
    title: 'Pantalla de carga',
    description: 'Lo que muestra la app mientras se conecta a tu pasarela.',
    options: {
      berserk: 'Marca Berserk',
      hexdump: 'Volcado hexadecimal',
      terminal: 'Terminal enmarcada',
      rain: 'Lluvia de glifos'
    }
  },
  ja: {
    title: '読み込み画面',
    description: 'ゲートウェイに接続している間に表示されるものです。',
    options: {
      berserk: 'ベルセルクのマーク',
      hexdump: 'ヘックスダンプ',
      terminal: '枠付きターミナル',
      rain: 'グリフの雨'
    }
  },
  ru: {
    title: 'Экран загрузки',
    description: 'Что показывает приложение, пока подключается к вашему шлюзу.',
    options: {
      berserk: 'Знак Berserk',
      hexdump: 'Hex-дамп',
      terminal: 'Терминал в рамке',
      rain: 'Дождь глифов'
    }
  },
  zh: {
    title: '加载界面',
    description: '应用连接网关期间显示的内容。',
    options: {
      berserk: '剑风传奇标志',
      hexdump: '十六进制转储',
      terminal: '带框终端',
      rain: '字符雨'
    }
  },
  'zh-hant': {
    title: '載入畫面',
    description: '應用程式連線閘道期間顯示的內容。',
    options: {
      berserk: '劍風傳奇標誌',
      hexdump: '十六進位傾印',
      terminal: '帶框終端機',
      rain: '字符雨'
    }
  },
  ar: {
    title: 'شاشة التحميل',
    description: 'ما يعرضه التطبيق أثناء اتصاله بالبوابة.',
    options: {
      berserk: 'شعار Berserk',
      hexdump: 'تفريغ سداسي عشري',
      terminal: 'طرفية مؤطرة',
      rain: 'مطر الرموز'
    }
  }
}

export function loadingScreenCopy(locale: string): LoadingScreenCopy {
  return COPY[isBundledLocale(locale) ? locale : 'en']
}