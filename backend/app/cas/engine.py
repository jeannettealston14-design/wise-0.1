"""Pure-Python AST symbolic parser, SI unit normalizer, and equivalence engine (no eval/exec)."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Dict, List, Mapping, Optional, Tuple, Union

MAX_EXPR_LENGTH = 512
MAX_AST_DEPTH = 16

_CONSTANTS: Dict[str, float] = {
    "pi": math.pi,
    "e": math.e,
}

_FUNCTIONS = {
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "sqrt": math.sqrt,
    "abs": math.fabs,
    "ln": math.log,
    "log": math.log10,
    "exp": math.exp,
}

# (dimension, scale_to_canonical_si)
_SI_UNIT_FACTORS: Dict[str, Tuple[str, float]] = {
    "kg": ("mass", 1.0),
    "g": ("mass", 1e-3),
    "mg": ("mass", 1e-6),
    "t": ("mass", 1e3),
    "km": ("length", 1e3),
    "m": ("length", 1.0),
    "cm": ("length", 1e-2),
    "mm": ("length", 1e-3),
    "m/s": ("speed", 1.0),
    "km/h": ("speed", 1.0 / 3.6),
    "m3": ("volume", 1.0),
    "m^3": ("volume", 1.0),
    "l": ("volume", 1e-3),
    "ml": ("volume", 1e-6),
    "s": ("time", 1.0),
    "min": ("time", 60.0),
    "h": ("time", 3600.0),
}

_TRAIL_UNIT_RE = re.compile(
    r"\s+(km/h|m/s|m\^3|m3|kg|mg|km|cm|mm|ml|min|g|m|l|s|h)\s*$",
    re.IGNORECASE,
)

_EVAL_SAMPLE_VALUES: Tuple[float, ...] = (-2.3, -1.7, -0.5, 0.3, 1.1, 2.7, 3.9)


class CasSyntaxError(ValueError):
    """Raised when an input mathematical expression violates syntax, bounds, or AST depth."""


@dataclass(frozen=True)
class NumberNode:
    value: float


@dataclass(frozen=True)
class IdentNode:
    name: str


@dataclass(frozen=True)
class UnaryNode:
    op: str
    operand: "AstNode"


@dataclass(frozen=True)
class BinaryNode:
    op: str
    left: "AstNode"
    right: "AstNode"


@dataclass(frozen=True)
class CallNode:
    func: str
    arg: "AstNode"


AstNode = Union[NumberNode, IdentNode, UnaryNode, BinaryNode, CallNode]


@dataclass(frozen=True)
class CasVerificationResult:
    equivalent: bool
    normalized_expected: str
    normalized_actual: str
    mode: str
    unit_dimension: Optional[str] = None
    error_detail: Optional[str] = None


def _replace_latex_frac(expr: str) -> str:
    out = expr
    for _ in range(4):
        updated = re.sub(
            r"\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}",
            r"((\1)/(\2))",
            out,
        )
        if updated == out:
            break
        out = updated
    if "\\frac" in out:
        raise CasSyntaxError("Expression \\frac imbriquée trop profondément ou mal formée.")
    return out


def _insert_implicit_multiplication(expr: str) -> str:
    tokens = re.findall(r"\d+(?:\.\d+)?|[a-zA-Z_][a-zA-Z0-9_]*|[()+\-*/^=]", expr)
    if not tokens:
        return expr

    out: List[str] = []
    for idx, tok in enumerate(tokens):
        if idx > 0:
            prev = tokens[idx - 1]
            prev_is_val = bool(re.match(r"^(?:\d+(?:\.\d+)?|[a-zA-Z_][a-zA-Z0-9_]*|\))$", prev))
            cur_is_start = bool(re.match(r"^(?:\d+(?:\.\d+)?|[a-zA-Z_][a-zA-Z0-9_]*|\()$", tok))
            is_multi_ident_call = (
                tok == "("
                and bool(re.match(r"^[a-zA-Z_][a-zA-Z0-9_]+$", prev))
                and prev not in _CONSTANTS
            )
            if prev_is_val and cur_is_start and not is_multi_ident_call:
                out.append("*")
        out.append(tok)
    return "".join(out)


def extract_expression_and_si_unit(raw: str) -> Tuple[str, Optional[str], float]:
    """Separate a trailing SI physical unit if present, returning (expr, dimension, scale)."""
    text = str(raw or "").strip()
    if len(text) > MAX_EXPR_LENGTH:
        raise CasSyntaxError(f"Expression trop longue ({len(text)} > {MAX_EXPR_LENGTH} caractères).")

    match = _TRAIL_UNIT_RE.search(text)
    if not match:
        return text, None, 1.0

    unit_key = match.group(1).lower()
    expr_part = text[: match.start()].strip()
    if not expr_part:
        return text, None, 1.0
    dim, factor = _SI_UNIT_FACTORS[unit_key]
    return expr_part, dim, factor


def normalize_math_expression(raw: str) -> str:
    """Normalize LaTeX and French mathematical notation into a safe AST-parseable string."""
    s = str(raw or "").strip()
    if not s:
        raise CasSyntaxError("Expression mathématique vide.")
    if len(s) > MAX_EXPR_LENGTH:
        raise CasSyntaxError(f"Expression trop longue ({len(s)} > {MAX_EXPR_LENGTH} caractères).")

    s = (
        s.replace("$$", "")
        .replace("$", "")
        .replace("\\left", "")
        .replace("\\right", "")
        .replace("\\cdot", "*")
        .replace("\\times", "*")
        .replace("\\div", "/")
        .replace("\u2212", "-")
        .replace("·", "*")
        .replace("×", "*")
        .replace("÷", "/")
        .replace("π", "pi")
        .replace("\\pi", "pi")
        .replace("α", "alpha")
        .replace("\\alpha", "alpha")
        .replace("β", "beta")
        .replace("\\beta", "beta")
        .replace("θ", "theta")
        .replace("\\theta", "theta")
        .replace("ω", "omega")
        .replace("\\omega", "omega")
        .replace("γ", "gamma")
        .replace("\\gamma", "gamma")
        .replace("Δ", "Delta")
        .replace("\\Delta", "Delta")
        .replace("²", "^2")
        .replace("³", "^3")
    )
    s = re.sub(r"\\(?:text|mathrm|textbf|mathbf)\s*\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\\(?:overrightarrow|vec|bar|hat)\s*\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"([a-zA-Z])_\{([a-zA-Z0-9]+)\}", r"\1\2", s)
    s = re.sub(r"([a-zA-Z])_([a-zA-Z0-9]+)", r"\1\2", s)
    s = re.sub(r"\\sqrt\s*\{([^{}]+)\}", r"sqrt(\1)", s)
    s = re.sub(r"√\s*\(", "sqrt(", s)
    s = re.sub(r"√\s*([a-zA-Z0-9.]+)", r"sqrt(\1)", s)
    s = _replace_latex_frac(s)
    # French decimal comma: 0,5 -> 0.5
    s = re.sub(r"(\d),(\d)", r"\1.\2", s)

    if "\\" in s:
        raise CasSyntaxError("Commande LaTeX non supportée dans l'expression.")

    s = re.sub(r"\s+", "", s)
    bad_char = re.search(r"[^0-9a-zA-Z_.()+\-*/^=]", s)
    if bad_char:
        raise CasSyntaxError(f"Caractère non autorisé dans l'expression: {bad_char.group(0)!r}")
    if "=" in s:
        parts = s.split("=")
        if len(parts) != 2 or not parts[0] or not parts[1]:
            raise CasSyntaxError("Équation mal formée : un seul '=' avec deux membres requis.")
        return f"{_insert_implicit_multiplication(parts[0])}={_insert_implicit_multiplication(parts[1])}"

    return _insert_implicit_multiplication(s)


_TOKEN_RE = re.compile(r"\s*(\d+(?:\.\d+)?|[a-zA-Z_][a-zA-Z0-9_]*|\^|[+\-*/()])\s*")


def _tokenize(expr: str) -> List[str]:
    tokens: List[str] = []
    pos = 0
    while pos < len(expr):
        match = _TOKEN_RE.match(expr, pos)
        if not match:
            raise CasSyntaxError(f"Caractère non autorisé à la position {pos}: {expr[pos]!r}")
        tok = match.group(1)
        if tok.startswith("__"):
            raise CasSyntaxError(f"Identifiant interdit: {tok}")
        tokens.append(tok)
        pos = match.end()
    return tokens


class _RecursiveDescentParser:
    def __init__(self, tokens: List[str]) -> None:
        self.tokens = tokens
        self.pos = 0

    def peek(self) -> Optional[str]:
        return self.tokens[self.pos] if self.pos < len(self.tokens) else None

    def consume(self, expected: Optional[str] = None) -> str:
        tok = self.peek()
        if tok is None:
            raise CasSyntaxError("Fin d'expression inattendue.")
        if expected is not None and tok != expected:
            raise CasSyntaxError(f"Jeton attendu {expected!r}, reçu {tok!r}.")
        self.pos += 1
        return tok

    def parse(self) -> AstNode:
        node = self._parse_add(1)
        if self.pos != len(self.tokens):
            raise CasSyntaxError(f"Jeton inattendu: {self.peek()!r}")
        return node

    def _check_depth(self, depth: int) -> None:
        if depth > MAX_AST_DEPTH:
            raise CasSyntaxError(f"Profondeur AST maximale dépassée ({depth} > {MAX_AST_DEPTH}).")

    def _parse_add(self, depth: int) -> AstNode:
        self._check_depth(depth)
        left = self._parse_mul(depth)
        while self.peek() in ("+", "-"):
            op = self.consume()
            right = self._parse_mul(depth + 1)
            self._check_depth(depth + 1)
            left = BinaryNode(op, left, right)
        return left

    def _parse_mul(self, depth: int) -> AstNode:
        self._check_depth(depth)
        left = self._parse_pow(depth)
        while self.peek() in ("*", "/"):
            op = self.consume()
            right = self._parse_pow(depth + 1)
            self._check_depth(depth + 1)
            left = BinaryNode(op, left, right)
        return left

    def _parse_pow(self, depth: int) -> AstNode:
        self._check_depth(depth)
        base = self._parse_unary(depth)
        if self.peek() == "^":
            self.consume("^")
            exponent = self._parse_pow(depth + 1)
            return BinaryNode("^", base, exponent)
        return base

    def _parse_unary(self, depth: int) -> AstNode:
        self._check_depth(depth)
        if self.peek() in ("+", "-"):
            op = self.consume()
            return UnaryNode(op, self._parse_unary(depth + 1))
        return self._parse_primary(depth)

    def _parse_primary(self, depth: int) -> AstNode:
        self._check_depth(depth)
        tok = self.peek()
        if tok is None:
            raise CasSyntaxError("Opérande manquant en fin d'expression.")
        if tok == "(":
            self.consume("(")
            inner = self._parse_add(depth + 1)
            self.consume(")")
            return inner
        if re.match(r"^\d+(?:\.\d+)?$", tok):
            self.consume()
            return NumberNode(float(tok))
        if re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", tok):
            ident = self.consume()
            if self.peek() == "(":
                if ident not in _FUNCTIONS:
                    raise CasSyntaxError(f"Fonction non autorisée: {ident}")
                self.consume("(")
                arg = self._parse_add(depth + 1)
                self.consume(")")
                return CallNode(ident, arg)
            return IdentNode(ident)
        raise CasSyntaxError(f"Jeton syntaxiquement invalide: {tok!r}")


def parse_math_expression(expr: str) -> AstNode:
    """Parse an already-normalized expression into a depth-bounded AST."""
    if len(expr) > MAX_EXPR_LENGTH:
        raise CasSyntaxError(f"Expression trop longue ({len(expr)} > {MAX_EXPR_LENGTH} caractères).")
    tokens = _tokenize(expr)
    return _RecursiveDescentParser(tokens).parse()


def collect_variables(node: AstNode) -> List[str]:
    """Return sorted distinct free variable names present in an AST."""
    found: set[str] = set()

    def _walk(cur: AstNode) -> None:
        if isinstance(cur, IdentNode):
            if cur.name not in _CONSTANTS:
                found.add(cur.name)
        elif isinstance(cur, UnaryNode):
            _walk(cur.operand)
        elif isinstance(cur, BinaryNode):
            _walk(cur.left)
            _walk(cur.right)
        elif isinstance(cur, CallNode):
            _walk(cur.arg)

    _walk(node)
    return sorted(found)


def evaluate_ast(node: AstNode, env: Mapping[str, float]) -> float:
    """Safely evaluate a parsed AST given variable bindings (never uses eval)."""
    if isinstance(node, NumberNode):
        return node.value
    if isinstance(node, IdentNode):
        if node.name in _CONSTANTS:
            return _CONSTANTS[node.name]
        if node.name in env:
            return float(env[node.name])
        raise CasSyntaxError(f"Variable non définie: {node.name}")
    if isinstance(node, UnaryNode):
        val = evaluate_ast(node.operand, env)
        return val if node.op == "+" else -val
    if isinstance(node, CallNode):
        arg = evaluate_ast(node.arg, env)
        if node.func == "ln" and arg <= 0:
            raise ArithmeticError("ln undefined for non-positive value")
        if node.func == "log" and arg <= 0:
            raise ArithmeticError("log undefined for non-positive value")
        if node.func == "sqrt" and arg < 0:
            raise ArithmeticError("sqrt undefined for negative value")
        fn = _FUNCTIONS[node.func]
        res = fn(arg)
        if not math.isfinite(res):
            raise ArithmeticError("Non-finite function result")
        return float(res)
    if isinstance(node, BinaryNode):
        left = evaluate_ast(node.left, env)
        right = evaluate_ast(node.right, env)
        if node.op == "+":
            return left + right
        if node.op == "-":
            return left - right
        if node.op == "*":
            return left * right
        if node.op == "/":
            if abs(right) < 1e-12:
                raise ZeroDivisionError("Division by zero")
            return left / right
        if node.op == "^":
            if abs(right) > 50 or (left < 0 and not float(right).is_integer()):
                raise ArithmeticError("Unsupported exponentiation domain")
            res = math.pow(left, right)
            if not math.isfinite(res):
                raise ArithmeticError("Non-finite exponentiation")
            return float(res)
    raise CasSyntaxError(f"Noeud AST inconnu: {type(node).__name__}")


def _evaluate_over_points(
    node_a: AstNode,
    node_b: AstNode,
    variables: List[str],
    scale_a: float = 1.0,
    scale_b: float = 1.0,
) -> List[Tuple[float, float]]:
    pairs: List[Tuple[float, float]] = []
    for base_idx, base_val in enumerate(_EVAL_SAMPLE_VALUES):
        env = {var: base_val + 0.13 * v_idx + 0.05 * base_idx for v_idx, var in enumerate(variables)}
        try:
            va = evaluate_ast(node_a, env) * scale_a
            vb = evaluate_ast(node_b, env) * scale_b
        except (ArithmeticError, ZeroDivisionError):
            continue
        if math.isfinite(va) and math.isfinite(vb):
            pairs.append((va, vb))
    return pairs


def verify_algebraic_equivalence(
    expected: str,
    actual: str,
    *,
    tolerance: float = 1e-6,
) -> CasVerificationResult:
    """Compare two mathematical expressions, SI unit quantities, or equations safely."""
    exp_expr_raw, exp_dim, exp_scale = extract_expression_and_si_unit(expected)
    act_expr_raw, act_dim, act_scale = extract_expression_and_si_unit(actual)

    norm_exp = normalize_math_expression(exp_expr_raw)
    norm_act = normalize_math_expression(act_expr_raw)

    if exp_dim != act_dim:
        return CasVerificationResult(
            equivalent=False,
            normalized_expected=norm_exp,
            normalized_actual=norm_act,
            mode="unit_mismatch",
            unit_dimension=exp_dim or act_dim,
            error_detail="Dimensions physiques incompatibles.",
        )

    if ("=" in norm_exp) != ("=" in norm_act):
        return CasVerificationResult(
            equivalent=False,
            normalized_expected=norm_exp,
            normalized_actual=norm_act,
            mode="equation_vs_expression",
            unit_dimension=exp_dim,
            error_detail="Comparaison impossible entre une équation et une expression.",
        )

    if "=" in norm_exp:
        exp_l, exp_r = norm_exp.split("=")
        act_l, act_r = norm_act.split("=")
        res_exp = BinaryNode("-", parse_math_expression(exp_l), parse_math_expression(exp_r))
        res_act = BinaryNode("-", parse_math_expression(act_l), parse_math_expression(act_r))
        vars_all = sorted(set(collect_variables(res_exp)) | set(collect_variables(res_act)))
        pairs = _evaluate_over_points(res_exp, res_act, vars_all, exp_scale, act_scale)
        if len(pairs) < 3:
            return CasVerificationResult(
                equivalent=False,
                normalized_expected=norm_exp,
                normalized_actual=norm_act,
                mode="equation",
                unit_dimension=exp_dim,
                error_detail="Points d'évaluation insuffisants.",
            )
        ratios = [va / vb for va, vb in pairs if abs(vb) > tolerance]
        if len(ratios) != len(pairs):
            both_zero = all(abs(va) <= tolerance and abs(vb) <= tolerance for va, vb in pairs)
            return CasVerificationResult(
                equivalent=both_zero,
                normalized_expected=norm_exp,
                normalized_actual=norm_act,
                mode="equation",
                unit_dimension=exp_dim,
            )
        ref = ratios[0]
        is_eq = abs(ref) > tolerance and all(
            abs(r - ref) <= tolerance * max(1.0, abs(ref)) for r in ratios[1:]
        )
        return CasVerificationResult(
            equivalent=is_eq,
            normalized_expected=norm_exp,
            normalized_actual=norm_act,
            mode="equation",
            unit_dimension=exp_dim,
        )

    ast_exp = parse_math_expression(norm_exp)
    ast_act = parse_math_expression(norm_act)
    vars_all = sorted(set(collect_variables(ast_exp)) | set(collect_variables(ast_act)))
    pairs = _evaluate_over_points(ast_exp, ast_act, vars_all, exp_scale, act_scale)
    if len(pairs) < 3:
        return CasVerificationResult(
            equivalent=False,
            normalized_expected=norm_exp,
            normalized_actual=norm_act,
            mode="expression",
            unit_dimension=exp_dim,
            error_detail="Points d'évaluation valides insuffisants.",
        )

    is_eq = all(abs(va - vb) <= tolerance * max(1.0, abs(va), abs(vb)) for va, vb in pairs)
    return CasVerificationResult(
        equivalent=is_eq,
        normalized_expected=norm_exp,
        normalized_actual=norm_act,
        mode="si_unit" if exp_dim else "expression",
        unit_dimension=exp_dim,
    )
