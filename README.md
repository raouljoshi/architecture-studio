# Architecture Studio

Run `npm start` with Node 22+ and Git, then open http://127.0.0.1:8771. The repository picker opens the festival and booking demos. Choose Create new project to copy a setup prompt for your local assistant. Use `node studio.mjs serve --repo /path/to/another/git/repo` to work on another project. Opening an empty checkout reads an empty model in memory. The first object save creates architecture.json.

Select an object on the canvas to inspect or edit it. Use its inspector to connect objects or inspect downstream impact. The demo's Review screen can apply a sample proposal. The initial comparison is against an empty baseline. Subsequent comparisons use the highest published version. External edits trigger a reload notice.

## Approval and publication

Review structural changes, validation and any human judgement rules. Approve revision invokes macOS device-owner authentication via Swift and LocalAuthentication. The application stores an approval receipt for the exact canonical model digest in a dedicated local Git ref. The CLI can publish an already-approved revision. Changed content needs fresh approval. This local workflow assumes trusted repository and OS access. It does not enforce permissions on direct Git operations.

Each release is a new Git tag pointing to a snapshot commit with architecture.json, approval.json and specification.md. Publishing preserves the working branch. Context exports include the source commit and full model digest. Pin that commit in downstream repositories.

## Agent operations

Run `node studio.mjs --repo PATH COMMAND` or invoke the executable directly.

| Command | Result |
| --- | --- |
| validate | Structural checks, constitutional findings and enabled profile rules |
| query ID | Canonical object |
| impact ID | Impacted objects and the directed relationship paths |
| diff [FROM] [TO] | Semantic changes with their affected objects |
| apply FILE | Apply a proposal containing baseDigest and the complete replacement model |
| export --target agent-context [--baseline TAG] [--object ID] | Published context as JSON with human-readable specification |
| publish --version v0.1.0 | Release the approved working revision |

The baseDigest is available through the local state endpoint, such as /api/project/state. Save draft proposals in ordinary Git branches. Local snapshots and approvals can exist before a working-tree commit. The domain schema, endpoint contracts, propagation and built-in Clean Architecture profile are defined in src/model.mjs. Constitution rules link to governing objects and use human judgement or a built-in dependency-direction check.

The fictional demo is seeded on first launch under ~/Library/Application Support/Architecture Studio/booking-demo. Override its location with STUDIO_DEMO_DIR. Run npm test for isolated lifecycle checks. Approvals require a macOS session with device-owner authentication and Swift available.

## Exploring the festival model

Festival operations contains 66 fictional objects across eight perspectives and 78 typed relationships. On each card, select the name to inspect the object or choose the contents control to enter its subview. Breadcrumbs lead to ancestors. Search includes nested objects, and perspectives select objects by family.

The canvas groups each directed relationship by its nearest visible endpoints. Click a line label to see the underlying records and open either endpoint. Internal links within one visible parent appear on drill-down. Grouping adds no semantic relationships or change-impact paths to the model.

Drag the background to pan, scroll or trackpad-pinch to zoom at the pointer, and use Fit to recenter. The focused canvas also accepts arrow keys for panning and plus/minus for zoom. Inspector width is adjustable by dragging its divider or using the left and right arrows on the focused divider.

An optional parentId records one containing object. Removing a parent promotes its children one level.

## Proposals and branch comparison

In Review, **Save working copy as proposal** captures the working model on a new local proposals/ branch. The current checkout and its other files are preserved. Agents can continue work on the proposal through standard Git. The comparison selectors support local branches, remote-tracking branches, release tags, an empty starting baseline and the working draft. Saved comparisons are read-only. Approval and publication operate on the working model.

## Start with an agent

Use [the Architecture Studio skill](.agents/skills/architecture-studio/SKILL.md) for a greenfield project, a first map of existing code, or a proposed change to an ongoing project. The skill includes a starter prompt for each. Agents with repository skill discovery can use the checkout directly. For other local models, give the agent the skill file path, the studio location, and the source and destination repositories. Use the schema and draft commands to discover the current contract and obtain the base digest. A new architecture repository needs only git init.

## Constitutional checks and implementation evidence

In Review, Constitution & profiles accepts a required-relationship rule with subject kind, direction, relationship type and peer kind. Each violation identifies an object. Error severity blocks approval. The festival example omits the incoming authority constraint on the Venue entry assistant. Add a constrains relationship from Suggestion-only authority to that assistant to resolve it.

Run the service with `--repo ARCH --product-repo PRODUCT` to compare imported checks with the linked product HEAD. A CI job or local reviewer can import a reported result:

```sh
node studio.mjs --repo "$ARCH" --product-repo "$PRODUCT" record-evidence receipt.json
```

The receipt input contains these fields:

```json
{
  "baseline": "architecture-v0.1.0",
  "architectureCommit": "<full architecture commit>",
  "productCommit": "<full tested product commit>",
  "subject": "entry.policy",
  "result": "passed",
  "artifact": "tests/gate.test.js",
  "checkName": "Reject duplicate admission"
}
```

A subject may identify an object or project rule at the recorded revision. The artifact is a file at the tested product commit. Use a committed report where available. Imported results are assertions from the producer. Commit the content-addressed evidence/ files to share them. Their contents are independent of architecture approval. Review shows reported outcomes and whether they match the selected product commit and architectural model digest. An object inspector shows its own evidence and evidence for rules it governs. Reopen Review or reload to read updated product HEAD.

Festival operations includes an isolated fictional Git product with two revisions. Its duplicate-admission test ran on the first revision. The second introduces supervised re-entry. In Review, compare the recorded revision with current HEAD to see the same receipt change freshness. Its architecture reference is a demo checkpoint.

## Compare designs

In Review, select a decision in the sidebar. **Overview**, **Designs**, **Feedback** and **Draft** share the same workspace. Use **New decision** to start a brief, **Save trade-offs** during peer review, or **Archive decision** to move a decision out of the active list. Archived decisions can be restored. The Draft view compares the named proposal against the pinned architecture baseline and evaluates validation and evidence for the selected revision.

An external lead creates one brief, collects independent submissions, obtains your permission for peer review, records your trade-offs, and submits a synthesis for final feedback. A named draft preserves the working checkout. Adoption, approval and publication remain separate. Use the [authoring skill](.agents/skills/architecture-studio/SKILL.md#compare-designs-with-an-external-lead) for CLI inputs, handoff and isolation. The Studio requires no provider account to inspect decisions. Local decision refs belong to the selected architecture repository and branch.
