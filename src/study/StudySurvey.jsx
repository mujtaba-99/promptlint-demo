'use client'
import { useMutation } from '@tanstack/react-query'
import { Button, Card } from '../components/ui/study-controls.jsx'
import { validatedAnswers } from '../lib/study/protocol.js'
import { useStudyDraft } from './useStudyDraft.js'

export default function StudySurvey({ state, command, update }) {
  const { stage, stageIndex, questions, survey, readOnly } = state
  const draft = useStudyDraft({
    key: 'promptlint:study:' + state.id + ':survey:' + stageIndex,
    serverValue: survey?.answers || {}, serverRevision: survey?.revision || 0, enabled: !readOnly,
    save: async ({ value, revision }) => {
      const saved = await command({ action: 'survey_save', stage: stageIndex, answers: value, revision })
      update(saved)
      return saved.stageIndex === stageIndex && saved.survey?.revision >= revision
    },
  })
  const submit = useMutation({ mutationFn: async () => {
    const entry = await draft.persist()
    return command({ action: 'survey_submit', stage: stageIndex, answers: entry.value, revision: entry.revision })
  }, onSuccess: update })
  const complete = Boolean(validatedAnswers(questions, draft.value, true))
  return <Card className="study-centered study-survey">
    <h1>{stage.survey === 'final' ? 'Compare the two systems' : (stage.condition === 'A' ? 'Inline PromptLint' : 'Prompt Chat') + ' questionnaire'}</h1>
    <p>{stage.survey === 'final' ? 'Allow about four minutes.' : 'Allow about three minutes.'} Take the time you need to answer.</p>
    <form onSubmit={event => { event.preventDefault(); if (complete && !readOnly && !submit.isPending) submit.mutate() }}>
      <fieldset disabled={!draft.ready || readOnly || submit.isPending} className="study-questions study-replay-block">
        {questions.map(item => <SurveyItem key={item.id} item={item} value={draft.value[item.id]}
          onChange={value => draft.change({ ...draft.latest.current.value, [item.id]: value })} />)}
      </fieldset>
      <p className="study-save-status" role="status">{saveText(draft.status)}</p>
      {submit.error && <p className="banner error" role="alert">{submit.error.message}</p>}
      <Button type="submit" disabled={!draft.ready || !complete || readOnly || submit.isPending}>
        {submit.isPending ? 'Saving answers…' : 'Submit answers'}
      </Button>
    </form>
  </Card>
}

export function saveText(status) {
  return { pending: 'Changes waiting to save', saving: 'Saving…', saved: 'Saved', error: 'Save failed. Your changes are kept in this browser.', offline: 'Offline. Your changes are kept in this browser.' }[status]
}

function SurveyItem({ item, value, onChange }) {
  const { id, text, type, na } = item
  if (type === 'text') return <label className="study-survey-text">{text}<textarea className="study-input study-sensitive" rows={3}
    value={value || ''} maxLength={4000} onChange={event => onChange(event.target.value)} /></label>
  if (type === 'tlx') return <label className="study-survey-text">{text}
    <select className="study-input study-sensitive" value={value ?? ''} onChange={event => onChange(Number(event.target.value))}>
      <option value="" disabled>Select a score</option>
      {Array.from({ length: 21 }, (_, i) => {
        const score = i * 5
        const anchor = score === 0 ? (id === 'performance' ? 'Perfect' : 'Very low') : score === 100 ? (id === 'performance' ? 'Failure' : 'Very high') : ''
        return <option key={score} value={score}>{score}{anchor ? ' · ' + anchor : ''}</option>
      })}
    </select>
  </label>
  return <fieldset className="study-choice study-sensitive"><legend>{text}</legend>
    <div className="study-scale-labels">{type === 'comparison'
      ? <><span>Strongly favor Inline</span><span>Both equally</span><span>Strongly favor Chat</span></>
      : <><span>Strongly disagree</span><span>Strongly agree</span></>}</div>
    <div className="study-options">{[1, 2, 3, 4, 5, 6, 7, ...(na ? ['na'] : [])].map(option =>
      <label key={option}><input type="radio" name={id} checked={value === option} onChange={() => onChange(option)} />
        <span>{option === 'na' ? (type === 'comparison' ? 'Unable to judge' : 'N/A') : option}</span></label>)}</div>
  </fieldset>
}

