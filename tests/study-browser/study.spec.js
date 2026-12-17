import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createStudyDatabase, studyDbResponse } from '../fixtures/study-db.js'
import { hashAccessCode } from '../../src/lib/study/access.js'
import { assignmentFor } from '../../src/lib/study/protocol.js'

let db, api, app, base
test.beforeAll(async () => {
  db = await createStudyDatabase()
  await db.query("insert into study_participants(participant_code,access_code_hash,assigned_order) select 'BROWSER-'||i,$1,i from generate_series(1,8) i", [await hashAccessCode('browser-code')])
  api = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const response = await studyDbResponse(db, 'http://localhost' + req.url, { body })
    res.writeHead(response.status, { 'Content-Type': 'application/json' })
    res.end(await response.text())
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  const port = 3159
  base = 'http://127.0.0.1:' + port
  app = spawn(process.execPath, ['--import', './tests/fixtures/study-provider.mjs',
    './node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    env: { ...process.env, OPENAI_API_KEY: 'test-only', SUPABASE_URL: 'http://127.0.0.1:' + api.address().port,
      SUPABASE_SECRET_KEY: 'test-only', STUDY_REPLAY_ENABLED: 'false', STUDY_ONLY: 'true' },
    stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true,
  })
  await expect.poll(async () => fetch(base + '/study/1').then(r => r.status, () => 0), { timeout: 15000 }).toBe(200)
})

test.afterAll(async () => {
  app?.kill()
  api?.closeAllConnections()
  if (api) await new Promise(resolve => api.close(resolve))
  await db?.close()
})

async function submitSurvey(page, heading, firstCondition = 'A') {
  await expect(page.getByRole('heading', { name: heading })).toBeVisible()
  await expect(page.getByText(/Allow about (three|four) minutes/)).toHaveCount(0)
  const choices = await page.locator('fieldset.study-choice').all()
  const final = heading === 'Compare the two systems'
  expect(choices.length).toBe(final ? 7 : 16)
  for (const field of choices) {
    if (final) {
      const expectedOrder = firstCondition === 'A'
        ? ['inline', 'no_clear_preference', 'chat']
        : ['chat', 'no_clear_preference', 'inline']
      await expect.poll(() => field.getByRole('radio').evaluateAll(radios => radios.map(radio => radio.value))).toEqual(expectedOrder)
      const [firstName, secondName] = firstCondition === 'A'
        ? ['Inline Feedback', 'Chat Feedback']
        : ['Chat Feedback', 'Inline Feedback']
      await expect(field.getByRole('radio').first()).toHaveAccessibleName(firstName + ' (First system)')
      await expect(field.getByRole('radio').last()).toHaveAccessibleName(secondName + ' (Second system)')
      await field.getByRole('radio', { name: 'No clear preference', exact: true }).check()
    } else {
      await field.getByRole('radio', { name: '4', exact: true }).check()
    }
  }
  await page.getByRole('button', { name: 'Submit answers' }).click()
}

