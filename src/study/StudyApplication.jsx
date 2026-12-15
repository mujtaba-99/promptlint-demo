'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Accordion, Button, Card, Checkbox, Input } from '../components/ui/study-controls.jsx'
import StudyAttempt from './StudyAttempt.jsx'
import StudySurvey from './StudySurvey.jsx'
import { clearLocal, clearStudyCache, getLocal, setLocal, studyEventBatchSize, studyFetch } from './transport.js'
import { useStudyReplay } from './replay.js'

export default function StudyApplication(props) {
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { retry: false, staleTime: 0 }, mutations: { retry: false },
  } }))
  return <QueryClientProvider client={client}><StudyFlow {...props} /></QueryClientProvider>
}

function StudyFlow({ link, consent, consentVersion, replay }) {
  const [tab, setTab] = useState(null)
  const client = useQueryClient()
  const queryKey = ['study', link, tab]
  const path = '/api/study/' + link
  useEffect(() => {
    let id = crypto.randomUUID()
    try {
      const key = 'promptlint:study-tab'
      if (performance.getEntriesByType('navigation')[0]?.type === 'reload') id = sessionStorage.getItem(key) || id
      sessionStorage.setItem(key, id)
    } catch { /* The server lease still protects against concurrent writes. */ }
    setTab(id)
  }, [])
  const command = useCallback(async body => (await studyFetch(path, tab, body)).json(), [path, tab])
  const query = useQuery({
    queryKey, enabled: Boolean(tab),
    queryFn: async ({ signal }) => {
      try { return await (await studyFetch(path, tab, undefined, signal)).json() }
      catch (error) { if (error.status === 401) return null; throw error }
    },
    refetchInterval: query => query.state.data?.status === 'active' ? 5000 : false,
    refetchIntervalInBackground: true,
  })
  const state = query.data
  const update = useCallback(result => {
    if (!result?.id) return
    client.setQueryData(['study', link, tab], previous => {
      if (previous?.id === result.id && (previous.stageIndex > result.stageIndex ||
        (previous.stageIndex === result.stageIndex && Date.parse(previous.serverTime) > Date.parse(result.serverTime)))) return previous
      return result
    })
  }, [client, link, tab])
  const login = useMutation({ mutationFn: async body => {
    await client.cancelQueries({ queryKey })
    return command({ action: 'login', ...body, consentVersion })
  }, onSuccess: update })
  const exit = useMutation({ mutationFn: () => command({ action: 'logout' }), onSuccess: () => {
    clearStudyCache(state?.id)
    client.cancelQueries({ queryKey })
    client.setQueryData(queryKey, null)
  } })
  const start = useMutation({ mutationFn: stage => command({ action: 'start', stage }), onSuccess: update })
  const startKey = useRef()
  const stage = state?.stage
  const active = state?.status === 'active'
  const stageIndex = state?.stageIndex
  const attemptId = state?.attempt?.id

  useEffect(() => {
    if (!active || state.readOnly || !['demo', 'task'].includes(stage?.kind) || attemptId) return
    const key = state.id + ':' + stageIndex
    if (startKey.current === key) return
    startKey.current = key
    start.mutate(stageIndex)
  }, [active, attemptId, stage?.kind, stageIndex, state?.id, state?.readOnly])
  useEffect(() => {
    if (!state && query.isSuccess) startKey.current = undefined
    if (state?.status === 'complete') clearStudyCache(state.id)
  }, [state, query.isSuccess])
  useEffect(() => {
    if (!active || state.readOnly) return
    for (let i = 0; i < stageIndex; i++) {
      const key = 'promptlint:study:' + state.id + ':' + i
      const savedAttempt = getLocal(key + ':attempt')
      const draft = getLocal(key + ':draft')
      const events = getLocal(key + ':events') || []
      if (savedAttempt && events.length) (async () => {
        for (let offset = 0; offset < events.length; offset += studyEventBatchSize) {
          const batch = events.slice(offset, offset + studyEventBatchSize)
          await command({ action: 'event', attemptId: savedAttempt.id, events: batch })
          const sent = new Set(batch.map(event => event.id))
          const pending = (getLocal(key + ':events') || []).filter(event => !sent.has(event.id))
          if (pending.length) setLocal(key + ':events', pending)
          else clearLocal(key + ':events')
        }
      })().catch(() => {})
      if (savedAttempt?.condition !== 'A' || !draft?.revision) continue
      command({ action: 'incident', kind: 'offline_draft_recovery', attemptId: savedAttempt.id, revision: draft.revision })
        .then(() => clearLocal(key + ':draft'))
        .catch(() => {})
    }
  }, [active, state?.readOnly, state?.id, stageIndex, command])
  useStudyReplay(active && !state.readOnly && Boolean(tab), state, replay, command)

  return <main className="app-shell study-shell">
    {active && <header className="study-top">
      <Button type="button" variant="ghost" disabled={exit.isPending} onClick={() => exit.mutate()}>Sign out</Button>
    </header>}
    {exit.error && <p className="banner error" role="alert">{exit.error.message}</p>}
    {state?.status === 'withdrawn' ? <Card className="study-centered"><h1>You have left the study</h1><p>Thank you for your time.</p></Card>
      : state?.status === 'complete' ? <Card className="study-centered"><h1>Study complete</h1><p>Your responses have been saved. Thank you for taking part.</p>
        <Button type="button" variant="outline" disabled={exit.isPending} onClick={() => exit.mutate()}>Sign out</Button></Card>
      : !state && query.isError && query.error.status === 403 ? <Card className="study-centered study-replay-block">
        <h1>Check your study link</h1><p>{query.error.message}</p><Button type="button" variant="outline" onClick={() => exit.mutate()}>Sign out</Button>
      </Card>
      : !state && (query.isPending || !tab) ? <p className="loading" role="status">Loading the study…</p>
      : !state ? <StudyLogin consent={consent} login={login} error={query.error} />
      : <>
        {query.isError && <p className="banner error" role="status">Connection interrupted. The task timer continues.</p>}
        {state.readOnly && <p className="banner" role="status">This study is open in another tab or device. Close that page to continue here.</p>}
        {stage?.kind === 'survey'
          ? <StudySurvey key={state.id + ':' + stageIndex} state={state} command={command} update={update} />
          : <StudyAttempt key={state.id + ':' + stageIndex} state={state} command={command} update={update}
              path={path} tab={tab} refresh={query.refetch} starting={start.isPending} startError={start.error}
              retryStart={() => start.mutate(stageIndex)} />}
      </>}
  </main>
}

function StudyLogin({ consent, login, error }) {
  const [accepted, setAccepted] = useState(false)
  function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    login.mutate({ participant: form.get('participant'), accessCode: form.get('accessCode'), consent: accepted })
  }
  return <Card className="study-centered study-replay-block">
    <h1>PromptLint study</h1>
    <p>Enter the participant ID and access code you received.</p>
    <form className="study-form" onSubmit={submit}>
      <label>Participant ID<Input name="participant" maxLength={40} autoComplete="off" required /></label>
      <label>Access code<Input name="accessCode" type="text" maxLength={128} autoComplete="off" spellCheck={false} autoCapitalize="none" required /></label>
      <Accordion title={consent.title}>{consent.paragraphs.map(text => <p key={text}>{text}</p>)}</Accordion>
      <div className="study-consent"><Checkbox id="study-consent" checked={accepted} onCheckedChange={value => setAccepted(value === true)} />
        <label htmlFor="study-consent">{consent.checkbox}</label></div>
      {(login.error || error) && <p className="banner error" role="alert">{(login.error || error).message}</p>}
      <Button type="submit" disabled={!accepted || login.isPending}>{login.isPending ? 'Signing in…' : 'Continue'}</Button>
    </form>
  </Card>
}

