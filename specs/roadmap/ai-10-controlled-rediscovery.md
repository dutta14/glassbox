# [AI · Run 10/10] Revisit saved questions on your terms

**AI lane · Run · Milestone 10 of 10 · Proposed**

![Proposed saved question shows weekly cadence, timezone, due status and a manual Prepare passages action, followed by labeled after-preparation example cards, resurfacing reasons and separate passage and session controls.](images/ai-10.png)

*Static UI proposal, synthetic content. Check a due question, prepare passages manually, and advance its cadence only by completing the review.*

## Roadmap position

Proposed milestone, Run, AI step 10 of 10. Prerequisites: [AI Step 4: Explore a topic across time](ai-04-evidence-across-time.md) for scope/dates, [AI Step 5: Evaluate optional on-device semantic retrieval](ai-05-optional-semantic-retrieval.md) for retrieval capability, [AI Step 7: Keep Ask responsive as archives grow](ai-07-responsive-archive-search.md) for incremental local work, and [AI Step 9: Trace ideas and compare possible changes](ai-09-cautious-idea-comparison.md) for evidence-trail presentation. Reading order: previous [AI Step 9: Trace ideas and compare possible changes](ai-09-cautious-idea-comparison.md); no implied next milestone or autonomous agent phase.

## Goal

Help an owner return to useful archive evidence at a chosen cadence without notifications, hidden model activity, or a browser background-execution promise.

## User stories and example

- As an owner, I want to save an ongoing question so that opening Glassbox can remind me to revisit its evidence.
- As a reader, I want to pause, snooze, dismiss, or delete rediscovery so that my archive remains under my control.

Explicitly synthetic scenario: save 'What have I written about mentoring new managers?' for weekly review. After several weeks away, opening the app shows one due session, not a backlog of missed notifications or an invented record of background research.

## Value proposition and investment case

Rediscovery closes the loop between asking once and learning from an archive over time. The hypothesis is that relevant, explainable returns are more valuable than random old-note prompts. The risks are repeated irrelevant cards, intrusive personal interpretations, and surprise resource use. Opt-in cadence, deduplication, and manual model actions are core product behavior, not settings added later.

## Scope

In: saved questions, local cadence, due checks on app open, evidence-card preparation, explanation, exclusions, deduplication, session feedback, and pause/snooze/delete. Out: push/email, OS jobs, server scheduling, telemetry, automatic publishing or note modifications, new model consent implied by a schedule, and guaranteed execution while the browser is closed, suspended, or offline without cached assets.

## Content and interaction contract

Actions: 'Save for rediscovery', 'Review due sessions', 'Prepare passages', 'Snooze', 'Pause', and 'Delete saved question'. Cadence choices: 'Weekly', 'Monthly', and 'Manual only'. Explain 'Rediscovery checks for due sessions when you open or return to Glassbox. It does not prepare sessions while the app is closed.' Due badge: '\[count\] saved questions ready to review'. Before model work, say 'This session can use \[enabled local capability\]. Start now?' Default preparation uses keyword retrieval; semantic reranking and generated interpretation each require explicit session action and existing capability consent. Card explanations state 'Shown because it matches \[question/scope\]' and the actual source date, not an asserted personal insight.

Use the Designer's object-specific action labels consistently: 'Snooze session', 'Pause saved question', 'Delete saved question', 'Dismiss passage', and 'Complete review'. Completing a review advances the cadence; preparing or dismissing a passage does not.

## Acceptance criteria

