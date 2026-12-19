import { Navigate, useLocation, useParams } from 'react-router-dom'
import { legacyWorldTarget } from '@/lib/worldDirectory'

/** Regions are sections of their country now: an old region link (search engines, shared links) opens the country there. */
export default function WorldProvincePage() {
  const { countrySlug = '', provinceSlug } = useParams<{ countrySlug: string; provinceSlug: string }>()
  const { search, state } = useLocation()
  const country = countrySlug.toLowerCase()
  return <Navigate to={legacyWorldTarget(country, provinceSlug, search) ?? `/world/${country}`} replace state={state} />
}
