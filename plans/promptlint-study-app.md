# PromptLint study application implementation plan

This plan records the confirmed researcher decisions and the remaining protocol details in section 12. Preserve the existing inline and chat interfaces, task briefs, model settings, and feedback prompts. Use plain, natural language without em dashes throughout the site.

## 1. Purpose and study protocol

- RQ1: How do inline and chat-style AI systems compare in helping users write complete, consistent and unambiguous software requirements?
- RQ2: How do the two systems compare in terms of user effort and satisfaction?
- Within-subjects study, four distinct tasks per participant, two tasks per condition, no repeated experimental task for a participant.
- Condition A = existing real-time inline feedback; condition B = existing conversational chat feedback.
- T1 Study room booking (`study-room-booking`, task 5), T2 Library borrowing (`library-borrowing`, task 6), T3 Bill splitting (`bill-splitting`, task 4), and T4 Event registration (`event-registration`, task 7). Reuse the existing briefs from `tasks.json`.
- All eight variants share task content, UI, questionnaire content, time rules and study procedures. Only task order and condition block order change. Do not rewrite task briefs or existing feedback prompts without approval.
- Eight participants complete one balanced schedule cycle; additional participants can repeat the eight assignments. This is counterbalancing, not a statistical power justification.
- Presentation source: HAI Project Presentation Mujtaba (4).pdf, slides 12–15. Latest user instructions supersede the presentation's N=6 with an eight-order schedule. Actual recruitment target still needs confirmation.

## 2. Single study application, sixteen entry URLs

Use a single route such as `/study/[order]` with entry links from 1 through 16. Links 1 through 8 use the matching study order. Links 9 through 16 repeat orders 1 through 8 for a second group of participants. The same controller and versioned configuration serve both groups. Example logical configuration:

```json
{
  "protocolVersion": "v4-reviewed-draft",
  "taskDurationSeconds": 600,
  "demoDurationSeconds": 300,
  "orders": {
    "1": {"tasks": ["T1", "T2", "T4", "T3"], "conditions": ["A", "A", "B", "B"]},
    "2": {"tasks": ["T2", "T3", "T1", "T4"], "conditions": ["A", "A", "B", "B"]},
    "3": {"tasks": ["T3", "T4", "T2", "T1"], "conditions": ["A", "A", "B", "B"]},
    "4": {"tasks": ["T4", "T1", "T3", "T2"], "conditions": ["A", "A", "B", "B"]},
    "5": {"tasks": ["T1", "T2", "T4", "T3"], "conditions": ["B", "B", "A", "A"]},
    "6": {"tasks": ["T2", "T3", "T1", "T4"], "conditions": ["B", "B", "A", "A"]},
    "7": {"tasks": ["T3", "T4", "T2", "T1"], "conditions": ["B", "B", "A", "A"]},
    "8": {"tasks": ["T4", "T1", "T3", "T2"], "conditions": ["B", "B", "A", "A"]}
  }
}
```

The server resolves each link to an order from 1–8 and checks it against the order assigned in Supabase. The access code authorizes the participant. Reject a link that resolves to a different order with a message asking the participant to use their assigned URL. An order mismatch leaves the assignment and session untouched. Freeze the assignment and protocol version at session creation. Randomize or preassign recruitment slots independently of participant names and track dropouts and replacement slots. One complete cycle has 32 trials, 16 per condition, four appearances per task and condition, two appearances per task and position, and four participants per starting condition. Learning or carryover effects may still occur.

## 3. Participant flow and state machine

1. Open the assigned URL and enter the participant ID and access code. The same page has the expandable study information and required consent checkbox in section 3.2.
2. Validate the access code and assigned order, then save the participant's consent before collecting task data or starting replay.
3. Proceed directly to the first demo after consent is saved. Demographics are collected separately.
4. First condition instructions followed by interactive practice, maximum five minutes; Next is enabled early.
5. Experimental task position 1: ten-minute countdown; submit early or auto-submit at expiry.
6. Experimental task position 2: same behavior, fresh editor/chat.
7. Post-condition questionnaire for first condition.
8. Second condition instructions followed by interactive practice, maximum five minutes; Next is enabled early.
9. Experimental task positions 3 and 4, each ten minutes.
10. Post-condition questionnaire for second condition.
11. Final comparative questionnaire.
12. Completion page, confirmation that data was saved, stop recording, prevent accidental restart.

