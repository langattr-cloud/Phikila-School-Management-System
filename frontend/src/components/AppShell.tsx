import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, normalisePath, useNavigate, useRouter } from '../lib/router'
import { displayName, useAuth } from '../lib/auth'
import { usePlatformSession } from '../lib/session'
import { apiFetchBlob } from '../lib/api'
import { useToast } from './Toast'
import { PrintFooter } from './PrintFooter'
import { Logo, LogoMark } from './Logo'
import { CloseIcon, DashboardIcon, GridIcon, InboxIcon, LayersIcon, LogOutIcon, MenuIcon, MoonIcon, SchoolIcon, SparkIcon, StackedLayersIcon, SunIcon, UserIcon } from './icons'

type NavItem = { to: string; label: string; icon?: ReactNode }
type NavGroup = { label: string; items: NavItem[] }

const PLATFORM_NAV: NavGroup = {
  label: 'Platform administration',
  items: [
    { to: '/platform', label: 'Dashboard', icon: <DashboardIcon /> },
    { to: '/platform/schools', label: 'Schools', icon: <SchoolIcon /> },
    { to: '/platform/modules', label: 'School module access', icon: <GridIcon /> },
    { to: '/platform/requests', label: 'Access requests', icon: <InboxIcon /> },
    { to: '/platform/admins', label: 'Platform administrators', icon: <UserIcon /> },
    { to: '/platform/audit', label: 'Audit trail', icon: <LayersIcon /> },
    { to: '/platform/email', label: 'Email & templates', icon: <InboxIcon /> },
    { to: '/settings/ai-providers', label: 'AI providers', icon: <SparkIcon /> },
  ],
}

const NAV: NavGroup[] = [
  { label: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: <DashboardIcon /> }] },
  { label: 'School setup', items: [{ to: '/setup/school', label: 'School profile', icon: <SchoolIcon /> }, { to: '/setup/academic-years', label: 'Academic years', icon: <LayersIcon /> }, { to: '/setup/academic-setup', label: 'Level, Grade & Stream', icon: <LayersIcon /> }, { to: '/setup/school-structure', label: 'School structure', icon: <StackedLayersIcon /> }] },
  { label: 'People', items: [{ to: '/students', label: 'Students', icon: <UserIcon /> }, { to: '/setup/teachers', label: 'Teachers & classes', icon: <UserIcon /> }] },
  { label: 'Operations', items: [{ to: '/timetable', label: 'Timetable', icon: <GridIcon /> }, { to: '/finance', label: 'Finance', icon: <GridIcon /> }, { to: '/library', label: 'Library', icon: <LayersIcon /> }] },
  { label: 'Examination', items: [{ to: '/examinations', label: 'Examination', icon: <StackedLayersIcon /> }] },
  { label: 'Tools & insights', items: [{ to: '/ocr', label: 'Document Scanner', icon: <LayersIcon /> }] },
]

const BOTTOM_NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: <DashboardIcon /> },
  { to: '/students', label: 'Students', icon: <UserIcon /> },
  { to: '/setup/academic-years', label: 'Academics', icon: <LayersIcon /> },
]

