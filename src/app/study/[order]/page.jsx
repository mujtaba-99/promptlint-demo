import { notFound } from 'next/navigation'
import StudyApplication from '../../../study/StudyApplication.jsx'
import { protocol, studyEntry, studyLinkCount, studyOrder } from '../../../lib/study/protocol.js'

export function generateStaticParams() {
  return Array.from({ length: studyLinkCount }, (_, i) => ({ order: String(i + 1) }))
}

export const dynamicParams = false

export default async function StudyPage({ params }) {
  const entry = studyEntry((await params).order)
  if (!entry) notFound()
  const replay = process.env.STUDY_REPLAY_ENABLED === 'true' && process.env.NEXT_PUBLIC_POSTHOG_KEY
    ? { key: process.env.NEXT_PUBLIC_POSTHOG_KEY, host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com' }
    : null
  const firstCondition = studyOrder(entry.order).conditions[0]
  return <StudyApplication link={entry.link} firstCondition={firstCondition} consent={protocol.consent} consentVersion={protocol.consentVersion} replay={replay} />
}

