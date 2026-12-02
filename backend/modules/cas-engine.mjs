// Moteur CAS (Computer Algebra System) symbolique pur ES Module sans dépendance externe
// Gère la normalisation LaTeX/FR, le parsing AST, l'évaluation sécurisée et l'équivalence algébrique & équationnelle.

const CONSTANTS = {
  pi: Math.PI,
  e: Math.E
};

const FUNCTIONS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp
};

/** Normalise du LaTeX ou une expression manuscrite française en chaîne algébrique parseable. */
export function normalizeMathExpression(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';

  s = s
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\left|\\right/g, '')
    .replace(/\\(?:text|mathrm|textbf|mathbf)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:overrightarrow|vec|bar|hat)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:cdot|times)/g, '*')
    .replace(/\\div/g, '/')
    .replace(/\u2212/g, '-')
    .replace(/[·×]/g, '*')
    .replace(/÷/g, '/')
    .replace(/π|\\pi\b/gi, 'pi')
    .replace(/α|\\alpha\b/gi, 'alpha')
    .replace(/β|\\beta\b/gi, 'beta')
    .replace(/θ|\\theta\b/gi, 'theta')
    .replace(/ω|\\omega\b/gi, 'omega')
    .replace(/γ|\\gamma\b/gi, 'gamma')
    .replace(/Δ|\\Delta\b/gi, 'Delta')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/([a-zA-Z])_\{([a-zA-Z0-9]+)\}/g, '$1$2')
    .replace(/([a-zA-Z])_([a-zA-Z0-9]+)/g, '$1$2')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*([a-zA-Z0-9.]+)/g, 'sqrt($1)');

  // Déroule \frac{num}{den} y compris imbriqué sur 4 niveaux max
  for (let pass = 0; pass < 4; pass += 1) {
    const next = s.replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '(($1)/($2))');
    if (next === s) break;
    s = next;
  }

  s = s
    .replace(/\\sqrt\s*\{([^{}]+)\}/g, 'sqrt($1)')
    .replace(/\\(sin|cos|tan|ln|log|exp|abs)\b/g, '$1')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

function tokenizeAlgebra(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dots = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dots += 1;
        numStr += expr[i++];
      }
      if (dots > 1 || Number.isNaN(Number(numStr))) return null;
      tokens.push({ type: 'num', value: Number(numStr) });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-zA-Z0-9]/.test(expr[i])) {
        id += expr[i++];
      }
      if (FUNCTIONS[id.toLowerCase()]) {
        tokens.push({ type: 'fn', value: id.toLowerCase() });
      } else if (id.length > 1 && !/^(pi|alpha|beta|theta|omega|gamma|Delta|v0|x0|y0|t0)$/i.test(id)) {
        // Autorise produits implicites type "2ab" -> a * b tout en gardant indices comme v0/x0
        if (/^[a-zA-Z]+\d+$/.test(id)) {
          tokens.push({ type: 'var', value: id });
        } else {
          for (const letter of id) {
            tokens.push({ type: 'var', value: letter });
          }
        }
      } else {
        tokens.push({ type: 'var', value: id.toLowerCase() === 'pi' ? 'pi' : id });
      }
      continue;
    }
    if ('+-*/^(),'.includes(ch)) {
      const type = ch === '(' ? 'lp' : ch === ')' ? 'rp' : ch === ',' ? 'comma' : 'op';
      tokens.push({ type, value: ch });
      i += 1;
      continue;
    }
    return null;
  }

  // Insère la multiplication implicite : (num|var|rp) suivi de (num|var|fn|lp)
  const out = [];
  const isLeftMult = t => t && (t.type === 'num' || t.type === 'var' || t.type === 'rp');
  const isRightMult = t => t && (t.type === 'num' || t.type === 'var' || t.type === 'fn' || t.type === 'lp');
  for (let k = 0; k < tokens.length; k += 1) {
    const cur = tokens[k];
    if (k > 0 && isLeftMult(tokens[k - 1]) && isRightMult(cur)) {
      if (!(tokens[k - 1].type === 'fn' && cur.type === 'lp')) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

/** Parse une expression mathématique normalisée en AST sûr. Retourne null si syntaxe invalide. */
export function parseAlgebraicAst(rawExpr) {
  const norm = normalizeMathExpression(rawExpr);
  if (!norm || norm.includes('=')) return null;
  const tokens = tokenizeAlgebra(norm);
  if (!tokens || !tokens.length) return null;

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++] || null;

  function parseAddSub() {
    let left = parseMulDiv();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      left = { type: 'bin', op, left, right };
    }
    return left;
  }

  function parseMulDiv() {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parseUnary();
      left = { type: 'bin', op, left, right };
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const arg = parseUnary();
      return op === '-' ? { type: 'neg', arg } : arg;
    }
    return parsePow();
  }

  function parsePow() {
    const base = parsePrimary();
    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      const exp = parseUnary();
      return { type: 'bin', op: '^', left: base, right: exp };
    }
    return base;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error('UNEXPECTED_EOF');
    if (tok.type === 'num') {
      consume();
      return { type: 'num', value: tok.value };
    }
    if (tok.type === 'var') {
      consume();
      if (tok.value === 'pi') {
        return { type: 'num', value: CONSTANTS.pi };
      }
      // Traite 'e' comme constante d'Euler uniquement si employée comme base exponentielle (e^x)
      if (tok.value === 'e' && peek()?.type === 'op' && peek()?.value === '^') {
        return { type: 'num', value: CONSTANTS.e };
      }
      return { type: 'var', name: tok.value };
    }
    if (tok.type === 'fn') {
      const fnName = consume().value;
      if (peek()?.type !== 'lp') {
        const arg = parseUnary();
        return { type: 'call', name: fnName, arg };
      }
      consume();
      const arg = parseAddSub();
      if (consume()?.type !== 'rp') throw new Error('UNCLOSED_FN');
      return { type: 'call', name: fnName, arg };
    }
    if (tok.type === 'lp') {
      consume();
      const inner = parseAddSub();
      if (consume()?.type !== 'rp') throw new Error('UNCLOSED_PAREN');
      return inner;
    }
    throw new Error(`UNEXPECTED_TOKEN:${tok.value}`);
  }

  try {
    const ast = parseAddSub();
    if (pos !== tokens.length) return null;
    return ast;
  } catch {
    return null;
  }
}

