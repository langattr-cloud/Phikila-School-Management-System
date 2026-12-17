"""Offline integrity checks for the synthetic student/exam fixture."""
import json
import unittest
from pathlib import Path

FIXTURE = Path(__file__).parent / "fixtures" / "phikila_students_and_examination_demo.json"


class StudentExamDemoFixtureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads(FIXTURE.read_text(encoding="utf-8"))
        cls.students = cls.data["students"]
        cls.exam = cls.data["examination"]

    def test_fixture_is_explicitly_synthetic(self):
        self.assertTrue(self.data["metadata"]["synthetic"])

    def test_admission_numbers_are_unique(self):
        numbers = [student["admission_number"] for student in self.students]
        self.assertEqual(len(numbers), len(set(numbers)))

    def test_each_student_has_guardian_and_academic_placement(self):
        for student in self.students:
            self.assertTrue(student["guardian"]["full_name"])
            self.assertTrue(student["guardian"]["relationship"])
            self.assertTrue(student["academic_placement"]["academic_year"])
            self.assertTrue(student["academic_placement"]["grade"])

    def test_every_subject_has_one_valid_score_per_student(self):
        admission_numbers = {student["admission_number"] for student in self.students}
        self.assertEqual(len(self.exam["subjects"]), 9)
        for subject in self.exam["subjects"]:
            self.assertEqual(set(subject["marks"]), admission_numbers)
            self.assertEqual(subject["total_marks"], 100)
            for score in subject["marks"].values():
                self.assertIsInstance(score, int)
                self.assertGreaterEqual(score, 0)
                self.assertLessEqual(score, subject["total_marks"])

    def test_cohort_totals_and_averages(self):
        subjects = self.exam["subjects"]
        for student in self.students:
            total = sum(subject["marks"][student["admission_number"]] for subject in subjects)
            average = round(total / len(subjects), 1)
            self.assertGreaterEqual(total, 0)
            self.assertLessEqual(total, len(subjects) * 100)
            self.assertGreaterEqual(average, 0)
            self.assertLessEqual(average, 100)


if __name__ == "__main__":
    unittest.main()
