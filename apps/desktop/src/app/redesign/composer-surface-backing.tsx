import './portal-composer.css'

import { composerInputBacking } from '@/components/chat/composer-dock'

/** Decorative only: no editor remount, timers, or session state. */
export function ComposerSurfaceBacking() {
  return <div aria-hidden className={composerInputBacking} />
}
