"""Convert the synthetic student fixture into a school-mappable import CSV.

Example:
python scripts/export_student_demo_csv.py --academic-year 2026 --level Junior --class-name "Grade 8 A" --term "Term 3" --output /tmp/phikila-students.csv
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests" / "fixtures" / "phikila_students_and_examination_demo.json"
HEADERS = [
    "admission_number", "first_name", "middle_name", "last_name",
    "preferred_name", "date_of_birth", "gender", "email", "phone",
    "address", "nationality", "national_id", "admission_date", "status",
    "academic_year", "level", "class", "term", "guardian_full_name",
    "guardian_relationship", "guardian_phone", "guardian_email",
]


def convert(output: Path, academic_year: str, level: str, school_class: str, term: str) -> int:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    if not data.get("metadata", {}).get("synthetic"):
        raise ValueError("Refusing to export a fixture not explicitly marked synthetic.")
    with output.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=HEADERS)
        writer.writeheader()
        for student in data["students"]:
            guardian = student["guardian"]
            writer.writerow({
                "admission_number": student["admission_number"],
                "first_name": student["first_name"],
                "middle_name": student.get("middle_name") or "",
                "last_name": student["last_name"],
                "preferred_name": student.get("preferred_name") or "",
                "date_of_birth": student.get("date_of_birth") or "",
                "gender": student.get("gender") or "",
                "email": student.get("email") or "",
                "phone": student.get("phone") or "",
                "address": student.get("address") or "",
                "nationality": student.get("nationality") or "Kenyan",
                "national_id": student.get("national_id") or "",
                "admission_date": student.get("admission_date") or "",
                "status": student.get("status") or "active",
                "academic_year": academic_year,
                "level": level,
                "class": school_class,
                "term": term,
                "guardian_full_name": guardian["full_name"],
                "guardian_relationship": guardian["relationship"],
                "guardian_phone": guardian["phone"],
                "guardian_email": guardian.get("email") or "",
            })
    return len(data["students"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--academic-year", required=True, help="Exact academic-year name in the school setup")
    parser.add_argument("--level", required=True, help="Exact education-level name or code in the school setup")
    parser.add_argument("--class-name", required=True, help="Exact class name for that year and level")
    parser.add_argument("--term", required=True, help="Exact term name for that academic year")
    parser.add_argument("--output", type=Path, default=Path("phikila-student-demo-import.csv"))
    args = parser.parse_args()
    count = convert(args.output, args.academic_year, args.level, args.class_name, args.term)
    print(f"Wrote {count} synthetic student rows to {args.output}")

if __name__ == "__main__":
    main()