function isActive(pathname: string, to: string) {
  const current = normalisePath(pathname)
  return to === '/' ? current === '/' : current === to || current.startsWith(`${to}/`)
}

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useRouter()
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const { notify } = useToast()
  const { session: platformSession } = usePlatformSession()
  const isSuperAdmin = platformSession?.is_super_admin ?? false
  useEffect(() => {
    if (platformSession && !isSuperAdmin) window.localStorage.removeItem('phikila.active-school-id')
  }, [platformSession, isSuperAdmin])
  const enabledModules = platformSession?.enabled_modules
  const moduleForPath = (to: string): string | null => {
    if (to.startsWith('/platform/')) return null
    if (to.startsWith('/students')) return 'students'
    if (to.startsWith('/setup/teachers')) return 'staff'
    if (to.startsWith('/examinations')) return 'examinations'
    if (to.startsWith('/finance')) return 'finance'
    if (to.startsWith('/library')) return 'library'
    if (to.startsWith('/ocr')) return 'ai_tools'
    if (['/setup/academic-years', '/setup/levels', '/setup/grades', '/setup/streams', '/setup/academic-setup', '/setup/school-structure', '/setup/subjects'].includes(to)) return 'students'
    return null
  }
  const filteredNav = NAV.map(group => ({ ...group, items: group.items.filter(item => { const module = moduleForPath(item.to); return isSuperAdmin || !enabledModules || !module || enabledModules.includes(module) }) })).filter(group => group.items.length > 0)
  const groups = isSuperAdmin ? [PLATFORM_NAV, ...filteredNav] : filteredNav
  const bottomNav = BOTTOM_NAV.filter(item => { const module = moduleForPath(item.to); return !enabledModules || !module || enabledModules.includes(module) })
  const accountName = displayName(user)
  const accountInitial = accountName.trim().charAt(0).toUpperCase() || 'P'
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => typeof window !== 'undefined' && window.localStorage.getItem('phikila.sidebar-collapsed') === 'true')
  const [signingOut, setSigningOut] = useState(false)
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' ? navigator.onLine === false : false)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => typeof window !== 'undefined' && window.localStorage.getItem('phikila.theme') === 'dark' ? 'dark' : 'light')
  const drawerRef = useRef<HTMLElement | null>(null)
  const menuButtonRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('phikila.theme', theme)
  }, [theme])

  useEffect(() => {
    setDrawerOpen(false)
  }, [pathname])

  useEffect(() => {
    const goOnline = () => setOffline(false)
    const goOffline = () => setOffline(true)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])


  useEffect(() => {
    if (!drawerOpen) return
    document.body.classList.add('body--locked')
    const firstLink = drawerRef.current?.querySelector<HTMLElement>('a, button')
    firstLink?.focus()
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDrawerOpen(false)
        menuButtonRef.current?.focus()
        return
      }
      if (e.key !== 'Tab' || !drawerRef.current) return
      const focusable = Array.from(drawerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'))
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.classList.remove('body--locked')
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [drawerOpen])

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    const result = await signOut()
    setSigningOut(false)
    if (!result.ok) {
      notify(result.message, 'error')
      return
    }
    notify('You have been signed out.', 'success')
    navigate('/login?notice=signed-out', { replace: true })
  }

  async function exportStudents() {
    try {
      const result = await apiFetchBlob('/api/v1/students/export')
      const url = URL.createObjectURL(result.blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.filename || `students-${new Date().toISOString().slice(0, 10)}.xlsx`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      notify('Student export downloaded.', 'success')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not export students.', 'error')
    }
  }

  const renderNavItem = (item: NavItem) => {
    const active = isActive(pathname, item.to)
    return (
      <li key={item.to}>
        <Link to={item.to} className={`sidebar__link ${active ? 'sidebar__link--active' : ''}`.trim()} aria-current={active ? 'page' : undefined}>
          {item.icon && <span className="sidebar__icon" aria-hidden="true">{item.icon}</span>}
          <span className="sidebar__link-label">{item.label}</span>
        </Link>
      </li>
    )
  }

  const navigation = (
    <nav className="sidebar__nav" aria-label="Main">
      {groups.map(g => (
        <div className="sidebar__group" key={g.label}>
          <p className="sidebar__group-label">{g.label}</p>
          <ul className="sidebar__list">{g.items.map(renderNavItem)}</ul>
        </div>
      ))}
    </nav>
  )

  const accountBlock = (
    <div className="sidebar__account">
      <div className="sidebar__account-profile">
        <span className="sidebar__account-avatar" aria-hidden="true">{accountInitial}</span>
        <div>
          <p className="sidebar__account-name" title={accountName}>{accountName}</p>
          <p className="sidebar__account-email">{user?.email}</p>
        </div>
      </div>
      <button type="button" className="button button--ghost button--block" onClick={handleSignOut} disabled={signingOut}>
        <LogOutIcon width={18} height={18} />
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  )

  return (
    <div className={`app-shell ${pathname === '/timetable' || pathname === '/timetable-manager' ? 'app-shell--timetable-fullscreen' : ''} ${sidebarCollapsed ? 'app-shell--sidebar-collapsed' : ''}`.trim()}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className="sidebar sidebar--desktop">
        <div className="sidebar__brand">{sidebarCollapsed ? <LogoMark size={32} /> : <Logo size={34} tone="dark" />}</div>
        {navigation}
        {accountBlock}
      </aside>
      <div className="app-shell__main">
        <header className="topbar">
          <button ref={menuButtonRef} type="button" className="icon-button topbar__menu" onClick={() => setDrawerOpen(true)} aria-label="Open navigation menu" aria-expanded={drawerOpen} aria-controls="mobile-navigation">
            <MenuIcon />
          </button>
          <button type="button" className="icon-button topbar__sidebar-toggle" onClick={() => setSidebarCollapsed(value => { const next = !value; window.localStorage.setItem('phikila.sidebar-collapsed', String(next)); return next })} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-pressed={sidebarCollapsed}><MenuIcon /></button><span className="topbar__title"><LogoMark size={26} /><span>Phikila</span></span>
          {isSuperAdmin && platformSession?.schools?.length ? (
            <label className="topbar__school-switch" style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 12, fontSize: 13 }}>
              <span>School workspace</span>
              <select
                aria-label="Select school workspace"
                className="input input--select"
                style={{ maxWidth: 240 }}
                value={typeof window !== 'undefined' ? (window.localStorage.getItem('phikila.active-school-id') || String(platformSession.schools[0].id)) : String(platformSession.schools[0].id)}
                onChange={event => {
                  window.localStorage.setItem('phikila.active-school-id', event.target.value)
                  window.location.reload()
                }}
              >
                {platformSession.schools.map(school => <option key={school.id} value={school.id}>{school.name}</option>)}
              </select>
            </label>
          ) : null}
          {pathname === '/students' && <><button type="button" className="button button--secondary button--sm" onClick={exportStudents}>Export Students</button><Link className="button button--secondary button--sm" to="/students/import">Import Students</Link></>}
          {offline && <span className="topbar__offline" role="status">Offline</span>}
          <button type="button" className="icon-button topbar__theme" onClick={() => setTheme(x => x === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}>
            {theme === 'light' ? <MoonIcon width={18} height={18} /> : <SunIcon width={18} height={18} />}
          </button>
          <span className="topbar__user" title={user?.email ?? ''}><span className="topbar__avatar" aria-hidden="true">{accountInitial}</span><span className="topbar__user-email">{user?.email}</span></span>
        </header>
        {drawerOpen && <div className="drawer-overlay" onClick={() => setDrawerOpen(false)} role="presentation" />}
        <aside id="mobile-navigation" ref={drawerRef} className={`sidebar sidebar--drawer ${drawerOpen ? 'sidebar--open' : ''}`.trim()} role="dialog" aria-modal={drawerOpen || undefined} aria-label="Navigation menu" aria-hidden={!drawerOpen}>
          <div className="sidebar__brand">
            <Logo size={32} tone="dark" />
            <button type="button" className="icon-button" onClick={() => { setDrawerOpen(false); menuButtonRef.current?.focus() }} aria-label="Close navigation menu"><CloseIcon /></button>
          </div>
          {isSuperAdmin && platformSession?.schools?.length ? (
            <div className="sidebar__school-switch" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border, #e5e7eb)' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, fontWeight: 600 }}>
                <span>School workspace</span>
                <select
                  aria-label="Select school workspace"
                  className="input input--select"
                  style={{ width: '100%', maxWidth: '100%' }}
                  value={typeof window !== 'undefined' ? (window.localStorage.getItem('phikila.active-school-id') || String(platformSession.schools[0].id)) : String(platformSession.schools[0].id)}
                  onChange={event => {
                    window.localStorage.setItem('phikila.active-school-id', event.target.value)
                    window.location.reload()
                  }}
                >
                  {platformSession.schools.map(school => <option key={school.id} value={school.id}>{school.name}</option>)}
                </select>
              </label>
            </div>
          ) : null}
          {navigation}
          {accountBlock}
        </aside>
        <main className="app-shell__content" id="main-content">{children}</main>
        <nav className="bottom-nav" aria-label="Quick navigation">
          {bottomNav.map(item => {
            const active = isActive(pathname, item.to)
            return <Link key={item.to} to={item.to} className={`bottom-nav__item ${active ? 'bottom-nav__item--active' : ''}`.trim()} aria-current={active ? 'page' : undefined}><span className="bottom-nav__icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span></Link>
          })}
        </nav>
        <PrintFooter />
      </div>
    </div>
  )
}