Proposed state keys are `login`, `demo_1`, `task_1`, `task_2`, `survey_1`, `demo_2`, `task_3`, `task_4`, `survey_2`, `post_study`, and `complete`, plus `withdrawn` and `abandoned` statuses. Consent is part of the login page. Omit in-app demographics and per-task surveys entirely. Demo maximum is five minutes, with early completion allowed. On expiry, end practice, save demo data separately, and show Next. Start the experimental task timer once the task opens and is ready. Survey durations are guidance only. Save drafts and allow participants to submit when ready. The participant-facing estimate is approximately 60 minutes. Allow for additional time for consent, external demographics, and transitions when scheduling sessions.

Server is authoritative for current step and legal transitions. No skipping stages, reopening submitted tasks, or choosing condition from query parameters. On refresh/login recovery, restore current step. Browser Back must not reopen an editable completed trial. Stage changes must be atomic, idempotent, and recoverable after network failures. No auto-advance until data commit confirmed; show saving/retry state. Separate demo attempts from experimental data.

### 3.1. Shared demo task and instructions (confirmed approach)

Use the same unscored practice scenario in both conditions, independent of the four experimental tasks. Store it once with a stable ID (`DEMO_SHOPPING_LIST`) in the shared task configuration. The scenario below is the selected draft authored for this plan; pilot it before recruitment.

**Practice task: Shopping list application**

> You want to build a simple application to help people keep track of items they need to buy. Users should be able to add items to a shopping list, view their list, mark items as purchased, and remove items they no longer need. Initially, the shopping list is empty. Write a prompt for an AI coding assistant describing the functionality and behavior you want. Make your own decisions about unspecified details. Use the available feedback to refine your prompt.

- Show the same brief, starting state, blank input and goal in both demos. Do not show a model answer or a list of expected ambiguities. Potential practice issues (researcher only) include duplicate items and whether purchased items remain visible.
- Before practice, explain common task goals, submit behavior and the ten-minute experimental task limit. Inline participants type a prompt, hover over highlighted phrases to read feedback, and revise. Chat participants send a prompt, read the response, and send their complete revised prompt. The system reviews the message they just sent, and their last sent message is the final submitted prompt. Explain the existing controls without coaching one condition more than the other. Demonstrate the shared satisfaction button and confirmation dialog (section 4.2), and allow participants to practice using them.
- Each demo has up to five minutes for instructions and interactive practice combined; Next is available early. On expiry stop practice and show Next. Start the second demo with a fresh blank input/history; do not carry over practice content or feedback. Store practice logs separately from scored trials. Repeating the same scenario may make the second practice easier; condition order is counterbalanced and practice is excluded from RQ1/RQ2 trial metrics.

### 3.2. Study information and consent

On the access-code page, show the full text in an accordion titled **Study Information and Consent**. Place the required, unchecked checkbox below it. Validate the access code and assigned order before saving the consent record with its version and server timestamp. Continue to the first demo only after consent is saved. Start replay after consent is recorded and the participant has left the access-code page.

> This study explores how people use AI-based tools to write software requirements.
>
> You will use two AI systems, complete four prompt-writing tasks and answer short questionnaires. The session will take approximately 60 minutes.
>
> Your prompts, AI responses, interaction logs, questionnaire responses and recordings of your activity within the study website will be collected for research purposes. Your data will be associated with a participant ID rather than your name. Your prompts will be processed by external AI services.
>
> Please do not enter personal or sensitive information. Participation is voluntary, and you may stop at any time without penalty.

**Checkbox label:** I have read the information above and voluntarily agree to participate, including the recording of my interactions within the study application.

## 4. Timer, autosave and recovery

