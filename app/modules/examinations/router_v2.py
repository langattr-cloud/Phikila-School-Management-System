"""Examination management API using canonical academic enrollment context."""
from __future__ import annotations
from datetime import date
from io import StringIO
import csv
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, status
from pydantic import BaseModel, Field
from sqlalchemy import delete as sa_delete, text
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.modules.platform.tenancy import Principal, require_role
from app.modules.students.models_v2 import Student, StudentEnrollment
from app.modules.teachers.models import Teacher
from app.modules.academics.models import AcademicYear, Level, SchoolClass, Term
from . import models_v2 as m
from . import schemas_v2 as s
from .grading import compute_grade
from .results import build_results, resolve_student_education_level

router = APIRouter()

@router.get("/kjsea/analysis", response_model=dict)
def kjsea_analysis(
    assessment_year: int = Query(default=2026, ge=2000, le=2100),
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_role("viewer", "teacher", "admin")),
):
    """Return school-scoped KJSEA summaries and a highest-to-lowest leaderboard.

    KJSEA levels are ordinal achievement levels, not percentages. The analysis
    therefore ranks by total_points and never computes percentage averages.
    """
    # Older KJSEA imports use the legacy school_info/students_v2 school ID.
    # Resolve that ID from the active platform school's name only when the
    # current tenant ID has no KJSEA rows. Never move or rewrite learner data.
    result_school_id = principal.school_id
    rows = db.execute(text("""
        SELECT r.assessment_number, r.class_code, r.position, r.gender,
               r.learning_area_levels, r.total_points, r.placement_school,
               r.placement_category, s.first_name, s.middle_name, s.last_name
        FROM kjsea_assessment_results r
        JOIN students_v2 s ON s.id = r.student_id AND s.school_id = r.school_id
        WHERE r.school_id = :school_id AND r.assessment_year = :assessment_year
        ORDER BY r.total_points DESC, r.position ASC NULLS LAST,
                 s.last_name ASC, s.first_name ASC
    """), {"school_id": result_school_id, "assessment_year": assessment_year}).mappings().all()

    if not rows:
        platform_school = db.execute(
            text("SELECT name FROM tt_schools WHERE id = :school_id"),
            {"school_id": principal.school_id},
        ).mappings().first()
        if platform_school and platform_school["name"]:
            ignored = {"primary", "junior", "secondary", "basic", "b", "sch", "school"}
            def school_key(value: str) -> str:
                return "".join(
                    token for token in "".join(
                        char.lower() if char.isalnum() else " " for char in value
                    ).split() if token not in ignored
                )
            platform_key = school_key(platform_school["name"])
            legacy_schools = db.execute(
                text("SELECT id, name FROM school_info WHERE name IS NOT NULL")
            ).mappings().all()
            matches = [
                row for row in legacy_schools
                if school_key(row["name"]) == platform_key and platform_key
            ]
            if len(matches) == 1:
                result_school_id = matches[0]["id"]
                rows = db.execute(text("""
                    SELECT r.assessment_number, r.class_code, r.position, r.gender,
                           r.learning_area_levels, r.total_points, r.placement_school,
                           r.placement_category, s.first_name, s.middle_name, s.last_name
                    FROM kjsea_assessment_results r
                    JOIN students_v2 s ON s.id = r.student_id AND s.school_id = r.school_id
                    WHERE r.school_id = :school_id AND r.assessment_year = :assessment_year
                    ORDER BY r.total_points DESC, r.position ASC NULLS LAST,
                             s.last_name ASC, s.first_name ASC
                """), {"school_id": result_school_id, "assessment_year": assessment_year}).mappings().all()

    learners = []
    stream_stats = {}
    gender_stats = {}
    for index, row in enumerate(rows, start=1):
        gender_code = row["gender"]
        gender = {"F": "Female", "M": "Male", "Female": "Female", "Male": "Male"}.get(gender_code, "Not recorded")
        stream = row["class_code"] or "Not recorded"
        name = " ".join(part for part in (
            row["first_name"], row["middle_name"], row["last_name"]
        ) if part)
        learner = {
            "rank": index,
            "assessment_number": row["assessment_number"],
            "learner_name": name,
            "gender": gender,
            "stream": stream,
            "position": row["position"],
            "total_points": row["total_points"],
            "learning_area_levels": row["learning_area_levels"] or {},
            "placement_school": row["placement_school"],
            "placement_category": row["placement_category"],
        }
        learners.append(learner)
        for key, label in ((gender_stats, gender), (stream_stats, stream)):
            stat = key.setdefault(label, {"learners": 0, "total_points": 0, "highest_points": None, "lowest_points": None})
            points = int(row["total_points"] or 0)
            stat["learners"] += 1
            stat["total_points"] += points
            stat["highest_points"] = points if stat["highest_points"] is None else max(stat["highest_points"], points)
            stat["lowest_points"] = points if stat["lowest_points"] is None else min(stat["lowest_points"], points)

    def finish(stats):
        return [
            {"group": label, **values,
             "average_points": round(values["total_points"] / values["learners"], 2) if values["learners"] else None}
            for label, values in sorted(stats.items())
        ]

    return {
        "assessment_year": assessment_year,
        "cohort_size": len(learners),
        "overall_highest_points": learners[0]["total_points"] if learners else None,
        "overall_lowest_points": learners[-1]["total_points"] if learners else None,
        "gender_analysis": finish(gender_stats),
        "stream_analysis": finish(stream_stats),
        "leaderboard": learners,
    }


