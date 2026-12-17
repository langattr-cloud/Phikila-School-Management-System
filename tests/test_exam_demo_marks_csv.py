"""Offline tests for the synthetic marks CSV converter."""
import csv
import tempfile
import unittest
from pathlib import Path

from scripts.export_exam_demo_marks_csv import convert, parse_subject_ids


class ExamDemoMarksCsvTests(unittest.TestCase):
    def test_exports_all_marks_with_supplied_subject_ids(self):
        mapping = parse_subject_ids([f"{code}={index}" for index, code in enumerate(
            ["ENG", "KIS", "MAT", "SCI", "AGR", "SST", "CRE", "CA", "PRETECH"], start=11
        )])
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "marks.csv"
            count = convert(output, mapping)
            self.assertEqual(count, 90)
            with output.open(encoding="utf-8-sig", newline="") as stream:
                rows = list(csv.DictReader(stream))
            self.assertEqual(len(rows), 90)
            self.assertEqual(set(row["subject_id"] for row in rows), {str(value) for value in mapping.values()})
            self.assertEqual(len({(row["admission_number"], row["subject_id"]) for row in rows}), 90)

    def test_requires_complete_unique_subject_mapping(self):
        with self.assertRaises(ValueError):
            parse_subject_ids(["ENG=1", "KIS=1"])
        with self.assertRaises(ValueError):
            convert(Path("unused.csv"), {"ENG": 1})


if __name__ == "__main__":
    unittest.main()
