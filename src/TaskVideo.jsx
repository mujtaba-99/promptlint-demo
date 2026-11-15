import { useEffect, useState } from 'react'

const DURATION = 12000
const EMAIL = 'alex@mail.com'

function sceneAt(ms) {
  const t = ((ms % DURATION) + DURATION) % DURATION
  const emailStart = 700
  const emailEnd = 2800
  const passwordStart = 3200
  const passwordEnd = 4600
  const pressAt = 5200
  const loadingAt = 5600
  const homeAt = 6800

  let email = ''
  let password = ''
  let focus = 'email'
  let pressing = false
  let status = ''
  let screen = 'signup'

  if (t < emailStart) {
    focus = 'email'
  } else if (t < emailEnd) {
    const n = Math.ceil(((t - emailStart) / (emailEnd - emailStart)) * EMAIL.length)
    email = EMAIL.slice(0, n)
    focus = 'email'
  } else if (t < passwordStart) {
    email = EMAIL
    focus = 'password'
  } else if (t < passwordEnd) {
    email = EMAIL
    const n = Math.ceil(((t - passwordStart) / (passwordEnd - passwordStart)) * 8)
    password = '•'.repeat(n)
    focus = 'password'
  } else if (t < pressAt) {
    email = EMAIL
    password = '•'.repeat(8)
    focus = 'button'
  } else if (t < loadingAt) {
    email = EMAIL
    password = '•'.repeat(8)
    focus = 'button'
    pressing = true
  } else if (t < homeAt) {
    email = EMAIL
    password = '•'.repeat(8)
    focus = null
    status = 'Creating account…'
  } else {
    screen = 'home'
    focus = null
  }

  return { t, email, password, focus, pressing, status, screen, progress: t / DURATION }
}

function formatTime(ms) {
  const total = Math.floor(ms / 1000)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function startingFrame() {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('frame')) return { elapsed: 400, playing: true }
  const value = Number(params.get('frame'))
  return { elapsed: Number.isFinite(value) ? value : 5000, playing: false }
}

export default function TaskVideo() {
  const start = startingFrame()
  const [elapsed, setElapsed] = useState(start.elapsed)
  const [playing, setPlaying] = useState(start.playing)

  useEffect(() => {
    if (!playing) return undefined
    let frame = 0
    let last = performance.now()
    const tick = (now) => {
      const delta = now - last
      last = now
      setElapsed((value) => value + delta)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const scene = sceneAt(elapsed)

  return (
    <section className="flex min-h-0 flex-col overflow-auto rounded-2xl bg-white shadow-sm">
      <div className="border-b border-stone-200 px-5 py-4">
        <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
          Task 1
        </p>
        <h2 className="mt-1 text-lg font-semibold text-stone-900">Signup and login</h2>
        <p className="mt-1 text-sm leading-relaxed text-stone-600">
          Watch the feature being used, then write a prompt that tells the model how to build it.
        </p>
      </div>

      <div className="flex flex-1 items-center justify-center bg-stone-100 p-5">
        <div className="w-full max-w-md overflow-hidden rounded-xl border border-stone-300 bg-stone-900 shadow-md">
          <div className="flex items-center gap-2 bg-stone-800 px-3 py-2 text-xs text-stone-300">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            <span className="ml-2 truncate rounded bg-stone-700 px-2 py-0.5 text-stone-200">
              pebble.app/signup
            </span>
            <span className="ml-auto flex items-center gap-1 text-red-300">
              <span className={`h-1.5 w-1.5 rounded-full bg-red-500 ${playing ? 'animate-pulse' : ''}`} />
              REC
            </span>
          </div>

          <div className="h-64 bg-[#f7f3ea] text-stone-900">
            {scene.screen === 'signup' ? (
              <form className="mx-auto flex h-full max-w-xs flex-col justify-center px-6" onSubmit={(event) => event.preventDefault()}>
                <p className="text-sm font-semibold tracking-wide text-amber-800">Pebble</p>
                <h3 className="mt-0.5 text-lg font-semibold">Create your account</h3>
                <label className="mt-3 text-xs font-medium text-stone-600" htmlFor="demo-email">
                  Email
                </label>
                <div
                  id="demo-email"
                  className={`mt-1 flex h-9 items-center rounded-md border bg-white px-2 text-sm ${
                    scene.focus === 'email' ? 'border-amber-600 ring-2 ring-amber-200' : 'border-stone-300'
                  }`}
                >
                  <span>{scene.email}</span>
                  {scene.focus === 'email' && <span className="ml-px h-4 w-px animate-pulse bg-stone-800" />}
                </div>
                <label className="mt-3 text-xs font-medium text-stone-600" htmlFor="demo-password">
                  Password
                </label>
                <div
                  id="demo-password"
                  className={`mt-1 flex h-9 items-center rounded-md border bg-white px-2 text-sm tracking-widest ${
                    scene.focus === 'password' ? 'border-amber-600 ring-2 ring-amber-200' : 'border-stone-300'
                  }`}
                >
                  <span>{scene.password}</span>
                  {scene.focus === 'password' && <span className="ml-px h-4 w-px animate-pulse bg-stone-800" />}
                </div>
                <button
                  type="button"
                  className={`mt-4 h-9 rounded-md text-sm font-medium text-white ${
                    scene.pressing ? 'scale-95 bg-amber-800' : 'bg-amber-700'
                  } ${scene.focus === 'button' ? 'ring-2 ring-amber-300 ring-offset-2' : ''}`}
                >
                  {scene.status || 'Sign up'}
                </button>
              </form>
            ) : (
              <div className="flex h-full flex-col">
                <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
                  <p className="text-sm font-semibold text-amber-800">Pebble</p>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-700 text-xs font-semibold text-white">
                    A
                  </span>
                </div>
                <div className="px-4 py-4">
                  <p className="text-lg font-semibold">You're logged in</p>
                  <p className="mt-1 text-sm text-stone-600">Signed in as alex@mail.com</p>
                  <div className="mt-4 rounded-lg border border-stone-200 bg-white p-3">
                    <p className="text-xs font-medium text-stone-500">Your feed</p>
                    <p className="mt-1 text-sm text-stone-700">No posts yet. Say hello to someone.</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 bg-stone-800 px-3 py-2 text-xs text-stone-200">
            <button
              type="button"
              onClick={() => setPlaying((value) => !value)}
              className="rounded px-2 py-1 font-medium hover:bg-stone-700"
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => {
                setElapsed(0)
                setPlaying(true)
              }}
              className="rounded px-2 py-1 hover:bg-stone-700"
            >
              Replay
            </button>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-stone-600">
              <div className="h-full bg-amber-400" style={{ width: `${scene.progress * 100}%` }} />
            </div>
            <span className="tabular-nums">
              {formatTime(scene.t)} / {formatTime(DURATION)}
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