class ExamSubjectAssignment(BaseModel):
    subject_id: int
    academic_year_id: int
    level_id: int
    school_class_id: int
    teacher_id: int | None = Field(default=None)
    total_marks: int = Field(default=100, ge=1)
    exam_date: date | None = None

def _exam(db, school_id, exam_id):
    row = db.query(m.ExaminationV2).filter(m.ExaminationV2.id == exam_id, m.ExaminationV2.school_id == school_id).first()
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Examination not found.")
    return row

def _series(db, school_id, series_id):
    row = db.query(m.ExaminationSeries).filter(m.ExaminationSeries.id == series_id, m.ExaminationSeries.school_id == school_id).first()
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Examination series not found.")
    return row

def _school_class(db, school_id, school_class_id, academic_year_id, level_id):
    row = db.query(SchoolClass).filter(
        SchoolClass.id == school_class_id,
        SchoolClass.school_id == school_id,
        SchoolClass.academic_year_id == academic_year_id,
    ).first()
    if not row:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Grade does not belong to the selected academic year.")
    if row.level_id is not None and row.level_id != level_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Grade does not belong to the selected education level.")
    return row

def _class_labels(row: SchoolClass) -> tuple[str, str | None]:
    name = (row.name or "").strip()
    grade = (row.grade or "").strip()
    if not grade:
        grade = name
        if name.lower().startswith("grade "):
            grade = name.split(" ", 1)[1]
    stream = None
    # Current production stores stream identity in the class name/code rather than
    # a streams table. Only expose a stream when the class clearly has a suffix.
    import re
    match = re.match(r"^(.+?)[-_ ]([A-Za-z])$", name)
    if match and match.group(1).strip().lower() != grade.lower():
        stream = match.group(2).upper()
    return grade or name, stream

def _assignment(db, school, exam, subject, year, school_class_id):
    return db.query(m.ExamSubject).filter(
        m.ExamSubject.school_id == school,
        m.ExamSubject.exam_id == exam,
        m.ExamSubject.subject_id == subject,
        m.ExamSubject.academic_year_id == year,
        m.ExamSubject.school_class_id == school_class_id,
    ).first()

def _teacher(db, teacher_id):
    if teacher_id is not None and not db.query(Teacher.id).filter(Teacher.id == teacher_id).first():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Assigned teacher does not exist.")

def _subject_response(db, row):
    school_class = db.query(SchoolClass).filter(SchoolClass.id == row.school_class_id, SchoolClass.school_id == row.school_id).first()
    if not school_class:
        raise HTTPException(status.HTTP_409_CONFLICT, "The grade assigned to this examination no longer exists.")
    grade, stream = _class_labels(school_class)
    return {
        "id": row.id,
        "exam_id": row.exam_id,
        "subject_id": row.subject_id,
        "academic_year_id": row.academic_year_id,
        "level_id": row.level_id,
        "school_class_id": row.school_class_id,
        "grade": grade,
        "stream": stream,
        "teacher_id": row.teacher_id,
        "total_marks": row.total_marks,
        "exam_date": row.exam_date,
    }

