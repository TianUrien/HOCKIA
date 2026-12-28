/**
 * AdminLayout Component
 *
 * Layout wrapper for admin pages with sidebar navigation.
 * Features:
 * - Responsive sidebar (collapsible on mobile)
 * - Search in the header (PortalSearch): pages, cards and people
 */

import { useState, useEffect } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { ArrowLeft, Menu, X } from 'lucide-react'
import { getToday, onTodayChanged } from '../api/portalApi'
import { SECTIONS, sectionOf } from '../lib/portal'
import { MAP_NAME, MAP_PATH } from '../lib/portalMap'
import { PortalSearch } from './portal/PortalSearch'

// New admin portal (founder approved 2026-12-24): nine sections replace the
// 32 entries of the old sidebar. Where each old page lives until its new page
// ships is in lib/portal.ts.
/** Production's database, by its address: anything else is test data. */
const REAL_DATA = String(import.meta.env.VITE_SUPABASE_URL ?? '').includes('xtertgftujnebubxgqit')

export function AdminLayout() {
  const location = useLocation()
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)

  const onMap = location.pathname === MAP_PATH
  const activeSection = onMap ? null : sectionOf(location.pathname, location.search)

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

  // Close sidebar when route changes
  useEffect(() => {
    setIsSidebarOpen(false)
  }, [location.pathname, location.search])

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
              <h1 className="hidden text-lg font-semibold text-gray-900 sm:block">
                <span className="text-purple-600">Hockia</span> Admin
              </h1>
            </div>

            <PortalSearch />

            {/* Right section. The amber "Admin Access" warning used to
                live in the sidebar footer where it ate vertical space on
                every page and got ignored after the first session. Moved
                here as a small pill so it stays visible but unobtrusive. */}
            <div className="hidden sm:flex items-center gap-2 flex-shrink-0">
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
            <div className="!my-3 border-t border-[#E6E6EB]" aria-hidden="true" />
            <Link
              to={MAP_PATH}
              aria-current={onMap ? 'page' : undefined}
              onClick={() => setIsSidebarOpen(false)}
              className={`flex h-11 items-center rounded-xl px-3 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] ${onMap ? 'bg-[#F1EAFD] font-bold text-[#6C2BD9]' : 'font-semibold text-[#3F3F49] hover:bg-gray-50'}`}
            >
              {MAP_NAME}
            </Link>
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
