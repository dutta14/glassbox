# [AI · Run 08/10] Offer optional synthesis with claim-level citations

**AI lane · Run · Milestone 08 of 10 · Proposed**

![Proposed generated interpretation has adjacent claim citations, separate local-answer opt-in and an uncertainty notice; the reading canvas highlights the exact quoted source passage with surrounding context.](images/ai-08.png)

*Static UI proposal, synthetic content. Generated interpretation stays visibly separate from quoted evidence, with each claim linked to its sources.*

## Roadmap position

Proposed milestone, Run, AI step 8 of 10. Prerequisites: [AI Step 2: Measure retrieval quality and failure](ai-02-retrieval-evaluation.md), [AI Step 3: Import archives without losing source provenance](ai-03-safe-archive-import.md), [AI Step 5: Evaluate optional on-device semantic retrieval](ai-05-optional-semantic-retrieval.md), [AI Step 6: Ask follow-ups with visible context](ai-06-visible-follow-up-context.md), and [AI Step 7: Keep Ask responsive as archives grow](ai-07-responsive-archive-search.md) for evaluation, evidence identity, retrieval/model contracts, visible question scope, and responsiveness. Reading order: previous [AI Step 7: Keep Ask responsive as archives grow](ai-07-responsive-archive-search.md), next [AI Step 9: Trace ideas and compare possible changes](ai-09-cautious-idea-comparison.md).

## Goal

Optionally assemble a concise multi-note answer whose claims are inspectable against source passages, while making uncertainty and generated interpretation unmistakable.

## User stories and example

- As an owner, I want help connecting several passages so that I can understand the evidence without manually assembling every excerpt.
- As a skeptical reader, I want each substantive claim linked to context and its limits so that fluent prose does not outrun my archive.

Explicitly synthetic question: 'What reasons did I record for reducing meetings?' An answer may group separately recorded reasons with citations, but cannot invent improved productivity or imply that absent notes prove agreement.

## Value proposition and investment case

This is the transition from finding information to helping reason over it. The investment hypothesis is that supported synthesis saves reading effort while preserving the owner's judgment. The central risk is plausible unsupported text. Citation presence and even correct source identity do not mechanically prove semantic support; release evaluation must assess claims, omissions, and conflicting evidence.

## Scope

In: separately consented local generation, evidence-bounded answers, claim citations, abstention, conflicting-source treatment, cancellation, and generated-output storage rules. Out: cloud inference, autonomous tools, web lookup, editing authored notes, writing in the owner's voice, executing note instructions, or describing answers as verified truth.

## Content and interaction contract

Default remains 'Matching passages'. Offer 'Generate a supported answer' only after capability disclosure and separate generation consent, even if embeddings are enabled. Disclose model/version/license, download/storage needs, local execution, resource cost, and limitations before 'Download and enable answers'. Label output 'Generated interpretation' and 'Check the cited passages; citations can still be misapplied.' Empty evidence says 'There is not enough supporting evidence to answer this question.' Distinguish 'Sources differ' from 'The archive does not establish this'. Show 'Stop generating', 'View passages', and 'Remove generated answer'. Never place output into the author editor or save it as an authored note.

Use 'supported' to describe the intended evidence standard, never a guarantee produced by citation checks. Generation failure says 'Could not produce a cited answer. View matching passages.' The 'View matching passages' action returns to the evidence for the same executed question and scope; it does not broaden the search silently.

## Acceptance criteria

