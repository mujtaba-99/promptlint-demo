import { notFound } from 'next/navigation'
import StudyApplication from '../../../study/StudyApplication.jsx'
import { protocol, studyOrder } from '../../../lib/study/protocol.js'

export function generateStaticParams() {
  return protocol.orders.map(({ order }) => ({ order: String(order) }))
}

export const dynamicParams = false

export default async function StudyPage({ params }) {
  const assignment = studyOrder((await params).order)
  if (!assignment) notFound()
  const replay = process.env.STUDY_REPLAY_ENABLED === 'true' && process.env.NEXT_PUBLIC_POSTHOG_KEY
    ? { key: process.env.NEXT_PUBLIC_POSTHOG_KEY, host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com' }
    : null
  return <StudyApplication order={assignment.order} consent={protocol.consent} consentVersion={protocol.consentVersion} replay={replay} />
}

