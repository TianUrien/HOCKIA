/** Brand campaigns to look at. Always read fresh: a brand can change one at any moment. */
import { supabase } from '@/lib/supabase'
import type { CampaignAlert, CampaignsData } from '../lib/campaigns'
import { call } from './portalApi'

export const getCampaignAlert = () => call<CampaignAlert>('admin_get_brand_campaign_alert')
export const getCampaigns = () => call<CampaignsData>('admin_get_brand_campaigns')
export const takeDownCampaign = (id: string, reason: string) => call<string>('admin_take_down_brand_offer', { p_offer_id: id, p_reason: reason })

/** 'changed': the brand edited it or it is no longer live, so it has to be read again. */
export async function markCampaignFine(id: string, version: string): Promise<'done' | 'changed'> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>
  const { error } = await rpc('admin_mark_brand_campaign_fine', { p_offer_id: id, p_version: version })
  if (!error) return 'done'
  if (error.message?.startsWith('campaign_changed')) return 'changed'
  throw new Error('admin_mark_brand_campaign_fine failed')
}