export function collectVariables(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'var') out.add(node.name);
  if (node.arg) collectVariables(node.arg, out);
  if (node.left) collectVariables(node.left, out);
  if (node.right) collectVariables(node.right, out);
  return out;
}

export function evaluateAst(node, env = {}) {
  if (!node) return NaN;
  if (node.type === 'num') return node.value;
  if (node.type === 'var') {
    const v = env[node.name];
    return Number.isFinite(v) ? v : NaN;
  }
  if (node.type === 'neg') return -evaluateAst(node.arg, env);
  if (node.type === 'call') {
    const fn = FUNCTIONS[node.name];
    if (!fn) return NaN;
    return fn(evaluateAst(node.arg, env));
  }
  if (node.type === 'bin') {
    const a = evaluateAst(node.left, env);
    const b = evaluateAst(node.right, env);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
    if (node.op === '+') return a + b;
    if (node.op === '-') return a - b;
    if (node.op === '*') return a * b;
    if (node.op === '/') return Math.abs(b) < 1e-12 ? NaN : a / b;
    if (node.op === '^') return Math.pow(a, b);
  }
  return NaN;
}

function samplePointValue(sampleIdx, varIdx) {
  // Suite déterministe négative ET positive évitant 0, 1 et multiples exacts de pi/2 (détecte sqrt(x^2) vs x)
  const primes = [-3.17, 1.37, -1.43, 2.19, -0.71, 0.73, 3.11, -2.41, 1.83, 2.63, 0.91, 3.47, 1.59, 2.87];
  const base = primes[(sampleIdx + varIdx * 3) % primes.length];
  const step = 0.13 * ((sampleIdx * 5 + varIdx * 3) % 7);
  return Number((base < 0 ? base - step : base + step).toFixed(4));
}

function compareAstPair(astStu, astExp) {
  const varsStu = collectVariables(astStu);
  const varsExp = collectVariables(astExp);
  const allVars = [...new Set([...varsStu, ...varsExp])];

  let validCount = 0;
  let matchCount = 0;
  let oppCount = 0;
  let domainMismatch = 0;

  for (let s = 0; s < 14; s += 1) {
    const env = {};
    allVars.forEach((vn, idx) => {
      env[vn] = samplePointValue(s, idx);
    });
    const valStu = evaluateAst(astStu, env);
    const valExp = evaluateAst(astExp, env);
    const okStu = Number.isFinite(valStu);
    const okExp = Number.isFinite(valExp);
    if (!okStu && !okExp) continue;
    if (okStu !== okExp) {
      domainMismatch += 1;
      continue;
    }
    validCount += 1;
    const tol = 1e-5 * Math.max(1, Math.abs(valExp));
    if (Math.abs(valStu - valExp) <= tol) matchCount += 1;
    if (Math.abs(valStu + valExp) <= tol && Math.abs(valExp) > 1e-6) oppCount += 1;
  }

  if (domainMismatch >= 2 && validCount < 4) return { comparable: true, matched: false, signError: false };
  if (validCount < 5) return { comparable: false, matched: false, signError: false };
  if (matchCount >= validCount - 1 && domainMismatch <= 1) return { comparable: true, matched: true, signError: false };
  if (oppCount >= validCount - 1) return { comparable: true, matched: false, signError: true };
  return { comparable: true, matched: false, signError: false };
}

function isPureMathCandidate(raw) {
  const norm = normalizeMathExpression(raw);
  if (!norm || norm.length > 160) return false;
  // Rejette les phrases littéraires de plus de 5 mots longs non fonctions
  const words = norm.split(/\s+/).filter(w => /^[a-zA-Z]{4,}$/.test(w) && !FUNCTIONS[w.toLowerCase()] && !/^(alpha|beta|theta|omega|gamma|Delta)$/i.test(w));
  if (words.length >= 3) return false;
  return /[0-9+\-*/^=()a-zA-Z]/.test(norm);
}