- Each experimental attempt starts automatically when the assigned task is opened and ready (task brief and usable editor/chat have loaded). Do not add a separate Start button. Reading the brief after the task is ready counts toward the ten minutes; loading before readiness does not. Create the deadline once via an idempotent server start operation; retries and reloads must reuse it.
- Server stores immutable `started_at`, `deadline_at = started_at + 600s`; frontend computes countdown from server time/deadline, not a decrementing counter that resets on reload. Re-sync on refresh, focus and reconnect. Use monotonic elapsed time for display between syncs.
- Local storage or IndexedDB caches latest non-sensitive task draft and pending events, namespaced by session and attempt. Never store access code, auth secrets or unnecessary personal data in local storage. Supabase is canonical; recover from DB if browser storage cleared or device changed. Clear draft cache on completion/logout/withdrawal, and prevent cross-participant recovery.
- Persist current prompt, chat history, inline findings, survey drafts and current step. For inline prompt changes, update the local draft backup immediately and debounce Supabase saves (suggested initial debounce: 500 ms, independent of the existing feedback debounce). Flush pending saves on blur, manual submission and navigation where possible; queue failed writes for retry. Do not rely on unload requests succeeding. Respect server deadlines and revision ordering during recovery. Use revision numbers and idempotency keys to avoid duplicate or stale saves. Show saved/saving/offline status.
- Confirmed: timer runs during refresh, tab switching, model latency and disconnect. At zero, freeze edits, cancel/ignore late feedback for the UI, submit last authorized draft; record timeout and whether final draft recovery was incomplete. Server enforces deadline even if JS is disabled or laptop sleeps; expired attempts finalized on resume or a server job. Offline edits after deadline must not silently count; log technical incidents and agree on grace/recovery policy before study.
- Manual submit commits exact final prompt and timestamp, ends timer, prevents double submission. Manual submission requires the shared confirmation dialog specified in section 4.2. In chat, manual submission and timeout use the last user message successfully persisted before the deadline, never the entire transcript or an assistant message. See section 4.1 for exact rules.
- Prevent concurrent active editing in multiple tabs/devices (lock/lease or conflict warning); never reset attempt on refresh. Test both reload and browser crash.
- Completion time = server accepted submission time minus start, capped at 600s for timeout, with separate actual save/finalization time. Record timeouts separately; record API waiting durations separately; do not subtract overlapping requests as if independent. Do not treat timed-out trials as naturally completed at 600s in analysis without qualification.

### 4.1. Confirmed final-prompt and timeout behavior

- Inline: manual submit freezes the exact current prompt after a successful save; at timeout use the latest eligible server-persisted prompt revision. No forced extra audit or model call.
- Chat: the final prompt is exactly the last sent user message persisted by the backend before submission/deadline, even if the assistant reply failed, is still streaming or has not arrived. Store its message ID and exact content in `task_attempts`. Never use an assistant response, concatenate chat history, or silently substitute an earlier message that looks more complete. An unsent composer draft is recovered after refresh but is not a sent user message and is excluded from the final submission.
- Explain this clearly in chat instructions and practice: the final sent user message should be the complete implementation prompt, not a question about feedback. Show the exact last user message designated for submission in the confirmation dialog (section 4.2). Do not add a separate editable final prompt field or require an additional model-generated prompt. A user may send a consolidated final prompt before submission; sending is an ordinary logged chat action under existing rules. If the last message is just a clarification question, still save it exactly and flag it for analysis without changing it. Flagging is researcher-side only, not a rejection or extra assistance.
- If no eligible prompt/message exists, save an empty final prompt and explicit `no_prompt_submitted` flag; do not invent content or block expiry. Record manual/timeout submission independently from missing-content status. Treat no submission as missing/empty outcome under the prespecified analysis rules.
- At 600 seconds, automatically freeze and finalize using the applicable rule; do not wait for a pending LLM response. Save late responses with their actual timestamp/status if available, but never show them as post-deadline assistance or mutate the final prompt. Expiry is determined server-side and finalization is idempotent. If the browser is closed, finalize on next recovery or scheduled server processing using the original deadline. Preserve all eligible saved content and log any loss due to offline/network conditions.
- Time continues during reload, closure, disconnection, API latency and retries. On reconnect, check deadline before rendering editable controls. Time limit is a maximum, not a required duration.
- Research caveat: last-message-only scoring may disadvantage conversational users who refine requirements across several turns without restating them. Clear instructions and practice mitigate this; preserve full chat history for separate exploratory analysis, but do not use it to silently alter the primary final-prompt artifact.

### 4.2. Shared, low-emphasis final submission control (confirmed)

