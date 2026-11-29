"""Local, counterbalanced study materials and append-only participant collection.

Preparation reads source only. No annotations enter materials or assignment.
Correctness is scored only against completed independent reviews. Creating slots
does not recruit, consent, start, submit, or simulate any human response.
"""
import argparse
import asyncio
import hashlib
import json
import random
import re
import sqlite3
import statistics
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator, model_validator

from .benchmark_inputs import list_benchmarks, load_benchmark
from .benchmark_review import attested, validate_independent_review
from .config import Settings
from .controlled_experiments import ExperimentName, VerificationAttachment, run_controlled
from .discovery import check_anchor
from .evaluation import anchor_key, input_fingerprint
from .graph_builder import build_graph
from .model_comparison import digest, write_new
from .models import AnalysisRequest, SourceAnchor, StrictModel
from .persistence_time import utc_now
from .pipeline import automatic_analysis
from .research import source_fingerprint

Condition = Literal["source", "graph", "graph_observations"]
CONDITIONS = ("source", "graph", "graph_observations")
Assessment = Literal["request_clarification", "no_clarification", "insufficient_context"]


class CaseMapping(StrictModel):
    experiment: ExperimentName
    specification: SourceAnchor
    mapping_note: str = Field(min_length=1, max_length=2000)

    @field_validator("mapping_note")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Explain the curated fixture correspondence")
        return value.strip()


class Trial(StrictModel):
    participant: str = Field(pattern=r"^P\d{3}$")
    task: str = Field(pattern=r"^[a-f0-9]{16}$")
    scenario_id: str
    input_revision: str
    condition: Condition
    order: int = Field(ge=0)
    material_path: str
    material_sha256: str
    readable_sha256: str | None = None