test('participant completes both modes and all study stages through the browser', async ({ page, context }) => {
  test.setTimeout(85000)
  expect((await page.request.get(base + '/')).status()).toBe(404)
  expect((await page.request.post(base + '/api/audit', { data: {} })).status()).toBe(404)
  expect((await page.request.get(base + '/study/16')).status()).toBe(200)
  expect((await page.request.get(base + '/study/18')).status()).toBe(200)
  expect((await page.request.get(base + '/study/51')).status()).toBe(404)
  await page.goto(base + '/study/17')
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Study Information and Consent' }).click()
  await expect(page.getByText('Your prompts will be processed by external AI services.', { exact: false })).toBeVisible()
  await page.getByLabel('Participant ID').fill('BROWSER-1')
  const accessCode = page.getByLabel('Access code')
  await expect(accessCode).toHaveAttribute('type', 'text')
  await accessCode.fill('browser-code')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()

  async function finish({ cancel = false } = {}) {
    await page.getByRole('button', { name: "I'm satisfied with my prompt" }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    if (cancel) {
      await page.getByRole('button', { name: 'Keep editing' }).click()
      await expect(page.getByRole('dialog')).toBeHidden()
      await page.getByRole('button', { name: "I'm satisfied with my prompt" }).click()
    }
    await page.getByRole('button', { name: 'Submit final prompt' }).click()
  }
  const inline = page.getByRole('textbox', { name: 'Implementation prompt' })
  await expect(page.getByRole('heading', { name: 'Practice for Inline Feedback' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Leave study' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(page.getByText('PromptLint study', { exact: true })).toHaveCount(0)
  await expect(inline).toBeEditable()
  await expect(page.getByRole('timer')).toBeVisible()
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(0)
  await expect(page.getByText('This is a practice demo.', { exact: false })).toBeVisible()
  const otherTab = await context.newPage()
  await otherTab.goto(base + '/study/17')
  await expect(otherTab.getByRole('textbox', { name: 'Implementation prompt' })).toBeEditable()
  await otherTab.close()
  await inline.fill('Write a shopping list prompt.')
  await expect(page.locator('.lint-mark')).toHaveText('Write a')
  await finish({ cancel: true })
  await expect(page.getByText('Practice complete')).toBeVisible()
  const next = page.getByRole('button', { name: 'Next', exact: true })
  await expect(next).toHaveClass(/\bprimary\b/)
  await next.click()

  await expect(page.getByRole('heading', { name: 'Study room booking' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Inline Feedback Task 1', exact: true })).toBeVisible()
  const taskBrief = page.locator('.study-task-brief')
  await expect(taskBrief).toHaveCSS('user-select', 'none')
  expect(await taskBrief.evaluate(brief => {
    const range = document.createRange()
    range.selectNodeContents(brief)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    const allowed = document.body.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }))
    selection.removeAllRanges()
    return allowed
  })).toBe(false)
  await expect(page.getByRole('heading', { name: /Task \d of 4/ })).toHaveCount(0)
  await expect(inline).toBeEditable()
  await inline.fill('Write a study room prompt.')
  expect(await inline.evaluate(editor => {
    editor.select()
    const allowed = editor.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }))
    editor.setSelectionRange(editor.value.length, editor.value.length)
    return allowed
  })).toBe(true)
  const mark = page.locator('.lint-mark')
  await expect(mark).toHaveText('Write a study room')
  await expect.poll(async () => (await db.query("select count(*)::int n from study_rendered_prompt_versions where prompt='Write a study room prompt.'")).rows[0].n).toBe(1)
  const bounds = await mark.boundingBox()
  const tooltip = page.getByRole('tooltip')
  await page.mouse.move(bounds.x + 2, bounds.y + bounds.height / 2)
  const hoverQuestions = tooltip.getByText('What actions should users be able to take?', { exact: true })
  await expect(hoverQuestions).toHaveCount(2)
  await expect(tooltip.getByText(/^(Ambiguity|Incompleteness|Inconsistency)$/)).toHaveCount(0)
  await page.mouse.move(bounds.x + bounds.width - 2, bounds.y + bounds.height / 2)
  await expect(hoverQuestions).toHaveCount(2)
  await expect.poll(async () => (await db.query("select highlights_opened, hover_events::integer from study_inline_highlight_engagement where stage=1")).rows[0]).toEqual({ highlights_opened: 2, hover_events: 1 })
  const feedbackPath = '**/api/study/17/feedback'
  await page.route(feedbackPath, route => route.abort())
  await inline.fill('Write a study room prompt. Add a rule.')
  await expect(mark).toHaveText('Write a study room')
  await inline.fill('Edit a study room prompt. Add a rule.')
  await expect(mark).toHaveText('a study room')
  await inline.fill('Write a study room prompt. Add a rule.')
  await expect(mark).toHaveText('a study room')
  await page.unroute(feedbackPath)
  await inline.fill('Write a study room prompt. Review the rule.')
  await expect(mark).toHaveCount(0)
  await inline.fill('Write a study room prompt.')
  await expect(mark).toHaveText('Write a study room')
  const firstDeadline = (await db.query('select deadline_at from study_attempts where stage=1')).rows[0].deadline_at
  await page.reload()
  await expect(inline).toHaveValue('Write a study room prompt.')
  expect((await db.query('select deadline_at from study_attempts where stage=1')).rows[0].deadline_at).toEqual(firstDeadline)
  await finish()

  await expect(page.getByRole('heading', { name: 'Library borrowing' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Inline Feedback Task 2' })).toBeVisible()
  await expect(inline).toBeEditable()
  await inline.fill('Write a library borrowing prompt.')
  await finish()

  await expect(page.getByRole('heading', { name: 'Inline Feedback questionnaire' })).toBeVisible()
  await expect(page.locator('select.study-input')).toHaveCount(0)
  await expect(page.locator('.study-options--workload').first().getByRole('radio')).toHaveCount(7)
  await submitSurvey(page, 'Inline Feedback questionnaire')

  const chat = page.getByRole('textbox', { name: 'Prompt message' })
  async function send(prompt, expectedReply = 'No open decisions in this prompt.') {
    await expect(chat).toBeEditable()
    await chat.fill(prompt)
    await page.getByRole('button', { name: 'Ask for feedback', exact: true }).click()
    await expect(page.getByText(expectedReply, { exact: true })).toBeVisible()
    await expect(page.locator('.chat-bubble.user').last()).toHaveText(prompt)
    await expect(chat).toHaveValue(prompt)
  }
  await expect(page.getByRole('heading', { name: 'Practice for Chat Feedback' })).toBeVisible()
  await expect(page.getByRole('timer')).toBeVisible()
  await expect(chat).toHaveValue('')
  await send('Write a shopping list application.', 'What should users be able to do with a list item?')
  const practiceReply = page.locator('.chat-bubble.assistant')
  await expect(practiceReply.getByText('Managing list items', { exact: true })).toBeVisible()
  await expect(practiceReply.getByText(/^(Ambiguity|Incompleteness|Inconsistency)$/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Next', exact: true }).click()

  await expect(page.getByRole('heading', { name: 'Event registration' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Chat Feedback Task 1' })).toBeVisible()
  await send('Write an event registration prompt.')
  await page.reload()
  await expect(chat).toHaveValue('Write an event registration prompt.')
  await expect(page.locator('.chat-bubble.user')).toHaveText('Write an event registration prompt.')
  await chat.fill('This revised draft was never sent.')
  await page.getByRole('button', { name: "I'm satisfied with my prompt" }).click()
  await expect(page.getByLabel('Final prompt preview')).toHaveText('This revised draft was never sent.')
  await expect(page.getByLabel('Final prompt preview')).toHaveCSS('color', 'rgb(24, 34, 48)')
  await expect(page.getByText('The draft in the message box will not be submitted.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Submit final prompt' }).click()

  await expect(page.getByRole('heading', { name: 'Bill splitting' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Chat Feedback Task 2' })).toBeVisible()
  await send('Write a bill splitting prompt.')
  await page.getByRole('button', { name: "I'm satisfied with my prompt" }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await db.exec("update study_attempts set deadline_at=clock_timestamp() where stage=6")
  await expect(page.getByRole('heading', { name: 'Chat Feedback questionnaire' })).toBeVisible({ timeout: 10000 })
  await expect(page.getByRole('dialog')).toBeHidden()
  await submitSurvey(page, 'Chat Feedback questionnaire')
  await expect(page.getByLabel('What worked well and what did not work well when using Inline Feedback?')).toBeVisible()
  await submitSurvey(page, 'Compare the two systems')
  await expect(page.getByRole('heading', { name: 'Study complete' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Study complete' })).toBeVisible()
  const rows = (await db.query('select final_prompt, submission_mode from study_trial_metrics where assigned_order=1 order by task_position')).rows
  expect(rows).toEqual([
    { final_prompt: 'Write a study room prompt.', submission_mode: 'manual' },
    { final_prompt: 'Write a library borrowing prompt.', submission_mode: 'manual' },
    { final_prompt: 'This revised draft was never sent.', submission_mode: 'manual' },
    { final_prompt: 'Write a bill splitting prompt.', submission_mode: 'timeout' },
  ])
})

const taskNames = { 4: 'Bill splitting', 5: 'Study room booking', 6: 'Library borrowing', 7: 'Event registration' }
for (let order = 2; order <= 8; order++) {
  test('participant can complete assigned browser order ' + order, async ({ page }) => {
    test.setTimeout(60000)
    const link = order === 2 ? 50 : order + 8
    await page.goto(base + '/study/' + link)
    await page.getByLabel('Participant ID').fill('BROWSER-' + order)
    await page.getByLabel('Access code').fill('browser-code')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    const { stages } = assignmentFor(order)
    for (const stage of stages) {
      if (stage.kind === 'survey') {
        await submitSurvey(page, stage.survey === 'final' ? 'Compare the two systems'
          : (stage.condition === 'A' ? 'Inline Feedback' : 'Chat Feedback') + ' questionnaire', stages[0].condition)
        continue
      }
      const inline = stage.condition === 'A'
      const editor = page.getByRole('textbox', { name: inline ? 'Implementation prompt' : 'Prompt message' })
      await expect(page.getByRole('heading', { name: stage.kind === 'demo' ? 'Shopping list application' : taskNames[stage.taskNumber] })).toBeVisible()
      await expect(editor).toBeEditable()
      if (stage.kind === 'demo') {
        await page.getByRole('button', { name: 'Next', exact: true }).click()
        continue
      }
      const prompt = 'Create a prompt for ' + taskNames[stage.taskNumber] + '.'
      await editor.fill(prompt)
      if (!inline) {
        await page.getByRole('button', { name: 'Ask for feedback', exact: true }).click()
        await expect(page.getByText('No open decisions in this prompt.')).toBeVisible()
      }
      await page.getByRole('button', { name: "I'm satisfied with my prompt" }).click()
      await expect(page.getByLabel('Final prompt preview')).toHaveText(prompt)
      await page.getByRole('button', { name: 'Submit final prompt' }).click()
    }
    await expect(page.getByRole('heading', { name: 'Study complete' })).toBeVisible()
    const { rows } = await db.query('select task_number, condition from study_trial_metrics where assigned_order=$1 order by task_position', [order])
    expect(rows).toEqual(stages.filter(stage => stage.kind === 'task').map(stage => ({ task_number: stage.taskNumber, condition: stage.condition })))
  })
}