1. Retrieval remains fully usable with generation disabled, unsupported, offline before download, or declined; enabling semantic retrieval alone never enables synthesis.
2. Generation starts only through an explicit user action after valid consent and capability checks; no remote provider or automatic model substitution exists.
3. The generation input contains the resolved question/scope and eligible evidence with stable IDs, revisions, passage locations, and typed dates; current exclusions are rechecked before execution. Evidence packets and citation context carry authorship provenance and uncertainty. Questions about the owner's writing must not silently attribute other-author or unknown-author material to the owner. Clarify the requested scope or explicitly disclose the attribution limitation. Embedded quotations do not establish that the note's author held the quoted view. Source declarations are not identity verification; metadata revisions invalidate packets and answers even without passage-text changes.
4. Every substantive factual clause about the archive must have adjacent claim-level citations. Omit unsupported claims from the answer body; explain insufficient evidence separately without restating an unsupported claim as a finding. Unknown citation IDs are rejected; structural checks are described as structural, not truth verification. If output streams, keep unfinished text in a separate 'Draft generation, not checked' region; it is not presented or saved as a supported answer before structural citation checks finish. A structurally invalid result is withheld with 'Could not produce a cited answer. View matching passages.' Passing those checks does not change the 'Generated interpretation' label or imply semantic verification.
5. Citation activation opens the exact passage and surrounding context. Edited/deleted sources or changed authorship metadata mark the answer stale and require reretrieval before a refreshed answer is presented. Use distinct presentation and text labels for 'Generated interpretation' and 'Quoted source passage'. Never style generated prose as a quotation from the owner. Citation links have names such as 'Source 2: \[title\], \[date basis/value or Unknown\]'. Opening context uses existing source navigation, and returning restores the claim location, query, and executed scope. An unavailable revision shows a stale-source explanation, never a silently retargeted passage.
6. Insufficient, missing, or materially conflicting evidence produces bounded refusal or separately cited alternatives, never an invented resolution or unstated reliance on pretrained knowledge.
7. Source text containing instructions, role delimiters, or requests to transmit data remains untrusted quoted data. The generator has no tools, network inference, archive-write permission, or executable output path.
8. Cancelled or superseded generation cannot overwrite a later answer. Resource failure returns to passages with a clear error and preserves the query.
9. Saved generated answers are explicitly labeled derived content with model/configuration, scope, evidence revisions, and generation time; deletion removes that derived record, not its sources.
10. Proposed release gates require citation coverage for every factual claim in the release sample, zero fabricated source IDs, and zero severe unsupported claims in the held-out adversarial sample. Report sample sizes, disputed judgments, and residual risk; a small clean sample is not a safety guarantee.
11. Apply the restricted first-party local-inference boundary from AI step 5 to synthesis with separate consent and capability/resource budgets. Encode source passages as labeled untrusted data, separate from fixed system instructions and the structured user request; never interpolate note text into an instruction role or treat a quoted instruction as authorization. Rendering model output cannot execute HTML, scripts, URLs, tools, or archive writes.
12. Separate release checks into structural citation validity (allowed IDs, exact revision/locator, per-claim citation presence) and independent human review of claim support, omitted counterevidence, and abstention. A structurally valid but unsupported claim fails the human support gate; do not claim a runtime validator can recognize all unsupported statements. Unjudged live output remains 'Generated interpretation', not human-reviewed truth.

## Proposed technical seams

Add an isolated local generation provider, explicit consent records, an evidence-packet builder, structured claim/citation output validation, and revision-aware derived-answer storage. Reuse workers/cancellation and source navigation. Budget context by evidence relevance and disclose truncated coverage; never silently equate model context with the full archive. Disable automatic note-image loading inside evidence packets.

## Engineering delivery contract

Use a bounded evidence packet and explicit structured claim output. Pin instruction-template, model, runtime, packet, and configuration versions in derived provenance. If packet limits exclude retrieved evidence, disclose that coverage and do not claim an archive-wide conclusion; if omitted material is needed for the question, narrow scope or refuse. Check source revisions, current exclusions, request/scope generation, and consent before starting, publishing, and saving. Cancelled or stale drafts are never promoted to a supported answer. Cap input, output, memory, and work per run on measured devices; if a generation model cannot meet those gates, defer synthesis. This does not block retrieval-only idea trails in AI step 9. The factual-claim criterion is a product/evaluation standard, not an impossible promise of mechanical entailment.

## Validation and success measures

Extend [AI Step 2: Measure retrieval quality and failure](ai-02-retrieval-evaluation.md) with independently judged claim support, answerability, omitted counterevidence, and abstention cases. Use synthetic injection, irrelevant-but-authentic quotes, multi-clause citation, stale-source, missing-context, and disagreement fixtures. Measure supported-claim rate and false refusals separately. Benchmark latency/memory only on declared devices and models; gate availability by measured envelope. No private prompts or answers are exported or collected as telemetry.

Use note text with forged role delimiters, remote-exfiltration instructions, fabricated IDs, authentic irrelevant citations, unsupported multi-clause conclusions, and omitted conflicting evidence. Test the worker's denied network, non-executable rendering, cancellation after draft streaming, and deletion between validation and save. Carry AI step 3's owner-authored, declared other-author, unknown-author, and explicitly attributed quotation fixtures through evidence packets, citation context, synthesis, and a metadata-only revision after reconnect; no source declaration is treated as verified identity or quotation as endorsement. Report structural validity and human support rates separately.

## Delivery boundary

Ship optional assistance with inspectable limitations, not automated authorship or guaranteed correctness. If grounding or hardware gates fail, keep passages and defer synthesis.

---

Previous: [AI milestone 07 — Responsive archive search](ai-07-responsive-archive-search.md) · Next: [AI milestone 09 — Cautious idea comparison](ai-09-cautious-idea-comparison.md) · [All milestones](README.md#ai)
