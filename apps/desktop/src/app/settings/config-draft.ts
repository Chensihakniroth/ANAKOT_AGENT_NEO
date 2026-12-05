import { createContext, type RefObject } from 'react'

import type { ProfileScope } from '@/anakot'
import type { AnakotConfigRecord } from '@/types/anakot'

export interface ConfigSettingsDraft {
  config: AnakotConfigRecord
  baseline: AnakotConfigRecord
  writeScope: ProfileScope | undefined
  version: number
  savedVersion: number
  queue: Promise<void>
}

/** The owner route retains one editor draft when its presentation changes. */
export const ConfigSettingsDraftContext = createContext<RefObject<ConfigSettingsDraft | null> | null>(null)
