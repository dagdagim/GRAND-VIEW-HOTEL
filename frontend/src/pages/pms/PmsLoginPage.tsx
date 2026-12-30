import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Button, Field, inputClass } from '../../components/common/Form';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/errors';

export const PmsLoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email.trim(), password);
      navigate('/pms/dashboard', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'You could not be signed in. Please try again.'));
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-900 px-4 py-12">
      <div className="mb-8 text-center">
        <p className="font-serif text-3xl font-bold text-white">Grand View Hotel</p>
        <p className="mt-1 text-sm text-gold-300">Staff system</p>
      </div>

      <div className="animate-pop-in w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl sm:p-8">
        <h1 className="text-xl font-bold text-slate-900">Sign in</h1>

        {error && (
          <p role="alert" className="animate-shake mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            {error}
          </p>
        )}

        <form onSubmit={submit} className="mt-5 space-y-4">
          <Field label="Email">
            <input
              type="email"
              required
              autoFocus
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputClass}
            />
          </Field>
          <div>
            <label htmlFor="password" className="mb-1 block text-xs font-semibold text-slate-700">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={`${inputClass} pr-11`}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <Button type="submit" busy={busy} className="w-full">
            Sign in
          </Button>
        </form>
        <p className="mt-5 text-center text-xs text-slate-500">Forgot your password? Ask a hotel manager.</p>
      </div>

      <Link to="/" className="mt-6 text-sm text-slate-300 hover:text-white">
        Back to the hotel website
      </Link>
    </main>
  );
};
