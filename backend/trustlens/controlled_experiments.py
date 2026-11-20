"""Fixed first-party experiments. No repository code, imports or expressions run."""
import argparse
import hashlib
import inspect
import json
from decimal import Decimal
from pathlib import Path
from typing import Literal
from uuid import uuid4

from pydantic import Field

from .counterfactual import before_discount, after_discount, CASES
from .models import StrictModel
from .persistence_time import utc_now

ExperimentName = Literal["shipping-basis", "cancellation-window", "retention-window"]


def cancel_until_start(hours_before: Decimal) -> bool:
    return hours_before >= 0


def cancel_until_day_before(hours_before: Decimal) -> bool:
    return hours_before >= 24


def retain_thirty_days(age_days: Decimal) -> bool:
    return age_days <= 30


def retain_indefinitely(age_days: Decimal) -> bool:
    return True


REGISTRY = {
    "shipping-basis": ((before_discount, after_discount), [(name, {"subtotal": subtotal, "discount": discount}) for name, subtotal, discount in CASES]),
    "cancellation-window": ((cancel_until_start, cancel_until_day_before), [(f"hours_{n}", {"hours_before": str(n)}) for n in (-1, 0, 1, 23, 24, 48)]),
    "retention-window": ((retain_thirty_days, retain_indefinitely), [(f"days_{n}", {"age_days": str(n)}) for n in (0, 29, 30, 31, 365)]),
}


class ControlledObservation(StrictModel):
    case: str
    inputs: dict[str, str]
    outcomes: dict[str, bool]
    differs: bool


class ExperimentResult(StrictModel):
    id: str
    experiment: ExperimentName
    created_at: str
    evidence_kind: Literal["observed_controlled_execution"] = "observed_controlled_execution"
    source_sha256: dict[str, str]
    input_sha256: str
    variant_sources: dict[str, dict]
    observations: list[ControlledObservation]
    differing_cases: int
    scope: str = "Fixed first-party variants only; does not execute or verify repository code, establish intended policy, or authorize a finding."


class VerificationRequest(StrictModel):
    experiment: ExperimentName
    mapping_note: str = Field(min_length=1, max_length=2000)


class VerificationAttachment(StrictModel):
    analysis_id: str
    finding_id: str
    revision: str
    mapping_note: str
    result: ExperimentResult


def run_controlled(experiment: ExperimentName) -> ExperimentResult:
    if experiment not in REGISTRY:
        raise ValueError("Unknown fixed experiment")
    variants, cases = REGISTRY[experiment]
    observations = []
    for name, inputs in cases:
        outcomes = {fn.__name__: fn(**{key: Decimal(value) for key, value in inputs.items()}) for fn in variants}
        observations.append(ControlledObservation(case=name, inputs=inputs, outcomes=outcomes, differs=len(set(outcomes.values())) > 1))
    sources, hashes = {}, {}
    for fn in variants:
        lines, start = inspect.getsourcelines(fn)
        path = Path(inspect.getfile(fn))
        relative = "backend/trustlens/" + path.name
        hashes[relative] = hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
        sources[fn.__name__] = {"path": relative, "start_line": start, "end_line": start + len(lines) - 1, "quote": "".join(lines).rstrip("\n")}
    return ExperimentResult(id=str(uuid4()), experiment=experiment, created_at=utc_now(), source_sha256=hashes, input_sha256=hashlib.sha256(json.dumps(cases, sort_keys=True).encode()).hexdigest(), variant_sources=sources, observations=observations, differing_cases=sum(r.differs for r in observations))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--experiment", choices=list(REGISTRY), default="shipping-basis")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = run_controlled(args.experiment)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(result.model_dump_json(indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"experiment": result.experiment, "cases": len(result.observations), "differing_cases": result.differing_cases}))


if __name__ == "__main__":
    main()
