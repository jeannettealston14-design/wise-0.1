'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Lock, Mail, Sparkles, UserPlus } from 'lucide-react';
import { Alert, Button, Card, Input, Select } from '@/components/ui';
import { WiseOwlMascot } from '@/components/wise/WiseOwlMascot';
import { apiFetch, saveSession, type UserSession } from '@/lib/api';

interface AuthViewProps {
  onAuthenticated: (session: UserSession) => void;
}

interface HealthResponse {
  local_prototype?: boolean;
  app_env?: string;
}

interface RegisterResponse {
  dev_verification_token?: string;
}

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'verify'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'learner' | 'teacher' | 'guardian'>('learner');
  const [countryCode, setCountryCode] = useState('CM');
  const [ageBand, setAgeBand] = useState<'under_13' | '13_15' | '16_17' | 'adult'>('adult');
  const [educationLevel, setEducationLevel] = useState('Terminale / Licence 1');
  const [verifToken, setVerifToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [localPrototypeReady, setLocalPrototypeReady] = useState(false);

  useEffect(() => {
    apiFetch<HealthResponse>('/health')
      .then((h) => {
        if (h?.local_prototype === true && h?.app_env !== 'production') {
          setLocalPrototypeReady(true);
        }
      })
      .catch(() => {
        // Ignore health probe error on initial mount
      });
  }, []);

  const handleDemoLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<UserSession>('/auth/demo-login', { method: 'POST' });
      saveSession(data);
      onAuthenticated(data);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Impossible de lancer la session démo locale.'));
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<UserSession>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      saveSession(data);
      onAuthenticated(data);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Échec de connexion.'));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<RegisterResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          display_name: displayName,
          platform_role: role,
          country_code: countryCode,
          age_band: ageBand,
          education_level: educationLevel,
        }),
      });
      if (res.dev_verification_token) {
        setVerifToken(res.dev_verification_token);
        setNotice(
          'Compte créé. Jeton de vérification dev pré-rempli : validez votre adresse pour activer le compte.'
        );
      } else {
        setNotice('Compte créé. Saisissez le jeton reçu par e-mail pour confirmer votre adresse.');
      }
      setMode('verify');
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Échec de l'inscription."));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiFetch('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ email, token: verifToken }),
      });
      setNotice('Adresse vérifiée avec succès. Vous pouvez maintenant vous connecter.');
      setMode('login');
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Jeton invalide.'));
    } finally {
      setLoading(false);
    }
  };

  const owlState = loading ? 'thinking' : error ? 'hint' : 'idle';

  const hasMinLen = password.length >= 8;
  const hasDigit = /\d/.test(password);
  const hasUpperOrSymbol = /[A-Z!@#$%^&*(),.?":{}|<>_\-+=]/.test(password);
  const strengthScore = (hasMinLen ? 1 : 0) + (hasDigit ? 1 : 0) + (hasUpperOrSymbol ? 1 : 0);
  const strengthMeta =
    strengthScore <= 1
      ? { label: 'Faible', barClass: 'bg-[var(--wise-danger)]', widthClass: 'w-1/3' }
      : strengthScore === 2
      ? { label: 'Moyen', barClass: 'bg-[var(--wise-warning)]', widthClass: 'w-2/3' }
      : { label: 'Robuste', barClass: 'bg-[var(--wise-success)]', widthClass: 'w-full' };

  const passwordToggleButton = (
    <button
      type="button"
      onClick={() => setShowPassword((v) => !v)}
      aria-label={showPassword ? 'Masquer la saisie secrète' : 'Afficher la saisie secrète'}
      aria-pressed={showPassword}
      className="h-8 w-8 inline-flex items-center justify-center rounded-[var(--wise-r-control)] text-[var(--wise-t3)] hover:text-[var(--wise-t1)] hover:bg-[var(--wise-s2)] transition-colors"
    >
      {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
    </button>
  );

  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center bg-[var(--wise-s0)] wise-aura-top p-4"
    >
      <Card padding="lg" className={`w-full max-w-md space-y-6 ${error ? 'wise-shake' : ''}`}>
        <div className="space-y-2 text-center">
          <div className="flex justify-center">
            <WiseOwlMascot state={owlState} size={64} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wise-t1)]">WISE</h1>
          <p className="text-xs font-semibold tracking-wide text-[var(--wise-accent-text)]">
            Agent Pédagogique Multimodal
          </p>
          <p className="text-sm text-[var(--wise-t2)] max-w-[38ch] mx-auto">
            Tuteur ancré dans vos cours versionnés, citations vérifiables et maîtrise mesurée.
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-[var(--wise-r-inner)] bg-[var(--wise-s2)] border border-[var(--wise-b1)] p-1 text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            aria-pressed={mode === 'login'}
            className={`min-h-[40px] rounded-[calc(var(--wise-r-inner)-4px)] py-2 transition-colors ${
              mode === 'login'
                ? 'bg-[var(--wise-s1)] text-[var(--wise-t1)] shadow-[var(--wise-shadow-1)]'
                : 'text-[var(--wise-t3)] hover:text-[var(--wise-t1)]'
            }`}
          >
            Connexion
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            aria-pressed={mode === 'register' || mode === 'verify'}
            className={`min-h-[40px] rounded-[calc(var(--wise-r-inner)-4px)] py-2 transition-colors ${
              mode === 'register' || mode === 'verify'
                ? 'bg-[var(--wise-s1)] text-[var(--wise-t1)] shadow-[var(--wise-shadow-1)]'
                : 'text-[var(--wise-t3)] hover:text-[var(--wise-t1)]'
            }`}
          >
            Créer un compte
          </button>
        </div>

        {error && <Alert variant="danger">{error}</Alert>}
        {notice && (
          <Alert variant="success" icon={<CheckCircle2 className="h-4 w-4" />}>
            {notice}
          </Alert>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <Input
              id="login-email"
              label="Adresse e-mail"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="eleve@ecole.cm"
              leftIcon={<Mail className="h-4 w-4" />}
            />
            <Input
              id="login-password"
              label="Mot de passe"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              leftIcon={<Lock className="h-4 w-4" />}
              rightSlot={passwordToggleButton}
            />
            <Button type="submit" isLoading={loading} className="w-full">
              {loading ? 'Connexion en cours…' : 'Se connecter'}
            </Button>
            {localPrototypeReady && (
              <div className="pt-2 border-t border-[var(--wise-b1)] space-y-2">
                <Button
                  type="button"
                  variant="success"
                  disabled={loading}
                  onClick={handleDemoLogin}
                  className="w-full"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Entrer en mode Démo Locale Wise (1 clic)
                </Button>
                <p className="text-[11px] text-center text-[var(--wise-t3)]">
                  Prototype local avec cours pré-indexés, tuteur IA, quiz, maîtrise et appel vocal live.
                </p>
              </div>
            )}
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <Input
              id="reg-name"
              label="Nom affiché"
              type="text"
              autoComplete="name"
              required
              minLength={2}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Amina N."
            />
            <Input
              id="reg-email"
              label="Adresse e-mail"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="amina@lycee.cm"
            />
            <div className="space-y-1.5">
              <Input
                id="reg-password"
                label="Mot de passe (8 caractères min.)"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                rightSlot={passwordToggleButton}
              />
              {password.length > 0 && (
                <div className="space-y-1" aria-live="polite">
                  <div className="h-1.5 w-full rounded-full bg-[var(--wise-s2)] overflow-hidden">
                    <div className={`h-full transition-all duration-200 ${strengthMeta.barClass} ${strengthMeta.widthClass}`} />
                  </div>
                  <p className="text-[11px] text-[var(--wise-t3)]">
                    Robustesse&nbsp;: <strong className="text-[var(--wise-t1)]">{strengthMeta.label}</strong>{' '}
                    (8+ car., chiffre, majuscule ou symbole)
                  </p>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Select
                id="reg-role"
                label="Profil"
                value={role}
                onChange={(e) => setRole(e.target.value as 'learner' | 'teacher' | 'guardian')}
              >
                <option value="learner">Apprenant</option>
                <option value="teacher">Enseignant</option>
                <option value="guardian">Parent / Responsable</option>
              </Select>
              <Select
                id="reg-country"
                label="Pays"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
              >
                <option value="CM">Cameroun (CM)</option>
                <option value="FR">France (FR)</option>
                <option value="SN">Sénégal (SN)</option>
                <option value="CI">Côte d&apos;Ivoire (CI)</option>
                <option value="BE">Belgique (BE)</option>
                <option value="CA">Canada (CA)</option>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Select
                id="reg-age"
                label="Tranche d'âge"
                value={ageBand}
                onChange={(e) =>
                  setAgeBand(e.target.value as 'under_13' | '13_15' | '16_17' | 'adult')
                }
              >
                <option value="adult">18 ans et +</option>
                <option value="16_17">16 – 17 ans</option>
                <option value="13_15">13 – 15 ans</option>
                <option value="under_13">Moins de 13 ans</option>
              </Select>
              <Input
                id="reg-level"
                label="Niveau scolaire"
                type="text"
                value={educationLevel}
                onChange={(e) => setEducationLevel(e.target.value)}
              />
            </div>
            <Button type="submit" isLoading={loading} className="w-full">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              {loading ? 'Création…' : 'Créer mon compte'}
            </Button>
          </form>
        )}

        {mode === 'verify' && (
          <form onSubmit={handleVerify} className="space-y-4">
            <Input
              id="verif-token"
              label="Jeton de vérification e-mail"
              type="text"
              autoComplete="one-time-code"
              required
              value={verifToken}
              onChange={(e) => setVerifToken(e.target.value)}
              className="font-mono"
            />
            <Button type="submit" variant="success" isLoading={loading} className="w-full">
              Confirmer mon adresse e-mail
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
