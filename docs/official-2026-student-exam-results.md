# Official 2026 student records and end-of-year examination results

This implementation supports the school's real, approved 2026 student records and end-of-year examination results. It does not provide fictional learner records or generated marks.

## Student records

Use the Students module's CSV or XLSX import with the school's verified student register. Guardian details may be included using:

- `guardian_full_name`
- `guardian_relationship`
- `guardian_phone`
- `guardian_email`

Academic year, education level, class, and term values must match records configured for the authenticated school. Review the import validation report before committing a batch.

## End-of-year examination results

Use Examination Setup to select the official 2026 examination and configure the correct school-specific subject assignments, class/enrollment scope, and maximum marks.

The Examination → Mark Entry screen accepts a UTF-8 CSV with these columns:

```csv
admission_number,subject_id,score,remarks
ACTUAL-ADMISSION-NUMBER,ACTUAL-SUBJECT-ID,88,Verified result
```

Replace the illustrative row with marks transcribed from the school's approved results register. Subject IDs must be the actual IDs configured for the school and examination; do not assume IDs from another school or environment.

The import API resolves admission numbers within the authenticated school, validates the full batch before saving, checks active enrollment against the exact subject/class assignment, enforces score limits and teacher assignment permissions, and writes marks through the existing audited score workflow. Invalid batches are rejected without saving marks. CSV uploads are limited to 5 MB.

## Data integrity and production safeguards

- Do not generate, infer, or substitute student identities or examination scores.
- Reconcile admission numbers, subject mappings, maximum marks, and totals against the approved 2026 source register before import.
- Keep the source register and import file under the school's normal access controls.
- Do not run ad-hoc seed scripts or migrations against the live Supabase database.
- No production student records or examination marks have been imported as part of this code change.

## Verification before publishing

1. Confirm the selected academic year and examination are the official 2026 end-of-year records.
2. Verify the learner roster and subject assignments against school records.
3. Import the approved marks CSV and resolve every validation error.
4. Reconcile subject totals and each learner's overall result against the approved mark sheets.
5. Have an authorised school administrator review and publish the results.
