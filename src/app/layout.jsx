import '../index.css'

export const metadata = {
  title: 'PromptLint — Clarify before you build',
  description: 'Find ambiguous requirements, inspect model assumptions, and refine implementation prompts.',
}

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>
}
