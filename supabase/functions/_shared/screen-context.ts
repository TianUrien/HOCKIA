/**
 * The screen Hockia AI was opened on (Create with Hockia AI, slice 5,
 * 2026-12-12). The client sends `screen` with each chat request; the server
 * reads it only from this allowlist and turns it into one line of the
 * member's context, so Hockia AI answers about the screen they are on.
 *
 * Old native clients send nothing: a missing or unknown value is null and
 * the request behaves exactly as before.
 */

export const SCREEN_KINDS = ['newOpportunity', 'newCampaign', 'ownProfile', 'opportunity', 'applicants', 'home'] as const
export type ScreenKind = typeof SCREEN_KINDS[number]

export function parseScreenKind(raw: unknown): ScreenKind | null {
  return typeof raw === 'string' && (SCREEN_KINDS as readonly string[]).includes(raw) ? raw as ScreenKind : null
}

const LINES: Record<ScreenKind, string> = {
  newOpportunity: 'creating a new opportunity (the form to post a role for a player or coach). Answer questions about writing a good opportunity; they post it themselves',
  newCampaign: 'creating a new campaign for members (the brand campaign form). Answer questions about campaigns and how members see them; they publish it themselves',
  ownProfile: 'their own profile. Questions like "what is missing" are about that profile',
  opportunity: 'one opportunity\'s page',
  applicants: 'the applicants of one of their opportunities',
  home: 'Home, the feed',
}

/** The context line for the prompt, or null when no screen was sent. */
export function screenContextLine(kind: ScreenKind | null | undefined): string | null {
  return kind ? `- The screen they opened Hockia AI on: ${LINES[kind]}.` : null
}
