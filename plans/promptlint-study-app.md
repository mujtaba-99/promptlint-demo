# PromptLint study application — implementation plan

Status: revised implementation plan, with all 18 researcher decisions recorded. Remaining protocol details are explicitly identified in section 12. Do not implement unresolved study-design choices silently. Preserve the existing inline and chat interfaces; inspect the repository before selecting frameworks, components, migration conventions or replacing any existing functionality.

## 1. Purpose and study protocol

- RQ1: How do inline and chat-style AI systems compare in helping users write complete, consistent and unambiguous software requirements?
- RQ2: How do the two systems compare in terms of user effort and satisfaction?
- Within-subjects study, four distinct tasks per participant, two tasks per condition, no repeated experimental task for a participant.
- Condition A = existing real-time inline feedback; condition B = existing conversational chat feedback.
- T1 study room booking; T2 library borrowing; T3 bill splitting; T4 event registration (proposed mapping from presentation order; confirm IDs against existing app).
- All eight variants share task content, UI, questionnaire content, time rules and study procedures. Only task order and condition block order change. Do not rewrite task briefs or existing feedback prompts without approval.
- Eight participants complete one balanced schedule cycle; additional participants can repeat the eight assignments. This is counterbalancing, not a statistical power justification.
- Presentation source: HAI Project Presentation Mujtaba (4).pdf, slides 12–15. Latest user instructions supersede the presentation's N=6 with an eight-order schedule. Actual recruitment target still needs confirmation.

## 2. Single study application, eight entry URLs

Use a single route such as `/study/[order]` with order 1 through 8, not eight copies of the app. Store a versioned JSON configuration in the repository. Example logical configuration:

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

Server validates order 1–8. Each participant has an assigned order in Supabase; URL is a routing hint, never authorization. Reject mismatched URL with a message asking the participant to use their assigned URL. Do not redirect automatically or change the assignment; do not create or advance a session on the wrong route. Freeze actual assignment and protocol version at session creation. Randomize or preassign recruitment slots independently of participant names; track dropouts and replacement slots. With one complete cycle: 32 trials, 16 per condition, each task four times per condition, two times per task-position, four participants per starting condition. Balanced immediate task transitions across the complete schedule do not eliminate all learning or carryover effects.

## 3. Participant flow and state machine

1. Open assigned URL; enter participant ID and access code. No name/email required.
2. Consent / study information before collecting research data or recording. Confirm exact approved consent flow (may be external and recorded as already obtained).
3. No in-app demographic questionnaire; demographics are collected separately. Proceed directly to the first demo after approved consent handling.
4. First condition instructions followed by interactive practice, maximum five minutes; Next is enabled early.
5. Experimental task position 1: ten-minute countdown; submit early or auto-submit at expiry.
6. Experimental task position 2: same behavior, fresh editor/chat.
7. Post-condition questionnaire for first condition.
8. Second condition instructions followed by interactive practice, maximum five minutes; Next is enabled early.
9. Experimental task positions 3 and 4, each ten minutes.
10. Post-condition questionnaire for second condition.
11. Final comparative questionnaire.
12. Completion page, confirmation that data was saved, stop recording, prevent accidental restart.

Proposed state keys: `login`, `consent`, `demo_1`, `task_1`, `task_2`, `survey_1`, `demo_2`, `task_3`, `task_4`, `survey_2`, `post_study`, `complete`, plus `withdrawn` / `abandoned` statuses. Omit in-app demographics and per-task surveys entirely. Demo maximum is five minutes, with early completion allowed. On expiry end practice, save demo data separately and show Next; do not start the experimental task timer automatically. Survey durations are guidance only: no countdown, hard deadline, automatic submission or forced advancement. Save drafts and allow participants to submit when ready. The previous presentation specifies 3 minutes per post-condition and 4 minutes final, giving an estimated 60 minutes before external consent/demographics/transition overhead (not a hard overall session limit). With those extra stages, either reserve more time or adjust the advertised duration.

Server is authoritative for current step and legal transitions. No skipping stages, reopening submitted tasks, or choosing condition from query parameters. On refresh/login recovery, restore current step. Browser Back must not reopen an editable completed trial. Stage changes must be atomic, idempotent, and recoverable after network failures. No auto-advance until data commit confirmed; show saving/retry state. Separate demo attempts from experimental data.

### 3.1. Shared demo task and instructions (confirmed approach)

Use the same unscored practice scenario in both conditions, independent of the four experimental tasks. Store it once with a stable ID (`DEMO_SHOPPING_LIST`) in the shared task configuration. The scenario below is the selected draft authored for this plan; pilot it before recruitment.

**Practice task: Shopping list application**

