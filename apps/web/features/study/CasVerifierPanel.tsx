'use client';

import React, { useState } from 'react';
import { Calculator, CheckCircle2, ListOrdered, XCircle } from 'lucide-react';
import { Alert, Badge, Button, Card, Input, ToneTab } from '@/components/ui';
import { apiFetch, type UserSession } from '@/lib/api';

interface CasVerifyResponse {
  equivalent: boolean;
  normalized_expected: string;
  normalized_actual: string;
  mode: string;
  unit_dimension?: string | null;
  error_detail?: string | null;
}

interface CasSolveStepItem {
  step?: number;
  title?: string;
  description?: string;
  explanation?: string;
  expression?: string;
  formula?: string;
}

interface CasSolveResponse {
  solved?: boolean;
  expression?: string;
  normalized_expression?: string;
  mode?: string;
  kind?: string;
  steps?: Array<string | CasSolveStepItem>;
  result?: string | number | string[];
  final_result?: string;
  solution?: string;
  solutions?: string[];
  unit_dimension?: string | null;
  si_value?: string | null;
  error_detail?: string | null;
}

export interface CasVerifierPanelProps {
  session: UserSession;
}

const SOLVE_EXAMPLES: ReadonlyArray<{ label: string; expression: string }> = [
  { label: 'x^2 - 5x + 6 = 0', expression: 'x^2 - 5x + 6 = 0' },
  { label: 'd/dx(x^3 + 2x)', expression: 'd/dx(x^3 + 2x)' },
  { label: '72 km/h', expression: '72 km/h' },
];

function formatSolveResult(data: CasSolveResponse): string {
  if (data.final_result !== undefined && data.final_result !== null && String(data.final_result).trim()) {
    return String(data.final_result);
  }
  if (data.result !== undefined && data.result !== null) {
    return Array.isArray(data.result) ? data.result.join(', ') : String(data.result);
  }
  if (data.solution !== undefined && data.solution !== null && String(data.solution).trim()) {
    return String(data.solution);
  }
  if (Array.isArray(data.solutions) && data.solutions.length > 0) {
    return data.solutions.join(', ');
  }
  if (data.si_value) {
    return String(data.si_value);
  }
  return '—';
}

