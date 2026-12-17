"""Offline tests for conversion to the student-import CSV format."""
import csv
import tempfile
import unittest
from pathlib import Path

from scripts.export_student_demo_csv import convert, HEADERS


class StudentDemoCsvTests(unittest.TestCase):
    def test_exports_all_students_with_school_specific_context_and_guardians(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "students.csv"
            count = convert(output, "2026 Academic Year", "Junior", "Grade 8 A", "Term 3")
            self.assertEqual(count, 10)
            with output.open(encoding="utf-8-sig", newline="") as stream:
                reader = csv.DictReader(stream)
                self.assertEqual(reader.fieldnames, HEADERS)
                rows = list(reader)
            self.assertEqual(len(rows), 10)
            self.assertEqual(rows[0]["academic_year"], "2026 Academic Year")
            self.assertEqual(rows[0]["level"], "Junior")
            self.assertEqual(rows[0]["class"], "Grade 8 A")
            self.assertEqual(rows[0]["term"], "Term 3")
            self.assertTrue(rows[0]["guardian_full_name"])
            self.assertTrue(rows[0]["guardian_relationship"])
            self.assertTrue(rows[0]["guardian_phone"])
            self.assertEqual(len({row["admission_number"] for row in rows}), 10)


if __name__ == "__main__":
    unittest.main()
