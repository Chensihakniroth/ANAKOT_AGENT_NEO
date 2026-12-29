/**
 * A contributed page that asks for the page window (`frame: 'page'`) renders in the same floating
 * card the built-in overlay pages use — portalled to the body, so the workspace pane's
 * `contain: layout` cannot size the fixed card to the pane. A contribution that does not ask stays
 * bare over the chat, as every plugin page did before.
 */
import { act, cleanup, render, screen } from '@testing-library/react'
import { atom } from 'nanostores'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { registry } from '@/contrib/registry'
import { $shellChoice } from '@/store/shell-variant'

import { ChatRoutesSurface } from './surfaces'
import type { WiringActions } from './types'

vi.mock('@/store/connections', () => ({ $activeConnectionId: atom('local') }))
vi.mock('@/store/gateway', () => ({ $gateway: atom<unknown>(null) }))
vi.mock('@/store/profile', () => ({ $activeGatewayProfile: atom('default') }))
vi.mock('@/store/session-focus', () => ({
  $focusedSessionIsTile: atom(false),
  $focusedStoredSessionId: atom(null)
}))
vi.mock('@/store/session', () => ({
  $connection: atom(null),
  $freshDraftReady: atom(false),
  $gatewayState: atom('open')
}))
vi.mock('../chat', () => ({ ChatView: () => <div data-testid="chat-view" /> }))
vi.mock('../chat/sidebar', () => ({ ChatSidebar: () => null }))
vi.mock('../discovery/splash-layer', async () => ({
  SplashCoveredRoutes: (await import('./route-cover')).KeptChatRoutes
}))
vi.mock('../chat/sidebar/portal/portal-sidebar', () => ({ PortalSidebar: () => null }))
vi.mock('../right-sidebar/terminal/chrome', () => ({ TerminalPaneChrome: () => null }))
vi.mock('../shell/hooks/use-status-snapshot', () => ({ useStatusSnapshot: () => ({}) }))
vi.mock('../shell/hooks/use-statusbar-items', () => ({
  useStatusbarItems: () => ({ leftStatusbarItems: [], statusbarItems: [] })
}))
vi.mock('../shell/statusbar-controls', () => ({ StatusbarControls: () => null }))
vi.mock('../shell/approval-owner', () => ({
  useApprovalOwnerSync: () => {},
  useFocusedApprovalOwner: () => ({ connectionId: 'local', profile: 'default' })
}))
vi.mock('./latest-actions', () => ({ latestChatActions: () => ({}), latestSidebarActions: () => ({}) }))
vi.mock('./panes', () => ({ setStatusbarItemGroup: vi.fn(), useStatusbarContributions: () => [] }))
vi.mock('../shell/model-menu-panel', () => ({ ModelMenuPanel: () => null }))
vi.mock('../shell/reasoning-menu-panel', () => ({ ReasoningMenuPanel: () => null }))

const actions = {} as unknown as WiringActions

function mountAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ChatRoutesSurface actions={actions} />
    </MemoryRouter>
  )
}

afterEach(() => {
  cleanup()
  $shellChoice.set(null)
})

describe('a contributed page in the page window', () => {
  beforeEach(() => $shellChoice.set(true))

  it('renders a framed contribution inside the overlay page card, not in the workspace pane', () => {
    let dispose = () => {}
    act(() => {
      dispose = registry.register({
        area: 'routes',
        data: { frame: 'page', path: '/framed-plugin' },
        id: 'framed-plugin:page',
        render: () => <div data-testid="framed-page" />
      })
    })

    mountAt('/framed-plugin')

    const page = screen.getByTestId('framed-page')
    const card = page.closest('[data-overlay-surface][data-page-surface]')
    expect(card).toBeTruthy()
    // The card is a body child: the workspace pane (contain: layout) never hosts it.
    expect(card?.closest('[data-slot="workspace-page-layer"]')).toBeNull()
    expect(card?.parentElement).toBe(document.body)
    // The page keeps its [data-plugin-page] frame inside the card.
    expect(page.closest('[data-plugin-page]')).toBeTruthy()

    act(() => dispose())
  })

  it('leaves an unframed contribution bare over the chat', () => {
    let dispose = () => {}
    act(() => {
      dispose = registry.register({
        area: 'routes',
        data: { path: '/bare-plugin' },
        id: 'bare-plugin:page',
        render: () => <div data-testid="bare-page" />
      })
    })

    mountAt('/bare-plugin')

    const page = screen.getByTestId('bare-page')
    expect(page.closest('[data-overlay-surface]')).toBeNull()
    expect(page.closest('[data-plugin-page]')?.closest('[data-slot="workspace-page-layer"]')).toBeTruthy()

    act(() => dispose())
  })
})

describe('a framed contributed page in classic', () => {
  beforeEach(() => $shellChoice.set(false))

  it('keeps the bare page — the card is the portal shell’s', () => {
    let dispose = () => {}
    act(() => {
      dispose = registry.register({
        area: 'routes',
        data: { frame: 'page', path: '/framed-plugin-classic' },
        id: 'framed-plugin-classic:page',
        render: () => <div data-testid="framed-page-classic" />
      })
    })

    mountAt('/framed-plugin-classic')

    const page = screen.getByTestId('framed-page-classic')
    expect(page.closest('[data-overlay-surface]')).toBeNull()
    expect(page.closest('[data-plugin-page]')).toBeTruthy()

    act(() => dispose())
  })
})