- Both experimental interfaces and both interactive demos use the same shared completion control, labeled **“I'm satisfied with my prompt”**. In chat this refers to the last sent user message; in inline it refers to the current editor contents. Keep it in a consistent location near the task controls, visually secondary to ordinary writing/feedback controls: neutral outline or quiet secondary button, no bright accent, pulsing animation, sticky promotional banner, or premature completion suggestion. Keep sufficient contrast, keyboard accessibility and a visible focus state.
- Clicking the button opens a confirmation dialog; it does not submit, stop the timer, or advance the study. Dialog title: **“Finish this task?”**. Body: “Are you sure you want to submit your final prompt? You won't be able to edit it after submitting.” In chat also display “Your last sent message will be submitted.” Show the exact eligible prompt in a read-only, scrollable preview in both conditions. In inline, flush the current draft when confirming; in chat, never include unsent composer text. If an unsent chat draft exists, explicitly indicate that it will not be submitted, without adding a new prompt editor.
- Dialog actions: **“Keep editing”** (safe default focus; closes without changing prompt, progress or deadline) and **“Submit final prompt”** (commits once, then advances only after successful save). Escape/dismiss behaves as Keep editing. Disable repeated confirmation while saving; recover and retry safely on failure. Do not require additional AI feedback before submission. No extra quality assessment or coaching is introduced by this control.
- The timer continues while the dialog is open. At the deadline, close the dialog, freeze editing and automatically submit according to section 4.1; never wait for confirmation or extend time. Server-side submission is idempotent if confirmation and timeout race.
- Include the same button, dialog and submission behavior in both shopping-list demos so participants can practice finishing a task. A confirmed practice submission saves only practice data, ends practice editing, and shows Next; it does not start the next task automatically. Preserve the existing early Next option and five-minute maximum. Explain the control neutrally in both demo instructions; do not require participants to submit early in experimental tasks.
- Log `completion_control_clicked`, `submission_confirmation_cancelled`, and `submission_confirmation_accepted` with attempt ID, practice flag and timestamps, without prompt text in analytics properties. Keep actual submission and timeout events separate. These events are proposed implementation details, not additional questionnaire measures.

## 5. Preserve the two experimental systems

A / Inline: existing prompt editor, automatic audit on pause, exact-span highlighting, hover feedback. B / Chat: existing chat interaction with user-initiated messages and conversation history. Use identical task briefs, instructions, timers, submission rules, survey forms and logging coverage. Reuse existing components rather than rebuilding them unless needed for study integration.

Freeze the model provider, settings, system prompts, feedback format, audit debounce, history strategy, and app version for each condition before data collection. Keep the current setup: inline uses `gpt-6-luna` with reasoning `none` for highlights and `medium` for details, with a 200 ms pause before requesting highlights. Chat uses `gpt-6.1-terra` with reasoning `high`. Evaluate the two complete systems. Disable uncontrolled engine selection, model fallback, feature flags and system prompt editing in the participant UI. Retain researcher-only test settings in a separate pilot environment.

Inline audits reference a specific draft revision. Supabase keeps a single current draft for recovery. Archive the exact prompt in the research history when its highlights appear. Empty, failed, and stale audits create no prompt snapshots. Record feedback openings separately. Save the final submitted prompt separately, with no additional audit.

Each chat model request includes only the user message sent on that turn and the task context. Earlier user messages and assistant replies stay visible in order and are saved for recovery and research. The server does not send the transcript to the model. Preserve the existing streaming behavior and log model request IDs, response IDs, and failures.

For either condition, log the initial model failure and retry it automatically once using the same prompt version or chat message. If the automatic retry fails, show a Retry button. The participant initiates any further attempt. Log each attempt with a new request ID linked to the original prompt version or message. In chat, retry the same message without adding another user message. The timer continues through failures and retries.

## 6. Supabase data model (proposed logical schema)

Use UUID primary keys, foreign keys, UTC `timestamptz`, constraints, server-generated times, indexed foreign keys and migrations. Exact table names may adapt to existing repository schema; preserve separation of inline and chat as requested. No manual participant matching.

