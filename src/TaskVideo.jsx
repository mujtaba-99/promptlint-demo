'use client'
import { useEffect, useState } from 'react'

const DURATION = 12000
const EMAIL = 'alex@mail.com'
const PASSWORD_LENGTH = 16

function loop(ms) {
  return ((ms % DURATION) + DURATION) % DURATION
}

function typed(text, t, start, end) {
  if (t < start) return ''
  if (t >= end) return text
  const n = Math.ceil(((t - start) / (end - start)) * text.length)
  return text.slice(0, n)
}

function signupAt(ms) {
  const t = loop(ms)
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
    email = typed(EMAIL, t, emailStart, emailEnd)
    focus = 'email'
  } else if (t < passwordStart) {
    email = EMAIL
    focus = 'password'
  } else if (t < passwordEnd) {
    email = EMAIL
    password = '•'.repeat(Math.ceil(((t - passwordStart) / (passwordEnd - passwordStart)) * PASSWORD_LENGTH))
    focus = 'password'
  } else if (t < pressAt) {
    email = EMAIL
    password = '•'.repeat(PASSWORD_LENGTH)
    focus = 'button'
  } else if (t < loadingAt) {
    email = EMAIL
    password = '•'.repeat(PASSWORD_LENGTH)
    focus = 'button'
    pressing = true
  } else if (t < homeAt) {
    email = EMAIL
    password = '•'.repeat(PASSWORD_LENGTH)
    focus = null
    status = 'Creating account…'
  } else {
    screen = 'home'
    focus = null
  }

  return { kind: 'signup', t, email, password, focus, pressing, status, screen, url: 'pebble.app/signup' }
}

function postAt(ms) {
  const t = loop(ms)
  const typeStart = 900
  const typeEnd = 2600
  const pressAt = 3600
  const postingAt = 4200
  const postedAt = 5400
  const text = 'Hello'
  let focus = 'box'
  let pressing = false
  let status = ''
  let posted = false
  let value = ''

  if (t < typeStart) {
    focus = 'box'
  } else if (t < typeEnd) {
    value = typed(text, t, typeStart, typeEnd)
    focus = 'box'
  } else if (t < pressAt) {
    value = text
    focus = 'button'
  } else if (t < postingAt) {
    value = text
    focus = 'button'
    pressing = true
  } else if (t < postedAt) {
    value = text
    status = 'Posting…'
    focus = null
  } else {
    posted = true
    focus = null
  }

  return { kind: 'post', t, value, focus, pressing, status, posted, url: 'pebble.app/' }
}

function replyAt(ms) {
  const t = loop(ms)
  const typeStart = 1100
  const typeEnd = 3200
  const pressAt = 4200
  const postingAt = 4800
  const postedAt = 6000
  const text = 'Looks good'
  let focus = 'box'
  let pressing = false
  let status = ''
  let posted = false
  let value = ''

  if (t < typeStart) {
    focus = 'box'
  } else if (t < typeEnd) {
    value = typed(text, t, typeStart, typeEnd)
    focus = 'box'
  } else if (t < pressAt) {
    value = text
    focus = 'button'
  } else if (t < postingAt) {
    value = text
    focus = 'button'
    pressing = true
  } else if (t < postedAt) {
    value = text
    status = 'Replying…'
    focus = null
  } else {
    posted = true
    value = ''
    focus = null
  }

  return { kind: 'reply', t, value, focus, pressing, status, posted, url: 'pebble.app/posts/1' }
}

const SCENES = { 1: signupAt, 2: postAt, 3: replyAt }

function formatTime(ms) {
  const total = Math.floor(ms / 1000)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function frameFromLocation() {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('frame')) return null
  const value = Number(params.get('frame'))
  return { elapsed: Number.isFinite(value) ? value : 5000, playing: false }
}

function caret() {
  return <span className="ml-px inline-block h-4 w-px animate-pulse bg-stone-800" />
}

function fieldClass(active) {
  return `mt-1 flex h-9 items-center rounded-md border bg-white px-2 text-sm ${
    active ? 'border-amber-600 ring-2 ring-amber-200' : 'border-stone-300'
  }`
}

function actionClass(scene) {
  return `h-9 rounded-md text-sm font-medium text-white ${
    scene.pressing ? 'scale-95 bg-amber-800' : 'bg-amber-700'
  } ${scene.focus === 'button' ? 'ring-2 ring-amber-300 ring-offset-2' : ''}`
}

function Avatar({ letter }) {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-700 text-xs font-semibold text-white">
      {letter}
    </span>
  )
}

function SignupScreen({ scene }) {
  if (scene.screen === 'home') {
    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
          <p className="text-sm font-semibold text-amber-800">Pebble</p>
          <Avatar letter="A" />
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
    )
  }

  return (
    <form className="mx-auto flex h-full max-w-xs flex-col justify-center px-6" onSubmit={(event) => event.preventDefault()}>
      <p className="text-sm font-semibold tracking-wide text-amber-800">Pebble</p>
      <h3 className="mt-0.5 text-lg font-semibold">Create your account</h3>
      <label className="mt-3 text-xs font-medium text-stone-600" htmlFor="demo-email">Email</label>
      <div id="demo-email" className={fieldClass(scene.focus === 'email')}>
        <span>{scene.email}</span>
        {scene.focus === 'email' && caret()}
      </div>
      <label className="mt-3 text-xs font-medium text-stone-600" htmlFor="demo-password">Password</label>
      <div id="demo-password" className={`${fieldClass(scene.focus === 'password')} tracking-widest`}>
        <span>{scene.password}</span>
        {scene.focus === 'password' && caret()}
      </div>
      <button type="button" className={`mt-4 ${actionClass(scene)}`}>{scene.status || 'Sign up'}</button>
    </form>
  )
}

