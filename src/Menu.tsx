import { type KeyboardEvent, type ReactNode, useState } from 'react'
import { CREDITS } from './credits.ts'

/** Text choices in a column. The mouse and the arrow keys move the same highlight. */
export function Choices({ items }: { items: { label: string; about?: string; onPick: () => void }[] }) {
  const [about, setAbout] = useState(items[0].about)
  const step = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const buttons = [...e.currentTarget.querySelectorAll('button')]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[(at + by + buttons.length) % buttons.length].focus()
  }
  return (
    <nav className="choices" onKeyDown={step}>
      {items.map(({ label, about, onPick }, i) => (
        <button key={label} autoFocus={i === 0} onClick={onPick} onFocus={() => setAbout(about)} onPointerEnter={(e) => e.currentTarget.focus()}>
          {label}
        </button>
      ))}
      {about && <p>{about}</p>}
    </nav>
  )
}

export function Screen({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <main className={`screen ${className}`}>
      <div className="art" />
      {children}
    </main>
  )
}

export function Menu({ onNew, onTraining, onCredits }: { onNew: () => void; onTraining: () => void; onCredits: () => void }) {
  return (
    <Screen className="title">
      <h1>
        Fire
        <br />
        Blow
      </h1>
      <Choices
        items={[
          { label: 'New game', about: 'Police against rioters, alone or in teams.', onPick: onNew },
          { label: 'Training ground', about: 'One rioter, no timer, unlimited ammo.', onPick: onTraining },
          { label: 'Credits', about: 'Everything this game is built with.', onPick: onCredits },
        ]}
      />
    </Screen>
  )
}

export function Credits({ onBack }: { onBack: () => void }) {
  return (
    <Screen className="credits">
      <header>
        <h1>Credits</h1>
        <Choices items={[{ label: 'Main menu', onPick: onBack }]} />
      </header>
      <div className="roll" tabIndex={0}>
        {Object.entries(CREDITS).map(([title, items]) => (
          <section key={title}>
            <h2>{title}</h2>
            <ul>
              {items.map(({ name, role, license, url }) => (
                <li key={name}>
                  {url ? (
                    <a href={url} target="_blank" rel="noreferrer">
                      {name}
                    </a>
                  ) : (
                    <span>{name}</span>
                  )}
                  <span>{license ? `${role} (${license})` : role}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Screen>
  )
}
