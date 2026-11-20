# Research validation protocol and evidence boundaries

> [MILESTONE_06.md](MILESTONE_06.md) implements local participant material
> preparation, balanced assignment, explicit consent records, timed collection,
> withdrawal and analysis, plus repeated model comparisons and saved-prediction
> scoring. Human studies and independent annotation remain unperformed. The design
> below describes the protocol supported by that software.

TrustLens is a feasibility PoC, following Siemens mentor feedback. Implemented
algorithms, ablations, retained errors and observed outcomes are in
[MILESTONE_05.md](MILESTONE_05.md). Human studies below are **planned, not run**.

## Implemented evidence

- Static exact-anchor P/R/F1 on identified synthetic versions, with chronological
  freezing and independent labels absent. Unit accuracy is not rationale accuracy.
- Within-set component differences under fixed candidates/context and paired
  scenario bootstrap intervals. These do not establish generalization or causal
  end-to-end value of a knowledge graph.
- Observed outcomes of bounded first-party interpretation pairs. A curated fixture
  mapping neither verifies repository behavior nor authorizes a choice.
- Blinded packets, structural validation, audited adjudication and agreement
  workflows. Readiness is not completed independent review or authenticated identity.

## Independent annotation

Follow [ANNOTATION_PROTOCOL.md](ANNOTATION_PROTOCOL.md). Share only numbered inputs,
empty templates and instructions. Withhold detector source, predictions, provisional
labels and errors from initially blinded reviewers. Recruit two people who did not
author/tune the detector; preserve initial reviews, uncertainties, study IDs,
agreement and adjudication reasons. Distinguish a single independent review from
two-reviewer adjudication. Attestations cannot prove identity or actual blinding.

Exact-unit F1 describes overlap in selected semantic units. Scenario-presence kappa
uses a finite scenario-level binary universe; it is not unit-level agreement over
all conceivable absent relationships. Null cases remain null. Report disagreement
counts, final label hashes and limits. No actual human agreement result exists yet.

## Proposed human decision-support study

Before recruitment, agree participants, consent and data handling with tutor/sponsor.
A small feasibility study (e.g. five or more participants, subject to agreement)
is exploratory, not population-level validation.

1. Independently author/adjudicate scenarios and freeze them before presenting
   detector results. Identify authorized human requirements and whether a decision
   owner approved a choice; arbitrary reviewer approval is not correctness proof.
2. Compare source evidence only; source plus graph/witness paths; and source/graph
   plus clearly labeled fixed-variant observations. Hold candidate descriptions and
   requirement evidence constant. Explain that fixture outcomes do not execute or
   verify the ingested program.
3. Counterbalance condition/scenario order. Avoid showing the same scenario twice
   to one participant where memory reveals the answer. Use matched groups, log
   assignments in advance, and disclose imbalance/missing data.
4. Collect study ID, condition, input revision, decision/clarification, rationale,
   correctness against independent adjudication, elapsed review time, uncertainty
   and a short workload rating. Keep identity/contact details separately. Owner
   authorization is distinct from an assessor judgment.
5. Compare correctness/unnecessary clarification, time and workload descriptively
   with uncertainty appropriate to the assignment. Prespecify exclusions and
   report failures. Do not infer participant outcomes from detector confidence,
   passing tests, fixture differences or mocked reviewers.

The participant-study CLI now supplies facilitated local materials and collection
without new UI/hosting. Consent records support the protocol; actual consent and
data-handling agreement still require the facilitator and participant. Human
correctness/time/workload remain **unmeasured**, with no synthetic outcomes generated.

Real credentials are required for model comparison/variance/cost. Independent
reviewers are required for independent labels; participants for human utility.
The current research reports explicitly leave all three claims unfulfilled.