> You want to build a simple application to help people keep track of items they need to buy. Users should be able to add items to a shopping list, view their list, mark items as purchased, and remove items they no longer need. Initially, the shopping list is empty. Write a prompt for an AI coding assistant describing the functionality and behavior you want. Make your own decisions about unspecified details. Use the available feedback to refine your prompt.

- Show the same brief, starting state, blank input and goal in both demos. Do not show a model answer or a list of expected ambiguities. Potential practice issues (researcher only) include duplicate items and whether purchased items remain visible.
- Before practice, explain common task goals, submit behavior and the ten-minute experimental task limit. Inline instructions: type a prompt, inspect highlighted phrases and hover to read feedback, then revise. Chat instructions: send a prompt, read the response, revise and send again; the last sent user message is the final submitted prompt. Explain the existing controls without coaching one condition more than the other. Demonstrate the shared satisfaction button and confirmation dialog (section 4.2), and allow participants to practice using them.
- Each demo has up to five minutes for instructions and interactive practice combined; Next is available early. On expiry stop practice and show Next. Start the second demo with a fresh blank input/history; do not carry over practice content or feedback. Store practice logs separately from scored trials. Repeating the same scenario may make the second practice easier; condition order is counterbalanced and practice is excluded from RQ1/RQ2 trial metrics.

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

Freeze model provider, model ID, temperature/settings, system prompt, feedback format, audit debounce, history strategy and app version for each condition before data collection. Presentation explicitly describes a lightweight model vs heavier reasoning model and proactive vs reactive delivery; if retained, evaluate two complete systems rather than attributing effects solely to highlighting. Keep the existing model for each system; inspect and record their exact identifiers and settings before the pilot. Do not homogenize or substitute models. Disable uncontrolled engine selection, model fallback, feature flags and prompt editing in participant UI. Retain researcher-only test settings in a separate pilot environment.

Inline audits must reference a specific immutable prompt version; do not render results for stale versions. Handle overlapping spans and group distinct questions under a shared span only when directly related. Missing functionality must not be forced onto unrelated text. Distinguish ongoing writing from final completeness review; decide whether final audit is part of either condition. Never invent responses on API failures. Chat requests must retain ordered messages and appropriate context; log actual request/response IDs and errors. For an LLM failure, show a retry option and log the failure. Do not retry automatically. Preserve the failed request and its association with the original prompt/message; a retry creates a new request ID, not a duplicate user message. Timer continues during failures and retries. Confirm existing streaming/cancellation behavior from the repository.

## 6. Supabase data model (proposed logical schema)

Use UUID primary keys, foreign keys, UTC `timestamptz`, constraints, server-generated times, indexed foreign keys and migrations. Exact table names may adapt to existing repository schema; preserve separation of inline and chat as requested. No manual participant matching.

| Table | Essential fields / relationships |
|---|---|
| `participants` | `id`, unique `participant_code`, `access_code_hash`, `assigned_order`, `status`, `created_at` |
| `study_sessions` | `id`, `participant_id` FK, `protocol_version`, assignment snapshot JSON, `current_step`, `status`, `started_at`, `completed_at`, `last_seen_at` |
| `participant_auth_sessions` | hashed opaque token, participant/session FK, expiry, revoked_at; do not expose to browser DB client |
| `consent_records` | session FK, consent version, accepted/declined timestamp, replay consent if separate |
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
- Inline: distinct saved prompt revisions, audits requested, successful audits, audits rendered, feedback openings, revisions following feedback (operational definition pending).
- Chat: user messages sent, successful assistant replies, retries, distinct user messages containing candidate prompts (if coded later); no separate final-prompt editor.
- Shared: final prompt, task duration, time limit reached, submission mode. If comparing an iteration metric, predefine equivalent observable behavior or report condition-specific interaction counts separately. Derived counters must be reconstructible from raw events; store final counts on attempt completion. Exclude practice and failed/retried requests from successful-response counts.

## 7. Authentication and security

Researcher manually creates participant codes (P01 etc.), securely random access codes and assigns order 1–8 using Supabase SQL or a restricted provisioning script. No automated order allocator or participant-facing order selector. Store salted password-grade hashes, not plaintext access codes. Show generated code once or rotate/reset; rate-limit login and use generic failure messages. Authenticate via server and issue secure HTTP-only SameSite session cookie with expiry; associate authenticated identity with participant UUID. All reads/writes derive participant/session ownership from authenticated session, never trust user-submitted IDs or route order. No researcher dashboard is required. Researcher manages the study via restricted Supabase access and optional local seed/export scripts; use least-privilege researcher accounts. Supabase secret/service-role keys remain on server; they bypass RLS, so server must enforce ownership explicitly. Enable RLS on exposed tables and deny unnecessary direct access; test anonymous and cross-participant access. Keep model credentials on server. Use HTTPS, validate input and size, restrict exports, redact error logs and separate dev/pilot/production projects or datasets.

