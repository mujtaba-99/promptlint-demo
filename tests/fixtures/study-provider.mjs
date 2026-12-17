const realFetch = globalThis.fetch
globalThis.fetch = async (resource, options) => {
  if (!String(resource).startsWith('https://api.openai.com/v1/responses')) return realFetch(resource, options)
  const payload = JSON.parse(options.body)
  const input = JSON.parse(payload.input)
  if (payload.stream) {
    const findings = input.userPrompt === 'Write a shopping list application.' ? [{
      excerpt: 'shopping list', occurrence: 1, type: 'incompleteness', assumption: '',
      topic: 'Managing list items', explanation: 'People may need to change what is on their list.',
      question: 'What should users be able to do with a list item?',
    }] : []
    const data = [{ type: 'response.created', response: { id: 'test-response' } },
      { type: 'response.output_text.delta', delta: JSON.stringify({ findings }) },
      { type: 'response.completed' }]
    return new Response(data.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
  }
  const first = { firstWord: 1, wordCount: 2, type: 'incompleteness' }
  const overlapping = { firstWord: 2, wordCount: 3, type: 'ambiguity' }
  const result = input.targets ? { details: input.targets.map(({ id }) => ({ id, topic: 'User actions', question: 'What actions should users be able to take?' })) }
    : { findings: input.userPrompt === 'Write a study room prompt.' ? [first, overlapping] : input.userPrompt.endsWith('Review the rule.') ? [] : [first] }
  return Response.json({ status: 'completed', id: 'test-inline', output: [{ content: [{ type: 'output_text', text: JSON.stringify(result) }] }] })
}

