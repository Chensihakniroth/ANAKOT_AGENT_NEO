import { useStore } from '@nanostores/react'
import type { CSSProperties } from 'react'

import { captionWindow, captionWordAt, captionWords } from '@/lib/voice-captions'
import { $voiceCaption } from '@/store/voice-captions'

import { useOverviewLiveCopy } from './overview-live-copy'

/** Ticks in the ring around the orb (the mock's 44-spoke halo). */
export const OVERVIEW_HALO_TICKS = 44

/** The ring of ticks around the Overview orb while the Live tab is showing: still at rest,
 *  pumping while the agent's voice is coming out of the speakers. */
export function OverviewHaloTicks() {
  const ticks = Array.from({ length: OVERVIEW_HALO_TICKS }, (_, index) => {
    const angle = (360 / OVERVIEW_HALO_TICKS) * index
    const style = {
      animationDelay: `${-(((index * 7) % 13) / 10).toFixed(2)}s`,
      transform: `rotate(${angle}deg) translateY(-3.125rem)`
    } as CSSProperties

    return <i key={index} style={style} />
  })

  return (
    <span aria-hidden className="portal-overview-halo">
      {ticks}
    </span>
  )
}

/** The Live tab's body: the sentence sounding now, with the one before and the one after. */
export function OverviewLiveBody() {
  const copy = useOverviewLiveCopy()
  const caption = useStore($voiceCaption)

  if (!caption.speaking || caption.active < 0) {
    return (
      <div className="portal-overview-live-idle" data-section="live">
        <span aria-hidden className="portal-overview-live-idle-ring" />
        <p className="portal-overview-live-idle-text">
          <strong>{copy.quietTitle}</strong>
          <span>{copy.quietBody}</span>
        </p>
      </div>
    )
  }

  const lines = captionWindow(caption.lines, caption.active)
  const words = captionWords(lines.active)
  const wordIndex = captionWordAt(words, caption.progress)

  return (
    <section aria-live="polite" className="portal-overview-live" data-section="live">
      <div className="portal-overview-live-kicker">
        <span className="portal-overview-live-tag">
          <i aria-hidden />
          {copy.speakingNow}
        </span>
      </div>
      <div className="portal-overview-captions">
        {lines.previous && (
          <p className="portal-overview-caption is-prev" key="prev">
            {lines.previous}
          </p>
        )}
        <p className="portal-overview-caption is-now" key="now">
          {words.map((word, index) => (
            <span
              className={
                'portal-overview-caption-word' +
                (index < wordIndex ? ' is-spoken' : index === wordIndex ? ' is-spoken is-current' : '')
              }
              key={`${index}-${word}`}
            >
              {word}{' '}
            </span>
          ))}
        </p>
        {lines.next && (
          <p className="portal-overview-caption is-next" key="next">
            {lines.next}
          </p>
        )}
      </div>
    </section>
  )
}
