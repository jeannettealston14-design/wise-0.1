"""Pure-Python AST symbolic parser, SI unit normalizer, and equivalence engine (no eval/exec)."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from fractions import Fraction
from typing import Any, Dict, List, Mapping, Optional, Tuple, Union

MAX_EXPR_LENGTH = 512
MAX_AST_DEPTH = 16
MAX_AST_NODES = 128
MAX_AST_OPS = 1024
MAX_SIMPLIFY_DEPTH = 64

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
    r"\s+(km/h|m/s|m\^3|m3|kg|mg|km|cm|mm|mL|ml|min|g|m|L|l|s|h|t)\s*$",
)

_EVAL_SAMPLE_VALUES: Tuple[float, ...] = (-2.3, -1.7, -0.5, 0.3, 1.1, 2.7, 3.9)


class CasSyntaxError(ValueError):
    """Raised when an input mathematical expression violates syntax, bounds, or AST depth."""


@dataclass(frozen=True)
class NumberNode:
    value: float

    def __post_init__(self) -> None:
        if not math.isfinite(self.value):
            raise ArithmeticError("Constante numérique non finie.")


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


_SCI_NUM_PART = r"\d+(?:\.\d+)?(?:[eE][+-]?\d+)?"


def _insert_implicit_multiplication(expr: str) -> str:
    tokens = re.findall(rf"{_SCI_NUM_PART}|[a-zA-Z_][a-zA-Z0-9_]*|[()+\-*/^=]", expr)
    if not tokens:
        return expr

    out: List[str] = []
    for idx, tok in enumerate(tokens):
        if idx > 0:
            prev = tokens[idx - 1]
            prev_is_val = bool(re.match(rf"^(?:{_SCI_NUM_PART}|[a-zA-Z_][a-zA-Z0-9_]*|\))$", prev))
            cur_is_start = bool(re.match(rf"^(?:{_SCI_NUM_PART}|[a-zA-Z_][a-zA-Z0-9_]*|\()$", tok))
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
    if not expr_part or expr_part[-1] not in "0123456789)":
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
    s = re.sub(r"\\(sin|cos|tan|ln|log|exp)\s*\{([^{}]+)\}", r"\1(\2)", s)
    s = re.sub(r"\\(sin|cos|tan|ln|log|exp)\b", r"\1", s)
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


_TOKEN_RE = re.compile(rf"\s*({_SCI_NUM_PART}|[a-zA-Z_][a-zA-Z0-9_]*|\^|[+\-*/()])\s*")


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
        self.node_count = 0

    def _track_node(self, node: AstNode) -> AstNode:
        self.node_count += 1
        if self.node_count > MAX_AST_NODES:
            raise CasSyntaxError(f"Nombre maximal de nœuds AST dépassé ({self.node_count} > {MAX_AST_NODES}).")
        return node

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
            left = self._track_node(BinaryNode(op, left, right))
        return left

    def _parse_mul(self, depth: int) -> AstNode:
        self._check_depth(depth)
        left = self._parse_unary(depth)
        while self.peek() in ("*", "/"):
            op = self.consume()
            right = self._parse_unary(depth + 1)
            self._check_depth(depth + 1)
            left = self._track_node(BinaryNode(op, left, right))
        return left

    def _parse_unary(self, depth: int) -> AstNode:
        self._check_depth(depth)
        if self.peek() in ("+", "-"):
            op = self.consume()
            return self._track_node(UnaryNode(op, self._parse_unary(depth + 1)))
        return self._parse_pow(depth)

    def _parse_pow(self, depth: int) -> AstNode:
        self._check_depth(depth)
        base = self._parse_primary(depth)
        if self.peek() == "^":
            self.consume("^")
            exponent = self._parse_unary(depth + 1)
            return self._track_node(BinaryNode("^", base, exponent))
        return base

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
        if re.match(rf"^{_SCI_NUM_PART}$", tok):
            self.consume()
            val = float(tok)
            if not math.isfinite(val):
                raise CasSyntaxError("Constante numérique hors limites (non finie).")
            return self._track_node(NumberNode(val))
        if re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", tok):
            ident = self.consume()
            if self.peek() == "(":
                if ident not in _FUNCTIONS:
                    raise CasSyntaxError(f"Fonction non autorisée: {ident}")
                self.consume("(")
                arg = self._parse_add(depth + 1)
                self.consume(")")
                return self._track_node(CallNode(ident, arg))
            return self._track_node(IdentNode(ident))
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
        if not math.isfinite(node.value):
            raise ArithmeticError("Non-finite number")
        return node.value
    if isinstance(node, IdentNode):
        if node.name in _CONSTANTS:
            return _CONSTANTS[node.name]
        if node.name in env:
            val = float(env[node.name])
            if not math.isfinite(val):
                raise ArithmeticError("Non-finite variable binding")
            return val
        raise CasSyntaxError(f"Variable non définie: {node.name}")
    if isinstance(node, UnaryNode):
        val = evaluate_ast(node.operand, env)
        res = val if node.op == "+" else -val
        if not math.isfinite(res):
            raise ArithmeticError("Non-finite unary result")
        return res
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
            res = left + right
        elif node.op == "-":
            res = left - right
        elif node.op == "*":
            res = left * right
        elif node.op == "/":
            if abs(right) < 1e-12:
                raise ZeroDivisionError("Division by zero")
            res = left / right
        elif node.op == "^":
            if left == 0.0 and right <= 0.0:
                raise ArithmeticError("Undefined power 0^r for r <= 0")
            if abs(right) > 50 or (left < 0 and not float(right).is_integer()):
                raise ArithmeticError("Unsupported exponentiation domain")
            res = math.pow(left, right)
        else:
            raise CasSyntaxError(f"Opérateur AST inconnu: {node.op!r}")
        if not math.isfinite(res):
            raise ArithmeticError("Non-finite arithmetic result")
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
        except (ArithmeticError, ZeroDivisionError, OverflowError, ValueError):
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
        ratios: List[float] = []
        for va, vb in pairs:
            if abs(va) <= tolerance and abs(vb) <= tolerance:
                continue
            if abs(va) <= tolerance or abs(vb) <= tolerance:
                return CasVerificationResult(
                    equivalent=False,
                    normalized_expected=norm_exp,
                    normalized_actual=norm_act,
                    mode="equation",
                    unit_dimension=exp_dim,
                )
            ratios.append(va / vb)
        if not ratios:
            is_eq = True
        else:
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


_CANONICAL_SI_UNITS: Dict[str, str] = {
    "mass": "kg",
    "length": "m",
    "speed": "m/s",
    "volume": "m^3",
    "time": "s",
}

_GREEK_VARS = frozenset({"alpha", "beta", "theta", "omega", "gamma", "Delta"})

_DERIV_PREFIX_RE = re.compile(
    r"^\s*(?:d\s*/\s*d\s*([a-zA-Z][a-zA-Z0-9_]*)|d[eé]riv[eé]e)\s*\(",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class CasSolveResult:
    solved: bool
    mode: str  # linear_equation | quadratic_equation | derivative | si_unit_conversion | arithmetic | unsupported
    normalized_input: str
    result: str
    steps: tuple[str, ...]
    unit_dimension: Optional[str] = None
    error_detail: Optional[str] = None


class _UnsupportedSolveError(ValueError):
    """Internal signal for valid syntax outside supported analytical solving rules."""


def _validate_variable_name(variable: str) -> str:
    var = (variable or "").strip()
    if (
        not var
        or not re.match(r"^[a-zA-Z][a-zA-Z0-9_]*$", var)
        or var.startswith("__")
        or var in _CONSTANTS
        or var in _FUNCTIONS
    ):
        raise CasSyntaxError(f"Nom de variable invalide : {variable!r}")
    return var


def _format_number(val: float) -> str:
    if abs(val) < 1e-12:
        return "0"
    nearest = round(val)
    if abs(val - nearest) < 1e-9:
        return str(int(nearest))
    return f"{val:.6f}".rstrip("0").rstrip(".")


def _format_exact_number(val: float) -> str:
    if abs(val) < 1e-12:
        return "0"
    nearest = round(val)
    if abs(val - nearest) < 1e-9:
        return str(int(nearest))
    frac = Fraction(val).limit_denominator(1000)
    if abs(float(frac) - val) < 1e-9 and frac.denominator > 1:
        scaled = val * 1000.0
        if abs(scaled - round(scaled)) < 1e-9:
            return f"{val:.3f}".rstrip("0").rstrip(".")
        return f"{frac.numerator}/{frac.denominator}"
    return f"{val:.6f}".rstrip("0").rstrip(".")


def _find_matching_paren(text: str, open_idx: int) -> int:
    depth = 0
    for idx in range(open_idx, len(text)):
        ch = text[idx]
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return idx
    return -1


def _split_top_level_comma(body: str) -> Tuple[str, Optional[str]]:
    depth = 0
    for idx, ch in enumerate(body):
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        elif ch == "," and depth == 0:
            left = body[:idx].strip()
            right = body[idx + 1 :].strip()
            if re.match(r"^[a-zA-Z][a-zA-Z0-9_]*$", right):
                return left, right
    return body, None


def _depends_on(node: AstNode, var: str) -> bool:
    if isinstance(node, NumberNode):
        return False
    if isinstance(node, IdentNode):
        return node.name == var
    if isinstance(node, UnaryNode):
        return _depends_on(node.operand, var)
    if isinstance(node, BinaryNode):
        return _depends_on(node.left, var) or _depends_on(node.right, var)
    if isinstance(node, CallNode):
        return _depends_on(node.arg, var)
    return False


def _eval_constant_if_possible(node: AstNode) -> Optional[float]:
    if collect_variables(node):
        return None
    try:
        val = evaluate_ast(node, {})
    except (ArithmeticError, ZeroDivisionError, CasSyntaxError):
        return None
    return val if math.isfinite(val) else None


def _make_neg(node: AstNode) -> AstNode:
    if isinstance(node, NumberNode):
        return NumberNode(0.0 if abs(node.value) < 1e-12 else -node.value)
    if isinstance(node, UnaryNode) and node.op == "-":
        return node.operand
    if isinstance(node, BinaryNode) and node.op == "*" and isinstance(node.left, NumberNode):
        return _make_mul_const_left(-node.left.value, node.right)
    if isinstance(node, BinaryNode) and node.op == "/":
        return _make_div(_make_neg(node.left), node.right)
    return UnaryNode("-", node)


def _make_mul_const_left(coeff: float, node: AstNode) -> AstNode:
    if abs(coeff) < 1e-12:
        return NumberNode(0.0)
    if abs(coeff - 1.0) < 1e-12:
        return node
    if abs(coeff + 1.0) < 1e-12:
        return _make_neg(node)
    if isinstance(node, NumberNode):
        return NumberNode(coeff * node.value)
    if isinstance(node, UnaryNode) and node.op == "-":
        return _make_mul_const_left(-coeff, node.operand)
    if isinstance(node, BinaryNode) and node.op == "*" and isinstance(node.left, NumberNode):
        return _make_mul_const_left(coeff * node.left.value, node.right)
    if isinstance(node, BinaryNode) and node.op == "/":
        return _make_div(_make_mul_const_left(coeff, node.left), node.right)
    return BinaryNode("*", NumberNode(coeff), node)


def _make_mul(left: AstNode, right: AstNode) -> AstNode:
    if isinstance(left, NumberNode):
        return _make_mul_const_left(left.value, right)
    if isinstance(right, NumberNode):
        return _make_mul_const_left(right.value, left)
    if isinstance(left, UnaryNode) and left.op == "-":
        return _make_neg(_make_mul(left.operand, right))
    if isinstance(right, UnaryNode) and right.op == "-":
        return _make_neg(_make_mul(left, right.operand))
    if (
        isinstance(left, BinaryNode)
        and left.op == "*"
        and isinstance(left.left, NumberNode)
        and isinstance(right, BinaryNode)
        and right.op == "*"
        and isinstance(right.left, NumberNode)
    ):
        return _make_mul_const_left(left.left.value * right.left.value, _make_mul(left.right, right.right))
    if isinstance(left, BinaryNode) and left.op == "*" and isinstance(left.left, NumberNode):
        return _make_mul_const_left(left.left.value, _make_mul(left.right, right))
    if isinstance(right, BinaryNode) and right.op == "*" and isinstance(right.left, NumberNode):
        return _make_mul_const_left(right.left.value, _make_mul(left, right.right))
    return BinaryNode("*", left, right)


def _extract_const_factor(node: AstNode) -> Tuple[float, Optional[AstNode]]:
    if isinstance(node, NumberNode):
        return node.value, None
    if isinstance(node, UnaryNode) and node.op == "-":
        c, inner = _extract_const_factor(node.operand)
        return -c, inner
    if isinstance(node, BinaryNode) and node.op == "*" and isinstance(node.left, NumberNode):
        return node.left.value, node.right
    return 1.0, node


def _is_int_float(val: float) -> bool:
    return abs(val - round(val)) < 1e-9


def _make_div(num: AstNode, den: AstNode) -> AstNode:
    if isinstance(num, NumberNode) and abs(num.value) < 1e-12:
        return NumberNode(0.0)
    if isinstance(den, NumberNode):
        if abs(den.value) < 1e-12:
            raise ZeroDivisionError("Division par zéro")
        if abs(den.value - 1.0) < 1e-12:
            return num
        if abs(den.value + 1.0) < 1e-12:
            return _make_neg(num)
    if isinstance(den, UnaryNode) and den.op == "-":
        return _make_neg(_make_div(num, den.operand))

    c_num, body_num = _extract_const_factor(num)
    c_den, body_den = _extract_const_factor(den)
    if body_den is None and abs(c_den) >= 1e-12:
        if body_num is None:
            ratio = c_num / c_den
            if _is_int_float(ratio):
                return NumberNode(float(round(ratio)))
        elif _is_int_float(c_num / c_den):
            return _make_mul_const_left(float(round(c_num / c_den)), body_num)

    if _is_int_float(c_num) and _is_int_float(c_den):
        n_int = int(round(c_num))
        d_int = int(round(c_den))
        if d_int < 0:
            n_int = -n_int
            d_int = -d_int
        divisor = math.gcd(abs(n_int), abs(d_int))
        if divisor > 1:
            n_red = n_int // divisor
            d_red = d_int // divisor
            new_num = NumberNode(float(n_red)) if body_num is None else _make_mul_const_left(float(n_red), body_num)
            if d_red == 1 and body_den is None:
                return new_num
            new_den = NumberNode(float(d_red)) if body_den is None else _make_mul_const_left(float(d_red), body_den)
            return BinaryNode("/", new_num, new_den)

    return BinaryNode("/", num, den)


class _AstBudget:
    """Bounded AST traversal/expansion budget to prevent exponential blowup or RecursionError."""

    def __init__(self, max_ops: int = MAX_AST_OPS, max_depth: int = MAX_SIMPLIFY_DEPTH) -> None:
        self.max_ops = max_ops
        self.max_depth = max_depth
        self.ops = 0

    def step(self, depth: int = 0) -> None:
        self.ops += 1
        if self.ops > self.max_ops or depth > self.max_depth:
            raise _UnsupportedSolveError("Expression trop complexe pour le traitement symbolique.")


def _make_pow(base: AstNode, exp: AstNode) -> AstNode:
    if isinstance(base, NumberNode) and isinstance(exp, NumberNode):
        if base.value == 0.0 and exp.value <= 0.0:
            raise ArithmeticError("Puissance indéfinie pour base nulle et exposant <= 0.")
    if isinstance(exp, NumberNode):
        if not math.isfinite(exp.value):
            raise ArithmeticError("Exposant non fini.")
        if abs(exp.value) < 1e-12:
            if isinstance(base, NumberNode) and base.value == 0.0:
                raise ArithmeticError("Puissance indéfinie 0^0.")
            return NumberNode(1.0)
        if abs(exp.value - 1.0) < 1e-12:
            return base
    if isinstance(base, NumberNode):
        if not math.isfinite(base.value):
            raise ArithmeticError("Base non finie.")
        if abs(base.value) < 1e-12 and isinstance(exp, NumberNode):
            if exp.value <= 0.0:
                raise ArithmeticError("Puissance indéfinie pour base nulle et exposant <= 0.")
            return NumberNode(0.0)
        if abs(base.value - 1.0) < 1e-12:
            return NumberNode(1.0)
        if isinstance(exp, NumberNode) and abs(exp.value) <= 20:
            if base.value < 0 and not float(exp.value).is_integer():
                raise ArithmeticError("Exposant non entier sur base négative.")
            val = math.pow(base.value, exp.value)
            if not math.isfinite(val):
                raise ArithmeticError("Résultat de puissance non fini.")
            if _is_int_float(val):
                return NumberNode(float(round(val)))
    return BinaryNode("^", base, exp)


def _flatten_add(
    node: AstNode,
    sign: float,
    out: List[Tuple[float, AstNode]],
    budget: Optional[_AstBudget] = None,
    depth: int = 0,
) -> None:
    if budget is not None:
        budget.step(depth)
    elif depth > MAX_SIMPLIFY_DEPTH:
        raise _UnsupportedSolveError("Profondeur d'addition dépassée.")
    if isinstance(node, BinaryNode) and node.op == "+":
        _flatten_add(node.left, sign, out, budget, depth + 1)
        _flatten_add(node.right, sign, out, budget, depth + 1)
    elif isinstance(node, BinaryNode) and node.op == "-":
        _flatten_add(node.left, sign, out, budget, depth + 1)
        _flatten_add(node.right, -sign, out, budget, depth + 1)
    elif isinstance(node, UnaryNode) and node.op == "-":
        _flatten_add(node.operand, -sign, out, budget, depth + 1)
    elif isinstance(node, UnaryNode) and node.op == "+":
        _flatten_add(node.operand, sign, out, budget, depth + 1)
    else:
        out.append((sign, node))


def _simplify_add_chain(
    node: AstNode,
    budget: Optional[_AstBudget] = None,
    depth: int = 0,
) -> AstNode:
    b = budget or _AstBudget()
    raw_terms: List[Tuple[float, AstNode]] = []
    _flatten_add(node, 1.0, raw_terms, b, depth)

    grouped: Dict[str, Tuple[float, Optional[AstNode]]] = {}
    order: List[str] = []
    for sign, raw in raw_terms:
        snode = _simplify_ast(raw, b, depth + 1)
        coeff, core = _extract_const_factor(snode)
        coeff *= sign
        key = "" if core is None else _format_ast(core)
        if key not in grouped:
            grouped[key] = (coeff, core)
            order.append(key)
        else:
            prev_c, prev_core = grouped[key]
            grouped[key] = (prev_c + coeff, prev_core)

    built_terms: List[AstNode] = []
    for key in order:
        coeff, core = grouped[key]
        if abs(coeff) < 1e-12:
            continue
        if core is None:
            built_terms.append(NumberNode(coeff))
        else:
            built_terms.append(_make_mul_const_left(coeff, core))

    if not built_terms:
        return NumberNode(0.0)

    acc = built_terms[0]
    for term in built_terms[1:]:
        if isinstance(term, NumberNode) and term.value < 0:
            acc = BinaryNode("-", acc, NumberNode(-term.value))
        elif isinstance(term, UnaryNode) and term.op == "-":
            acc = BinaryNode("-", acc, term.operand)
        elif isinstance(term, BinaryNode) and term.op == "*" and isinstance(term.left, NumberNode) and term.left.value < 0:
            acc = BinaryNode("-", acc, _make_mul_const_left(-term.left.value, term.right))
        else:
            acc = BinaryNode("+", acc, term)
    return acc


def _simplify_ast(
    node: AstNode,
    budget: Optional[_AstBudget] = None,
    depth: int = 0,
) -> AstNode:
    b = budget or _AstBudget()
    b.step(depth)
    if isinstance(node, (NumberNode, IdentNode)):
        if isinstance(node, NumberNode) and abs(node.value) < 1e-12:
            return NumberNode(0.0)
        return node
    if isinstance(node, UnaryNode):
        inner = _simplify_ast(node.operand, b, depth + 1)
        return inner if node.op == "+" else _make_neg(inner)
    if isinstance(node, CallNode):
        return CallNode(node.func, _simplify_ast(node.arg, b, depth + 1))
    if isinstance(node, BinaryNode):
        if node.op in ("+", "-"):
            return _simplify_add_chain(node, b, depth + 1)
        sl = _simplify_ast(node.left, b, depth + 1)
        sr = _simplify_ast(node.right, b, depth + 1)
        if node.op == "*":
            return _make_mul(sl, sr)
        if node.op == "/":
            return _make_div(sl, sr)
        if node.op == "^":
            return _make_pow(sl, sr)
    return node


def _ast_precedence(node: AstNode) -> int:
    if isinstance(node, (NumberNode, IdentNode, CallNode)):
        return 5
    if isinstance(node, UnaryNode):
        return 3
    if isinstance(node, BinaryNode):
        if node.op in ("+", "-"):
            return 1
        if node.op in ("*", "/"):
            return 2
        if node.op == "^":
            return 4
    return 5


def _format_ast(node: AstNode) -> str:
    if isinstance(node, NumberNode):
        return _format_number(node.value)
    if isinstance(node, IdentNode):
        return node.name
    if isinstance(node, CallNode):
        return f"{node.func}({_format_ast(node.arg)})"
    if isinstance(node, UnaryNode):
        inner_str = _format_ast(node.operand)
        if _ast_precedence(node.operand) < 2:
            return f"{node.op}({inner_str})"
        return f"{node.op}{inner_str}"
    if isinstance(node, BinaryNode):
        l_str = _format_ast(node.left)
        r_str = _format_ast(node.right)
        l_prec = _ast_precedence(node.left)
        r_prec = _ast_precedence(node.right)
        if node.op == "+":
            return f"{l_str} + {r_str}"
        if node.op == "-":
            if isinstance(node.right, BinaryNode) and node.right.op in ("+", "-"):
                r_str = f"({r_str})"
            elif isinstance(node.right, UnaryNode):
                r_str = f"({r_str})"
            return f"{l_str} - {r_str}"
        if node.op == "*":
            if l_prec < 2 or (isinstance(node.left, NumberNode) and node.left.value < 0):
                if not isinstance(node.left, NumberNode):
                    l_str = f"({l_str})"
            if r_prec < 2 or (isinstance(node.right, NumberNode) and node.right.value < 0) or isinstance(node.right, UnaryNode):
                r_str = f"({r_str})"
            return f"{l_str}*{r_str}"
        if node.op == "/":
            if l_prec < 2:
                l_str = f"({l_str})"
            if r_prec <= 2 or isinstance(node.right, UnaryNode):
                r_str = f"({r_str})"
            return f"{l_str} / {r_str}"
        if node.op == "^":
            if l_prec <= 4 or (isinstance(node.left, NumberNode) and node.left.value < 0):
                l_str = f"({l_str})"
            if r_prec <= 4 or (isinstance(node.right, NumberNode) and node.right.value < 0):
                r_str = f"({r_str})"
            return f"{l_str}^{r_str}"
    raise CasSyntaxError(f"Noeud AST inconnu : {type(node).__name__}")


def _extract_affine_coeffs(node: AstNode, var: str) -> Optional[Tuple[float, float]]:
    """Return (a, b) if node == a*var + b (with numeric constants), else None."""
    try:
        vals = [evaluate_ast(node, {var: float(pt)}) for pt in (-1, 0, 1, 2)]
    except (ArithmeticError, ZeroDivisionError, CasSyntaxError):
        return None
    if not all(math.isfinite(v) for v in vals):
        return None
    b = vals[1]
    a = vals[2] - b
    if abs(vals[0] - (-a + b)) < 1e-9 and abs(vals[3] - (2.0 * a + b)) < 1e-9:
        return a, b
    return None


def _differentiate_ast(
    node: AstNode,
    var: str,
    budget: Optional[_AstBudget] = None,
    depth: int = 0,
) -> AstNode:
    b = budget or _AstBudget()
    b.step(depth)
    if not _depends_on(node, var):
        return NumberNode(0.0)
    if isinstance(node, IdentNode):
        return NumberNode(1.0)
    if isinstance(node, UnaryNode):
        d_inner = _differentiate_ast(node.operand, var, b, depth + 1)
        return d_inner if node.op == "+" else _make_neg(d_inner)
    if isinstance(node, BinaryNode):
        if node.op == "+":
            return BinaryNode(
                "+",
                _differentiate_ast(node.left, var, b, depth + 1),
                _differentiate_ast(node.right, var, b, depth + 1),
            )
        if node.op == "-":
            return BinaryNode(
                "-",
                _differentiate_ast(node.left, var, b, depth + 1),
                _differentiate_ast(node.right, var, b, depth + 1),
            )
        if node.op == "*":
            if not _depends_on(node.left, var):
                return _make_mul(node.left, _differentiate_ast(node.right, var, b, depth + 1))
            if not _depends_on(node.right, var):
                return _make_mul(node.right, _differentiate_ast(node.left, var, b, depth + 1))
            du = _differentiate_ast(node.left, var, b, depth + 1)
            dv = _differentiate_ast(node.right, var, b, depth + 1)
            return BinaryNode("+", _make_mul(du, node.right), _make_mul(node.left, dv))
        if node.op == "/":
            if not _depends_on(node.right, var):
                if isinstance(node.right, NumberNode) and abs(node.right.value) < 1e-12:
                    raise ZeroDivisionError("Division par zéro")
                return _make_div(_differentiate_ast(node.left, var, b, depth + 1), node.right)
            du = _differentiate_ast(node.left, var, b, depth + 1)
            dv = _differentiate_ast(node.right, var, b, depth + 1)
            num = BinaryNode("-", _make_mul(du, node.right), _make_mul(node.left, dv))
            den = _make_pow(node.right, NumberNode(2.0))
            return _make_div(num, den)
        if node.op == "^":
            if not _depends_on(node.right, var):
                exp_val = _eval_constant_if_possible(node.right)
                du = _differentiate_ast(node.left, var, b, depth + 1)
                if exp_val is not None:
                    if abs(exp_val) < 1e-12:
                        return NumberNode(0.0)
                    new_exp: AstNode = NumberNode(exp_val - 1.0)
                    coeff_node: AstNode = NumberNode(exp_val)
                else:
                    new_exp = BinaryNode("-", node.right, NumberNode(1.0))
                    coeff_node = node.right
                return _make_mul(_make_mul(coeff_node, _make_pow(node.left, new_exp)), du)
            if isinstance(node.left, IdentNode) and node.left.name == "e":
                dv = _differentiate_ast(node.right, var, b, depth + 1)
                return _make_mul(dv, CallNode("exp", node.right))
            raise _UnsupportedSolveError("Dérivation d'une exponentiation à exposant variable non supportée.")
    if isinstance(node, CallNode):
        u = node.arg
        du = _differentiate_ast(u, var, b, depth + 1)
        if node.func == "sin":
            return _make_mul(du, CallNode("cos", u))
        if node.func == "cos":
            return _make_neg(_make_mul(du, CallNode("sin", u)))
        if node.func == "exp":
            return _make_mul(du, CallNode("exp", u))
        if node.func == "ln":
            return _make_div(du, u)
        if node.func == "sqrt":
            return _make_div(du, _make_mul(NumberNode(2.0), CallNode("sqrt", u)))
        if node.func == "tan":
            return _make_div(du, _make_pow(CallNode("cos", u), NumberNode(2.0)))
        raise _UnsupportedSolveError(f"Dérivation de la fonction {node.func} non supportée.")
    raise _UnsupportedSolveError("Expression non dérivable analytiquement.")


def _describe_derivative_term(term: AstNode, deriv_term: AstNode, var: str) -> str:
    t_str = _format_ast(term)
    d_str = _format_ast(deriv_term)
    if not _depends_on(term, var):
        return f"Dérivée de la constante {t_str} : 0"
    if isinstance(term, CallNode):
        affine = _extract_affine_coeffs(term.arg, var)
        u_str = _format_ast(term.arg)
        if affine is not None:
            a, _ = affine
            return (
                f"Dérivée composée de {term.func}({u_str}) avec u'({var}) = {_format_number(a)} : "
                f"{d_str}"
            )
    return f"Dérivée du terme {t_str} par rapport à {var} : {d_str}"


def _solve_derivative(raw_expr: str, default_var: str) -> Optional[CasSolveResult]:
    match = _DERIV_PREFIX_RE.match(raw_expr)
    if not match:
        return None
    open_idx = match.end() - 1
    close_idx = _find_matching_paren(raw_expr, open_idx)
    if close_idx == -1 or raw_expr[close_idx + 1 :].strip():
        raise CasSyntaxError("Parenthèses de dérivation mal formées.")
    body_raw = raw_expr[open_idx + 1 : close_idx].strip()
    if not body_raw or "=" in body_raw:
        raise CasSyntaxError("Corps de dérivation vide ou invalide.")

    explicit_var = match.group(1)
    if explicit_var:
        diff_var = _validate_variable_name(explicit_var)
    else:
        body_raw, comma_var = _split_top_level_comma(body_raw)
        diff_var = _validate_variable_name(comma_var) if comma_var else default_var

    norm_body = normalize_math_expression(body_raw)
    ast_body = parse_math_expression(norm_body)
    norm_label = f"d/d{diff_var}({norm_body})"

    try:
        raw_deriv = _differentiate_ast(ast_body, diff_var)
        simp_deriv = _simplify_ast(raw_deriv)
        result_str = _format_ast(simp_deriv)

        steps: List[str] = [f"Expression à dériver par rapport à {diff_var} : f({diff_var}) = {_format_ast(ast_body)}"]
        terms: List[Tuple[float, AstNode]] = []
        _flatten_add(ast_body, 1.0, terms)
        if len(terms) > 1:
            steps.append("Application de la linéarité de la dérivation terme à terme :")
            for sign, t in terms:
                signed_t = t if sign > 0 else _make_neg(t)
                dt = _simplify_ast(_differentiate_ast(signed_t, diff_var))
                steps.append(_describe_derivative_term(signed_t, dt, diff_var))
        else:
            steps.append(_describe_derivative_term(ast_body, simp_deriv, diff_var))
        steps.append(f"Résultat simplifié : f'({diff_var}) = {result_str}")
    except CasSyntaxError:
        raise
    except (ValueError, OverflowError, RecursionError, ArithmeticError, ZeroDivisionError) as exc:
        return CasSolveResult(
            solved=False,
            mode="unsupported",
            normalized_input=norm_label,
            result="",
            steps=(),
            error_detail=str(exc),
        )

    return CasSolveResult(
        solved=True,
        mode="derivative",
        normalized_input=norm_label,
        result=result_str,
        steps=tuple(steps),
    )


def _format_poly_2(a: float, b: float, c: float, var: str) -> str:
    parts: List[str] = []
    for coeff, suffix in ((a, f"{var}^2"), (b, var), (c, "")):
        if abs(coeff) < 1e-12:
            continue
        sign = "-" if coeff < 0 else "+"
        mag = abs(coeff)
        if suffix:
            term = suffix if abs(mag - 1.0) < 1e-9 else f"{_format_number(mag)}*{suffix}"
        else:
            term = _format_number(mag)
        if not parts:
            parts.append(f"-{term}" if sign == "-" else term)
        else:
            parts.append(f" {sign} {term}")
    return "".join(parts) if parts else "0"


def _extract_poly2(
    poly_ast: AstNode,
    target_var: str,
) -> Optional[Tuple[float, float, float]]:
    """Symbolically extract (a, b, c) for a*x^2 + b*x + c; returns None if non-polynomial, CallNode, div by var, or deg > 2."""
    if isinstance(poly_ast, NumberNode):
        return (0.0, 0.0, float(poly_ast.value)) if math.isfinite(poly_ast.value) else None

    if isinstance(poly_ast, IdentNode):
        if poly_ast.name in _CONSTANTS:
            return (0.0, 0.0, float(_CONSTANTS[poly_ast.name]))
        if poly_ast.name == target_var:
            return (0.0, 1.0, 0.0)
        return None

    if isinstance(poly_ast, CallNode):
        return None

    if isinstance(poly_ast, UnaryNode):
        inner = _extract_poly2(poly_ast.operand, target_var)
        if inner is None:
            return None
        if poly_ast.op == "+":
            return inner
        if poly_ast.op == "-":
            return (-inner[0], -inner[1], -inner[2])
        return None

    if isinstance(poly_ast, BinaryNode):
        left = _extract_poly2(poly_ast.left, target_var)
        right = _extract_poly2(poly_ast.right, target_var)
        if left is None or right is None:
            return None
        a1, b1, c1 = left
        a2, b2, c2 = right

        if poly_ast.op == "+":
            res = (a1 + a2, b1 + b2, c1 + c2)
        elif poly_ast.op == "-":
            res = (a1 - a2, b1 - b2, c1 - c2)
        elif poly_ast.op == "*":
            d4 = a1 * a2
            d3 = a1 * b2 + b1 * a2
            if abs(d4) > 1e-12 or abs(d3) > 1e-12:
                return None
            res = (a1 * c2 + b1 * b2 + c1 * a2, b1 * c2 + c1 * b2, c1 * c2)
        elif poly_ast.op == "/":
            if abs(a2) > 1e-12 or abs(b2) > 1e-12 or _depends_on(poly_ast.right, target_var):
                return None
            if abs(c2) < 1e-12:
                return None
            res = (a1 / c2, b1 / c2, c1 / c2)
        elif poly_ast.op == "^":
            if abs(a2) > 1e-12 or abs(b2) > 1e-12 or _depends_on(poly_ast.right, target_var):
                return None
            if abs(a1) <= 1e-12 and abs(b1) <= 1e-12 and not _depends_on(poly_ast.left, target_var):
                if c1 == 0.0 and c2 <= 0.0:
                    return None
                if abs(c2) > 50 or (c1 < 0 and not _is_int_float(c2)):
                    return None
                try:
                    val = math.pow(c1, c2)
                except (ArithmeticError, ValueError, OverflowError):
                    return None
                res = (0.0, 0.0, val)
            else:
                if not _is_int_float(c2):
                    return None
                exp_int = int(round(c2))
                if exp_int == 0:
                    res = (0.0, 0.0, 1.0)
                elif exp_int == 1:
                    res = (a1, b1, c1)
                elif exp_int == 2:
                    if abs(a1) > 1e-12:
                        return None
                    res = (b1 * b1, 2.0 * b1 * c1, c1 * c1)
                else:
                    return None
        else:
            return None

        return res if all(math.isfinite(v) for v in res) else None

    return None


def _solve_equation(norm_expr: str, preferred_var: str) -> CasSolveResult:
    lhs_str, rhs_str = norm_expr.split("=")
    poly_ast = BinaryNode("-", parse_math_expression(lhs_str), parse_math_expression(rhs_str))
    vars_found = collect_variables(poly_ast)
    if len(vars_found) > 1:
        return CasSolveResult(
            solved=False,
            mode="unsupported",
            normalized_input=norm_expr,
            result="",
            steps=(),
            error_detail=(
                f"Plusieurs inconnues détectées ({', '.join(vars_found)}) : "
                "seule une équation à une inconnue est supportée."
            ),
        )
    target_var = vars_found[0] if len(vars_found) == 1 else preferred_var

    coeffs = _extract_poly2(poly_ast, target_var)
    if coeffs is None:
        return CasSolveResult(
            solved=False,
            mode="unsupported",
            normalized_input=norm_expr,
            result="",
            steps=(),
            error_detail="Seules les équations polynomiales de degré 1 ou 2 sont supportées.",
        )
    a, b, c = coeffs

    if abs(a) < 1e-9:
        canon = _format_poly_2(0.0, b, c, target_var)
        steps: List[str] = [f"Mise sous forme canonique P({target_var}) = lhs - rhs = 0 : {canon} = 0"]
        if abs(b) < 1e-9:
            if abs(c) < 1e-9:
                steps.append("L'égalité 0 = 0 est toujours vérifiée quel que soit le réel.")
                return CasSolveResult(
                    solved=True,
                    mode="linear_equation",
                    normalized_input=norm_expr,
                    result=f"Tout réel ({target_var} ∈ ℝ)",
                    steps=tuple(steps),
                )
            steps.append(f"L'égalité {_format_number(c)} = 0 est impossible.")
            return CasSolveResult(
                solved=True,
                mode="linear_equation",
                normalized_input=norm_expr,
                result="Aucune solution",
                steps=tuple(steps),
            )

        sol = -c / b
        sol_str = _format_exact_number(sol)
        steps.append(f"Isolation du terme en {target_var} : {_format_poly_2(0.0, b, 0.0, target_var)} = {_format_number(-c)}")
        steps.append(
            f"Division par {_format_number(b)} : {target_var} = {_format_number(-c)} / {_format_number(b)} = {sol_str}"
        )
        return CasSolveResult(
            solved=True,
            mode="linear_equation",
            normalized_input=norm_expr,
            result=f"{target_var} = {sol_str}",
            steps=tuple(steps),
        )

    canon_q = _format_poly_2(a, b, c, target_var)
    delta = (b * b) - (4.0 * a * c)
    steps_q: List[str] = [
        (
            f"Mise sous forme standard a·{target_var}² + b·{target_var} + c = 0 : "
            f"{canon_q} = 0 (a = {_format_number(a)}, b = {_format_number(b)}, c = {_format_number(c)})"
        ),
        (
            f"Calcul du discriminant : Δ = b² - 4ac = ({_format_number(b)})² - "
            f"4×({_format_number(a)})×({_format_number(c)}) = {_format_number(delta)}"
        ),
    ]

    if delta < -1e-9:
        steps_q.append("Δ < 0 : l'équation n'admet aucune solution réelle dans ℝ.")
        return CasSolveResult(
            solved=True,
            mode="quadratic_equation",
            normalized_input=norm_expr,
            result="Aucune solution réelle (Δ < 0)",
            steps=tuple(steps_q),
        )

    if abs(delta) <= 1e-9:
        x0 = -b / (2.0 * a)
        x0_str = _format_exact_number(x0)
        steps_q.append("Δ = 0 : l'équation admet une racine réelle double.")
        steps_q.append(f"{target_var}₀ = -b / (2a) = {_format_number(-b)} / {_format_number(2.0 * a)} = {x0_str}")
        return CasSolveResult(
            solved=True,
            mode="quadratic_equation",
            normalized_input=norm_expr,
            result=f"{target_var} = {x0_str}",
            steps=tuple(steps_q),
        )

    sqrt_delta = math.sqrt(delta)
    r1 = (-b - sqrt_delta) / (2.0 * a)
    r2 = (-b + sqrt_delta) / (2.0 * a)
    r1_str = _format_exact_number(r1)
    r2_str = _format_exact_number(r2)
    x_low, x_high = (r1, r2) if r1 <= r2 else (r2, r1)
    x_low_str = _format_exact_number(x_low)
    x_high_str = _format_exact_number(x_high)
    steps_q.append(f"Δ > 0 (√Δ = {_format_number(sqrt_delta)}) : deux solutions réelles distinctes.")
    steps_q.append(f"{target_var}₁ = (-b - √Δ) / (2a) = {r1_str}")
    steps_q.append(f"{target_var}₂ = (-b + √Δ) / (2a) = {r2_str}")
    return CasSolveResult(
        solved=True,
        mode="quadratic_equation",
        normalized_input=norm_expr,
        result=f"{target_var} = {x_low_str} ; {target_var} = {x_high_str}",
        steps=tuple(steps_q),
    )


def _solve_si_or_arithmetic(raw_expr: str) -> CasSolveResult:
    expr_part, dim, factor = extract_expression_and_si_unit(raw_expr)
    unit_match = _TRAIL_UNIT_RE.search(raw_expr) if dim is not None else None
    unit_label = unit_match.group(1) if unit_match else None
    norm_part = normalize_math_expression(expr_part)
    ast_node = parse_math_expression(norm_part)
    free_vars = collect_variables(ast_node)

    if free_vars:
        return CasSolveResult(
            solved=False,
            mode="unsupported",
            normalized_input=norm_part if not dim else f"{norm_part} {unit_label}",
            result="",
            steps=(),
            unit_dimension=dim,
            error_detail=f"Variables libres non résolues ({', '.join(free_vars)}) sans équation ni dérivation.",
        )

    try:
        val = evaluate_ast(ast_node, {})

        if dim is not None and unit_label is not None:
            canon_unit = _CANONICAL_SI_UNITS[dim]
            si_val = val * factor
            if not math.isfinite(si_val):
                raise ArithmeticError("Résultat SI non fini.")
            val_str = _format_number(val)
            si_str = _format_number(si_val)
            steps: List[str] = []
            if not isinstance(ast_node, NumberNode):
                steps.append(f"Évaluation numérique de la grandeur : {norm_part} = {val_str} {unit_label}")
            if unit_label.lower() == "km/h":
                steps.append(f"Conversion vers l'unité SI ({canon_unit}) : {val_str} {unit_label} ÷ 3.6 = {si_str} {canon_unit}")
            elif abs(factor - 1.0) < 1e-12:
                steps.append(f"Déjà exprimé dans l'unité SI canonique ({canon_unit}) : {si_str} {canon_unit}")
            elif factor < 1.0:
                inv_factor = _format_number(1.0 / factor)
                steps.append(
                    f"Conversion vers l'unité SI ({canon_unit}) : {val_str} {unit_label} ÷ {inv_factor} = {si_str} {canon_unit}"
                )
            else:
                steps.append(
                    f"Conversion vers l'unité SI ({canon_unit}) : {val_str} {unit_label} × {_format_number(factor)} = {si_str} {canon_unit}"
                )
            return CasSolveResult(
                solved=True,
                mode="si_unit_conversion",
                normalized_input=f"{norm_part} {unit_label}",
                result=f"{si_str} {canon_unit}",
                steps=tuple(steps),
                unit_dimension=dim,
            )

        res_str = _format_exact_number(val)
        return CasSolveResult(
            solved=True,
            mode="arithmetic",
            normalized_input=norm_part,
            result=res_str,
            steps=(f"Évaluation directe de l'expression : {norm_part} = {res_str}",),
        )
    except CasSyntaxError:
        raise
    except (ValueError, OverflowError, RecursionError, ArithmeticError, ZeroDivisionError) as exc:
        return CasSolveResult(
            solved=False,
            mode="unsupported",
            normalized_input=norm_part,
            result="",
            steps=(),
            unit_dimension=dim,
            error_detail=str(exc),
        )


def solve_step_by_step(raw_expr: str, variable: str = "x") -> CasSolveResult:
    """Solve linear/quadratic equations, symbolic derivatives, SI conversions, or arithmetic safely via AST."""
    var = _validate_variable_name(variable)
    text = str(raw_expr or "").strip()
    if not text:
        raise CasSyntaxError("Expression mathématique vide.")
    if len(text) > MAX_EXPR_LENGTH:
        raise CasSyntaxError(f"Expression trop longue ({len(text)} > {MAX_EXPR_LENGTH} caractères).")

    deriv_res = _solve_derivative(text, var)
    if deriv_res is not None:
        return deriv_res

    if "=" in text:
        norm_eq = normalize_math_expression(text)
        return _solve_equation(norm_eq, var)

    return _solve_si_or_arithmetic(text)


_INLINE_DERIV_SEARCH_RE = re.compile(
    r"(?:d\s*/\s*d\s*([a-zA-Z][a-zA-Z0-9_]*)|d[eé]riv[eé]e)\s*\(",
    re.IGNORECASE,
)
_KEYWORD_DERIV_RE = re.compile(
    r"\b(?:la\s+)?d[eé]riv[eé]e\b(?:\s+de(?:\s+la\s+fonction)?)?\s*(?::\s*)?"
    r"(?:[a-zA-Z]\s*\(\s*([a-zA-Z])\s*\)\s*=\s*)?(.+)",
    re.IGNORECASE,
)
_KEYWORD_CALC_RE = re.compile(
    r"\b(?:calculer?|combien\s+(?:font|vaut)|[eé]valuer?)\b\s*(?::\s*)?(.+)",
    re.IGNORECASE,
)
_SI_INLINE_RE = re.compile(
    r"(?:^|[\s:(])("
    r"\d+(?:[.,]\d+)?(?:\s*[+\-*/]\s*\d+(?:[.,]\d+)?)*"
    r"(?:\s+(?:km/h|m/s|m\^3|m3|kg|mg|km|cm|mm|mL|ml|min|g|m|L|l|s|h|t)|"
    r"\s*(?:km/h|m/s|m\^3|m3|kg|mg|km|cm|mm|mL|ml|min))"
    r")(?=$|[\s?!.,;)])",
)


def _is_math_word(token: str) -> bool:
    if not token:
        return False
    if any(ch.isdigit() or ch in "+-*/^()\\={}²³√π×÷·−" for ch in token):
        return True
    stripped = token.strip("()+-*/^.,;:")
    if not stripped:
        return False
    if stripped in _FUNCTIONS or stripped in _CONSTANTS or stripped in _GREEK_VARS:
        return True
    return len(stripped) == 1 and stripped.isascii() and stripped.isalpha()


def _extract_leading_math_span(raw_tail: str) -> str:
    tokens = raw_tail.strip().split()
    kept: List[str] = []
    for tok in tokens:
        clean_tok = tok.rstrip("?!.,;:")
        if not clean_tok or "'" in clean_tok or "’" in clean_tok:
            break
        if not _is_math_word(clean_tok):
            break
        kept.append(clean_tok)
        if tok.endswith(("?", "!", ";")):
            break
    return " ".join(kept).strip()


def _extract_trailing_math_span(raw_head: str) -> str:
    tokens = raw_head.strip().split()
    kept: List[str] = []
    for tok in reversed(tokens):
        clean_tok = tok.lstrip(":,;")
        if not clean_tok or "'" in clean_tok or "’" in clean_tok:
            break
        if not _is_math_word(clean_tok):
            break
        kept.append(clean_tok)
    kept.reverse()
    return " ".join(kept).strip()


def _extract_equation_candidate(query: str) -> Optional[str]:
    for match in re.finditer(r"(?<![<>!=])=(?![=>])", query):
        lhs = _extract_trailing_math_span(query[: match.start()])
        rhs = _extract_leading_math_span(query[match.end() :])
        if not lhs or not rhs:
            continue
        candidate = f"{lhs} = {rhs}"
        if not (
            any(op in candidate for op in "+-*/^²³×÷·−")
            or "\\frac" in candidate
            or "sqrt" in candidate
            or re.search(r"\d\s*[a-zA-Z(]", candidate)
        ):
            continue
        return candidate
    return None


def extract_cag_computation_block(query: str) -> Optional[Dict[str, Any]]:
    """Detect an explicit math/physics problem in a tutor query and compute verified steps locally."""
    text = str(query or "").strip()
    if not text or len(text) > MAX_EXPR_LENGTH * 2:
        return None

    candidate_expr: Optional[str] = None
    var = "x"

    inline_deriv = _INLINE_DERIV_SEARCH_RE.search(text)
    if inline_deriv:
        open_idx = inline_deriv.end() - 1
        close_idx = _find_matching_paren(text, open_idx)
        if close_idx != -1:
            candidate_expr = text[inline_deriv.start() : close_idx + 1]
            if inline_deriv.group(1):
                var = inline_deriv.group(1)

    if candidate_expr is None:
        kw_deriv = _KEYWORD_DERIV_RE.search(text)
        if kw_deriv:
            body_span = _extract_leading_math_span(kw_deriv.group(2))
            if body_span and (any(ch.isdigit() or ch in "+-*/^()" for ch in body_span) or len(body_span) == 1):
                var = kw_deriv.group(1) or "x"
                candidate_expr = f"d/d{var}({body_span})"

    if candidate_expr is None and "=" in text:
        candidate_expr = _extract_equation_candidate(text)

    if candidate_expr is None:
        si_match = _SI_INLINE_RE.search(text)
        if si_match:
            raw_si = re.sub(
                r"^(.+?)\s*(km/h|m/s|m\^3|m3|kg|mg|km|cm|mm|mL|ml|min|g|m|L|l|s|h|t)$",
                r"\1 \2",
                si_match.group(1).strip(),
            )
            candidate_expr = re.sub(r"\s+", " ", raw_si).strip()

    if candidate_expr is None:
        kw_calc = _KEYWORD_CALC_RE.search(text)
        if kw_calc:
            calc_span = _extract_leading_math_span(kw_calc.group(1))
            if calc_span and (
                any(op in calc_span for op in "+-*/^²³×÷·−")
                or "\\frac" in calc_span
                or any(f"{fn}(" in calc_span for fn in _FUNCTIONS)
            ):
                candidate_expr = calc_span

    if not candidate_expr:
        return None

    try:
        res = solve_step_by_step(candidate_expr, variable=var)
    except (CasSyntaxError, ArithmeticError, ZeroDivisionError, ValueError):
        return None

    if not res.solved:
        return None

    lines = [f"- **Mode** : `{res.mode}`"]
    if res.unit_dimension:
        lines.append(f"- **Grandeur SI** : `{res.unit_dimension}`")
    lines.append(f"- **Entrée normalisée** : `{res.normalized_input}`")
    lines.append(f"- **Résultat** : **{res.result}**")
    if res.steps:
        lines.append("- **Étapes** :")
        for idx, step in enumerate(res.steps, start=1):
            lines.append(f"  {idx}. {step}")

    return {
        "mode": res.mode,
        "result": res.result,
        "steps": list(res.steps),
        "unit_dimension": res.unit_dimension,
        "markdown": "\n".join(lines),
    }
