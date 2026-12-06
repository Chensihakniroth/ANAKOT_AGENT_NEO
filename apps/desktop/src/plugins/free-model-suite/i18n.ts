import { type PluginLocaleBundles, type PluginTranslate, usePluginI18n } from '@anakot/plugin-sdk'
import { useMemo } from 'react'

const en = {
  apply: 'Apply',
  broken: 'Does not work',
  checkedAt: (time: string) => `Checked ${time}`,
  close: 'Close probe',
  copied: 'Copied',
  copyModel: 'Copy model id',
  current: 'Current',
  degraded: 'Degraded',
  description: (count: number) => `Browse ${count} free models from providers already connected to this profile.`,
  empty: 'No free models found',
  emptyHelp: 'Connect a provider in Settings, then refresh this page.',
  failed: 'Free model probe failed',
  filterAll: 'All free',
  filterStealth: 'Stealth',
  filterVerified: 'Verified $0',
  filterWorking: 'Working',
  footer:
    'Only $0-priced, free-tier, or free-named models are listed — any positive price excludes a model. Tests are stateless probes: no session, no tools, and they never change your default model.',
  freeByName: 'Free by name',
  freeTier: 'Free tier',
  freeTierProof: 'Free tier',
  loading: 'Loading free models…',
  noResults: 'No free models match your search',
  noWorking: 'No models that passed a test match. Run “Test visible” or switch the filter back to All free.',
  open: 'Free Models: Open',
  priceUnknown: 'Provider price unconfirmed',
  priceZero: '$0 input · $0 output',
  probe: 'Test model',
  proofStealth: 'Stealth · price unconfirmed',
  prompt: 'In one sentence, what is 2+2?',
  reasoning: 'Reasoning',
  refresh: 'Refresh catalog',
  run: 'Run test',
  running: 'Testing…',
  search: 'Search models or providers…',
  stats: (total: number, working: number, providers: number) =>
    `${total} free models · ${working} verified working · ${providers} providers`,
  stealth: 'Stealth',
  stealthNote:
    'Unnamed preview SKUs. Free by convention only — the provider price is unconfirmed and the SKU can rotate without notice. Test it before switching.',
  switchFailed: 'Could not apply the model',
  switched: 'Default model updated',
  testProgress: (done: number, total: number) => `Testing ${done}/${total}…`,
  testVisible: 'Test visible',
  testingBadge: 'Testing…',
  title: 'Free Model Suite',
  toolCalls: (count: number) => `${count} unrequested tool call${count === 1 ? '' : 's'}`,
  truncated: 'The reply reached the token limit and may be incomplete.',
  filtered: 'The provider filtered the reply.',
  emptyReply: 'The model returned no visible answer.',
  reasoningOnly: 'The model used the whole budget for reasoning and returned no visible answer.',
  untested: 'Untested',
  verifiedFree: 'Verified $0',
  working: 'Works'
}

type Messages = typeof en

/**
 * Every leaf is resolved through `t()`, so a locale bundle actually localizes it. Spreading `...en`
 * instead — as this file used to — re-wraps only the keys it names and serves English for the rest,
 * which left every translation below dead.
 */
type Bound<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => string ? (...args: A) => string : string
}

function bind(t: PluginTranslate, template: Messages): Bound<Messages> {
  const out = {} as Record<string, unknown>

  for (const [key, value] of Object.entries(template)) {
    if (typeof value === 'function') {
      out[key] = (...args: unknown[]) => t(key, ...args)

      continue
    }

    // `translateFrom` answers with the key itself when no bundle is registered yet — an isolated
    // component test, or a render before the plugin's `register` runs. The English template is the
    // better fallback there, so `Current` never degrades into `current`.
    const resolved = t(key)

    out[key] = resolved === key ? value : resolved
  }

  return out as Bound<Messages>
}

export function useFreeModels(): Bound<Messages> {
  const t = usePluginI18n('free-model-suite')

  return useMemo(() => bind(t, en), [t])
}

const ja = {
  ...en,
  apply: '適用',
  applying: '適用中…',
  close: '閉じる',
  current: '現在',
  description: (count: number) => `このプロファイルに接続済みのプロバイダーから無料モデル ${count} 件を表示します。`,
  empty: '無料モデルが見つかりません',
  emptyHelp: '設定でプロバイダーを接続してから、このページを更新してください。',
  failed: '無料モデルのテストに失敗しました',
  freeTier: '無料枠',
  noResults: '検索条件に一致する無料モデルはありません',
  open: '無料モデル: 開く',
  probe: 'モデルをテスト',
  probeApply: 'テスト後に適用',
  reply: '返信',
  run: 'テスト',
  running: 'テスト中…',
  search: 'モデルまたはプロバイダーを検索…',
  stealth: 'ステルス',
  stealthNote:
    '名称未公開のプレビュー SKU。慣例的に無料ですが、プロバイダーが予告なく入れ替えます — 切り替える前にテストしてください。',
  switchFailed: 'モデルを適用できませんでした',
  switched: '既定モデルを更新しました',
  test: 'テスト',
  broken: '動作しません',
  checkedAt: (time: string) => `確認日時 ${time}`,
  copied: 'コピーしました',
  copyModel: 'モデルIDをコピー',
  degraded: '低下',
  filterAll: 'すべて無料',
  filterStealth: 'ステルス',
  filterVerified: '確認済み $0',
  filterWorking: '動作中',
  freeByName: '名称で無料',
  freeTierProof: '無料枠',
  noWorking:
    'テスト合格モデルが一致しません。「表示中をテスト」を実行するか、フィルターを「すべて無料」に戻してください。',
  priceUnknown: 'プロバイダー価格は未確認',
  priceZero: '入力 $0 · 出力 $0',
  proofStealth: 'ステルス · 価格未確認',
  stats: (total: number, working: number, providers: number) =>
    `無料モデル ${total}件 · 動作確認済み ${working}件 · プロバイダー ${providers}件`,
  testProgress: (done: number, total: number) => `テスト中 ${done}/${total}…`,
  testVisible: '表示中をテスト',
  testingBadge: 'テスト中…',
  untested: '未テスト',
  verifiedFree: '確認済み $0',
  working: '動作します',
  title: '無料モデルスイート',
  truncated: 'トークン上限に達したため、返信が不完全な可能性があります。'
}

