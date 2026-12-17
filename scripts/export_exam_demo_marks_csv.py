"""Convert synthetic examination scores into the application's marks-import CSV."""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests" / "fixtures" / "phikila_students_and_examination_demo.json"


def parse_subject_ids(values: list[str]) -> dict[str, int]:
    result: dict[str, int] = {}
    for value in values:
        code, separator, raw_id = value.partition("=")
        if not separator or not code.strip():
            raise ValueError(f"Invalid subject mapping '{value}'. Use CODE=ID.")
        subject_id = int(raw_id)
        if subject_id < 1:
            raise ValueError("Subject IDs must be positive integers.")
        code = code.strip().upper()
        if code in result:
            raise ValueError(f"Duplicate mapping for subject code {code}.")
        result[code] = subject_id
    if len(set(result.values())) != len(result):
        raise ValueError("Each subject code must map to a different subject ID.")
    return result


def convert(output: Path, subject_ids: dict[str, int]) -> int:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    if not data.get("metadata", {}).get("synthetic"):
        raise ValueError("Refusing to convert a fixture not marked synthetic.")
    subjects = data["examination"]["subjects"]
    expected = {subject["code"] for subject in subjects}
    missing = sorted(expected - subject_ids.keys())
    extra = sorted(subject_ids.keys() - expected)
    if missing or extra:
        raise ValueError(f"Subject mappings mismatch. Missing: {missing}; unknown: {extra}.")
    students = {student["admission_number"] for student in data["students"]}
    rows = []
    for subject in subjects:
        for admission, score in subject["marks"].items():
            if admission not in students:
                raise ValueError(f"Unknown admission number in fixture: {admission}")
            if not isinstance(score, (int, float)) or score < 0 or score > subject["total_marks"]:
                raise ValueError(f"Invalid score for {admission} in {subject['code']}.")
            rows.append({
                "admission_number": admission,
                "subject_id": subject_ids[subject["code"]],
                "score": score,
                "remarks": "",
            })
    with output.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=["admission_number", "subject_id", "score", "remarks"])
        writer.writeheader()
        writer.writerows(rows)
    return len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("phikila-exam-marks-demo.csv"))
    parser.add_argument("--subject", action="append", default=[], metavar="CODE=ID",
                        help="School subject code to actual subject ID; repeat for all nine fixture subjects.")
    args = parser.parse_args()
    count = convert(args.output, parse_subject_ids(args.subject))
    print(f"Wrote {count} fictional marks to {args.output}. Review the CSV before importing.")


if __name__ == "__main__":
    main()
