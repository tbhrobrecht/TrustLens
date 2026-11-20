"""Controlled first-party shipping experiment; NEVER executes ingested code.

Only two fixed implementations and a bounded, compiled-in input matrix run.
No repository/path/module/expression is accepted. Results are observations of
these implementations, not verification of an ingested program or human intent.
"""
import argparse
import hashlib
import inspect
import json
from decimal import Decimal
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

from .persistence_time import utc_now


def before_discount(subtotal: Decimal, discount: Decimal) -> bool:
    return subtotal > Decimal("100")


def after_discount(subtotal: Decimal, discount: Decimal) -> bool:
    return subtotal - discount > Decimal("100")


CASES = (("below", "99", "0"), ("boundary", "100", "0"), ("above", "101", "0"), ("discount_crosses", "120", "30"), ("discount_reaches_boundary", "120", "20"), ("still_above", "150", "20"))


class Observation(BaseModel):
    case: str
    subtotal: str
    discount: str
    before_discount: bool
    after_discount: bool
    differs: bool


class VerificationResult(BaseModel):
    schema_version: int = 1
    experiment: Literal["shipping-basis-fixed-v1"] = "shipping-basis-fixed-v1"
    evidence_kind: Literal["observed_controlled_execution"] = "observed_controlled_execution"
    created_at: str
    source_sha256: str
    input_sha256: str
    variant_sources: dict[str, dict]
    observations: list[Observation]
    differing_cases: int
    scope: str


def run_experiment() -> VerificationResult:
    rows = []
    for name, subtotal, discount in CASES:
        left = before_discount(Decimal(subtotal), Decimal(discount))
        right = after_discount(Decimal(subtotal), Decimal(discount))
        rows.append(Observation(case=name, subtotal=subtotal, discount=discount, before_discount=left, after_discount=right, differs=left != right))
    sources = {}
    for function in (before_discount, after_discount):
        lines, number = inspect.getsourcelines(function)
        sources[function.__name__] = {"path": "backend/trustlens/counterfactual.py", "start_line": number, "end_line": number + len(lines) - 1, "quote": "".join(lines).rstrip("\n")}
    return VerificationResult(created_at=utc_now(), source_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(), input_sha256=hashlib.sha256(json.dumps(CASES).encode()).hexdigest(), variant_sources=sources, observations=rows, differing_cases=sum(row.differs for row in rows), scope="Fixed first-party functions only. No ingested repository code, generated tests or LLM output executed. Observed differences demonstrate sensitivity to interpretation, not intended policy, authorization, or repository correctness.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    result = run_experiment()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(result.model_dump_json(indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"experiment": result.experiment, "cases": len(result.observations), "differing_cases": result.differing_cases}))


if __name__ == "__main__":
    main()