## 8. PostHog session replay and research event tracking

User requested recording screens. Session replay captures supported in-app browser interactions/DOM, not the participant's entire desktop or other apps. Do not promise full video, audio or external screen capture.

- Obtain appropriate informed consent before starting capture; confirm approved data collection, vendor/region, retention and deletion requirements, and whether participants may decline replay but still participate.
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

Questionnaire schema should be versioned configuration with stable item IDs, item type, wording, scale anchors, required/optional rules, N/A handling, and response validation. Restore drafts on reload; no preset numeric values masquerading as answered responses. Same post-condition survey for both conditions; label it with current condition automatically. Do not show comparative survey until both conditions complete. Confirm exact final questionnaire wording before implementation; prior conversation proposal is transcribed below, not a finalized approved instrument.

### Post-condition (after each two-task block; target 3 minutes)

Raw NASA-TLX, all six dimensions: mental demand, physical demand, temporal demand, performance, effort, frustration. Use official instrument wording and anchors; 0–100, step 5, performance 0 perfect / 100 failure. Store raw responses; compute unweighted mean separately. Official: https://www.nasa.gov/human-systems-integration-division/nasa-task-load-index-tlx/ . Hart (2006), DOI 10.1177/154193120605000909.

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

### Post-study comparative (once; target 4 minutes)

Use consistent seven-point comparison: 1 strongly favor Inline, 4 both equally, 7 strongly favor Chat. Allow unable to judge where applicable. Confirm whether labels use actual system names or neutral names. Questions:
- C1 Which system helped you write more complete requirements?
- C2 Which system helped you write clearer and less ambiguous requirements?
- C3 Which system helped you identify conflicting requirements more effectively?
- C4 Which system required less mental effort?
- C5 Which system made it easier to revise your prompt?
- C6 Which system allowed you to maintain your train of thought more effectively?
- C7 Which system would you prefer to use for similar tasks in the future?
- O1 What are the main reasons for your preferred system?
- O2 What worked well and what did not work well when using PromptLint?
- O3 What worked well and what did not work well when using the conversational system?

No per-task difficulty question. No demographics questionnaire in the application. Only two post-condition surveys and one post-study survey are included; demographics are collected separately by the researcher.

## 10. Researcher operations via Supabase and exports

Confirmed: no custom researcher dashboard. Manage participants, assignments, progress, reset/revoke operations and data review through the Supabase console and restricted SQL queries or local provisioning/export scripts. Provide documented commands for generating a participant code and cryptographically random access code, hashing the access code, manually setting order 1–8 and returning the entry URL and plaintext code once. The researcher distributes the URL/code out of band. Do not insert plaintext credentials into the database, committed seed files or logs. A reset/restart requires an explicit researcher action; never silently overwrite completed data. Export access remains researcher-only.

Provide CSV/JSON exports: participant/session assignment; task attempts (one row per trial); prompt version histories; separate inline audit/feedback and chat logs; condition and final survey tables; event timings; incidents; replay mapping. Make a separate condition-blind RQ1 export: randomized submission ID, task brief/version and final prompt only; omit condition/order, timestamps, interaction history and replay IDs. Store mapping securely outside evaluator export. Define rubric and evaluator process before scoring. Avoid including credentials or identifiers in analysis exports. Treat capped times as timeouts and aggregate paired condition comparisons at participant level, not independent 32 observations. Support approved withdrawal/deletion in DB, backups and replay vendor data according to retention policy.

## 11. Implementation order and acceptance tests

1. Inspect existing repo, identify framework, existing task definitions, both interfaces, model endpoints, logging, environment and survey code; report gaps before edits.
2. Freeze protocol configuration and assignment tests. Implement DB migrations, seed eight test participants, authenticated participant access and researcher access.
3. Build state machine and stage wrapper around existing interfaces. Implement server deadline, autosave/recovery, legal transitions and idempotent submission.
4. Integrate condition-specific histories, audit/chat telemetry and counters. Implement survey rendering and draft persistence.
5. Integrate consent-aware PostHog replay and technical incident recording. Add SQL queries and local export/provisioning scripts, not an admin UI.
6. Run automated tests and end-to-end dry runs for all eight orders on test data; pilot task timing and questionnaire burden; freeze production configuration.

