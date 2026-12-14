import { LiveProvider } from './lib/store'
import { UiProvider, useUi } from './lib/ui'
import { Shell } from './components/Shell'
import { Overview } from './pages/Overview'
import { Packets } from './pages/Packets'
import { Studio } from './pages/Studio'
import { Hardware } from './pages/Hardware'
import { Evidence } from './pages/Evidence'

function Router() {
  const { route } = useUi()
  switch (route) {
    case '/packets':
      return <Packets />
    case '/studio':
      return <Studio />
    case '/hardware':
      return <Hardware />
    case '/evidence':
      return <Evidence />
    default:
      return <Overview />
  }
}

export function App() {
  return (
    <UiProvider>
      <LiveProvider>
        <Shell>
          <Router />
        </Shell>
      </LiveProvider>
    </UiProvider>
  )
}
