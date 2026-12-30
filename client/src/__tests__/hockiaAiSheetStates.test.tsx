/**
 * Hockia AI answer states (Figma 04 · Player — states 524:1494 / 1575 /
 * 1644 / 1715 / 1785; founder rulings 2026-10-03), rendered in the one
 * Hockia AI sheet (2026-10-22; the /discover page is gone).
 *
 * Every state renders from the chat store; nl-search is never called. The
 * rules under test: loading, answer with role rows, no match, can't answer,
 * neutral error, cap card, no fit / level / competitor-count text for a
 * player, chips send or navigate.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { DiscoverChatMessage, OpportunityResultItem } from '@/hooks/useDiscover'

// The campaigns view reads the brand's results; here only its place in the sheet matters (covered in campaignDesk.test.tsx).
vi.mock('@/components/hockiaAi/CampaignDesk', () => ({ CampaignDesk: () => <div data-testid="campaign-desk-stub" /> }))
vi.mock('@/components/hockiaAi/CampaignComposer', () => ({ CampaignComposer: () => <div data-testid="campaign-composer-stub" /> }))
// The post screen is covered in postDraftComposer.test.tsx; here only its place in the sheet and the handoff.
vi.mock('@/components/hockiaAi/PostDraftComposer', () => ({
  PostDraftComposer: ({ onWritten, onWriteMyself }: { onWritten: (p: string) => void; onWriteMyself: () => void }) => (
    <div data-testid="post-composer-stub"><button type="button" onClick={() => onWritten('We won today.')}>stub-written</button><button type="button" onClick={onWriteMyself}>stub-myself</button></div>
  ),
}))
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }))
vi.mock('@/lib/sentryHelpers', () => ({ reportSupabaseError: vi.fn() }))
vi.mock('@/components/Avatar', () => ({ default: () => <div data-testid="avatar" /> }))
vi.mock('@/components/FeedbackModal', () => ({ default: () => <div data-testid="feedback-modal" /> }))
let stepsValue: import('@/lib/nextSteps').NextStep[] | null = null
vi.mock('@/components/hockiaAi/useNextSteps', () => ({ useNextSteps: () => ({ facts: null, steps: stepsValue, reload: vi.fn() }) }))
vi.mock('@/hooks/useRecruitingContext', () => ({ useRecruitingContext: () => ({ active: null }) }))
// The context chip's reads (goal, counts) are covered in hockiaAiContextChip.test.tsx.
let chipValue: import('@/lib/hockiaAiContext').AiContextChip | null = null
vi.mock('@/components/hockiaAi/useAiContextChip', () => ({ useAiContextChip: () => chipValue }))

type Viewer = { user: { id: string } | null; profile: { id: string; role: string; full_name: string; coach_recruits_for_team?: boolean } | null }
const authState: Viewer = {
  user: { id: 'p1' },
  profile: { id: 'p1', role: 'player', full_name: 'Alex Rivera' },
}
vi.mock('@/lib/auth', () => ({
  useAuthStore: Object.assign(
    (selector?: (s: Viewer) => unknown) => (selector ? selector(authState) : authState),
    { getState: () => authState },
  ),
}))

import { HockiaAiSheet } from '@/components/hockiaAi/HockiaAiSheet'
import { useHockiaAiSheet } from '@/components/hockiaAi/hockiaAiSheetStore'
import { useDiscoverChat } from '@/hooks/useDiscover'
import { usePostDraftHandoff } from '@/lib/postDraft'
import {
  CAP_REACHED_COPY,
  ROLE_EXAMPLE,
  cantAnswerChips,
  capReachedChips,
  errorChips,
  exampleQueriesFor,
  fromOpenRolesCaption,
  roleResultMeta,
  roleResultTitle,
  stripRankingLines,
} from '@/lib/hockiaAi'

const roles: OpportunityResultItem[] = [
  {
    id: 'o1', title: 'Goalkeeper', position_label: 'Goalkeeper', category_label: "Women's team",
    location_label: 'Bra, Italy', organization: 'HC Bra', logo_url: null,
    benefit_labels: ['Housing', 'Paid'], deadline: null, navigate_to: '/opportunities/o1',
  },
  {
    id: 'o2', title: 'Goalkeeper', position_label: 'Goalkeeper', category_label: "Women's team",
    location_label: 'Rome, Italy', organization: 'Butterfly Roma', logo_url: null,
    benefit_labels: ['Flights'], deadline: null, navigate_to: '/opportunities/o2',
  },
]

function msg(partial: Partial<DiscoverChatMessage> & Pick<DiscoverChatMessage, 'role'>): DiscoverChatMessage {
  return { id: Math.random().toString(36).slice(2), content: '', timestamp: 1, status: 'complete', ...partial }
}

function setChat(messages: DiscoverChatMessage[], isPending = false) {
  useDiscoverChat.setState({ messages, isPending })
}

function renderSheet() {
  useHockiaAiSheet.setState({ open: true, detent: 'large', mode: 'chat', roleContext: null, seed: null })
  return render(
    <MemoryRouter initialEntries={['/home']}>
      <HockiaAiSheet />
      <Routes>
        <Route path="/home" element={<div>Home page</div>} />
        <Route path="/opportunities" element={<div>Opportunities page</div>} />
        <Route path="/opportunities/:id" element={<div>Role page</div>} />
        <Route path="/dashboard/profile/edit" element={<div>Edit profile page</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

const FORBIDDEN_PLAYER_TEXT = /strong match|good match|possible match|fit score|match score|fit level|your level|\d+\s+(?:other\s+)?(?:applicants|candidates|competitors)|ranked|percentile/i

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  // jsdom has no media playback; the mascot clip calls load() and play().
  HTMLMediaElement.prototype.load = vi.fn()
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  authState.profile = { id: 'p1', role: 'player', full_name: 'Alex Rivera' }
  chipValue = null
  useDiscoverChat.setState({ contextOff: false })
  setChat([])
})

describe('Hockia AI sheet — answer states', () => {
  it('loading: "Thinking…" with the live steps, never a silent wait or skeleton cards', () => {
    setChat([msg({ role: 'user', content: 'Goalkeeper opportunities' }), msg({ role: 'assistant', status: 'sending' })], true)
    useDiscoverChat.setState({ steps: [{ id: 's1', label: 'Reading open opportunities', state: 'now' }] })
    const { container } = renderSheet()
    expect(screen.getByRole('status', { name: 'Thinking' })).toHaveTextContent('Thinking…')
    expect(screen.getByTestId('hockia-ai-step')).toHaveTextContent('Reading open opportunities')
    expect(container.querySelector('[data-testid*="skeleton"]')).toBeNull()
    expect(container.innerHTML).not.toMatch(/animate-pulse/)
  })

  it('answer: role rows as "Club · Position" / "League · package", pool caption, chevron to the opportunity page', () => {
    setChat([
      msg({ role: 'user', content: 'Goalkeeper opportunities in Serie A1' }),
      msg({
        role: 'assistant', kind: 'opportunity_results', content: 'I found 2 goalkeeper roles in Italy you can apply to.',
        opportunities: roles, open_roles_total: 24, opportunity_filters: ['Goalkeeper', 'Italy'],
        suggested_actions: [{ label: 'Roles with housing', intent: { type: 'free_text', query: 'Goalkeeper opportunities with housing' } }],
      }),
    ])
    const { container } = renderSheet()

    expect(screen.getByTestId('ai-user-bubble')).toHaveTextContent('Goalkeeper opportunities in Serie A1')
    const rows = screen.getAllByTestId('ai-role-result')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('HC Bra, Goalkeeper')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Bra, Italy. Housing, Paid')).toBeInTheDocument()
    expect(screen.getByText('From 24 open opportunities, updated today')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(FORBIDDEN_PLAYER_TEXT)
    for (const row of rows) expect(row.outerHTML).not.toMatch(/gradient/)

    fireEvent.click(rows[1])
    expect(screen.getByText('Role page')).toBeInTheDocument()
    // Not behind the chat: the sheet closes first (iPhone review 2026-12-20).
    expect(useHockiaAiSheet.getState().open).toBe(false)
  })

  it('no match: the zero-result message, the pool line and chips', () => {
    setChat([
      msg({ role: 'user', content: 'Goalkeeper opportunities in Serie A1' }),
      msg({
        role: 'assistant', kind: 'no_results', content: 'There are no goalkeeper roles in Italy you can apply to right now.',
        opportunities: [], opportunity_filters: ['Goalkeeper', 'Italy'], open_roles_total: 24,
        suggested_actions: [{ label: 'Show all open opportunities', intent: { type: 'free_text', query: 'Show me all open opportunities for me' } }],
        cta: { label: 'Browse all opportunities', route: '/opportunities' },
      }),
    ])
    renderSheet()
    expect(screen.getByText(/no goalkeeper roles in Italy/)).toBeInTheDocument()
    expect(screen.getByText('From 24 open opportunities, updated today')).toBeInTheDocument()
    const chips = screen.getAllByTestId('ai-chip').map(c => c.textContent)
    expect(chips).toEqual(['Show all open opportunities', 'Browse all opportunities'])
    expect(screen.queryByTestId('ai-role-result')).toBeNull()
  })

  it("can't answer: neutral text with Opportunities for me / Improve my profile", () => {
    setChat([
      msg({ role: 'user', content: 'Who will win the Olympics?' }),
      msg({ role: 'assistant', kind: 'text', content: "I can help with clubs, players and roles on Hockia, not that one." }),
    ])
    renderSheet()
    expect(screen.getByText(/not that one/)).toBeInTheDocument()
    const chips = screen.getAllByTestId('ai-chip').map(c => c.textContent)
    expect(chips).toEqual(['Opportunities for me', 'Improve my profile'])
    fireEvent.click(screen.getByRole('button', { name: 'Improve my profile' }))
    expect(screen.getByText('Edit profile page')).toBeInTheDocument()
  })

  it('error: neutral SoftErrorCard (no amber) with Try again / Opportunities for me BELOW the card', () => {
    setChat([
      msg({ role: 'user', content: 'Goalkeeper opportunities' }),
      msg({ role: 'assistant', status: 'error', content: 'Search failed', error: 'Search failed' }),
    ])
    renderSheet()
    const card = screen.getByTestId('ai-notice-card')
    expect(card).toHaveAttribute('data-tone', 'neutral')
    expect(card.className).toMatch(/bg-surface-muted/)
    expect(card.outerHTML).not.toMatch(/amber|warning|gradient/)
    expect(card).toHaveTextContent(/trouble connecting/)
    const chips = screen.getAllByTestId('ai-chip')
    expect(chips.map(c => c.textContent)).toEqual(['Try again', 'Opportunities for me'])
    for (const chip of chips) expect(card.contains(chip)).toBe(false)

    const sendMessage = vi.fn()
    useDiscoverChat.setState({ sendMessage })
    fireEvent.click(chips[0])
    expect(sendMessage).toHaveBeenCalledWith('Goalkeeper opportunities')
    fireEvent.click(chips[1])
    expect(screen.getByText('Opportunities page')).toBeInTheDocument()
  })

  it('cap reached: the limit card with only "Opportunities for me"', () => {
    setChat([
      msg({ role: 'user', content: 'One more' }),
      msg({ role: 'assistant', kind: 'cap_reached', content: CAP_REACHED_COPY, suggested_actions: [] }),
    ])
    renderSheet()
    const card = screen.getByTestId('ai-notice-card')
    expect(card).toHaveTextContent("You've reached today's limit. Try again tomorrow.")
    expect(card).toHaveAttribute('data-tone', 'neutral')
    expect(screen.getAllByTestId('ai-chip').map(c => c.textContent)).toEqual(['Opportunities for me'])
  })

  it('a player never sees ranking lines even when the model writes one', () => {
    setChat([
      msg({ role: 'user', content: 'How do I compare?' }),
      msg({ role: 'assistant', kind: 'text', content: 'Your profile is complete. You are ranked above most goalkeepers in Italy. Add a highlight video next.' }),
    ])
    const { container } = renderSheet()
    expect(container.textContent).toContain('Your profile is complete.')
    expect(container.textContent).toContain('Add a highlight video next.')
    expect(container.textContent).not.toMatch(FORBIDDEN_PLAYER_TEXT)
  })
})

describe('lib/hockiaAi', () => {
  it('chips depend on the viewer role', () => {
    expect(cantAnswerChips('player').map(c => c.label)).toEqual(['Opportunities for me', 'Improve my profile'])
    expect(cantAnswerChips('club').map(c => c.label)).toEqual(['Improve my profile'])
    expect(errorChips('coach').map(c => c.label)).toEqual(['Try again', 'Opportunities for me'])
    expect(errorChips('brand').map(c => c.label)).toEqual(['Try again'])
    expect(capReachedChips('player').map(c => c.label)).toEqual(['Opportunities for me'])
    expect(capReachedChips('club')).toEqual([])
  })

  it('examples: players get the opportunity example, clubs keep their own three', () => {
    expect(exampleQueriesFor({ role: 'player' })).toContain(ROLE_EXAMPLE)
    expect(exampleQueriesFor({ role: 'player' })).toHaveLength(3)
    expect(exampleQueriesFor({ role: 'club' })).toHaveLength(3)
    expect(exampleQueriesFor({ role: 'club' })).not.toContain(ROLE_EXAMPLE)
    // Audit A7: recruiting coaches get the recruiter choices.
    expect(exampleQueriesFor({ role: 'coach', coach_recruits_for_team: true })[0]).toMatch(/^Find available players for/)
    expect(exampleQueriesFor(null)).toHaveLength(3)
  })

  it('fromOpenRolesCaption: singular, plural, unknown', () => {
    expect(fromOpenRolesCaption(1)).toBe('From 1 open opportunity, updated today')
    expect(fromOpenRolesCaption(24)).toBe('From 24 open opportunities, updated today')
    expect(fromOpenRolesCaption(undefined)).toBeNull()
    expect(fromOpenRolesCaption(null)).toBeNull()
    expect(fromOpenRolesCaption(-1)).toBeNull()
  })

  it('stripRankingLines removes only the ranking sentences', () => {
    expect(stripRankingLines('Great profile. You rank in the top 10% of defenders. Keep going.')).toBe('Great profile. Keep going.')
    expect(stripRankingLines('Line one.\nCompared to other players you are strong.\nLine three.')).toBe('Line one.\n\nLine three.')
    expect(stripRankingLines('Nothing to strip here.')).toBe('Nothing to strip here.')
    expect(stripRankingLines(null)).toBe('')
  })

  it('role row text: club · position, league/location · package', () => {
    expect(roleResultTitle(roles[0])).toBe('HC Bra, Goalkeeper')
    expect(roleResultTitle({ organization: null, position_label: null, title: 'Open opportunity' })).toBe('Open opportunity')
    expect(roleResultMeta({ ...roles[0], league_label: 'Serie A1' })).toBe('Serie A1. Housing, Paid')
    expect(roleResultMeta({ league_label: null, location_label: null, benefit_labels: [] })).toBeNull()
  })
})

describe('Hockia AI sheet — context chip (rebrand page 17)', () => {
  it('goal chip under the greeting; ✕ removes it for this chat, drops "and your goal" and stops sending the goal', () => {
    chipValue = { kind: 'goal', topic: 'Your goal', fact: 'Play abroad' }
    useHockiaAiSheet.setState({ open: true, detent: 'medium', mode: 'chat', roleContext: null, seed: null })
    render(<MemoryRouter><HockiaAiSheet /></MemoryRouter>)
    expect(screen.getByTestId('hockia-ai-context-chip')).toHaveTextContent('Your goal: Play abroad')
    expect(screen.getByTestId('hockia-ai-intro')).toHaveTextContent('I can see your profile and your goal.')
    expect(useDiscoverChat.getState().goalOn).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from the chat' }))
    expect(screen.queryByTestId('hockia-ai-context-chip')).toBeNull()
    expect(screen.getByTestId('hockia-ai-intro')).toHaveTextContent(/^Ask me anything about your hockey\. I can see your profile\.$/)
    expect(useDiscoverChat.getState().contextOff).toBe(true)
    expect(useDiscoverChat.getState().goalOn).toBe(false)
  })

  it('a screen chip never lets the server read the hidden goal', () => {
    chipValue = { kind: 'screen', topic: 'Opportunities', fact: '24 open' }
    useDiscoverChat.setState({ goalOn: true })
    useHockiaAiSheet.setState({ open: true, detent: 'medium', mode: 'chat', roleContext: null, seed: null })
    render(<MemoryRouter><HockiaAiSheet /></MemoryRouter>)
    expect(screen.getByTestId('hockia-ai-context-chip')).toHaveTextContent('Opportunities: 24 open')
    expect(useDiscoverChat.getState().goalOn).toBe(false)
  })

  it('a new chat brings the context back', () => {
    useDiscoverChat.setState({ contextOff: true })
    useDiscoverChat.getState().clearChat()
    expect(useDiscoverChat.getState().contextOff).toBe(false)
  })

  it('no chip on a role chat (the role chip says it)', () => {
    chipValue = { kind: 'screen', topic: 'Opportunities', fact: '128 open' }
    useHockiaAiSheet.setState({ open: true, detent: 'medium', mode: 'chat', seed: null, roleContext: { id: 'o1', title: 'Goalkeeper', organization: 'HC Bra', logoUrl: null, city: 'Bra', label: 'HC Bra, Goalkeeper' } })
    render(<MemoryRouter><HockiaAiSheet /></MemoryRouter>)
    expect(screen.queryByTestId('hockia-ai-context-chip')).toBeNull()
  })
})

describe('Hockia AI sheet — three choices per role (rebrand page 17)', () => {
  function Where() {
    const loc = useLocation()
    return <span data-testid="where">{loc.pathname + loc.search}</span>
  }
  // Away from Home: each role's own three choices. Home adds "Write a post with me" first (tests below).
  const openMedium = (path = '/opportunities', entry: 'header' | 'home' = 'header') => {
    useHockiaAiSheet.setState({ open: true, detent: 'medium', mode: 'chat', roleContext: null, seed: null, entry })
    render(<MemoryRouter initialEntries={[path]}><HockiaAiSheet /><Where /></MemoryRouter>)
  }
  const labels = () => screen.getAllByTestId('hockia-ai-option').map((el) => el.textContent)

  it('over a new opportunity a pasted text is cut at 2,000 and said; without the chip it can still get shorter', () => {
    useHockiaAiSheet.setState({ open: true, detent: 'large', mode: 'chat', roleContext: null, seed: null, entry: 'header', screen: { kind: 'newOpportunity', fill: vi.fn() } })
    render(<MemoryRouter initialEntries={['/dashboard/opportunities/new']}><HockiaAiSheet /></MemoryRouter>)
    const box = screen.getByTestId('hockia-ai-composer') as HTMLTextAreaElement
    const write = (n: number) => fireEvent.change(box, { target: { value: 'a'.repeat(n) } })
    write(2300)
    expect(box.value).toHaveLength(2000)
    expect(screen.getByTestId('hockia-ai-composer-max').textContent).toContain('2,000')
    write(1500)
    expect(screen.queryByTestId('hockia-ai-composer-max')).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove from the chat' })[0])
    expect(screen.getByTestId('hockia-ai-composer-max').textContent).toContain('500')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    write(1499)
    expect(box.value).toHaveLength(1499)
    write(400)
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    useHockiaAiSheet.setState({ screen: null })
    useDiscoverChat.setState({ contextOff: false })
  })

  it('a player gets find, check and fill; "Find" asks Hockia AI', async () => {
    const sendMessage = vi.fn()
    useDiscoverChat.setState({ sendMessage })
    openMedium()
    expect(labels()).toEqual(['FINDFind opportunities that fit me', 'OPENCheck my profile against an opportunity', 'DO IT FOR MEFill my profile from my files'])
    fireEvent.click(screen.getByText('Find opportunities that fit me'))
    // The permission check comes first (fault 71).
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith('Find opportunities that fit me', undefined, undefined))
  })

  it('the next-steps plan never takes the role choices: all three still show under it (iOS audit 2026-11-06)', () => {
    stepsValue = [{ key: 'bio', label: 'Write my bio', description: 'I draft it from your profile' }]
    try {
      openMedium()
      expect(screen.getByText('Where should we start?')).toBeInTheDocument()
      expect(labels()).toHaveLength(3)
    } finally {
      stepsValue = null
    }
  })

  it('an OPEN choice goes to its screen instead of asking (no invented answers)', () => {
    const sendMessage = vi.fn()
    useDiscoverChat.setState({ sendMessage })
    authState.profile = { id: 'b1', role: 'brand', full_name: 'Grip Co' }
    openMedium()
    // OPEN rows show they leave the chat (design 2026-11-06).
    expect(screen.getAllByTestId('hockia-ai-option-leaves')).toHaveLength(1)
    fireEvent.click(screen.getByText('Find ambassador candidates'))
    expect(sendMessage).not.toHaveBeenCalled()
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard/ambassadors')
  })

  it('a brand writing a new campaign stays in the sheet with the one-sentence composer', () => {
    const sendMessage = vi.fn()
    useDiscoverChat.setState({ sendMessage })
    authState.profile = { id: 'b1', role: 'brand', full_name: 'Grip Co' }
    openMedium()
    fireEvent.click(screen.getByText('Write a new campaign for members'))
    expect(screen.getByTestId('campaign-composer-stub')).toBeInTheDocument()
    expect(sendMessage).not.toHaveBeenCalled()
    expect(screen.getByTestId('where')).not.toHaveTextContent('/dashboard/offers/new')
  })

  it('a brand asking how its campaigns are doing is answered in the sheet with cards, without the language model', () => {
    const sendMessage = vi.fn()
    useDiscoverChat.setState({ sendMessage })
    authState.profile = { id: 'b1', role: 'brand', full_name: 'Grip Co' }
    openMedium()
    fireEvent.click(screen.getByText('How are my campaigns doing?'))
    expect(screen.getByTestId('campaign-desk-stub')).toBeInTheDocument()
    expect(sendMessage).not.toHaveBeenCalled()
    // It stays in the sheet: the route did not change.
    expect(screen.getByTestId('where')).toHaveTextContent('/opportunities')
  })

  it('an umpire starts with "Add my latest match", which opens the Add editor', () => {
    authState.profile = { id: 'u1', role: 'umpire', full_name: 'Ana Torres' }
    openMedium()
    expect(labels()[0]).toBe('OPENAdd my latest match')
    fireEvent.click(screen.getByText('Add my latest match'))
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard/profile?tab=officiating&add=match')
  })

  it('on Home every role gets "Write a post with me" first, then two of its own choices (Figma 19)', () => {
    for (const role of ['player', 'coach', 'club', 'brand', 'umpire']) {
      authState.profile = { id: 'x1', role, full_name: 'Sam Lee' }
      openMedium('/home')
      expect(labels()).toHaveLength(3)
      expect(labels()[0]).toBe('DO IT FOR MEWrite a post with me')
      expect(screen.getByTestId('hockia-ai-intro')).toHaveTextContent('Tell me what happened and I write the post with you. You post it.')
      cleanup()
    }
  })

  it('"Write a post with me" stays in the sheet; the post it writes is handed to the Home composer', () => {
    const sendMessage = vi.fn()
    useDiscoverChat.setState({ sendMessage })
    openMedium('/home')
    fireEvent.click(screen.getByText('Write a post with me'))
    expect(screen.getByTestId('post-composer-stub')).toBeInTheDocument()
    expect(sendMessage).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('stub-written'))
    expect(usePostDraftHandoff.getState().take()).toBe('We won today.')
    expect(useHockiaAiSheet.getState().open).toBe(false)
    expect(screen.getByTestId('where')).toHaveTextContent('/home')
  })

  it('opened from the Home bar on another screen, the post still lands on Home', () => {
    openMedium('/opportunities', 'home')
    fireEvent.click(screen.getByText('Write a post with me'))
    fireEvent.click(screen.getByText('stub-myself'))
    expect(usePostDraftHandoff.getState().take()).toBe('')
    expect(screen.getByTestId('where')).toHaveTextContent('/home')
  })
})