function PostScreen({ scene }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2.5">
        <p className="text-sm font-semibold text-amber-800">Pebble</p>
        <Avatar letter="A" />
      </div>
      <div className="flex flex-1 flex-col gap-3 px-4 py-3">
        <div className={`rounded-lg border bg-white p-3 ${scene.focus === 'box' ? 'border-amber-600 ring-2 ring-amber-200' : 'border-stone-200'}`}>
          <p className="text-xs font-medium text-stone-500">New post</p>
          <p className="mt-1 min-h-6 text-sm text-stone-900">
            {scene.value || (scene.posted ? '' : <span className="text-stone-400">What's happening?</span>)}
            {scene.focus === 'box' && caret()}
          </p>
        </div>
        <button type="button" className={`self-end px-4 ${actionClass(scene)}`}>{scene.status || 'Post'}</button>
        {scene.posted && (
          <article className="rounded-lg border border-stone-200 bg-white p-3">
            <div className="flex items-center gap-2">
              <Avatar letter="A" />
              <p className="text-sm font-semibold">Alex</p>
              <p className="text-xs text-stone-500">Just now</p>
            </div>
            <p className="mt-2 text-sm text-stone-800">Hello</p>
          </article>
        )}
      </div>
    </div>
  )
}

function ReplyScreen({ scene }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2.5">
        <p className="text-sm font-semibold text-amber-800">Pebble</p>
        <span className="flex items-center gap-2 text-xs text-stone-600">
          Blake
          <Avatar letter="B" />
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-3 overflow-hidden px-4 py-3">
        <article className="rounded-lg border border-stone-200 bg-white p-3">
          <div className="flex items-center gap-2">
            <Avatar letter="A" />
            <p className="text-sm font-semibold">Alex</p>
          </div>
          <p className="mt-2 text-sm text-stone-800">Hello</p>
        </article>
        {scene.posted && (
          <article className="ml-6 rounded-lg border border-stone-200 bg-white p-3">
            <div className="flex items-center gap-2">
              <Avatar letter="B" />
              <p className="text-sm font-semibold">Blake</p>
              <p className="text-xs text-stone-500">Just now</p>
            </div>
            <p className="mt-2 text-sm text-stone-800">Looks good</p>
          </article>
        )}
        {!scene.posted && (
          <div className={`ml-6 rounded-lg border bg-white p-3 ${scene.focus === 'box' ? 'border-amber-600 ring-2 ring-amber-200' : 'border-stone-200'}`}>
            <p className="text-xs font-medium text-stone-500">Reply</p>
            <p className="mt-1 min-h-6 text-sm text-stone-900">
              {scene.value || <span className="text-stone-400">Write a reply</span>}
              {scene.focus === 'box' && caret()}
            </p>
            <button type="button" className={`mt-2 px-4 ${actionClass(scene)}`}>{scene.status || 'Reply'}</button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function TaskVideo({ taskNumber = 1, embedded = false }) {
  const [elapsed, setElapsed] = useState(400)
  const [playing, setPlaying] = useState(true)
  const sceneFor = SCENES[taskNumber] || signupAt

  useEffect(() => {
    const frame = frameFromLocation()
    if (!frame) return
    setElapsed(frame.elapsed)
    setPlaying(frame.playing)
  }, [])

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

  const scene = sceneFor(elapsed)
  const titles = { 1: ['Task 1', 'Signup and login'], 2: ['Task 2', 'Publish a post'], 3: ['Task 3', 'Reply to a post'] }
  const [eyebrow, title] = titles[taskNumber] || titles[1]

  const player = (
    <div className="demo-player w-full overflow-hidden rounded-xl border border-stone-300 bg-stone-900 shadow-md">
      <div className="flex items-center gap-2 bg-stone-800 px-3 py-2 text-xs text-stone-300">
        <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
        <span className="ml-2 truncate rounded bg-stone-700 px-2 py-0.5 text-stone-200">{scene.url}</span>
        <span className="ml-auto flex items-center gap-1 text-red-300">
          <span className={`h-1.5 w-1.5 rounded-full bg-red-500 ${playing ? 'animate-pulse' : ''}`} />
          DEMO
        </span>
      </div>
      <div className="h-72 bg-[#f7f3ea] text-stone-900">
        {scene.kind === 'post' ? <PostScreen scene={scene} /> : scene.kind === 'reply' ? <ReplyScreen scene={scene} /> : <SignupScreen scene={scene} />}
      </div>
      <div className="flex items-center gap-3 bg-stone-800 px-3 py-2 text-xs text-stone-200">
        <button type="button" onClick={() => setPlaying((value) => !value)} className="chrome-btn rounded px-2 py-1 font-medium hover:bg-stone-700">
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" onClick={() => { setElapsed(0); setPlaying(true) }} className="chrome-btn rounded px-2 py-1 hover:bg-stone-700">Replay</button>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-stone-600">
          <div className="h-full bg-amber-400" style={{ width: `${(scene.t / DURATION) * 100}%` }} />
        </div>
        <span className="tabular-nums">{formatTime(scene.t)} / {formatTime(DURATION)}</span>
      </div>
    </div>
  )

  if (embedded) return player

  return (
    <section className="flex min-h-0 flex-col overflow-auto rounded-2xl bg-white shadow-sm">
      <div className="border-b border-stone-200 px-5 py-4">
        <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">{eyebrow}</p>
        <h2 className="mt-1 text-lg font-semibold text-stone-900">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-stone-600">Watch the feature being used, then write a prompt that tells the model how to build it.</p>
      </div>
      <div className="flex flex-1 items-center justify-center bg-stone-100 p-5">{player}</div>
    </section>
  )
}
