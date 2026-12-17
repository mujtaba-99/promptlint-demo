'use client'
import { useMutation } from '@tanstack/react-query'
import { Button, Card } from '../components/ui/study-controls.jsx'
import { comparisonChoices, studyConditionLabels, validatedAnswers } from '../lib/study/protocol.js'
import { useStudyDraft } from './useStudyDraft.js'

export default function StudySurvey({ state, command, update }) {
  const { stage, stageIndex, questions, survey, firstCondition } = state
  const draft = useStudyDraft({
    key: 'promptlint:study:' + state.id + ':survey:' + stageIndex,
    serverValue: survey?.answers || {}, serverRevision: survey?.revision || 0, enabled: true,
    save: async ({ value, revision }) => {
      const saved = await command({ action: 'survey_save', stage: stageIndex, answers: value, revision })
      update(saved)
      return saved.stageIndex === stageIndex && saved.survey
        ? { revision: saved.survey.revision, value: saved.survey.answers } : false
    },
  })
  const submit = useMutation({ mutationFn: async () => {
    const entry = await draft.persist()
    return command({ action: 'survey_submit', stage: stageIndex, answers: entry.value, revision: entry.revision })
  }, onSuccess: update })
  const complete = Boolean(validatedAnswers(questions, draft.value, true))
  const [first, neutral, second] = firstCondition === 'B' ? comparisonChoices.toReversed() : comparisonChoices
  const orderedChoices = [
    { ...first, label: first.label + ' (First system)' },
    neutral,
    { ...second, label: second.label + ' (Second system)' },
  ]
  return <Card className="study-centered study-survey">
    <h1>{stage.survey === 'final' ? 'Compare the two systems' : studyConditionLabels[stage.condition] + ' questionnaire'}</h1>
    <form onSubmit={event => { event.preventDefault(); if (complete && !submit.isPending) submit.mutate() }}>
      <fieldset disabled={!draft.ready || submit.isPending} className="study-questions study-replay-block">
        {questions.map(item => <SurveyItem key={item.id} item={item} comparisonOptions={orderedChoices} value={draft.value[item.id]}
          onChange={value => draft.change({ ...draft.latest.current.value, [item.id]: value })} />)}
      </fieldset>
      {submit.error && <p className="banner error" role="alert">{submit.error.message}</p>}
      <Button type="submit" disabled={!draft.ready || !complete || submit.isPending}>
        {submit.isPending ? 'Submitting answers…' : 'Submit answers'}
      </Button>
    </form>
  </Card>
}

function SurveyItem({ item, comparisonOptions, value, onChange }) {
  const { id, text, type, na } = item
  if (type === 'text') return <label className="study-survey-text">{text}<textarea className="study-input study-sensitive" rows={3}
    value={value || ''} maxLength={4000} onChange={event => onChange(event.target.value)} /></label>
  if (type === 'tlx') return <label className="study-survey-text">{text}
    <select className="study-input study-sensitive" value={value ?? ''} onChange={event => onChange(Number(event.target.value))}>
      <option value="" disabled>Select a score</option>
      {Array.from({ length: 21 }, (_, i) => {
        const score = i * 5
        const anchor = score === 0 ? (id === 'performance' ? 'Perfect' : 'Very low') : score === 100 ? (id === 'performance' ? 'Failure' : 'Very high') : ''
        return <option key={score} value={score}>{score}{anchor ? ' (' + anchor + ')' : ''}</option>
      })}
    </select>
  </label>
  const workload = type === 'tlx_7'
  const comparison = type === 'comparison_choice'
  const options = comparison ? comparisonOptions : [1, 2, 3, 4, 5, 6, 7, ...(na ? ['na'] : [])].map(value => ({
    value, label: value === 'na' ? (type === 'comparison' ? 'Unable to judge' : 'N/A') : value,
  }))
  const anchors = workload
    ? (id === 'performance' ? ['Perfect', 'Failure'] : ['Very low', 'Very high'])
    : type === 'comparison' ? ['Strongly favor Inline', 'Both equally', 'Strongly favor Chat']
    : ['Strongly disagree', 'Strongly agree']
  return <fieldset className="study-choice study-sensitive" aria-describedby={comparison ? undefined : 'anchors-' + id}>
    <legend>{text}</legend>
    {!comparison && <div className="study-scale-labels" id={'anchors-' + id}>
      {anchors.map(anchor => <span key={anchor}>{anchor}</span>)}
    </div>}
    <div className={`study-options${comparison ? ' study-options--comparison' : workload ? ' study-options--workload' : ''}`}>
      {options.map(option => <label key={option.value}>
        <input type="radio" name={id} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
        <span>{option.label}</span>
      </label>)}
    </div>
  </fieldset>
}