1. Saving requires an explicit question, inspectable scope, and selected cadence; the user sees the next due date and can choose manual-only operation.
2. Weekly means seven local calendar days after the last completed review; monthly means the same local day next month, clamped to that month's last day. Display the timezone and recompute future dates transparently after timezone changes.
3. App open or resume checks local due state without assuming continuous browser execution. Multiple missed intervals collapse into one due session per question, and no notification permission is requested.
4. Automatic due checking performs no model inference or download. Preparing lexical passages is an explicit action; semantic or synthesis work requires a separate explicit action and valid, unrevoked consent.
5. Passage preparation honors current filters, provenance exclusions, source revisions, and capability limits. If no eligible passages match, show 'No matching passages in this scope'. If matches exist but none are new to this saved question under the review and dismissal rules, show 'No new matching passages'. Offer scope editing and prior-session review in either state. Distinguish 'No matching passages in this scope' from 'No new matching passages' when matching revisions were already reviewed or dismissed. Both states preserve the saved question and due session, offer scope editing and prior-session review, and do not advance the cadence automatically.
6. Cards show source identity, date basis, surrounding-context access, and why they surfaced. Any generated interpretation remains separately labeled and claim-cited under the synthesis contract.
7. Dismissed passage revisions do not recur for the same saved question. A changed revision may resurface once, explicitly marked 'Source updated'; unrelated saved questions retain independent choices.
8. 'Snooze' defers a session by seven local calendar days, 'Pause' disables due checks until resumed, and deleting a saved question removes its schedule/derived session state without changing source notes.
9. Completing a review advances the cadence; merely opening the app or preparing cards does not. Reopening an incomplete session restores its state without duplicating cards. A due-session row shows question, scope, due date/timezone, and actions before any preparation. Each prepared card has 'Open context' and 'Dismiss passage'; 'Snooze session', 'Pause saved question', and 'Delete saved question' act on the session/question, not on the card's source. Use an explicit 'Complete review' action, including in an empty session, to advance cadence; explain this effect before activation. Dismissal offers Undo. Deletion confirms removal of the schedule and derived review state while stating that source notes remain unchanged. After preparation, keep focus on the initiating control and announce the result count once rather than jumping into the first card.
10. Excluding/deleting a source removes pending evidence and invalidates interpretations. Quota, worker, offline-asset, or permission failures preserve the saved question and show retry without a false completion date.
11. Due status, review actions, and explanations are keyboard accessible and announced appropriately; mobile layouts retain clear question-to-card grouping and do not depend on animation.
12. Bind each preparation to the saved-question revision, active session ID, corpus revision, provider, and consent version. Editing scope, pausing/deleting the question, cancelling, revoking consent, or superseding a session invalidates pending work; late results cannot recreate a deleted session or advance cadence. Enforce one active session per question across tabs with an atomic local coordination mechanism and recoverable ownership after a tab closes.

## Proposed technical seams

Add a local saved-question/schedule store separate from authored notes and conversations, an injected-clock due resolver, and a bounded session-preparation coordinator using existing retrieval/workers. Persist passage-revision deduplication keys, exclusions, completion time, snooze, and pause state. Cross-tab coordination must prevent duplicate session creation. Avoid service-worker or main-thread timer promises; app-open checks are the execution contract.

## Engineering delivery contract

Due checking is cheap local metadata work only. Use bounded lexical preparation after an explicit action, recheck current exclusions before publishing cards, and require separate session actions for semantic work and synthesis. Saved scopes serialize AI step 1's optional date constraint, including one-sided or bounded intervals with date basis, timezone, precision, and captured clock; absence includes otherwise eligible unknown-date records. Clearing the last date bound restores no-date-filter scope for the next explicit preparation, never rewrites historical sessions, and invalidates pending work. Ambiguous date words still clarify rather than silently broaden scope; scheduling timezone does not silently replace the saved search timezone. Cards and derived context carry authorship provenance and uncertainty, including other-author and unknown-author limitations; archive membership and embedded quotations never establish the owner's views. Authorship metadata revisions invalidate pending and saved cards even without text changes. With no completed review, anchor cadence to the creation date; after completion anchor to its local calendar date. Resuming a paused question preserves its due anchor, collapses missed intervals into one due session, and shows the recomputed due date. Snoozing overrides only the current session's due date, not the cadence anchor. Persist dismissed or already-reviewed passage revision keys per question; unchanged reviewed revisions are not new, while updated revisions resurface with an explicit label. A failure or empty result never completes a session automatically.

## Validation and success measures

Use synthetic clock fixtures for month ends, leap years, daylight-saving shifts, long absences, timezone changes, multiple tabs, and revoked consent. Proposed release targets: zero automatic model starts, zero duplicate same-revision cards within a question, and correct due state for every calendar fixture. Evaluate useful rediscovery through optional local owner judgments and inspectable session history, never telemetry or inflated retention claims. Verify offline lexical sessions after assets/data are available.

Test two tabs preparing simultaneously, a tab closing while it owns a session, scope changes during preparation, pause/delete followed by a late worker result, revoked generation consent, no prior completed review, and month-end resume after long absence. Cover no-date saved questions including unknown-date records, From-only, To-only, and bounded ranges, then clearing the last date bound before preparation; ambiguous date words must clarify and past sessions retain their scope. No automatic inference, duplicate session, or false completion date is acceptable.

## Delivery boundary

Deliver a controlled return-to-evidence loop. Future background services, remote providers, or autonomous actions require separate proposals; this milestone authorizes none of them.

---

Previous: [AI milestone 09 — Cautious idea comparison](ai-09-cautious-idea-comparison.md) · [All milestones](README.md#ai)
