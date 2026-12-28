/**
 * AdminLayout Component
 *
 * Layout wrapper for admin pages with sidebar navigation.
 * Features:
 * - Responsive sidebar (collapsible on mobile)
 * - Global user search in header
 */

import { useState, useCallback, useEffect, useRef } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { toWithTypedText } from '@/lib/typedTextParams'
import { ArrowLeft, Menu, X, Search, Loader2 } from 'lucide-react'
import { searchProfiles } from '../api/adminApi'
import { getToday, onTodayChanged } from '../api/portalApi'
import { SECTIONS, sectionOf } from '../lib/portal'
import type { AdminProfileListItem } from '../types'
import RolePlaceholder from '@/components/RolePlaceholder'
import { isRoleAvatarRole } from '@/lib/roleAvatar'

// New admin portal (founder approved 2026-12-24): nine sections replace the
// 32 entries of the old sidebar. Where each old page lives until its new page
// ships is in lib/portal.ts.
/** Production's database, by its address: anything else is test data. */
const REAL_DATA = String(import.meta.env.VITE_SUPABASE_URL ?? '').includes('xtertgftujnebubxgqit')

export function AdminLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)

  const activeSection = sectionOf(location.pathname, location.search)

  // The phone has no room for the long hint; the field's name stays complete.
  const [wide, setWide] = useState(() => window.matchMedia?.('(min-width: 640px)').matches ?? true)
  useEffect(() => {
    const query = window.matchMedia?.('(min-width: 640px)')
    if (!query) return
    const onChange = () => setWide(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  // Reports waiting for review, for the badge on Seguridad. Read again on each
  // page change (one shared answer per minute) and after each decision; a failed
  // read shows no badge.
  const [reportsPending, setReportsPending] = useState(0)
  useEffect(() => {
    let live = true
    let latest: ReturnType<typeof getToday>
    const read = () => {
      const asked = latest = getToday()
      // An answer from before the decision may arrive last: it is ignored.
      const show = (count: number) => { if (live && asked === latest) setReportsPending(count) }
      asked.then((today) => show(today.attention?.reports_pending ?? 0), () => show(0))
    }
    read()
    const stop = onTodayChanged(read)
    return () => { live = false; stop() }
  }, [location.pathname])

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<AdminProfileListItem[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [showSearchResults, setShowSearchResults] = useState(false)
  const searchRef = useRef<HTMLDivElement>(null)

  // Close sidebar when route changes
  useEffect(() => {
    setIsSidebarOpen(false)
  }, [location.pathname, location.search])

  // Close search results when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowSearchResults(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Debounced search
  useEffect(() => {
    if (!searchQuery.trim() || searchQuery.length < 2) {
      setSearchResults([])
      setShowSearchResults(false)
      return
    }

    const timer = setTimeout(async () => {
      setIsSearching(true)
      try {
        const { profiles } = await searchProfiles({ query: searchQuery, limit: 5 })
        setSearchResults(profiles)
        setShowSearchResults(true)
      } catch {
        setSearchResults([])
      } finally {
        setIsSearching(false)
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [searchQuery])

  const handleSelectUser = useCallback((profileId: string) => {
    setSearchQuery('')
    setShowSearchResults(false)
    setSearchResults([])
    // Navigate to directory with the user selected
    navigate(`/admin/directory?profile=${profileId}`)
  }, [navigate])

  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setShowSearchResults(false)
      setSearchQuery('')
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Top bar */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-4">
            {/* Left section */}
            <div className="flex items-center gap-4 flex-shrink-0">
              {/* Mobile menu button */}
              <button
                type="button"
                onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                className="lg:hidden p-2 rounded-lg text-gray-600 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                aria-label={isSidebarOpen ? 'Cerrar el menú' : 'Abrir el menú'}
                aria-expanded={isSidebarOpen}
              >
                {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>

              <a
                href="/dashboard/profile"
                className="hidden sm:flex items-center gap-2 text-gray-500 hover:text-gray-700 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="text-sm">Volver a la app</span>
              </a>
              <div className="hidden sm:block h-6 w-px bg-gray-200" />
              <h1 className="text-lg font-semibold text-gray-900">
                <span className="text-purple-600">Hockia</span> <span className="hidden sm:inline">Admin</span>
              </h1>
            </div>

            {/* Center section - Global Search */}
            <div ref={searchRef} className="flex-1 max-w-md relative">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="search"
                  placeholder={wide ? 'Buscar por nombre o email' : 'Buscar'}
                  aria-label="Buscar por nombre o email"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => searchResults.length > 0 && setShowSearchResults(true)}
                  onKeyDown={handleSearchKeyDown}
                  className="w-full pl-10 pr-10 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus:border-transparent placeholder:text-gray-400"
                  autoComplete="off"
                  enterKeyHint="search"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
                {isSearching && (
                  <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 animate-spin" />
                )}
              </div>

              {/* Search Results Dropdown */}
              {showSearchResults && searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden z-50">
                  {searchResults.map((profile) => (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => handleSelectUser(profile.id)}
                      className="w-full px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition-colors text-left border-b border-gray-100 last:border-b-0"
                    >
                      <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0 overflow-hidden">
                        {profile.avatar_url ? (
                          <img src={profile.avatar_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <RolePlaceholder role={isRoleAvatarRole(profile.role) ? profile.role : 'player'} label="" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{profile.full_name}</p>
                        <p className="text-xs text-gray-500 truncate">{profile.email}</p>
                      </div>
                      <span className={`px-2 py-0.5 text-xs font-medium rounded-full flex-shrink-0 ${
                        profile.role === 'player' ? 'bg-[#EFF6FF] text-[#2563EB]' :
                        profile.role === 'coach' ? 'bg-[#F0FDFA] text-[#0f766e]' :
                        profile.role === 'club' ? 'bg-[#FFF7ED] text-[#c2410c]' :
                        profile.role === 'brand' ? 'bg-[#FFF1F2] text-[#be123c]' :
                        profile.role === 'umpire' ? 'bg-[#FEFCE8] text-[#A16207]' :
                        'bg-gray-100 text-gray-600'
                      }`}>
                        {profile.role}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      navigate(...toWithTypedText('/admin/directory', searchQuery, { param: 'query' }))
                      setShowSearchResults(false)
                      setSearchQuery('')
                    }}
                    className="w-full px-4 py-2 text-sm text-purple-600 hover:bg-purple-50 transition-colors text-center font-medium"
                  >
                    Ver todos los resultados
                  </button>
                </div>
              )}

              {/* No results message */}
              {showSearchResults && searchQuery.length >= 2 && !isSearching && searchResults.length === 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg p-4 text-center z-50">
                  <p className="text-sm text-gray-500">No se encontró a nadie con “{searchQuery}”.</p>
                </div>
              )}
            </div>

            {/* Right section. The amber "Admin Access" warning used to
                live in the sidebar footer where it ate vertical space on
                every page and got ignored after the first session. Moved
                here as a small pill so it stays visible but unobtrusive. */}
            <div className="flex items-center gap-2 flex-shrink-0">
              {/* Grey, no icon: amber now means "regular" on these pages. */}
              <span className="hidden sm:inline-flex h-[30px] items-center rounded-full bg-[#ECECF1] px-[13px] text-[14.5px] font-semibold text-[#4A4A55]">
                {REAL_DATA ? 'Datos reales' : 'Datos de prueba'}
              </span>
            </div>
          </div>
        </div>
      </header>

      <div className="flex">
        {/* Mobile sidebar overlay */}
        {isSidebarOpen && (
          <div
            className="fixed inset-0 bg-black/50 z-30 lg:hidden"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}

        {/* Sidebar */}
        <aside className={`
          fixed lg:sticky top-16 left-0 z-40 h-[calc(100vh-4rem)]
          w-64 bg-white border-r border-gray-200
          transform transition-transform duration-200 ease-in-out
          ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        `}>
          <nav className="h-full space-y-1 overflow-y-auto p-4" aria-label="Secciones del portal">
            {SECTIONS.map((section) => {
              const isActive = section.key === activeSection
              return (
                <Link
                  key={section.key}
                  to={section.to}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setIsSidebarOpen(false)}
                  className={`flex h-11 items-center justify-between rounded-xl px-3 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] ${
                    isActive ? (section.key === 'gastos' ? 'bg-[#D8F3F7] font-bold text-[#036F82]' : 'bg-[#F1EAFD] font-bold text-[#6C2BD9]') : 'font-semibold text-[#3F3F49] hover:bg-gray-50'
                  }`}
                >
                  {section.label}
                  {section.key === 'seguridad' && reportsPending > 0 && (
                    <span className="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[13px] font-bold text-white">
                      {reportsPending}
                      <span className="sr-only">{reportsPending === 1 ? ' reporte sin revisar' : ' reportes sin revisar'}</span>
                    </span>
                  )}
                </Link>
              )
            })}
          </nav>
        </aside>

        {/* Main content */}
        <main className="flex-1 p-4 sm:p-6 min-w-0">
          <div className="max-w-6xl mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