class StudyPlan(StrictModel):
    schema_version: int = 2
    created_at: str
    protocol: str = "trustlens-decision-assessment-v1"
    seed: int
    slots: int = Field(ge=3, le=30)
    input_sha256: dict[str,str]
    source_sha256: dict[str,str]
    mappings: dict[str, CaseMapping]
    trials: list[Trial]
    max_timing_seconds: int = 3600
    scope: str = "Planned pseudonymous slots only. No recruited/consented participants or human outcomes are implied. Fixture mappings are curated, not repository execution."

    @model_validator(mode="after")
    def balanced_assignments(self):
        expected={f"P{i+1:03d}" for i in range(self.slots)}
        if self.slots%3 or len(self.mappings)<3 or len(self.trials)!=self.slots*len(self.mappings) or len(self.trials)>300 or {t.participant for t in self.trials}!=expected:
            raise ValueError("Study assignment matrix is incomplete")
        for participant in expected:
            rows=[t for t in self.trials if t.participant==participant]
            counts=[sum(t.condition==c for t in rows) for c in CONDITIONS]
            if {t.scenario_id for t in rows}!=set(self.mappings) or sorted(t.order for t in rows)!=list(range(len(self.mappings))) or max(counts)-min(counts)>1:
                raise ValueError("Participant assignments are duplicated or unbalanced")
        for ident in self.mappings:
            rows=[t for t in self.trials if t.scenario_id==ident]
            if any(sum(t.condition==c for t in rows)!=self.slots//3 for c in CONDITIONS) or len({t.input_revision for t in rows})!=1:
                raise ValueError("Case conditions/revisions are not balanced")
        return self


class Response(StrictModel):
    participant: str
    task: str
    condition: Condition
    scenario_id: str
    input_revision: str
    assessment: Assessment
    rationale: str = Field(min_length=1,max_length=4000)
    confidence: float = Field(ge=0,le=1,strict=True)
    workload: int = Field(ge=1,le=7,strict=True)
    started_at: str
    submitted_at: str
    elapsed_seconds: float = Field(ge=0)
    source_sha256: dict[str,str]

    @field_validator("rationale")
    @classmethod
    def nonblank(cls,value):
        if not value.strip():
            raise ValueError("A participant rationale is required")
        return value.strip()


def material_markdown(material):
    common=material["common"]
    lines=["# TrustLens review task", "", common["question"], "", "Choose request_clarification, no_clarification, or insufficient_context. This is a research assessment, not owner authorization.", "", "## Candidate hypotheses (identical in every condition)", "", "```json",json.dumps(common["candidate_hypotheses"],indent=2,ensure_ascii=False),"```"]
    for artifact in common["sources"]:
        # Long fences keep untrusted repository Markdown/HTML inside source text.
        fence="`"*(max((len(p) for p in artifact["content"].split() if p and set(p)=={"`"}),default=2)+1)
        lines.extend(["", "## " + artifact["path"], "", fence, *[f"{i}: {line}" for i,line in enumerate(artifact["content"].splitlines(),1)], fence])
    if "graph" in material:
        def safe(value):
            return re.sub(r"([\\`*_{}\[\]()#+.!|<>])",r"\\\1",str(value).replace("\n"," "))
        nodes={n["id"]:n for n in material["graph"]["nodes"]}
        def label(ident):
            node=nodes[ident]
            source=node.get("source")
            return safe(node["label"]) + (" ("+safe(source["path"])+":"+str(source["start_line"])+")" if source else "")
        lines.extend(["", "## Source-backed graph (semantic edges are hypotheses)", "", "| Relationship | From | To | Provenance | Explanation |", "| --- | --- | --- | --- | --- |"])
        for edge in material["graph"]["edges"]:
            if edge["kind"] in {"IMPLEMENTS","TESTS","PROPAGATES_TO","DERIVED_FROM","SUPPORTS"}:
                lines.append("| "+" | ".join([edge["kind"],label(edge["source"]),label(edge["target"]),safe(edge["provenance"]),safe(edge["explanation"])])+" |")
    if "observation" in material:
        observation=material["observation"]
        result=observation["result"]
        lines.extend(["", "## Controlled first-party observations", "", "The curated correspondence below does not verify repository execution or authorize the policy.", "", "```json",json.dumps(observation["mapping"]["mapping_note"]),"```","", "| Inputs | Observed outcomes | Differ? |","| --- | --- | --- |"])
        for row in result["observations"]:
            lines.append("| "+" | ".join([json.dumps(row["inputs"]),json.dumps(row["outcomes"]),str(row["differs"])])+" |")
        lines.extend(["", "First-party variant implementations:","", "```json",json.dumps(result["variant_sources"],indent=2),"```", "", result["scope"]])
    return "\n".join(lines)+"\n"


async def prepare(root, mappings, output, slots=6, seed=0, settings=None):
    if slots < 3 or slots > 30 or slots % 3 or len(mappings)<3 or slots*len(mappings)>300:
        raise ValueError("Use 3–30 slots in complete groups of three, at least three cases, at most 300 trials")
    if output.exists() and any(output.iterdir()):
        raise ValueError("Use a new empty study directory")
    settings=settings or Settings()
    mappings={ident:CaseMapping.model_validate(row) for ident,row in mappings.items()}
    if not set(mappings) <= {r["id"] for r in list_benchmarks(root)}:
        raise ValueError("Study cases must be selected input IDs")
    cases={}
    for ident,mapping in mappings.items():
        snapshot=load_benchmark(AnalysisRequest(source="benchmark",benchmark_id=ident),settings,root)
        check_anchor(mapping.specification,snapshot)
        if next(a.kind for a in snapshot.artifacts if a.path==mapping.specification.path)!="specification":
            raise ValueError("Fixture mapping must cite a specification")
        analysis=await automatic_analysis(snapshot,settings,"static")
        observed=run_controlled(mapping.experiment)
        match=[f for f in analysis.findings if any(e.role=="generated_decision" and anchor_key(e)==anchor_key(mapping.specification) for e in f.evidence)]
        if len(match)>1:
            raise ValueError("Select an unambiguous finding/clause mapping")
        attachments=[VerificationAttachment(analysis_id=analysis.id,finding_id=match[0].id,revision=snapshot.revision,mapping_note=mapping.mapping_note,result=observed)] if match else []
        cases[ident]={"common":{"question":"Do the generated specifications introduce a consequential choice that the selected human requirements did not explicitly authorize?", "input_revision":snapshot.revision,"sources":[a.model_dump() for a in snapshot.artifacts],"candidate_hypotheses":[{"title":f.title,"rationale":f.rationale,"evidence":[e.model_dump() for e in f.evidence]} for f in analysis.findings]},"graph":build_graph(analysis).model_dump(mode="json"),"observed_graph":build_graph(analysis,attachments).model_dump(mode="json"),"observation":{"mapping":mapping.model_dump(mode="json"),"mapping_provenance":"curated_correspondence", "result":observed.model_dump(mode="json")}}
    order=sorted(cases)
    random.Random(seed).shuffle(order)
    trials=[]
    for slot in range(slots):
        participant=f"P{slot+1:03d}"
        sequence=list(enumerate(order))
        random.Random(seed+slot+1).shuffle(sequence)
        for position,(base,ident) in enumerate(sequence):
            condition=CONDITIONS[(base+slot)%3]
            case=cases[ident]
            task=digest([seed,participant,ident])[:16]
            material={"task":task,"common":case["common"]}
            if condition!="source":
                material["graph"]=case["observed_graph"] if condition=="graph_observations" else case["graph"]
            if condition=="graph_observations":
                material["observation"]=case["observation"]
            relative=f"participants/{participant}/task_{task}.json"
            write_new(output/relative,material)
            readable=material_markdown(material)
            (output/relative).with_suffix(".md").write_text(readable,encoding="utf-8")
            trials.append(Trial(participant=participant,task=task,scenario_id=ident,input_revision=case["common"]["input_revision"],condition=condition,order=position,material_path=relative,material_sha256=digest(material),readable_sha256=hashlib.sha256(readable.encode()).hexdigest()))
    plan=StudyPlan(created_at=utc_now(),seed=seed,slots=slots,input_sha256=input_fingerprint(root),source_sha256=source_fingerprint(),mappings=mappings,trials=trials)
    write_new(output/"coordinator-plan.json",{"plan":plan.model_dump(mode="json"),"sha256":digest(plan.model_dump(mode="json"))})
    (output/"SHARING.txt").write_text("Share only the assigned participant folder. Keep coordinator plan, labels and results private. Slots are not people. Record actual consent separately; no response has been generated.\n",encoding="utf-8")
    return plan


class StudyStore:
    def __init__(self,workspace,clock=utc_now):
        self.workspace=Path(workspace)
        self.clock=clock
        artifact=json.loads((self.workspace/"coordinator-plan.json").read_text(encoding="utf-8"))
        self.plan=StudyPlan.model_validate(artifact["plan"])
        self.plan_hash=digest(artifact["plan"])
        if self.plan_hash!=artifact["sha256"]:
            raise ValueError("Study plan hash mismatch")
        keys={(t.participant,t.task) for t in self.plan.trials}
        if len(keys)!=len(self.plan.trials):
            raise ValueError("Duplicate study assignment")
        for trial in self.plan.trials:
            expected=f"participants/{trial.participant}/task_{trial.task}.json"
            if trial.material_path!=expected:
                raise ValueError("Study material path/content mismatch")
            material=json.loads((self.workspace/expected).read_text(encoding="utf-8"))
            if digest(material)!=trial.material_sha256:
                raise ValueError("Study material path/content mismatch")
            readable=(self.workspace/expected).with_suffix(".md").read_text(encoding="utf-8")
            expected_hash=trial.readable_sha256 or hashlib.sha256(material_markdown(material).encode()).hexdigest()
            if hashlib.sha256(readable.encode()).hexdigest()!=expected_hash:
                raise ValueError("Readable study material content mismatch")
        self.database=self.workspace/"collection.sqlite3"
        with self.connect() as db:
            db.executescript("CREATE TABLE IF NOT EXISTS study_meta (plan_sha256 TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS consents (participant TEXT PRIMARY KEY, recorded_at TEXT NOT NULL, protocol TEXT NOT NULL); CREATE TABLE IF NOT EXISTS withdrawals (participant TEXT PRIMARY KEY, recorded_at TEXT NOT NULL, reason TEXT NOT NULL); CREATE TABLE IF NOT EXISTS starts (participant TEXT NOT NULL, task TEXT NOT NULL, started_at TEXT NOT NULL, PRIMARY KEY(participant,task)); CREATE TABLE IF NOT EXISTS responses (participant TEXT NOT NULL, task TEXT NOT NULL, payload TEXT NOT NULL, sha256 TEXT NOT NULL, PRIMARY KEY(participant,task));")
            row=db.execute("SELECT plan_sha256 FROM study_meta").fetchone()
            if row and row[0]!=self.plan_hash:
                raise ValueError("Collection belongs to another plan")
            if not row:
                db.execute("INSERT INTO study_meta VALUES (?)",(self.plan_hash,))

    @contextmanager
    def connect(self):
        db=sqlite3.connect(self.database,timeout=10)
        db.row_factory=sqlite3.Row
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def trial(self,participant,task=None):
        rows=[t for t in self.plan.trials if t.participant==participant and (task is None or t.task==task)]
        if not rows:
            raise ValueError("Unknown participant slot/task")
        return rows

    def consent(self,participant,confirmed=False):
        self.trial(participant)
        if confirmed is not True:
            raise ValueError("Record actual explicit consent before collection")
        with self.connect() as db:
            if db.execute("SELECT 1 FROM withdrawals WHERE participant=?",(participant,)).fetchone():
                raise ValueError("Participant withdrew; no further collection")
            if db.execute("SELECT 1 FROM consents WHERE participant=?",(participant,)).fetchone():
                return
            db.execute("INSERT INTO consents VALUES (?,?,?)",(participant,self.clock(),self.plan.protocol))

    def tasks(self,participant):
        trials=sorted(self.trial(participant),key=lambda t:t.order)
        with self.connect() as db:
            return [{"task":trial.task,"order":trial.order,"material":str((self.workspace/trial.material_path).with_suffix(".md")),"started":bool(db.execute("SELECT 1 FROM starts WHERE participant=? AND task=?",(participant,trial.task)).fetchone()),"submitted":bool(db.execute("SELECT 1 FROM responses WHERE participant=? AND task=?",(participant,trial.task)).fetchone())} for trial in trials]

    def active(self,db,participant):
        if not db.execute("SELECT 1 FROM consents WHERE participant=?",(participant,)).fetchone() or db.execute("SELECT 1 FROM withdrawals WHERE participant=?",(participant,)).fetchone():
            raise ValueError("Actual consent required and participant must not have withdrawn")

    def start(self,participant,task):
        trial=self.trial(participant,task)[0]
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            self.active(db,participant)
            for earlier in self.trial(participant):
                if earlier.order<trial.order and not db.execute("SELECT 1 FROM responses WHERE participant=? AND task=?",(participant,earlier.task)).fetchone():
                    raise ValueError("Complete earlier assigned tasks first")
            existing=db.execute("SELECT started_at FROM starts WHERE participant=? AND task=?",(participant,task)).fetchone()
            if existing:
                return existing[0]
            started=self.clock()
            db.execute("INSERT INTO starts VALUES (?,?,?)",(participant,task,started))
            return started

    def submit(self,participant,task,assessment,rationale,confidence,workload):
        trial=self.trial(participant,task)[0]
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            self.active(db,participant)
            started=db.execute("SELECT started_at FROM starts WHERE participant=? AND task=?",(participant,task)).fetchone()
            if not started:
                raise ValueError("Start the assigned task before submitting")
            ended=self.clock()
            elapsed=(datetime.fromisoformat(ended)-datetime.fromisoformat(started[0])).total_seconds()
            record=Response(participant=participant,task=task,condition=trial.condition,scenario_id=trial.scenario_id,input_revision=trial.input_revision,assessment=assessment,rationale=rationale,confidence=confidence,workload=workload,started_at=started[0],submitted_at=ended,elapsed_seconds=elapsed,source_sha256=source_fingerprint())
            db.execute("INSERT INTO responses VALUES (?,?,?,?)",(participant,task,record.model_dump_json(),digest(record.model_dump(mode="json"))))
            return record

    def withdraw(self,participant,reason):
        self.trial(participant)
        if not reason.strip():
            raise ValueError("Record a withdrawal reason")
        with self.connect() as db:
            db.execute("INSERT INTO withdrawals VALUES (?,?,?)",(participant,self.clock(),reason.strip()))

    def export(self):
        with self.connect() as db:
            responses=[]
            for row in db.execute("SELECT payload,sha256 FROM responses ORDER BY rowid"):
                record=Response.model_validate_json(row[0])
                if digest(record.model_dump(mode="json"))!=row[1]:
                    raise ValueError("Stored participant response hash mismatch")
                trial=self.trial(record.participant,record.task)[0]
                if (record.scenario_id,record.input_revision,record.condition)!=(trial.scenario_id,trial.input_revision,trial.condition):
                    raise ValueError("Response assignment/revision mismatch")
                responses.append(record.model_dump(mode="json"))
            return {"plan_sha256":self.plan_hash,"consents":[dict(r) for r in db.execute("SELECT * FROM consents")],"withdrawals":[dict(r) for r in db.execute("SELECT * FROM withdrawals")],"starts":[dict(r) for r in db.execute("SELECT * FROM starts")],"responses":responses}


def analyze(workspace,root,annotations=None):
    store=StudyStore(workspace)
    if store.plan.input_sha256!=input_fingerprint(root):
        raise ValueError("Study input hashes changed")
    data=store.export()
    withdrawn={r["participant"] for r in data["withdrawals"]}
    active=[r for r in data["responses"] if r["participant"] not in withdrawn]
    labels=json.loads(annotations.read_text(encoding="utf-8")) if annotations else None
    independent=bool(labels and attested(labels))
    if independent:
        validate_independent_review(labels,root)
    gold={r["id"]:r for r in labels["scenarios"]} if independent else {}
    groups={}
    participant_scores={}
    for condition in CONDITIONS:
        rows=[r for r in active if r["condition"]==condition]
        times=[r["elapsed_seconds"] for r in rows if r["elapsed_seconds"]<=store.plan.max_timing_seconds]
        correct=[]
        for row in rows:
            if independent:
                expected="request_clarification" if gold[row["scenario_id"]]["assumptions"] else "no_clarification"
                value=int(row["assessment"]==expected)
                correct.append(value)
                participant_scores.setdefault(row["participant"],{}).setdefault(condition,[]).append(value)
        groups[condition]={"assigned_trials":sum(t.condition==condition for t in store.plan.trials),"observed_responses":len(rows),"abstentions":sum(r["assessment"]=="insufficient_context" for r in rows),"accuracy":statistics.mean(correct) if correct else None,"mean_wall_seconds":statistics.mean(times) if times else None,"timing_exclusions":len(rows)-len(times),"mean_workload":statistics.mean(r["workload"] for r in rows) if rows else None}
    differences=[]
    for treatment in CONDITIONS[1:]:
        deltas=[statistics.mean(values[treatment])-statistics.mean(values["source"]) for values in participant_scores.values() if "source" in values and treatment in values]
        differences.append({"reference":"source","treatment":treatment,"paired_participants":len(deltas),"mean_accuracy_difference":statistics.mean(deltas) if deltas else None})
    return {"status":"awaiting_participants" if not active else "awaiting_independent_labels" if not independent else "observed_descriptive_results","plan_sha256":store.plan_hash,"planned_slots":store.plan.slots,"consented_slots":len(data["consents"]),"withdrawn_slots":len(withdrawn),"observed_active_responses":len(active),"unanswered_active_trials":sum(t.participant not in withdrawn for t in store.plan.trials)-len(active),"independent_review_attested":independent,"annotation_sha256":hashlib.sha256(annotations.read_bytes()).hexdigest() if annotations else None,"groups":groups,"participant_paired_differences":differences,"scope":"Research assessment only, never application approval. Missing responses are not incorrect answers. Abstentions count as incorrect only with independent labels. Timing is wall clock; prespecified >3600-second responses are excluded from timing summaries, retained for decisions. Withdrawn responses are retained in raw audit and excluded from summaries. No inferential/generalization claim."}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    commands=parser.add_subparsers(dest="command",required=True)
    create=commands.add_parser("prepare")
    create.add_argument("--input-root",type=Path,required=True)
    create.add_argument("--mappings",type=Path,required=True)
    create.add_argument("--output",type=Path,required=True)
    create.add_argument("--slots",type=int,default=6)
    create.add_argument("--seed",type=int,default=0)
    for name in ("tasks","consent","start","submit","withdraw","export","analyze"):
        sub=commands.add_parser(name)
        sub.add_argument("--workspace",type=Path,required=True)
        if name in {"tasks","consent","start","submit","withdraw"}:
            sub.add_argument("--participant",required=True)
        if name in {"start","submit"}:
            sub.add_argument("--task",required=True)
        if name=="consent":
            sub.add_argument("--confirm",action="store_true")
        if name=="withdraw":
            sub.add_argument("--reason",required=True)
        if name=="submit":
            sub.add_argument("--assessment",choices=["request_clarification","no_clarification","insufficient_context"],required=True)
            sub.add_argument("--rationale",required=True)
            sub.add_argument("--confidence",type=float,required=True)
            sub.add_argument("--workload",type=int,required=True)
        if name in {"export","analyze"}:
            sub.add_argument("--output",type=Path,required=True)
        if name=="analyze":
            sub.add_argument("--input-root",type=Path,required=True)
            sub.add_argument("--annotations",type=Path)
    args=parser.parse_args()
    if args.command=="prepare":
        plan=asyncio.run(prepare(args.input_root,json.loads(args.mappings.read_text(encoding="utf-8")),args.output,args.slots,args.seed))
        print(json.dumps({"planned_slots":plan.slots,"trials":len(plan.trials),"actual_responses":0}))
        return
    if args.command=="analyze":
        result=analyze(args.workspace,args.input_root,args.annotations)
        write_new(args.output,result)
        print(json.dumps(result,indent=2))
        return
    store=StudyStore(args.workspace)
    if args.command=="tasks":
        print(json.dumps(store.tasks(args.participant),indent=2))
    elif args.command=="consent":
        store.consent(args.participant,args.confirm)
    elif args.command=="start":
        print(json.dumps({"started_at":store.start(args.participant,args.task)}))
    elif args.command=="submit":
        print(store.submit(args.participant,args.task,args.assessment,args.rationale,args.confidence,args.workload).model_dump_json(indent=2))
    elif args.command=="withdraw":
        store.withdraw(args.participant,args.reason)
    else:
        write_new(args.output,store.export())


if __name__ == "__main__":
    main()