| Table | Essential fields / relationships |
|---|---|
| `participants` | `id`, unique `participant_code`, `access_code` or legacy `access_code_hash`, `assigned_order`, `status`, `created_at` |
| `study_sessions` | `id`, `participant_id` FK, `protocol_version`, assignment snapshot JSON, `current_step`, `status`, `started_at`, `completed_at`, `last_seen_at` |
| `participant_auth_sessions` | hashed opaque token, participant/session FK, expiry, revoked_at; do not expose to browser DB client |
| `consent_records` | session FK, consent form version, server acceptance timestamp for the combined study and recording agreement |
| `task_attempts` | session FK, task ID/version, position, condition, practice flag, started/deadline/submitted times, status, final_prompt, final_inline_version_id or final_chat_message_id FK as applicable, no_prompt_submitted, submission_mode, completion_time_ms, timed_out, iteration counts, termination reason |
| `inline_prompt_versions` | attempt FK, version number, exact text, saved_at, event id, draft/final marker |
| `inline_audit_requests` | attempt FK, prompt version FK, request ID, requested/received times, model/config version, status, response JSON/text, latency, error, rendered flag, stale/cancelled flag |
| `inline_feedback_events` | attempt/audit FK, issue ID, event kind (shown/hovered/opened/closed), timestamp, client event ID, optional duration |
| `chat_messages` | attempt FK, turn/message sequence, role, text, request ID, timestamps, status; preserve each user and assistant message |
| `chat_requests` | attempt FK, triggering user message FK, response message FK, requested/first-token/completed times, model/config version, status, latency, error, retry relation |
| `chat_drafts` | attempt FK, unsent composer draft, revision, saved_at; recovery only, excluded from final prompt selection |
| `post_condition_responses` | session FK, condition, block number, questionnaire version, answers JSONB, submitted_at; unique session+block |
| `post_study_responses` | session FK, questionnaire version, answers JSONB, submitted_at; unique session |
| `study_events` | session/attempt FK, event ID, event type, client and server timestamps, metadata JSONB |
| `replay_links` | session FK, optional attempt FK, pseudonymous PostHog distinct ID, replay/session IDs, capture status and timestamps; multiple replays per study session possible |
| `technical_incidents` | session/attempt FK, kind, start/end, resolution, researcher notes |
| `researcher_operations` | optional restricted log of seed/reset/revoke/export operations performed via scripts or SQL; no secrets |
| `requirement_quality_ratings` | blinded submission ID, evaluator ID, rubric version, completeness/ambiguity/consistency ratings or coded findings; optional if scoring outside app |

Enforce one active study session per participant unless explicit researcher reset; unique experimental position per session; one response per survey stage; unique message/version/request IDs within attempt. Use transaction/RPC or equivalent for finalization. Store exact task/version and questionnaire/config snapshots or immutable references for reproducibility. Add queryable columns for key metrics; retain JSON payloads for flexible detail. No raw credentials, provider API keys or hidden reasoning traces in research logs.

### Iteration definition (raw counters required; comparable derived metric pending)

Record separate counters rather than pretending all automatic audits equal intentional chat turns:
- Inline: distinct prompt versions with displayed highlights, audits requested, successful audits, and feedback openings. For each rendered highlight request, record the number of findings shown, the number of distinct findings opened by hovering, and repeat hover events. A saved recovery draft does not add a research iteration.
- Chat: user messages sent, successful assistant replies, retries, distinct user messages containing candidate prompts (if coded later); no separate final-prompt editor.
- Shared: final prompt, task duration, time limit reached, submission mode. If comparing an iteration metric, predefine equivalent observable behavior or report condition-specific interaction counts separately. Derived counters must be reconstructible from raw events; store final counts on attempt completion. Exclude practice and failed/retried requests from successful-response counts.

## 7. Authentication and security

Researchers create participant IDs, assign orders 1–8, and set random six-character access codes with letters and digits using Supabase SQL or the provisioning script. Store the codes directly in the restricted participant table and retain support for existing hashed codes. Rate-limit login and use generic failure messages. Authenticate via server and issue secure HTTP-only SameSite session cookies with expiry. Associate authenticated identity with participant UUID. Derive ownership from the authenticated session. Use restricted Supabase access and local provisioning and export scripts for researcher operations. Keep Supabase secret and service-role keys on the server and enforce ownership on every request. Enable RLS, deny participant access to the participant table, and test anonymous and cross-participant access. Keep model credentials on the server, use HTTPS, validate inputs, restrict exports, redact error logs, and separate pilot and production data.

