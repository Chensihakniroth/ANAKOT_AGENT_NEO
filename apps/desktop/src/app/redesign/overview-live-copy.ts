import { useI18n } from '@/i18n'
import { redesignCopy } from '@/i18n/redesign-copy'
import type { BundledLocale } from '@/i18n/types'

/** The Overview's Live tab: the switch, the speaking status and the quiet card. */
export interface OverviewLiveCopy {
  /** The sentence is being spoken right now (kicker above the captions). */
  speakingNow: string
  /** The agent's status line while its voice is coming out of the speakers. */
  statusSpeaking: string
  /** The Live tab when nothing is being said yet. */
  quietBody: string
  quietTitle: string
  /** The two segments of the Overview / Live switch. */
  tabLive: string
  tabOverview: string
  tabsLabel: string
}

const en: OverviewLiveCopy = {
  speakingNow: 'Speaking now',
  statusSpeaking: 'Speaking',
  quietBody: 'When I start speaking, the words appear here.',
  quietTitle: 'Quiet right now.',
  tabLive: 'Live',
  tabOverview: 'Overview',
  tabsLabel: 'Overview tabs'
}

const fr: OverviewLiveCopy = {
  speakingNow: 'Dit en ce moment',
  statusSpeaking: 'Parle',
  quietBody: 'Quand je commence à parler, les mots s’affichent ici.',
  quietTitle: 'Au calme pour l’instant.',
  tabLive: 'En direct',
  tabOverview: 'Aperçu',
  tabsLabel: 'Onglets de l’aperçu'
}

const de: OverviewLiveCopy = {
  speakingNow: 'Spricht gerade',
  statusSpeaking: 'Spricht',
  quietBody: 'Sobald ich spreche, erscheinen die Wörter hier.',
  quietTitle: 'Gerade ruhig.',
  tabLive: 'Live',
  tabOverview: 'Übersicht',
  tabsLabel: 'Übersichts-Tabs'
}

const es: OverviewLiveCopy = {
  speakingNow: 'Hablando ahora',
  statusSpeaking: 'Hablando',
  quietBody: 'Cuando empiece a hablar, las palabras aparecerán aquí.',
  quietTitle: 'Todo tranquilo ahora mismo.',
  tabLive: 'En vivo',
  tabOverview: 'Resumen',
  tabsLabel: 'Pestañas del resumen'
}

const ja: OverviewLiveCopy = {
  speakingNow: '発話中',
  statusSpeaking: '話しています',
  quietBody: '話し始めると、ここに言葉が表示されます。',
  quietTitle: '今は静かです。',
  tabLive: 'ライブ',
  tabOverview: '概要',
  tabsLabel: '概要のタブ'
}

const zh: OverviewLiveCopy = {
  speakingNow: '正在朗读',
  statusSpeaking: '正在说话',
  quietBody: '开始说话后，文字会显示在这里。',
  quietTitle: '现在很安静。',
  tabLive: '实时',
  tabOverview: '概览',
  tabsLabel: '概览标签'
}

const zhHant: OverviewLiveCopy = {
  speakingNow: '正在朗讀',
  statusSpeaking: '正在說話',
  quietBody: '開始說話後，文字會顯示在這裡。',
  quietTitle: '現在很安靜。',
  tabLive: '即時',
  tabOverview: '概覽',
  tabsLabel: '概覽分頁'
}

const ru: OverviewLiveCopy = {
  speakingNow: 'Сейчас говорит',
  statusSpeaking: 'Говорит',
  quietBody: 'Когда я начну говорить, здесь появятся слова.',
  quietTitle: 'Сейчас тихо.',
  tabLive: 'Эфир',
  tabOverview: 'Обзор',
  tabsLabel: 'Вкладки обзора'
}

const ar: OverviewLiveCopy = {
  speakingNow: 'يتحدث الآن',
  statusSpeaking: 'يتحدث',
  quietBody: 'عندما أبدأ الحديث تظهر الكلمات هنا.',
  quietTitle: 'هادئ الآن.',
  tabLive: 'مباشر',
  tabOverview: 'نظرة عامة',
  tabsLabel: 'تبويبات النظرة العامة'
}

const COPY: Record<BundledLocale, OverviewLiveCopy> = { en, fr, de, es, ja, zh, 'zh-hant': zhHant, ru, ar }

export const overviewLiveCopy = redesignCopy('overviewLive', COPY)

export function useOverviewLiveCopy(): OverviewLiveCopy {
  return overviewLiveCopy(useI18n().locale)
}
