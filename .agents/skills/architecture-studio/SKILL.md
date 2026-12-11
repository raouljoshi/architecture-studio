---
name: architecture-studio
description: Start a new Architecture Studio model from workflows, map an existing product repository into a sourced architecture draft, or evolve a model through proposals, impact review, implementation evidence and baselines.
---

Use the studio CLI in the checkout containing this skill. Identify the product source and the destination architecture repository from the user's request. If creating a new project, a separate local Git repository is sufficient. Keep test examples in a demo project.

## Choose a starting point

**Start from scratch.** Take one stated user goal and one workflow. Capture its actor, steps or outcomes, and the most consequential rule. Use the user's words as the definition or source. Identify unresolved assumptions in attributes. Give the workflow a containing capability and link it to the objects it consumes or produces. Save a draft and identify one question the product owner can resolve on the canvas.

**Map an existing repository.** Trace one ordinary user action from an entry point through its implementation and a test. Read the files behind the claims. Use project-relative paths and the inspected Git revision in object attributes. Capture an observed dependency with its direction. Mark inferred intent and uncertain ownership explicitly. Visualize this slice before expanding to another area. A directory can contain several responsibilities.

**Evolve a current project.** Start with a change request, test outcome or implementation discovery. Query the affected IDs and inspect their impact paths. Compare with the pinned baseline and examine the actual product revision. Edit the existing objects, retaining stable IDs. Record the reason for the change. Review the semantic diff and rule findings. In Review, save the working draft as a named proposal for human assessment. After approval and release, use the exported commit and digest to pin implementation work. Import the product test result for the exact revision that ran it. A later revision needs new evidence.

## Small-context CLI workflow

Set STUDIO to the absolute studio checkout and ARCH to the architecture repository. Run commands with Node 22+ and Git. The CLI works independently of the model provider.

1. Run `node "$STUDIO/studio.mjs" --repo "$ARCH" schema` for current kinds, layers and relationship contracts. Use `index` for a compact inventory. For existing objects, start with `query ID` and `impact ID`.
2. Set `proposal_file=$(mktemp)` and run `node "$STUDIO/studio.mjs" --repo "$ARCH" draft > "$proposal_file"`. Edit that envelope's model, retaining its baseDigest. For a minimal worked model, read examples/booking.json in the studio checkout. Each object needs id, kind, layer, name, definition, status, tags and attributes. An optional parentId adds a subview. Relationships have id, type, from and to.
3. Run `node "$STUDIO/studio.mjs" --repo "$ARCH" apply "$proposal_file"` then `validate` and `diff`. If apply reports a stale digest, reload the working draft and reconcile the intervening edit. Describe any remaining open questions and rule findings.
4. Open the model with `node "$STUDIO/studio.mjs" serve --repo "$ARCH"` and select the requested repository. If another studio is running, add `--port 8772` and use the printed URL.
5. For a published baseline, `export --target agent-context --baseline TAG --object ID` returns the object, its context and revision identifiers. For evidence ingestion, use the documented record-evidence command in the studio README.

## Starter prompts

- “Model a new room-booking project from this workflow. Show the requester, approval policy and confirmation event. Flag unresolved policy decisions.”
- “Read this existing repository. Trace one checkout workflow from its UI through a test. Create a sourced draft in this separate architecture repo.”
- “A product test exposed a new cancellation case. Trace the affected decisions, propose a revision against our pinned baseline, and identify which evidence needs to be rerun.”

## Compare designs with an external lead

Give the lead one request, for example “Compare supervised re-entry designs for a festival outage. Record the brief once, obtain independent designs and stop before peer review.” The lead runs the commands. A subsequent Claude Code, Codex or other harness can resume from the decision ID. These are architecture-authoring roles outside the product model.

Use `node "$STUDIO/studio.mjs" --repo "$ARCH" design ACTION [ID] [payload.json]`. On creation also supply `--product-repo "$PRODUCT"` when a product checkout exists. For the built-in festival pilot ARCH is "$HOME/Library/Application Support/Architecture Studio/festival-demo". Run list, then show festival-outage. In the web UI use /?project=festival&decision=festival-outage (use project=project for a configured architecture repo).