## 8. PostHog session replay and research event tracking

User requested recording screens. Session replay captures supported in-app browser interactions/DOM, not the participant's entire desktop or other apps. Do not promise full video, audio or external screen capture.

- Use the combined study and recording checkbox on the access-code page in section 3.2. Recording covers activity within the study application. Confirm vendor region, retention, deletion, masking, and replay failure procedures before recruitment.
- Start replay only after consent/authentication. Stop on withdrawal, completion and logout. Never capture login/access codes, consent identifiers, admin pages or unnecessary personal data. Keep input masking on by default; explicitly review custom editor masking and sensitive selectors. Unmask research prompt text only if explicitly approved and necessary; full prompt/chat content already exists in Supabase. Keep survey/demographic inputs masked unless approval requires otherwise. Disable unnecessary network body/header capture, console data and automatic capture of sensitive content. Test actual replay before recruitment.
- Use pseudonymous participant UUID or separate research tracking ID as PostHog distinct ID; no name/email/access code. Associate study session ID, condition, task, position, practice flag and protocol version with events. Store replay IDs in Supabase and query/export via Supabase. On participant logout reset tracking identity to prevent mixing sessions on shared browsers.
- Supabase is source of truth for scientific data; PostHog is supplementary observation. Replay may fail due to blockers/network; log capture status, do not silently lose core data. Decide if replay failure requires rescheduling or continuing.
- Events: `study_started`, `stage_started`, `demo_started/completed`, `task_started`, `prompt_saved`, `audit_requested/completed/failed`, `feedback_opened`, `chat_sent/received/failed`, `task_submitted/timed_out`, `survey_started/submitted`, `study_completed`, `study_withdrawn`, technical incidents. Avoid sending full prompt/response content in analytics event properties; use database references. Define visibility/hover event debounce to avoid duplicate analytics.

Official implementation references (verify selected SDK versions):
- https://posthog.com/docs/session-replay/privacy
- https://posthog.com/docs/session-replay/how-to-control-which-sessions-you-record
- https://posthog.com/docs/session-replay/how-to-watch-recordings
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/getting-started/api-keys

## 9. Questionnaires

Use the questionnaire wording, scales, and applicable N/A options in this section. Store them in versioned configuration with stable item IDs, required/optional rules, and response validation. Restore drafts on reload and leave numeric items unanswered until the participant selects a value. Use the same post-condition survey in both conditions and label it with the current condition. Show the comparative survey after both conditions are complete.

### Post-condition (after each two-task block)