const zh = {
  ...en,
  apply: '应用',
  applying: '应用中…',
  close: '关闭',
  current: '当前',
  description: (count: number) => `浏览此配置文件中已连接提供商提供的 ${count} 个免费模型。`,
  empty: '未找到免费模型',
  emptyHelp: '请先在设置中连接提供商，然后刷新此页面。',
  failed: '免费模型测试失败',
  freeTier: '免费额度',
  noResults: '没有免费模型符合搜索条件',
  open: '免费模型：打开',
  probe: '测试模型',
  probeApply: '测试后应用',
  reply: '回复',
  run: '测试',
  running: '测试中…',
  search: '搜索模型或提供商…',
  stealth: '隐身',
  stealthNote: '未公开名称的预览 SKU。按惯例免费,但提供商会随时替换 — 切换前请先测试。',
  switchFailed: '无法应用模型',
  switched: '默认模型已更新',
  test: '测试',
  broken: '不可用',
  checkedAt: (time: string) => `检查于 ${time}`,
  copied: '已复制',
  copyModel: '复制模型 ID',
  degraded: '降级',
  filterAll: '全部免费',
  filterStealth: '隐身',
  filterVerified: '已验证 $0',
  filterWorking: '可用',
  freeByName: '按名称免费',
  freeTierProof: '免费额度',
  noWorking: '没有通过测试的模型匹配。请运行“测试可见模型”，或将筛选切回“全部免费”。',
  priceUnknown: '供应商价格未确认',
  priceZero: '输入 $0 · 输出 $0',
  proofStealth: '隐身 · 价格未确认',
  stats: (total: number, working: number, providers: number) =>
    `${total} 个免费模型 · ${working} 个已验证可用 · ${providers} 个供应商`,
  testProgress: (done: number, total: number) => `测试中 ${done}/${total}…`,
  testVisible: '测试可见模型',
  testingBadge: '测试中…',
  untested: '未测试',
  verifiedFree: '已验证 $0',
  working: '可用',
  title: '免费模型套件',
  truncated: '回复达到令牌上限，可能不完整。'
}

const zhHant = {
  ...zh,
  apply: '套用',
  applying: '套用中…',
  close: '關閉',
  current: '目前',
  description: (count: number) => `瀏覽此設定檔中已連線供應商提供的 ${count} 個免費模型。`,
  empty: '找不到免費模型',
  emptyHelp: '請先在設定中連線供應商，再重新整理此頁面。',
  failed: '免費模型測試失敗',
  freeTier: '免費額度',
  noResults: '沒有免費模型符合搜尋條件',
  open: '免費模型：開啟',
  search: '搜尋模型或供應商…',
  stealth: '隱身',
  stealthNote: '未公開名稱的預覽 SKU。依慣例免費,但供應商會隨時替換 — 切換前請先測試。',
  switchFailed: '無法套用模型',
  switched: '預設模型已更新',
  test: '測試',
  broken: '無法使用',
  checkedAt: (time: string) => `檢查於 ${time}`,
  copied: '已複製',
  copyModel: '複製模型 ID',
  degraded: '降級',
  filterAll: '全部免費',
  filterStealth: '隱身',
  filterVerified: '已驗證 $0',
  filterWorking: '可用',
  freeByName: '依名稱免費',
  freeTierProof: '免費額度',
  noWorking: '沒有通過測試的模型匹配。請執行「測試可見模型」，或將篩選切回「全部免費」。',
  priceUnknown: '供應商價格未確認',
  priceZero: '輸入 $0 · 輸出 $0',
  proofStealth: '隱身 · 價格未確認',
  stats: (total: number, working: number, providers: number) =>
    `${total} 個免費模型 · ${working} 個已驗證可用 · ${providers} 個供應商`,
  testProgress: (done: number, total: number) => `測試中 ${done}/${total}…`,
  testVisible: '測試可見模型',
  testingBadge: '測試中…',
  untested: '未測試',
  verifiedFree: '已驗證 $0',
  working: '可用',
  title: '免費模型套件',
  truncated: '回覆已達權杖上限，可能不完整。'
}

export const FREE_MODEL_SUITE_LOCALES: PluginLocaleBundles = {
  en,
  ja,
  zh,
  'zh-hant': zhHant
}