/** Vérifie l'équivalence algébrique ou équationnelle stricte entre deux écritures mathématiques. */
export function areAlgebraicallyEquivalent(studentRaw, expectedRaw) {
  if (!isPureMathCandidate(studentRaw) || !isPureMathCandidate(expectedRaw)) {
    return { comparable: false, matched: false, signError: false };
  }

  const sNorm = normalizeMathExpression(studentRaw);
  const eNorm = normalizeMathExpression(expectedRaw);
  const sParts = sNorm.split('=');
  const eParts = eNorm.split('=');

  if (sParts.length > 2 || eParts.length > 2) {
    return { comparable: false, matched: false, signError: false };
  }

  // Cas 1 : Deux équations (ex: "F = m*a" vs "a = F/m", ou "2x + 4 = 0" vs "x + 2 = 0")
  if (sParts.length === 2 && eParts.length === 2) {
    const sL = parseAlgebraicAst(sParts[0]);
    const sR = parseAlgebraicAst(sParts[1]);
    const eL = parseAlgebraicAst(eParts[0]);
    const eR = parseAlgebraicAst(eParts[1]);
    if (!sL || !sR || !eL || !eR) return { comparable: false, matched: false, signError: false };

    const resS = { type: 'bin', op: '-', left: sL, right: sR };
    const resE = { type: 'bin', op: '-', left: eL, right: eR };

    // Sous-cas 1a : si une variable isolée sur un côté de E peut être substituée dans S (ex: a = F/m -> F - m*(F/m) == 0)
    const trySubstituteEq = (isoL, isoR, targetRes) => {
      if (isoL.type === 'var' && !collectVariables(isoR).has(isoL.name)) {
        const subVars = [...new Set([...collectVariables(targetRes), ...collectVariables(isoR)])].filter(v => v !== isoL.name);
        let ok = 0;
        let valid = 0;
        for (let i = 0; i < 12; i += 1) {
          const env = {};
          subVars.forEach((v, idx) => { env[v] = samplePointValue(i, idx); });
          const valIso = evaluateAst(isoR, env);
          if (!Number.isFinite(valIso)) continue;
          env[isoL.name] = valIso;
          const valRes = evaluateAst(targetRes, env);
          if (!Number.isFinite(valRes)) continue;
          valid += 1;
          if (Math.abs(valRes) <= 1e-5 * Math.max(1, Math.abs(valIso))) ok += 1;
        }
        return valid >= 8 && ok >= valid - 1;
      }
      return false;
    };

    if (trySubstituteEq(sL, sR, resE) || trySubstituteEq(sR, sL, resE) || trySubstituteEq(eL, eR, resS) || trySubstituteEq(eR, eL, resS)) {
      return { comparable: true, matched: true, signError: false };
    }

    // Sous-cas 1b : rapport constant entre résidus R_S / R_E = cte (ex: 2(x+1)=0 vs x+1=0)
    const varsAll = [...new Set([...collectVariables(resS), ...collectVariables(resE)])];
    const ratios = [];
    for (let i = 0; i < 12; i += 1) {
      const env = {};
      varsAll.forEach((v, idx) => { env[v] = samplePointValue(i, idx); });
      const vs = evaluateAst(resS, env);
      const ve = evaluateAst(resE, env);
      if (Number.isFinite(vs) && Number.isFinite(ve) && Math.abs(ve) > 1e-7) {
        ratios.push(vs / ve);
      }
    }
    if (ratios.length >= 8) {
      const refR = ratios[0];
      const allSameRatio = Math.abs(refR) > 1e-7 && ratios.every(r => Math.abs(r - refR) <= 1e-5 * Math.max(1, Math.abs(refR)));
      if (allSameRatio) {
        return { comparable: true, matched: true, signError: false };
      }
    }

    return { comparable: true, matched: false, signError: false };
  }

  // Cas 2 : L'élève donne juste le membre droit alors que l'attendu est "y = expr" (ou inversement)
  if (sParts.length !== eParts.length) {
    const singleRaw = sParts.length === 1 ? sParts[0] : eParts[0];
    const eqParts = sParts.length === 2 ? sParts : eParts;
    const lhsAst = parseAlgebraicAst(eqParts[0]);
    if (lhsAst?.type === 'var') {
      const astS = parseAlgebraicAst(singleRaw);
      const astE = parseAlgebraicAst(eqParts[1]);
      if (astS && astE) return compareAstPair(astS, astE);
    }
    return { comparable: false, matched: false, signError: false };
  }

  // Cas 3 : Deux expressions algébriques sans '='
  const astStu = parseAlgebraicAst(sNorm);
  const astExp = parseAlgebraicAst(eNorm);
  if (!astStu || !astExp) return { comparable: false, matched: false, signError: false };

  return compareAstPair(astStu, astExp);
}

/** Évalue de façon sécurisée une équation paramétrique x(t) ou y(t) sans jamais utiliser eval(). */
export function safeEvalParametricExpr(expr, t, params = {}) {
  const ast = parseAlgebraicAst(expr);
  if (!ast) return NaN;
  return evaluateAst(ast, { ...params, t });
}
