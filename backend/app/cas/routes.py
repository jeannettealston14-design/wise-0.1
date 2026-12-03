"""FastAPI routes for pure-Python AST symbolic verification and step-by-step solving (/api/v1/cas/*)."""

from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.cas.engine import (
    MAX_EXPR_LENGTH,
    CasSyntaxError,
    solve_step_by_step,
    verify_algebraic_equivalence,
)
from app.identity.deps import AuthPrincipal, require_active_user

router = APIRouter(prefix="/cas", tags=["CAS Symbolique"])


class CasVerifyRequest(BaseModel):
    expected: str = Field(..., min_length=1, max_length=MAX_EXPR_LENGTH)
    actual: str = Field(..., min_length=1, max_length=MAX_EXPR_LENGTH)
    tolerance: float = Field(default=1e-6, gt=0, le=1e-2)


class CasVerifyResponse(BaseModel):
    equivalent: bool
    normalized_expected: str
    normalized_actual: str
    mode: str
    unit_dimension: Optional[str] = None
    error_detail: Optional[str] = None


@router.post("/verify", response_model=CasVerifyResponse)
def verify_cas_equivalence(
    body: CasVerifyRequest,
    _principal: AuthPrincipal = Depends(require_active_user),
) -> CasVerifyResponse:
    """Verify algebraic, equational, or SI-unit equivalence without eval()."""
    try:
        res = verify_algebraic_equivalence(
            body.expected,
            body.actual,
            tolerance=body.tolerance,
        )
    except (CasSyntaxError, ArithmeticError, OverflowError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    return CasVerifyResponse(
        equivalent=res.equivalent,
        normalized_expected=res.normalized_expected,
        normalized_actual=res.normalized_actual,
        mode=res.mode,
        unit_dimension=res.unit_dimension,
        error_detail=res.error_detail,
    )


class CasSolveRequest(BaseModel):
    expression: str = Field(..., min_length=1, max_length=MAX_EXPR_LENGTH)
    variable: str = Field(default="x", min_length=1, max_length=8)


class CasSolveResponse(BaseModel):
    solved: bool
    mode: str
    normalized_input: str
    result: str
    steps: List[str]
    unit_dimension: Optional[str] = None
    error_detail: Optional[str] = None


@router.post("/solve", response_model=CasSolveResponse)
def solve_cas_expression(
    body: CasSolveRequest,
    _principal: AuthPrincipal = Depends(require_active_user),
) -> CasSolveResponse:
    """Solve equations, derivatives, SI conversions, or arithmetic step by step without eval()."""
    try:
        res = solve_step_by_step(body.expression, variable=body.variable)
    except CasSyntaxError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    return CasSolveResponse(
        solved=res.solved,
        mode=res.mode,
        normalized_input=res.normalized_input,
        result=res.result,
        steps=list(res.steps),
        unit_dimension=res.unit_dimension,
        error_detail=res.error_detail,
    )
