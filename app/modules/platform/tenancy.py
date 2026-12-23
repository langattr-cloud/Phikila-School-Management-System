"""Shared school membership and role resolution, independent of timetable."""
from __future__ import annotations
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Callable
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import Boolean, Column, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Session
from app.core.database import Base, get_db
from app.modules.authentication.supabase import get_supabase_claims
from app.modules.platform.models import TtPlatformAdmin

ROLE_ORDER = ["viewer", "student", "teacher", "scheduler", "examination_officer", "admin", "headteacher", "super_admin"]

class TtSchool(Base):
    __tablename__ = "tt_schools"
    id = Column(Integer, primary_key=True)
    name = Column(String(160), nullable=False)
    slug = Column(String(80), unique=True, index=True)
    timezone = Column(String(60), default="Africa/Nairobi")
    academic_year = Column(String(40))
    status = Column(String(20), default="active", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

class TtMembership(Base):
    __tablename__ = "tt_memberships"
    __table_args__ = (UniqueConstraint("user_id", "school_id", name="uq_tt_membership"),)
    id = Column(Integer, primary_key=True)
    user_id = Column(String(64), nullable=False, index=True)
    school_id = Column(Integer, nullable=False, index=True)
    role = Column(String(20), default="viewer", nullable=False)
    email = Column(String(160))
    phone = Column(String(32))
    teacher_id = Column(Integer)
    class_id = Column(Integer)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

@dataclass
class Principal:
    user_id: str
    email: str | None
    school_id: int
    role: str
    teacher_id: int | None = None
    class_id: int | None = None
    class_teacher_class_id: int | None = None
    def at_least(self, role: str) -> bool:
        try:
            return ROLE_ORDER.index(self.role) >= ROLE_ORDER.index(role)
        except ValueError:
            return False

def resolve_principal(
    request: Request,
    claims: dict[str, Any] = Depends(get_supabase_claims),
    db: Session = Depends(get_db),
) -> Principal:
    """Resolve school context; platform admins may switch to any tenant."""
    user_id = claims.get("sub")
    if not user_id:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid access token.")
    email = claims.get("email")
    platform_admin = db.query(TtPlatformAdmin.id).filter(
        TtPlatformAdmin.user_id == user_id,
        TtPlatformAdmin.is_active.is_(True),
    ).first() is not None
    requested = request.headers.get("X-School-ID")

    if platform_admin:
        query = db.query(TtSchool)
        if requested:
            try:
                query = query.filter(TtSchool.id == int(requested))
            except ValueError:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid school selection.")
        else:
            query = query.order_by(TtSchool.id)
        school = query.first()
        if school is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "The selected school does not exist.")
        return Principal(user_id=user_id, email=email, school_id=school.id, role="super_admin")

    memberships = db.query(TtMembership).filter(
        TtMembership.user_id == user_id,
        TtMembership.is_active.is_(True),
    ).order_by(TtMembership.id).all()
    if not memberships:
        if db.query(TtMembership.id).first() is not None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Your account is not linked to a school yet. Ask an administrator for access.")
        school = TtSchool(name="My School", slug="my-school")
        db.add(school); db.flush()
        membership = TtMembership(user_id=user_id, school_id=school.id, role="admin", email=email)
        db.add(membership); db.commit(); db.refresh(membership)
    else:
        membership = memberships[0]
        if requested:
            try:
                requested_id = int(requested)
            except ValueError:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid school selection.")
            membership = next((row for row in memberships if row.school_id == requested_id), None)
            if membership is None:
                raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have access to the selected school.")

    class_teacher_class_id = None
    if membership.teacher_id is not None:
        from app.modules.academics.models import SchoolClass
        class_teacher_class_id = db.query(SchoolClass.id).filter(
            SchoolClass.school_id == membership.school_id,
            SchoolClass.class_teacher_id == membership.teacher_id,
        ).order_by(SchoolClass.id).scalar()
    return Principal(
        user_id=user_id,
        email=email or membership.email,
        school_id=membership.school_id,
        role=membership.role,
        teacher_id=membership.teacher_id,
        class_id=membership.class_id,
        class_teacher_class_id=class_teacher_class_id,
    )

def require_role(*roles: str) -> Callable[[Principal], Principal]:
    minimum = min(roles, key=lambda role: ROLE_ORDER.index(role))
    def dependency(principal: Principal = Depends(resolve_principal)) -> Principal:
        if not principal.at_least(minimum):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission to make this change.")
        return principal
    return dependency
