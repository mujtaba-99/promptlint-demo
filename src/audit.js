export const SAMPLE_PROMPT = `The user enters an email and password and clicks Sign up. Store the password securely. After signup, log the user in. If login fails, show an error. Keep them logged in for some time. Lock the account after too many failed attempts.`
export const SEVERITY = {
  red: {
    label: 'Serious',
    mark: 'bg-red-200 text-red-950 ring-red-400',
    dot: 'bg-red-600',
    chip: 'bg-red-100 text-red-900',
  },
  orange: {
    label: 'Normal',
    mark: 'bg-orange-200 text-orange-950 ring-orange-400',
    dot: 'bg-orange-500',
    chip: 'bg-orange-100 text-orange-950',
  },
  yellow: {
    label: 'Warning',
    mark: 'bg-yellow-200 text-yellow-950 ring-yellow-400',
    dot: 'bg-yellow-400',
    chip: 'bg-yellow-100 text-yellow-950',
  },
}

const RULES = [
  {
    id: 'session-length',
    phrase: 'some time',
    severity: 'red',
    assumption:
      'I am assuming the session lasts 7 days, and that closing the laptop does not log the user out.',
    question:
      'How long should I keep the user logged in? Should inactivity also end the session?',
  },
  {
    id: 'lockout',
    phrase: 'too many failed attempts',
    severity: 'red',
    assumption:
      'I am assuming 5 failed attempts locks the account for 15 minutes.',
    question:
      'How many failed attempts count as too many, and how long should the lock last?',
  },
  {
    id: 'password-storage',
    phrase: 'Store the password securely',
    severity: 'red',
    assumption:
      'I am assuming the password is hashed with bcrypt and the original password is never saved.',
    question:
      'How should I store this password? I am assuming a bcrypt hash. Should short or common passwords be rejected?',
  },
  {
    id: 'error-message',
    phrase: 'show an error',
    severity: 'orange',
    assumption:
      'I am assuming one message, "Invalid credentials," whether the email or the password was wrong.',
    question:
      'What should the error say? Should it reveal whether that email already has an account?',
  },
  {
    id: 'session-kind',
    phrase: 'log the user in',
    severity: 'orange',
    assumption:
      'I am assuming a cookie session starts immediately after signup, with no email verification.',
    question:
      'Should the user be logged in right away, or only after verifying their email? Should I use a cookie or a token?',
  },
  {
    id: 'credentials',
    phrase: 'email and password',
    severity: 'yellow',
    assumption:
      'I am assuming any non-empty email and password are accepted, and each email can be registered once.',
    question:
      'What makes an email or password valid, and can two accounts share an email?',
  },
]

export function auditPrompt(text) {
  const lower = text.toLowerCase()
  const hits = []

  for (const rule of RULES) {
    const start = lower.indexOf(rule.phrase.toLowerCase())
    if (start === -1) continue
    hits.push({
      ...rule,
      start,
      end: start + rule.phrase.length,
      excerpt: text.slice(start, start + rule.phrase.length),
    })
  }

  hits.sort((a, b) => a.start - b.start || b.end - a.end)

  const kept = []
  let cursor = 0
  for (const hit of hits) {
    if (hit.start < cursor) continue
    kept.push(hit)
    cursor = hit.end
  }
  return kept
}
