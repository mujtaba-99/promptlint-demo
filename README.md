# PromptLint study

PromptLint compares two ways of giving AI feedback on a software requirements prompt. Inline Feedback highlights issues as a participant writes. Chat Feedback gives feedback on the current message after the participant sends it. Use `/study/1` as the shared sign-in link. Supabase provides each participant's assigned study order. Existing numbered links can also be used to sign in.

## Run locally

1. Install Node.js 22 or later and run `npm ci`.
2. Copy `.env.example` to `.env`. Set `OPENAI_API_KEY` and the URL and secret key for a **pilot** Supabase project. Keep the Supabase secret on the server. Set `STUDY_BASE_URL` to the address participants can reach.
3. Apply the SQL files in [supabase/migrations](supabase/migrations) in filename order through the project's SQL editor.
4. Run `npm run dev`. Provision a pilot participant, then open the printed study link.

```sh
npm run study -- provision P01 1
```

The command prints the participant ID, study link, and six-character access code. Send these privately. After applying migration `202612140003_direct_access_codes.sql`, Supabase stores new codes directly in the restricted `study_participants.access_code` column and continues to support existing hashed codes. Anyone with privileged access to that table can read the new codes. Keep participant-code SQL files private and out of version control. Assign order numbers manually using the [study protocol](study-protocol.json). To provision a complete set of eight test accounts, set `STUDY_ALLOW_PILOT_SEED=true` for a separate pilot project, then run `npm run study -- seed-pilot`.

The original demo remains at `/` and `/baseline` for local testing. Set `STUDY_ONLY=true` on the participant deployment to close the public demo routes and use the assigned study links.

## Study behavior

- The access-code page records consent before practice or replay. Each condition starts with its own copy of the shopping-list practice scenario. The four experimental briefs come from `tasks.json`.
- The server starts each experimental timer once and keeps the same deadline through reloads and disconnections. Manual completion shows a preview and requires confirmation. Timeouts use the latest eligible saved prompt or sent chat message. Expired attempts are finalized when the session next syncs.
- Inline keeps one current draft per attempt for recovery and archives a prompt version for research only when its highlights appear. The final prompt is saved separately. Chat archives each feedback request and reply. Chat receives only the current requested draft. Inline receives the current draft and the data needed to locate its highlights. In study-v5, the same draft stays editable after each request, and the current editor contents become the final prompt.
- Feedback retries once automatically. Further retries require the participant to click Retry. The study collects two condition questionnaires and a final comparison.

Questionnaire versions `study-surveys-v2` and `study-surveys-v3` use an adapted six-item Raw NASA-TLX with visible 1–7 choices. The three satisfaction items are adapted from the [After-Scenario Questionnaire](https://doi.org/10.1080/10447319509526110), and the seven feedback items are specific to this study. The final survey offers Inline Feedback, No clear preference, and Chat Feedback. Earlier pilot responses keep their original formats. The condition results export identifies the workload scale used for each row.

## Replay and deployment

Recording is off by default. Use a test PostHog project to review masking, replay ingestion controls, and regional settings before enabling `STUDY_REPLAY_ENABLED`. Set `NEXT_PUBLIC_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_HOST` before building. The SDK starts after sign-in and recorded consent. It masks prompts, responses and inputs in replay, excludes the entry page, and stops when the participant leaves or completes the study. Supabase holds the research records independently of replay.

Use HTTPS and separate pilot and production projects. Verify PostHog recording and deletion with test accounts and follow the approved retention and withdrawal procedures for Supabase data, backups, and replay. The [study plan](plans/promptlint-study-app.md) tracks the remaining protocol decisions before recruitment. For privacy controls and programmatic capture setup, see the [PostHog replay documentation](https://posthog.com/docs/session-replay/privacy) and [recording controls](https://posthog.com/docs/session-replay/how-to-control-which-sessions-you-record).

## Researcher commands

```sh
npm run study -- revoke P01
npm run study -- reset P01
npm run study -- export data/study-export
```

Revoking blocks access. Resetting allows a fresh session and preserves prior work under its abandoned session record. Exports contain CSV and JSON for task attempts, timing, drafts, model calls, questionnaires, events, incidents, and replay links. The evaluator export uses completed study sessions. The private mapping connects random submission IDs to attempts. Share only the `evaluator` folder with blinded raters. Review participant-written text for self-identification before sharing it.

`study_inline_highlight_engagement` exports one row per rendered inline audit. It reports how many findings appeared, how many the participant opened by hovering, and how many hover events were logged, including repeats. It also lists the findings opened and the hover count for each. If one tooltip groups overlapping findings, one hover can open several findings. The `practice` column marks the practice runs. An opening records tooltip interaction and can occur while feedback details are still loading.

## Verification

```sh
npm test
npm run build
npm run test:study-browser
```

The automated suite runs the migrations and all eight schedules in an embedded PostgreSQL database. The browser test runs the production build with a local test database adapter and mocked model responses. It uses Microsoft Edge by default. Set `STUDY_BROWSER_CHANNEL` to another installed Chromium channel if needed. Run a separate dry run against the hosted pilot database and recording project before inviting participants.