export function CasVerifierPanel({ session }: CasVerifierPanelProps) {
  const [panelMode, setPanelMode] = useState<'verify' | 'solve'>('verify');

  // Verify mode state
  const [expected, setExpected] = useState('(x+1)^2');
  const [actual, setActual] = useState('x^2 + 2x + 1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CasVerifyResponse | null>(null);

  // Step-by-step CAG solve mode state
  const [solveExpr, setSolveExpr] = useState('x^2 - 5x + 6 = 0');
  const [solveBusy, setSolveBusy] = useState(false);
  const [solveError, setSolveError] = useState<string | null>(null);
  const [solveResult, setSolveResult] = useState<CasSolveResponse | null>(null);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expected.trim() || !actual.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const data = await apiFetch<CasVerifyResponse>('/cas/verify', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          expected: expected.trim(),
          actual: actual.trim(),
        }),
      });
      setResult(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la vérification symbolique.');
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!solveExpr.trim() || solveBusy) return;
    setSolveBusy(true);
    setSolveError(null);
    try {
      const data = await apiFetch<CasSolveResponse>('/cas/solve', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          expression: solveExpr.trim(),
        }),
      });
      setSolveResult(data);
    } catch (err: unknown) {
      setSolveError(
        err instanceof Error ? err.message : 'Erreur lors de la résolution pas-à-pas (CAG).'
      );
      setSolveResult(null);
    } finally {
      setSolveBusy(false);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[var(--wise-t1)]">
            Vérificateur mathématique &amp; unités SI (CAS)
          </h3>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mode du studio CAS">
          <ToneTab
            variant="pill"
            tone="sky"
            active={panelMode === 'verify'}
            aria-pressed={panelMode === 'verify'}
            onClick={() => setPanelMode('verify')}
          >
            Vérifier équivalence
          </ToneTab>
          <ToneTab
            variant="pill"
            tone="violet"
            active={panelMode === 'solve'}
            aria-pressed={panelMode === 'solve'}
            icon={<ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setPanelMode('solve')}
          >
            Résoudre pas-à-pas (CAG)
          </ToneTab>
        </div>
      </div>

      {panelMode === 'verify' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[44px] motion-reduce:transition-none"
              onClick={() => {
                setExpected('(x+1)^2');
                setActual('x^2 + 2x + 1');
                setResult(null);
                setError(null);
              }}
            >
              Exemple algèbre
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[44px] motion-reduce:transition-none"
              onClick={() => {
                setExpected('36 km/h');
                setActual('10 m/s');
                setResult(null);
                setError(null);
              }}
            >
              Exemple physique SI
            </Button>
          </div>

          <form onSubmit={(e) => void handleVerify(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <Input
              label="Expression attendue"
              value={expected}
              onChange={(e) => setExpected(e.target.value)}
              placeholder="Ex. 2x - 6 = 0 ou 36 km/h"
              className="font-mono"
            />
            <Input
              label="Réponse à vérifier"
              value={actual}
              onChange={(e) => setActual(e.target.value)}
              placeholder="Ex. x = 3 ou 10 m/s"
              className="font-mono"
            />
            <Button type="submit" disabled={busy} className="min-h-[44px] motion-reduce:transition-none">
              {busy ? 'Vérification…' : 'Vérifier l’équivalence'}
            </Button>
          </form>

          {error ? (
            <Alert variant="danger" className="text-xs">
              {error}
            </Alert>
          ) : null}

          {result ? (
            <div
              aria-live="polite"
              className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3.5 space-y-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                {result.equivalent ? (
                  <Badge variant="success">
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    Équivalent
                  </Badge>
                ) : (
                  <Badge variant="danger">
                    <XCircle className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    Non équivalent
                  </Badge>
                )}
                <Badge variant="neutral">Mode : {result.mode}</Badge>
                {result.unit_dimension ? (
                  <Badge variant="brand">Dimension SI : {result.unit_dimension}</Badge>
                ) : null}
              </div>
              <p className="text-[var(--wise-t2)] font-mono">
                Attendu : {result.normalized_expected} | Saisi : {result.normalized_actual}
              </p>
              {result.error_detail ? (
                <p className="text-[var(--wise-danger)]">{result.error_detail}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {SOLVE_EXAMPLES.map((ex) => (
              <Button
                key={ex.expression}
                type="button"
                variant="outline"
                size="sm"
                className="min-h-[44px] font-mono motion-reduce:transition-none"
                onClick={() => {
                  setSolveExpr(ex.expression);
                  setSolveResult(null);
                  setSolveError(null);
                }}
              >
                {ex.label}
              </Button>
            ))}
          </div>

          <form onSubmit={(e) => void handleSolve(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <Input
              label="Expression à résoudre"
              value={solveExpr}
              onChange={(e) => setSolveExpr(e.target.value)}
              placeholder="Ex. x^2 - 5x + 6 = 0, d/dx(x^3 + 2x) ou 72 km/h"
              wrapperClassName="sm:col-span-2"
              className="font-mono"
            />
            <Button
              type="submit"
              disabled={solveBusy}
              isLoading={solveBusy}
              className="min-h-[44px] motion-reduce:transition-none"
            >
              {solveBusy ? 'Résolution…' : 'Résoudre pas-à-pas'}
            </Button>
          </form>

          {solveError ? (
            <Alert variant="danger" className="text-xs">
              {solveError}
            </Alert>
          ) : null}

          {solveResult ? (
            <div
              aria-live="polite"
              className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3.5 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                {solveResult.solved === false ? (
                  <Badge variant="danger">
                    <XCircle className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    Non résolu : {formatSolveResult(solveResult)}
                  </Badge>
                ) : (
                  <Badge variant="success">
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    Résultat final : {formatSolveResult(solveResult)}
                  </Badge>
                )}
                {solveResult.mode || solveResult.kind ? (
                  <Badge variant="neutral">Mode : {solveResult.mode || solveResult.kind}</Badge>
                ) : null}
                {solveResult.unit_dimension ? (
                  <Badge variant="brand">Dimension SI : {solveResult.unit_dimension}</Badge>
                ) : null}
              </div>

              {Array.isArray(solveResult.steps) && solveResult.steps.length > 0 ? (
                <ol className="space-y-1.5 list-decimal pl-5 m-0 text-[var(--wise-t1)]">
                  {solveResult.steps.map((step, idx) => {
                    if (typeof step === 'string') {
                      return (
                        <li key={`step-${idx}`} className="leading-relaxed">
                          {step}
                        </li>
                      );
                    }
                    const text = step.description || step.explanation || step.title || '';
                    const expr = step.expression || step.formula || '';
                    return (
                      <li key={`step-${step.step ?? idx}`} className="leading-relaxed space-y-0.5">
                        {step.title && step.title !== text ? (
                          <span className="font-semibold">{step.title} : </span>
                        ) : null}
                        {text ? <span>{text}</span> : null}
                        {expr ? (
                          <span className="ml-1.5 font-mono text-[var(--wise-accent-text)]">
                            {expr}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              ) : null}

              {solveResult.error_detail ? (
                <p className="text-[var(--wise-danger)]">{solveResult.error_detail}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
