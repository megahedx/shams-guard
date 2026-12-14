// App-level UI state: minimal pushState router, Rubric Lens, Demo Director drawer.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type Route = '/' | '/packets' | '/studio' | '/hardware' | '/evidence'
const ROUTES: Route[] = ['/', '/packets', '/studio', '/hardware', '/evidence']

interface UiCtx {
  route: Route
  navigate: (r: Route) => void
  rubric: boolean
  setRubric: (v: boolean) => void
  director: boolean
  setDirector: (v: boolean) => void
  selectedZone: 'zA' | 'zB' | 'zC'
  setSelectedZone: (z: 'zA' | 'zB' | 'zC') => void
}

const Ctx = createContext<UiCtx | null>(null)
export const useUi = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('useUi outside provider')
  return c
}

const parse = (): Route => {
  const p = location.pathname.replace(/\/+$/, '') || '/'
  return (ROUTES as string[]).includes(p) ? (p as Route) : '/'
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(parse)
  const [rubric, setRubricState] = useState(() => {
    try {
      return localStorage.getItem('shams.rubric') === '1'
    } catch {
      return false
    }
  })
  const [director, setDirector] = useState(false)
  const [selectedZone, setSelectedZone] = useState<'zA' | 'zB' | 'zC'>('zA')

  useEffect(() => {
    const on = () => setRoute(parse())
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])

  const navigate = useCallback((r: Route) => {
    if (r !== location.pathname) history.pushState(null, '', r + location.search)
    setRoute(r)
    window.scrollTo({ top: 0 })
  }, [])

  const setRubric = useCallback((v: boolean) => {
    setRubricState(v)
    try {
      localStorage.setItem('shams.rubric', v ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [])

  const value = useMemo(
    () => ({ route, navigate, rubric, setRubric, director, setDirector, selectedZone, setSelectedZone }),
    [route, navigate, rubric, setRubric, director, selectedZone],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