Use adapted Raw NASA-TLX with six dimensions: mental demand, physical demand, temporal demand, performance, effort, and frustration. Use a 1–7 scale with labeled endpoints. For performance, 1 means perfect and 7 means failure, so higher values consistently indicate greater workload or worse performance. Store raw responses and compute the unweighted mean. The earlier pilot used 0–100 values in steps of five. Preserve its questionnaire version and analyze scores by scale. See the [NASA instrument overview](https://www.nasa.gov/human-systems-integration-division/nasa-task-load-index-tlx/) and [Hart (2006)](https://doi.org/10.1177/154193120605000909).

Adapted ASQ satisfaction, 1 strongly disagree to 7 strongly agree, optional N/A where appropriate:
- S1 I am satisfied with how easy it was to complete the tasks using this system.
- S2 I am satisfied with the time required to complete the tasks using this system.
- S3 I am satisfied with the assistance provided by this system while completing the tasks.

Custom feedback items, same scale:
- F1 It was easy to locate the part of my prompt that the feedback referred to.
- F2 It was easy to understand the feedback provided by the system.
- F3 The feedback was relevant to the requirements I was writing.
- F4 The feedback interrupted my train of thought while writing.
- F5 It was easy to revisit feedback I had received earlier.
- F6 The feedback helped me identify important requirements I had not considered.
- F7 I am confident that my final prompts communicate my intended functionality.

Satisfaction items are adapted from Lewis (1995), DOI 10.1080/10447319509526110; custom items are not validated scales. If participant did not use feedback, allow N/A for applicable items. Report custom items separately, not as validated aggregate. F4 is negatively worded. No forced satisfaction score for N/A.

### Post-study comparative (once)

Use three labeled choices for each comparison: Inline, No clear preference, and Prompt Chat. The earlier pilot retains its original seven-point comparison. Both questionnaire screens omit suggested completion times.
- C1 Which system helped you write more complete requirements?
- C2 Which system helped you write clearer and less ambiguous requirements?
- C3 Which system helped you identify conflicting requirements more effectively?
- C4 Which system required less mental effort?
- C5 Which system made it easier to revise your prompt?
- C6 Which system allowed you to maintain your train of thought more effectively?
- C7 Which system would you prefer to use for similar tasks in the future?
- O1 What are the main reasons for your preferred system?
- O2 What worked well and what did not work well when using Inline?
- O3 What worked well and what did not work well when using Prompt Chat?

No per-task difficulty question. No demographics questionnaire in the application. Only two post-condition surveys and one post-study survey are included; demographics are collected separately by the researcher.

## 10. Researcher operations via Supabase and exports

Manage participants, assignments, progress, reset and revoke operations, and data review through the Supabase console and restricted SQL queries or local provisioning and export scripts. The provisioning command generates a random six-character access code, sets the researcher-selected order, and returns the entry URL and code for private distribution. Keep access codes out of committed seed files, exports, and research logs. A reset or restart requires an explicit researcher action. Export access remains researcher-only.

Provide CSV/JSON exports: participant/session assignment; task attempts (one row per trial); prompt version histories; separate inline audit/feedback and chat logs; condition and final survey tables; event timings; incidents; replay mapping. Make a separate condition-blind RQ1 export: randomized submission ID, task brief/version and final prompt only; omit condition/order, timestamps, interaction history and replay IDs. Store mapping securely outside evaluator export. Define rubric and evaluator process before scoring. Avoid including credentials or identifiers in analysis exports. Treat capped times as timeouts and aggregate paired condition comparisons at participant level, not independent 32 observations. Support approved withdrawal/deletion in DB, backups and replay vendor data according to retention policy.

## 11. Implementation order and acceptance tests

1. Inspect existing repo, identify framework, existing task definitions, both interfaces, model endpoints, logging, environment and survey code; report gaps before edits.
2. Freeze protocol configuration and assignment tests. Implement DB migrations, seed eight test participants, authenticated participant access and researcher access.
3. Build state machine and stage wrapper around existing interfaces. Implement server deadline, autosave/recovery, legal transitions and idempotent submission.
4. Integrate condition-specific histories, audit/chat telemetry and counters. Implement survey rendering and draft persistence.
5. Integrate consent-aware PostHog replay and technical incident recording. Add SQL queries and local export/provisioning scripts, not an admin UI.
6. Run automated tests and end-to-end dry runs for all eight orders on test data; pilot task timing and questionnaire burden; freeze production configuration.

Required acceptance tests:
- All 16 entry URLs resolve to the correct one of eight study orders. Each sequence has four distinct tasks, with two in each condition. Verify balance programmatically across each group of eight links.
- Wrong code, invalid order, order mismatch and cross-participant API access denied; secrets not shipped to browser; researcher-only operations protected; no participant-accessible admin route.
- Reload during demo, inline editing, chat streaming, both surveys and final screen restores correct state; refresh never extends deadline.
- Both demos display identical shopping-list brief and fresh input; no demo is scored. Task loading does not consume time; once ready, the deadline is created exactly once without a Start button. Surveys remain editable beyond target durations without forced submission. Wrong-order login does not redirect or create/advance a session. Rapid inline edits update local backup immediately and debounce database writes; refresh restores the latest eligible draft without stale overwrites.
- Offline/reconnect, stale audit, duplicate submit, API timeout, multi-tab conflict, browser Back and deadline during model request handled correctly; final prompt matches the latest eligible inline draft or last persisted chat user message, including empty submissions and failed requests.
- In both conditions and demos, the same low-emphasis completion control opens a confirmation dialog; cancelling preserves the prompt and running timer, confirming saves the correct final prompt once, and timeout while the dialog is open auto-submits without confirmation. Demo confirmation ends practice only and shows Next. Verify keyboard/focus behavior and chat unsent-draft exclusion.
- Each record links to correct session/attempt; demo data excluded from analysis; counters match raw logs; questionnaire responses not duplicated and N/A preserved.
- Login requires the combined consent checkbox. A valid access code and matching order produce one versioned consent record before the first demo. Replay starts after recorded consent and excludes the access-code page. Verify identity reset, intact Supabase records when replay fails, and the approved deletion procedure.
- Chat feedback requests include the current user message and task context while saved chat history contains every turn. Simulate two consecutive model failures and verify one automatic retry followed by participant-initiated retry, with unique request IDs and no duplicate chat message.
- Blinded export contains no condition labels/interaction metadata; raw exports reconstruct full chronology; production test data isolated.

## 12. Confirmed decisions and remaining details

### Confirmed researcher decisions

| ID | Decision | Confirmed implementation |
|---|---|---|
| 1 | Chat final prompt | Last sent user message, exactly as stored |
| 2 | Task deadline | Automatically submit latest eligible prompt at 10 minutes |
| 3 | Demo | Instructions followed by interactive practice |
| 4 | Early demo completion | Next enabled before the five-minute maximum |
| 5 | Refresh / browser close | Restore saved state and continue original timer |
| 6 | LLM waiting time | Counts toward task limit |
| 7 | Study order | Researcher manually assigns order 1–8 |
| 8 | Researcher dashboard | None; Supabase console and restricted scripts/SQL |
| 9 | Models | Preserve the existing model for each condition |
| 10 | Demographics | Collected separately, no in-app form |
| 11 | Per-task questionnaire | None; post-condition and post-study only |
| 12 | LLM failure | Log each failure, retry once automatically, then let the participant initiate any further retry |
| 13 | Demo scenario | Same simple shopping-list task for both conditions; fresh unscored practice |
| 14 | Task start | Automatically start when task is opened and ready |
| 15 | Questionnaires | Use the Section 9 wording, scales, and applicable N/A options. No hard deadline or countdown |
| 16 | Incorrect order URL | Reject and ask participant to use assigned URL |
| 17 | Inline autosave | Update one Supabase recovery draft and back it up locally. Archive only prompt versions with displayed highlights |
| 18 | Manual task completion | Subtle shared satisfaction button, confirmation dialog, and identical practice in both demos |
| 19 | Chat model context | Send only the message from the current turn and task context. Store the full conversation for the UI and research |
| 20 | Consent | Use the Section 3.2 wording in an expandable section on the access-code page. Require one checkbox for study participation and recording |
| 21 | Site wording | Use plain, natural language without em dashes |

### Remaining decisions / repository discovery

| ID | Detail | Proposed handling or decision needed |
|---|---|---|
| R3 | Demo materials | Shared shopping-list practice task is specified in section 3.1; inspect existing UI and pilot the instruction coverage and practice duration. |
| R4 | Replay operations | Confirm masking, retention, vendor region, withdrawal and replay failure procedures before recruitment. |
| R6 | Task start and technical incidents | Task opens ready and countdown starts automatically; reading time after readiness counts. Decide how to handle severe outages or researcher-authorized restarts. |
| R7 | Assignment mismatch and recruitment | Reject mismatched URL with instructions to use assigned URL; confirm sample size and dropout/replacement procedure. |
| R8 | Iteration metric | Record raw condition-specific counts now; predefine any shared derived metric before analysis. |
| R10 | Data granularity and deployment | Debounced inline autosave with local backup confirmed; tune the proposed 500 ms save interval, event granularity, hosting/region, browser support, API budgets, backup/retention and production isolation. |

### Handoff instructions for coding agent

Use shared components and one study controller for all sixteen links. Reuse the existing study tasks and feedback interfaces. Implement participant access by study code, server-authoritative timing, durable saves, condition-specific logs, the retry sequence in section 5, and secure Supabase access. Use the Supabase console and restricted scripts for researcher operations. Follow the confirmed protocol and ask the researcher about remaining decisions that affect it. Run the acceptance tests in section 11 plus tests for last-message selection, unsent chat drafts, no user message, expired or failed requests, chat streaming, and early demo exit. Verify the full flow in all eight assignments before recruitment.

The remaining protocol items need confirmation before production data collection.
