import { atom } from 'nanostores'

/** Live caption of the reply being spoken right now (the Overview's Live tab reads it). */
export interface VoiceCaptionState {
  /** Index into `lines` that is sounding, or -1 while nothing is. */
  active: number
  /** Every sentence of this speech session, in speaking order. */
  lines: string[]
  /** 0..1 through the active line. */
  progress: number
  speaking: boolean
}

export const $voiceCaption = atom<VoiceCaptionState>({ active: -1, lines: [], progress: 0, speaking: false })

/** Publish a caption frame; a repeat of what the store already holds is a no-op. */
export function publishVoiceCaption(next: VoiceCaptionState) {
  const prev = $voiceCaption.get()

  if (
    prev.active === next.active &&
    prev.progress === next.progress &&
    prev.speaking === next.speaking &&
    prev.lines.length === next.lines.length &&
    prev.lines.every((line, index) => line === next.lines[index])
  ) {
    return
  }

  $voiceCaption.set(next)
}

/** Playback ended, was stopped, or never spoke: back to the quiet card. */
export function clearVoiceCaption() {
  publishVoiceCaption({ active: -1, lines: [], progress: 0, speaking: false })
}
