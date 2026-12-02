"""Pure-Python symbolic AST Computer Algebra System (CAS) for Lot B1."""

from app.cas.engine import (
    MAX_AST_DEPTH,
    MAX_EXPR_LENGTH,
    CasSyntaxError,
    CasVerificationResult,
    evaluate_ast,
    normalize_math_expression,
    parse_math_expression,
    verify_algebraic_equivalence,
)

__all__ = [
    "MAX_AST_DEPTH",
    "MAX_EXPR_LENGTH",
    "CasSyntaxError",
    "CasVerificationResult",
    "evaluate_ast",
    "normalize_math_expression",
    "parse_math_expression",
    "verify_algebraic_equivalence",
]