| Action | Input and result |
| --- | --- |
| list / show | List decisions on this branch or read the selected decision, stage, submissions, feedback and pinned revision. For leads and human reviewers. |
| create | Provide title, brief, scenarios (ordered text array), participants (unique lowercase IDs). A baseline snapshot includes uncommitted architecture work. |
| packet | Export only the original context and baseline. Give each worker a fresh isolated session with the packet and the same approved product evidence. Do not mount the decision repo, its Git refs, lead chat or sibling outputs. A branch alone does not isolate readers. Scope external sharing to authorized material. |
| submit | Lead imports each answer with author, name, rationale, assumption, test, affected (existing object IDs) and outcomes (one string per scenario in order). Ask for actual impacts and cite supporting paths in rationale. Do not fill missing guarantees. Label authors truthfully. Tell the owner about unavailable participants. |
| reveal | Only on owner go-ahead. Locks submissions and opens peer review. Requires two submissions. The lead supplies the frozen proposals to reviewers. |
| review | Provide author, target (another proposer ID) and text describing a strength, objection, scenario and what changed the reviewer's view. Collect all available reviews and disclose missing ones. |
| choose | Record the owner's explicit trade-offs in text after discussing evidence, disagreement and the lead's recommendation. The owner can also record direction in Review. |
| synthesize | Provide text with rationale and unresolved objections, plus a complete valid model derived from the pinned model. Preserve IDs. Re-submitting creates a fresh feedback round. |
| feedback | Give reviewers the exact synthesis. Submit author, revision (synthesis.revision) and text. Return material unresolved concerns to the owner before drafting. |
| draft | On owner direction, provide a unique lowercase name. Creates proposals/NAME with the synthesized model. The working checkout is preserved. If the base changed, reconcile against a fresh decision. |
| use-draft | On explicit request to adopt the named draft, copies the saved model to the unchanged working baseline. Run validate, inspect Working draft and seek human approval separately. |

For an interactive start or handoff, run `node "$STUDIO/studio.mjs" --repo "$ARCH" workflow [ID] [WORKERS.json]` in a terminal. The wizard asks for the brief or resumes the saved decision, sets the clarification preference and checkpoint, then opens the chosen lead. A resume can request a review of intervening work before proceeding. The checkpoint is a lead instruction. The owner's trade-offs, draft adoption and approval remain distinct Studio actions.

For repeat runs, use `design dispatch ID WORKERS.json` from the same Studio CLI. Copy examples/dispatch-workers.json, match worker IDs to participants, and use the models available in their signed-in clients. Run dispatch only with the owner's authorization to share that decision's context with the configured providers. It uses the current stage and skips already saved submissions. Inspect failed entries and retry if appropriate. Wait for the owner's go-ahead before opening peer review. Use one harness as lead and let it record the owner's trade-offs and author the synthesis. The dispatch command does not do either.

Mutating requests after create can include rev from show to reject stale input. Refresh submissions in Review after external writes. Refs under refs/studio/designs are local Git records with revision history, accessible to trusted repo users. Never represent a model's proposed test as a passing evidence receipt. Pin new product test receipts when implementation exists.

## Arrange the canvas

Run `node "$STUDIO/studio.mjs" --repo "$ARCH" layout [Perspective] [parentId]` to inspect visible object IDs, positions in unscaled canvas pixels, nominal card dimensions, overlaps and directed connections. The default is the top-level Overview. Preserve the returned revision and view in a JSON file with positions mapping the IDs you want to move to nonnegative integer x and y coordinates. Apply it with `place FILE` and inspect the view again. Group related objects, reserve space for edge labels, and inspect the rendered canvas for crossings and long titles. The overlap list uses nominal rectangles. Layout is stored in a branch-specific local Git ref separate from architecture approval. Reload the browser after external placement changes.
