import { useLoader } from '@react-three/fiber'
import { Component, type ReactNode, useState } from 'react'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MODELS } from './Game.tsx'
import { Match } from './Match.tsx'
import { type Settings, TRAINING } from './match.ts'
import { Credits, Menu } from './Menu.tsx'
import { Setup } from './Setup.tsx'

useLoader.preload(GLTFLoader, MODELS)

class ErrorBoundary extends Component<{ children: ReactNode }, { message?: string }> {
  state: { message?: string } = {}
  static getDerivedStateFromError(error: Error) {
    return { message: error.message }
  }
  render() {
    return this.state.message ? <p className="error">Could not start the game: {this.state.message}</p> : this.props.children
  }
}

export function App() {
  const [screen, setScreen] = useState<'menu' | 'setup' | 'match' | 'training' | 'credits'>('menu')
  const [settings, setSettings] = useState<Settings>()
  const back = () => setScreen('menu')
  const again = () => setScreen('setup')
  const begin = (settings: Settings) => {
    setSettings(settings)
    setScreen('match')
  }
  return (
    <ErrorBoundary>
      {screen === 'menu' && <Menu onNew={again} onTraining={() => setScreen('training')} onCredits={() => setScreen('credits')} />}
      {screen === 'setup' && <Setup last={settings} onBegin={begin} onBack={back} />}
      {screen === 'match' && settings && <Match settings={settings} onAgain={again} onExit={back} />}
      {screen === 'training' && <Match settings={TRAINING} onAgain={again} onExit={back} />}
      {screen === 'credits' && <Credits onBack={back} />}
    </ErrorBoundary>
  )
}