def _can_enter(db, p, exam_id, subject, student):
    if p.at_least("scheduler"):
        return True
    if p.role != "teacher" or p.teacher_id is None:
        return False
    enrollment = db.query(StudentEnrollment).filter(
        StudentEnrollment.student_id == student,
        StudentEnrollment.school_id == p.school_id,
        StudentEnrollment.status == "active",
    ).order_by(StudentEnrollment.enrollment_date.desc(), StudentEnrollment.id.desc()).first()
    if not enrollment or not enrollment.school_class_id:
        return False
    row = _assignment(db, p.school_id, exam_id, subject, enrollment.academic_year_id, enrollment.school_class_id)
    return bool(row and row.teacher_id == p.teacher_id)

def _assert_mutable(exam):
    if exam.status not in ("draft", "active"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Submitted, verified, approved, published or locked results cannot be changed. Return results for correction first.")

def _validate_assignment(db, school_id, exam, payload):
    if payload.academic_year_id != exam.series.academic_year_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Subject assignment must use the examination series academic year.")
    if exam.series.level_id is not None and payload.level_id != exam.series.level_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Subject assignment must use the examination series education level.")
    if not db.query(AcademicYear.id).filter(AcademicYear.id == payload.academic_year_id, AcademicYear.school_id == school_id).first():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Academic year does not belong to this school.")
    if not db.query(Level.id).filter(Level.id == payload.level_id, Level.school_id == school_id).first():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Education level does not belong to this school.")
    return _school_class(db, school_id, payload.school_class_id, payload.academic_year_id, payload.level_id)

@router.get("/examinations/series", response_model=list[s.SeriesResponse])
def list_series(db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer", "teacher", "admin"))):
    return db.query(m.ExaminationSeries).filter(m.ExaminationSeries.school_id == principal.school_id).order_by(m.ExaminationSeries.created_at.desc()).all()

@router.post("/examinations/series", response_model=s.SeriesResponse, status_code=201)
def create_series(payload: s.SeriesCreate, db: Session = Depends(get_db), principal: Principal = Depends(require_role("admin"))):
    if not db.query(Level.id).filter(Level.id == payload.level_id, Level.school_id == principal.school_id).first():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Education level does not belong to this school.")
    if payload.academic_year_id is not None and not db.query(AcademicYear.id).filter(AcademicYear.id == payload.academic_year_id, AcademicYear.school_id == principal.school_id).first():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Academic year does not belong to this school.")
    if payload.term_id is not None:
        term = db.query(Term).filter(Term.id == payload.term_id, Term.school_id == principal.school_id).first()
        if not term or (payload.academic_year_id is not None and term.academic_year_id != payload.academic_year_id):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Term does not belong to the selected academic year.")
    x = m.ExaminationSeries(school_id=principal.school_id, **payload.model_dump())
    db.add(x); db.commit(); db.refresh(x); return x

@router.patch("/examinations/series/{series_id}", response_model=s.SeriesResponse)
def update_series(series_id: int, payload: s.SeriesUpdate, db: Session = Depends(get_db), principal: Principal = Depends(require_role("admin"))):
    x = _series(db, principal.school_id, series_id)
    if x.status == "locked":
        raise HTTPException(status.HTTP_409_CONFLICT, "Locked examination series cannot be changed.")
    data = payload.model_dump(exclude_unset=True)
    level_id = data.get("level_id", x.level_id)
    year_id = data.get("academic_year_id", x.academic_year_id)
    term_id = data.get("term_id", x.term_id)
    if level_id is not None and not db.query(Level.id).filter(Level.id == level_id, Level.school_id == principal.school_id).first():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Education level does not belong to this school.")
    if x.level_id is not None and level_id != x.level_id and db.query(m.ExaminationV2.id).filter(m.ExaminationV2.series_id == x.id).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "The level cannot be changed after examinations have been added to this series.")
    if year_id is not None and not db.query(AcademicYear.id).filter(AcademicYear.id == year_id, AcademicYear.school_id == principal.school_id).first():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Academic year does not belong to this school.")
    if term_id is not None:
        term = db.query(Term).filter(Term.id == term_id, Term.school_id == principal.school_id).first()
        if not term or (year_id is not None and term.academic_year_id != year_id):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Term does not belong to the selected academic year.")
    for key, value in data.items(): setattr(x, key, value)
    db.commit(); db.refresh(x); return x

@router.get("/examinations", response_model=list[s.ExaminationResponse])
def list_examinations(series_id: int | None = Query(default=None), db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer", "teacher", "admin"))):
    q = db.query(m.ExaminationV2).filter(m.ExaminationV2.school_id == principal.school_id)
    if series_id is not None: q = q.filter(m.ExaminationV2.series_id == series_id)
    return q.order_by(m.ExaminationV2.created_at.desc()).all()

@router.post("/examinations", response_model=s.ExaminationResponse, status_code=201)
def create_examination(payload: s.ExaminationCreate, db: Session = Depends(get_db), principal: Principal = Depends(require_role("admin"))):
    _series(db, principal.school_id, payload.series_id)
    x = m.ExaminationV2(school_id=principal.school_id, **payload.model_dump()); db.add(x); db.commit(); db.refresh(x); return x

@router.get("/examinations/{exam_id}", response_model=s.ExaminationResponse)
def get_examination(exam_id: int, db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer", "teacher", "admin"))): return _exam(db, principal.school_id, exam_id)

@router.patch("/examinations/{exam_id}", response_model=s.ExaminationResponse)
def update_examination(exam_id: int, payload: s.ExaminationUpdate, db: Session = Depends(get_db), principal: Principal = Depends(require_role("admin"))):
    x = _exam(db, principal.school_id, exam_id); _assert_mutable(x)
    data = payload.model_dump(exclude_unset=True); total = data.get("total_marks", x.total_marks); passing = data.get("passing_marks", x.passing_marks)
    if passing > total: raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Passing marks cannot be greater than total marks.")
    for key, value in data.items(): setattr(x, key, value)
    db.commit(); db.refresh(x); return x

@router.delete("/examinations/{exam_id}", status_code=204)
def delete_examination(exam_id: int, db: Session = Depends(get_db), principal: Principal = Depends(require_role("admin"))):
    x = _exam(db, principal.school_id, exam_id); _assert_mutable(x)
    try:
        db.execute(sa_delete(m.ExamEntry).where(m.ExamEntry.exam_id == exam_id, m.ExamEntry.school_id == principal.school_id))
        db.execute(sa_delete(m.ExamSubject).where(m.ExamSubject.exam_id == exam_id, m.ExamSubject.school_id == principal.school_id))
        db.execute(sa_delete(m.ExaminationV2).where(m.ExaminationV2.id == exam_id, m.ExaminationV2.school_id == principal.school_id))
        db.commit()
    except Exception:
        db.rollback(); raise

@router.post("/examinations/{exam_id}/status", response_model=s.ExaminationResponse)
def change_examination_status(exam_id: int, payload: s.StatusChange, db: Session = Depends(get_db), principal: Principal = Depends(require_role("admin", "scheduler"))):
    x = _exam(db, principal.school_id, exam_id)
    allowed = {"draft": {"active"}, "active": {"draft"}, "published": {"locked"}, "locked": set()}
    if payload.status != x.status and payload.status not in allowed.get(x.status, set()):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Cannot change examination status from {x.status} to {payload.status}.")
    previous = x.status
    x.status = payload.status
    db.add(m.ExaminationWorkflowAudit(school_id=principal.school_id, exam_id=exam_id, actor_user_id=principal.user_id, actor_email=principal.email, action="status_change", from_status=previous, to_status=x.status))
    db.commit(); db.refresh(x); return x


class WorkflowNote(BaseModel):
    note: str | None = Field(default=None, max_length=2000)

def _workflow_role(principal, *roles):
    if principal.role not in roles:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your role is not authorised for this action.")

def _workflow_audit(db, principal, exam, action, previous, next_status, note=None):
    db.add(m.ExaminationWorkflowAudit(school_id=principal.school_id, exam_id=exam.id, actor_user_id=principal.user_id, actor_email=principal.email, action=action, from_status=previous, to_status=next_status, details=note))

@router.post("/examinations/{exam_id}/submit", response_model=s.ExaminationResponse)
def submit_results(exam_id: int, payload: WorkflowNote, db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer"))):
    _workflow_role(principal, "scheduler", "admin")
    exam = _exam(db, principal.school_id, exam_id)
    if exam.status != "active":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only active examinations can be submitted.")
    if principal.role == "teacher":
        if principal.teacher_id is None or not db.query(m.ExamSubject.id).filter(m.ExamSubject.school_id == principal.school_id, m.ExamSubject.exam_id == exam_id, m.ExamSubject.teacher_id == principal.teacher_id).first():
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You have no subject allocation for this examination.")
    assignments = db.query(m.ExamSubject).filter(m.ExamSubject.school_id == principal.school_id, m.ExamSubject.exam_id == exam_id).all()
    if not assignments:
        raise HTTPException(status.HTTP_409_CONFLICT, "Assign subjects before submitting results.")
    for item in assignments:
        expected = db.query(StudentEnrollment.student_id).filter(StudentEnrollment.school_id == principal.school_id, StudentEnrollment.academic_year_id == item.academic_year_id, StudentEnrollment.level_id == item.level_id, StudentEnrollment.school_class_id == item.school_class_id, StudentEnrollment.status == "active").count()
        actual = db.query(m.ExamEntry.id).join(StudentEnrollment, StudentEnrollment.student_id == m.ExamEntry.student_id).filter(m.ExamEntry.school_id == principal.school_id, m.ExamEntry.exam_id == exam_id, m.ExamEntry.subject_id == item.subject_id, StudentEnrollment.school_id == principal.school_id, StudentEnrollment.academic_year_id == item.academic_year_id, StudentEnrollment.level_id == item.level_id, StudentEnrollment.school_class_id == item.school_class_id, StudentEnrollment.status == "active").count()
        if actual < expected:
            raise HTTPException(status.HTTP_409_CONFLICT, f"Marks incomplete for subject {item.subject_id}: {actual}/{expected}.")
    old = exam.status
    exam.status = "submitted_for_verification"
    _workflow_audit(db, principal, exam, "submitted", old, exam.status, payload.note)
    db.commit(); db.refresh(exam); return exam

@router.post("/examinations/{exam_id}/verify", response_model=s.ExaminationResponse)
def verify_results(exam_id: int, payload: WorkflowNote, db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer"))):
    _workflow_role(principal, "examination_officer")
    exam = _exam(db, principal.school_id, exam_id)
    if exam.status != "submitted_for_verification":
        raise HTTPException(status.HTTP_409_CONFLICT, "Results must be submitted before verification.")
    old = exam.status; exam.status = "verified"
    _workflow_audit(db, principal, exam, "verified_by_examination_officer", old, exam.status, payload.note)
    db.commit(); db.refresh(exam); return exam

@router.post("/examinations/{exam_id}/return", response_model=s.ExaminationResponse)
def return_results_for_correction(exam_id: int, payload: WorkflowNote, db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer"))):
    _workflow_role(principal, "examination_officer")
    if not payload.note: raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A reason is required.")
    exam = _exam(db, principal.school_id, exam_id)
    if exam.status not in ("submitted_for_verification", "verified"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Results cannot be returned at this stage.")
    old = exam.status; exam.status = "active"
    _workflow_audit(db, principal, exam, "returned_for_correction", old, exam.status, payload.note)
    db.commit(); db.refresh(exam); return exam

@router.post("/examinations/{exam_id}/approve", response_model=s.ExaminationResponse)
def approve_results(exam_id: int, payload: WorkflowNote, db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer"))):
    _workflow_role(principal, "examination_officer")
    exam = _exam(db, principal.school_id, exam_id)
    if exam.status != "verified":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only verified results can be finally approved and released by the Examination Officer.")
    old = exam.status
    exam.status = "published"
    _workflow_audit(db, principal, exam, "approved_and_officially_released_by_examination_officer", old, exam.status, payload.note)
    db.commit(); db.refresh(exam); return exam

@router.get("/examinations/{exam_id}/audit", response_model=list[dict])
def examination_audit(exam_id: int, db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer"))):
    _exam(db, principal.school_id, exam_id)
    rows = db.query(m.ExaminationWorkflowAudit).filter(m.ExaminationWorkflowAudit.school_id == principal.school_id, m.ExaminationWorkflowAudit.exam_id == exam_id).order_by(m.ExaminationWorkflowAudit.created_at.desc()).all()
    return [{"id": r.id, "actor_user_id": r.actor_user_id, "actor_email": r.actor_email, "action": r.action, "from_status": r.from_status, "to_status": r.to_status, "details": r.details, "created_at": r.created_at} for r in rows]

@router.get("/examinations/{exam_id}/subjects", response_model=list[s.ExamSubjectResponse])
def list_exam_subjects(exam_id: int, db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer", "teacher", "admin"))):
    _exam(db, principal.school_id, exam_id)
    return [_subject_response(db, row) for row in db.query(m.ExamSubject).filter(m.ExamSubject.school_id == principal.school_id, m.ExamSubject.exam_id == exam_id).all()]

@router.post("/examinations/{exam_id}/subjects", response_model=s.ExamSubjectResponse, status_code=201)
def assign_exam_subject(exam_id: int, payload: ExamSubjectAssignment, db: Session = Depends(get_db), principal: Principal = Depends(require_role("admin", "scheduler"))):
    exam = _exam(db, principal.school_id, exam_id); _assert_mutable(exam); _validate_assignment(db, principal.school_id, exam, payload); _teacher(db, payload.teacher_id)
    if _assignment(db, principal.school_id, exam_id, payload.subject_id, payload.academic_year_id, payload.school_class_id):
        raise HTTPException(status.HTTP_409_CONFLICT, "That subject is already assigned to this examination grade/stream.")
    x = m.ExamSubject(school_id=principal.school_id, exam_id=exam_id, **payload.model_dump())
    db.add(x); db.commit(); db.refresh(x); return _subject_response(db, x)

@router.patch("/examinations/{exam_id}/subjects/{assignment_id}", response_model=s.ExamSubjectResponse)
def update_exam_subject_assignment(exam_id: int, assignment_id: int, payload: ExamSubjectAssignment, db: Session = Depends(get_db), principal: Principal = Depends(require_role("admin", "scheduler"))):
    exam = _exam(db, principal.school_id, exam_id); _assert_mutable(exam)
    x = db.query(m.ExamSubject).filter(m.ExamSubject.id == assignment_id, m.ExamSubject.exam_id == exam_id, m.ExamSubject.school_id == principal.school_id).first()
    if not x: raise HTTPException(status.HTTP_404_NOT_FOUND, "Examination subject assignment not found.")
    _validate_assignment(db, principal.school_id, exam, payload); _teacher(db, payload.teacher_id)
    d = _assignment(db, principal.school_id, exam_id, payload.subject_id, payload.academic_year_id, payload.school_class_id)
    if d and d.id != assignment_id: raise HTTPException(status.HTTP_409_CONFLICT, "That subject is already assigned to this examination grade/stream.")
    for k, v in payload.model_dump().items(): setattr(x, k, v)
    db.commit(); db.refresh(x); return _subject_response(db, x)

@router.post("/examinations/{exam_id}/entries/import", response_model=dict, status_code=201)
async def import_scores_csv(
    exam_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_role("teacher")),
):
    """Import marks from UTF-8 CSV; validates the entire file before saving."""
    filename = (file.filename or "").lower()
    if not filename.endswith(".csv"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Please upload a CSV file.")
    content = await file.read()
    if not content:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The CSV file is empty.")
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "The CSV file must be 5 MB or smaller.")
    try:
        csv_text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "CSV files must use UTF-8 encoding.") from exc
    reader = csv.DictReader(StringIO(csv_text))
    required = {"admission_number", "subject_id", "score"}
    headers = {str(value or "").strip().lower() for value in (reader.fieldnames or [])}
    missing = sorted(required - headers)
    if not missing:
        reader.fieldnames = [str(value or "").strip().lower() for value in reader.fieldnames]
    if missing:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Missing required columns: {', '.join(missing)}.")
    entries = []
    seen: set[tuple[str, int]] = set()
    errors: list[str] = []
    for row_number, row in enumerate(reader, start=2):
        admission = (row.get("admission_number") or "").strip()
        if not admission and not any((value or "").strip() for value in row.values()):
            continue
        try:
            subject_id = int((row.get("subject_id") or "").strip())
            score = float((row.get("score") or "").strip())
            if not admission or subject_id < 1:
                raise ValueError("Admission number and a positive subject ID are required.")
            if score < 0:
                raise ValueError("Score cannot be negative.")
            key = (admission.casefold(), subject_id)
            if key in seen:
                raise ValueError("Duplicate admission number and subject combination.")
            seen.add(key)
            student = db.query(Student).filter(
                Student.school_id == principal.school_id,
                Student.admission_number.ilike(admission),
            ).first()
            if not student:
                raise ValueError(f"Admission number '{admission}' was not found in this school.")
            entries.append(s.ScoreEntry(
                student_id=student.id,
                subject_id=subject_id,
                score=score,
                remarks=(row.get("remarks") or "").strip() or None,
            ))
        except (ValueError, TypeError) as exc:
            errors.append(f"Row {row_number}: {exc}")
    if errors:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, {
            "message": "Marks import validation failed. No marks were saved.",
            "errors": errors[:100],
            "error_count": len(errors),
        })
    if not entries:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No mark rows were found below the header row.")

    # Preflight every entry before the shared score writer can mutate any row.
    exam = _exam(db, principal.school_id, exam_id)
    _assert_mutable(exam)
    assignments = db.query(m.ExamSubject).filter(
        m.ExamSubject.exam_id == exam_id,
        m.ExamSubject.school_id == principal.school_id,
    ).all()
    for entry in entries:
        matching = [item for item in assignments if item.subject_id == entry.subject_id]
        if not matching:
            errors.append(f"Subject {entry.subject_id} is not assigned to this examination.")
            continue
        student = db.query(Student).filter(
            Student.id == entry.student_id,
            Student.school_id == principal.school_id,
        ).first()
        if not student:
            errors.append(f"Student for subject {entry.subject_id} was not found.")
            continue
        enrollment = db.query(StudentEnrollment).filter(
            StudentEnrollment.student_id == student.id,
            StudentEnrollment.school_id == principal.school_id,
            StudentEnrollment.status == "active",
        ).order_by(StudentEnrollment.enrollment_date.desc(), StudentEnrollment.id.desc()).first()
        valid_assignment = next((item for item in matching if enrollment
            and item.academic_year_id == enrollment.academic_year_id
            and item.level_id == enrollment.level_id
            and item.school_class_id == enrollment.school_class_id), None)
        if not enrollment or not valid_assignment:
            errors.append(f"Student {student.admission_number} is not actively enrolled in a class assigned to subject {entry.subject_id}.")
            continue
        if entry.score > valid_assignment.total_marks:
            errors.append(f"Student {student.admission_number}: score for subject {entry.subject_id} exceeds {valid_assignment.total_marks}.")
        if principal.role == "teacher" and not _can_enter(db, principal, exam_id, entry.subject_id, entry.student_id):
            errors.append(f"Student {student.admission_number}: you are not assigned to enter marks for subject {entry.subject_id}.")
    if errors:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, {
            "message": "Marks import validation failed. No marks were saved.",
            "errors": errors[:100],
            "error_count": len(errors),
        })
    return enter_scores(exam_id, s.BulkScoreEntry(entries=entries), db, principal)


@router.post("/examinations/{exam_id}/entries", response_model=dict, status_code=201)
def enter_scores(exam_id: int, payload: s.BulkScoreEntry, db: Session = Depends(get_db), principal: Principal = Depends(require_role("teacher"))):
    if principal.role not in ("teacher", "scheduler", "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only assigned teachers and examination administrators may enter marks.")
    exam = _exam(db, principal.school_id, exam_id); _assert_mutable(exam)
    assignments: dict[int, list[m.ExamSubject]] = {}
    for assignment_row in db.query(m.ExamSubject).filter(m.ExamSubject.exam_id == exam_id, m.ExamSubject.school_id == principal.school_id).all():
        assignments.setdefault(assignment_row.subject_id, []).append(assignment_row)
    if not assignments: raise HTTPException(status.HTTP_409_CONFLICT, "Configure at least one subject before entering marks.")
    if principal.role == "teacher" and any(not _can_enter(db, principal, exam_id, e.subject_id, e.student_id) for e in payload.entries):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only load marks for your assigned grade/stream and subject.")
    created = updated = 0
    for e in payload.entries:
        subject_assignments = assignments.get(e.subject_id, [])
        if not subject_assignments: raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Subject {e.subject_id} is not assigned to this examination.")
        student = db.query(Student).filter(Student.id == e.student_id, Student.school_id == principal.school_id).first()
        if not student: raise HTTPException(status.HTTP_404_NOT_FOUND, f"Student {e.student_id} not found.")
        enrollment = db.query(StudentEnrollment).filter(
            StudentEnrollment.student_id == student.id,
            StudentEnrollment.school_id == principal.school_id,
            StudentEnrollment.status == "active",
        ).order_by(StudentEnrollment.enrollment_date.desc(), StudentEnrollment.id.desc()).first()
        assignment = next((item for item in subject_assignments if enrollment and item.academic_year_id == enrollment.academic_year_id and item.level_id == enrollment.level_id and item.school_class_id == enrollment.school_class_id), None)
        if not enrollment or not assignment:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Student {student.admission_number} is not actively enrolled in a class assigned to subject {e.subject_id}.")
        if e.score > assignment.total_marks: raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Score for subject {e.subject_id} cannot exceed {assignment.total_marks}.")
        grade = e.grade
        if not grade:
            _, level = resolve_student_education_level(db, student, getattr(exam.series, "academic_year_id", None)); grade = compute_grade(db, principal.school_id, level, e.score, assignment.total_marks)
        row = db.query(m.ExamEntry).filter(m.ExamEntry.exam_id == exam_id, m.ExamEntry.student_id == e.student_id, m.ExamEntry.subject_id == e.subject_id).first()
        if row:
            previous_score = row.score
            row.score, row.grade, row.position, row.remarks, row.entered_by = e.score, grade, e.position, e.remarks, principal.email or principal.user_id
            detail = f"student_id={e.student_id}; subject_id={e.subject_id}; old_score={previous_score}; new_score={e.score}"
            db.add(m.ExaminationWorkflowAudit(school_id=principal.school_id, exam_id=exam_id, actor_user_id=principal.user_id, actor_email=principal.email, action="mark_amended", from_status=exam.status, to_status=exam.status, details=detail))
            updated += 1
        else:
            db.add(m.ExamEntry(school_id=principal.school_id, exam_id=exam_id, student_id=e.student_id, subject_id=e.subject_id, score=e.score, grade=grade, position=e.position, remarks=e.remarks, entered_by=principal.email or principal.user_id))
            detail = f"student_id={e.student_id}; subject_id={e.subject_id}; score={e.score}"
            db.add(m.ExaminationWorkflowAudit(school_id=principal.school_id, exam_id=exam_id, actor_user_id=principal.user_id, actor_email=principal.email, action="mark_entered", from_status=exam.status, to_status=exam.status, details=detail))
            created += 1
    db.commit(); return {"created": created, "updated": updated}

@router.get("/examinations/{exam_id}/entries", response_model=list[s.ExamEntryResponse])
def list_entries(exam_id: int, subject_id: int | None = Query(default=None), student_id: int | None = Query(default=None), db: Session = Depends(get_db), principal: Principal = Depends(require_role("viewer", "teacher", "admin"))):
    _exam(db, principal.school_id, exam_id); q = db.query(m.ExamEntry).filter(m.ExamEntry.exam_id == exam_id, m.ExamEntry.school_id == principal.school_id)
    if subject_id is not None: q = q.filter(m.ExamEntry.subject_id == subject_id)
    if student_id is not None: q = q.filter(m.ExamEntry.student_id == student_id)
    return q.all()
