'use client';

import React, { useState } from 'react';
import { BookOpenCheck, CheckCircle2, Lock, Mail, UserPlus } from 'lucide-react';
import { apiFetch, saveSession, type UserSession } from '@/lib/api';

interface AuthViewProps {
  onAuthenticated: (session: UserSession) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'verify'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'learner' | 'teacher' | 'guardian' | 'admin'>('learner');
  const [countryCode, setCountryCode] = useState('CM');
  const [ageBand, setAgeBand] = useState<'under_13' | '13_15' | '16_17' | 'adult'>('adult');
  const [educationLevel, setEducationLevel] = useState('Terminale / Licence 1');
  const [verifToken, setVerifToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
    } catch (err: any) {
      setError(err.message || 'Échec de connexion.');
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
      const res = await apiFetch<any>('/auth/register', {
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
          `Compte créé. Jeton de vérification dev pré-rempli : validez votre adresse pour activer le compte.`
        );
      } else {
        setNotice('Compte créé. Saisissez le jeton reçu par e-mail pour confirmer votre adresse.');
      }
      setMode('verify');
    } catch (err: any) {
      setError(err.message || "Échec de l'inscription.");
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
    } catch (err: any) {
      setError(err.message || 'Jeton invalide.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-indigo-50/40 to-slate-100 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-sm p-6 sm:p-8 space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto h-12 w-12 rounded-xl bg-brand-600 text-white flex items-center justify-center">
            <BookOpenCheck className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-ink">Agent Pédagogique Multimodal</h1>
          <p className="text-sm text-slate-600">
            Tuteur ancré dans vos cours versionnés, citations vérifiables et maîtrise mesurée.
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === 'login' ? 'bg-white text-ink shadow-sm' : 'text-slate-600'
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
            className={`rounded-lg py-2 transition ${
              mode === 'register' || mode === 'verify' ? 'bg-white text-ink shadow-sm' : 'text-slate-600'
            }`}
          >
            Créer un compte
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 flex gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Adresse e-mail
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="eleve@ecole.cm"
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Mot de passe
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                <input
                  id="login-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 text-sm disabled:opacity-50"
            >
              {loading ? 'Connexion en cours…' : 'Se connecter'}
            </button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label htmlFor="reg-name" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Nom affiché
              </label>
              <input
                id="reg-name"
                type="text"
                required
                minLength={2}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Amina N."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="reg-email" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Adresse e-mail
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="amina@lycee.cm"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="reg-password" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Mot de passe (8 caractères min.)
              </label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-role" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Profil
                </label>
                <select
                  id="reg-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white"
                >
                  <option value="learner">Apprenant</option>
                  <option value="teacher">Enseignant</option>
                  <option value="guardian">Parent / Responsable</option>
                  <option value="admin">Administrateur (dev)</option>
                </select>
              </div>
              <div>
                <label htmlFor="reg-country" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Pays
                </label>
                <select
                  id="reg-country"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white"
                >
                  <option value="CM">Cameroun (CM)</option>
                  <option value="FR">France (FR)</option>
                  <option value="SN">Sénégal (SN)</option>
                  <option value="CI">Côte d&apos;Ivoire (CI)</option>
                  <option value="BE">Belgique (BE)</option>
                  <option value="CA">Canada (CA)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-age" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Tranche d&apos;âge
                </label>
                <select
                  id="reg-age"
                  value={ageBand}
                  onChange={(e) => setAgeBand(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white"
                >
                  <option value="adult">18 ans et +</option>
                  <option value="16_17">16 – 17 ans</option>
                  <option value="13_15">13 – 15 ans</option>
                  <option value="under_13">Moins de 13 ans</option>
                </select>
              </div>
              <div>
                <label htmlFor="reg-level" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Niveau scolaire
                </label>
                <input
                  id="reg-level"
                  type="text"
                  value={educationLevel}
                  onChange={(e) => setEducationLevel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 text-sm disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" />
              {loading ? 'Création…' : 'Créer mon compte'}
            </button>
          </form>
        )}

        {mode === 'verify' && (
          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label htmlFor="verif-token" className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Jeton de vérification e-mail
              </label>
              <input
                id="verif-token"
                type="text"
                required
                value={verifToken}
                onChange={(e) => setVerifToken(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 text-sm"
            >
              Confirmer mon adresse e-mail
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
