# Student and examination demo dataset

This fixture is synthetic demonstration data for the Phikila student and examination modules. It is **not** a database migration or a production seed.

## Included records

- 10 fictional Grade 8 learners with unique admission numbers.
- One fictional parent/guardian per learner.
- One 2026 Term 3 Junior School mock examination.
- Nine learning areas with marks out of 100 for every learner.

## Safe use

1. Create or select the target school's 2026 academic year, Junior education level, Grade 8, Stream A (or the matching school class), and Term 3 in the application.
2. Ensure the nine learning areas exist in the school's Subjects module.
3. Use the Students module to admit the learners and add their guardians. The fixture's `academic_placement` values are labels, not database IDs; resolve the corresponding IDs in the target school.
4. Create the exam series and examination in Examination Setup, then assign each learning area to the correct Grade 8 class.
5. Enter the marks using Mark Entry and review generated results before publishing.

Do not load this fixture directly into a live database. Student creation and examination assignment require school-scoped IDs and authenticated permissions; the application APIs enforce those relationships. This repository's `.env` database URL points to the live Supabase database, so running an ad-hoc seed script or migration without an explicit environment check can modify production data.

## Validation

Run the fixture validator with:

```bash
python -m unittest tests.test_student_exam_demo_fixture
```

The validators check the learner/admission-number relationships, subject coverage, score bounds, CSV column mapping, guardian fields, and computed cohort totals/averages. They do not connect to a database. Run both with `python -m unittest tests.test_student_exam_demo_fixture tests.test_student_demo_csv`.
