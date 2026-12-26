/** Gastos. Always read fresh: the founder corrects it on the same page. */
import type { CostsData } from '../lib/costs'
import { call } from './portalApi'

export const getCosts = () => call<CostsData>('admin_get_costs')
export const saveCost = (id: string | null, cost: Record<string, string | null>) => call<string>('admin_save_cost', { p_id: id, p_cost: cost })
export const deleteCost = (id: string) => call('admin_delete_cost', { p_id: id }, true)
export const confirmCosts = () => call('admin_confirm_costs', undefined, true)
export const saveCostLimit = (id: string | null, limit: Record<string, string | null>) => call<string>('admin_save_cost_limit', { p_id: id, p_limit: limit })
export const deleteCostLimit = (id: string) => call('admin_delete_cost_limit', { p_id: id }, true)