Required acceptance tests:
- All 8 order URLs produce correct task and demo order; each task exactly once; 2 A and 2 B; full-cycle balance verified programmatically.
- Wrong code, invalid order, order mismatch and cross-participant API access denied; secrets not shipped to browser; researcher-only operations protected; no participant-accessible admin route.
- Reload during demo, inline editing, chat streaming, both surveys and final screen restores correct state; refresh never extends deadline.
- Both demos display identical shopping-list brief and fresh input; no demo is scored. Task loading does not consume time; once ready, the deadline is created exactly once without a Start button. Surveys remain editable beyond target durations without forced submission. Wrong-order login does not redirect or create/advance a session. Rapid inline edits update local backup immediately and debounce database writes; refresh restores the latest eligible draft without stale overwrites.
- Offline/reconnect, stale audit, duplicate submit, API timeout, multi-tab conflict, browser Back and deadline during model request handled correctly; final prompt matches the latest eligible inline draft or last persisted chat user message, including empty submissions and failed requests.
- In both conditions and demos, the same low-emphasis completion control opens a confirmation dialog; cancelling preserves the prompt and running timer, confirming saves the correct final prompt once, and timeout while the dialog is open auto-submits without confirmation. Demo confirmation ends practice only and shows Next. Verify keyboard/focus behavior and chat unsent-draft exclusion.
- Each record links to correct session/attempt; demo data excluded from analysis; counters match raw logs; questionnaire responses not duplicated and N/A preserved.
- Replay never captures access codes or before consent; identity resets; replay missing does not erase Supabase data; approved deletion tested.
- Blinded export contains no condition labels/interaction metadata; raw exports reconstruct full chronology; production test data isolated.

## 12. Confirmed decisions and remaining details

### Researcher decisions (all 18 confirmed)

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
| 12 | LLM failure | Show retry and log failure; no automatic retry |
| 13 | Demo scenario | Same simple shopping-list task for both conditions; fresh unscored practice |
| 14 | Task start | Automatically start when task is opened and ready |
| 15 | Questionnaires | No hard deadline or countdown |
| 16 | Incorrect order URL | Reject and ask participant to use assigned URL |
| 17 | Inline autosave | Debounced Supabase saves with immediate local draft backup |

| 18 | Manual task completion | Subtle shared satisfaction button, confirmation dialog, and identical practice in both demos |

### Remaining decisions / repository discovery

| ID | Detail | Proposed handling or decision needed |
|---|---|---|
| R1 | Existing repository and configuration | Inspect existing routes, models, task definitions, questionnaire files and authentication conventions; preserve working systems. No repository available in this chat. |
| R2 | Exact task briefs and IDs | Confirm T1–T4 mapping against existing task data. Do not rewrite briefs. |
| R3 | Demo materials | Shared shopping-list practice task is specified in section 3.1; inspect existing UI and pilot the instruction coverage and practice duration. |
| R4 | Consent/replay | Confirm approved consent, recording scope, masking, retention, vendor/region, withdrawal and replay-failure policy before recruitment. |
| R5 | Questionnaire configuration | Use existing approved items if present; otherwise use section 9 as proposed wording pending confirmation. Survey durations are confirmed as targets only; confirm required/N/A settings. |
| R6 | Task start and technical incidents | Task opens ready and countdown starts automatically; reading time after readiness counts. Decide how to handle severe outages or researcher-authorized restarts. |
| R7 | Assignment mismatch and recruitment | Reject mismatched URL with instructions to use assigned URL; confirm sample size and dropout/replacement procedure. |
| R8 | Iteration metric | Record raw condition-specific counts now; predefine any shared derived metric before analysis. |
| R9 | Feedback/model implementation | Preserve exact existing behavior and model settings, inspect stale response handling, grouping, audit debounce, final completeness scope and streaming. Freeze before study. |
| R10 | Data granularity and deployment | Debounced inline autosave with local backup confirmed; tune the proposed 500 ms save interval, event granularity, hosting/region, browser support, API budgets, backup/retention and production isolation. |

### Handoff instructions for coding agent

Implement the confirmed decisions without reopening them or inventing alternative workflows. Inspect the repository first and report missing task, model, and questionnaire definitions. Use shared components and one study controller for all eight routes. Do not create Google login, participant signup, an admin dashboard, in-app demographics, per-task questionnaires, or a separate chat final-prompt editor. Implement server-authoritative timing, durable saves, condition-specific logs, explicit manual retries, and secure Supabase access. Keep remaining decisions configurable or request researcher approval where they affect the protocol. Run the acceptance tests in section 11 plus tests for last-message selection, unsent chat drafts, no user message, expired/failed/streaming requests, and early demo exit. Verify the full flow in all eight assignments before recruitment.

This plan is revised to reflect the researcher's 18 decisions. No application code, database migrations or repository edits have been performed here. The remaining protocol items need confirmation before production data collection.
