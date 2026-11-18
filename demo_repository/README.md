# Booking service · TrustLens fixture

This deliberately incomplete repository is **analysis input, not a runnable application**.

- `requirements.md` is the original human request with unresolved product questions.
- `generated/specification.md` adds choices without human approval.
- `src/bookings.py` illustrates those choices in generated code.
- `tests/test_bookings.py` repeats generated expectations. Its undefined helpers are deliberate: these tests are text evidence, never executed by ingestion or by TrustLens's own test suite.

The local demo engine emits three curated hypotheses only when the corresponding exact source lines are selected: cancellation cutoff, email-only notifications, and permanent retention. Other unresolved choices are intentionally left for future analysis work. This fixture does not demonstrate exhaustive detection.

