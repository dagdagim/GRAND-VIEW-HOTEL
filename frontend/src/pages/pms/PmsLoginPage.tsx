import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Button, Field, inputClass } from '../../components/common/Form';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/errors';

/** Which windows have the light on, in the order they come on */
const LIT = [25, 18, 30, 3, 13, 22, 9, 27, 0, 15, 20];

/** The hotel in the evening: four floors of eight rooms, some with the light on. */
const HotelAtDusk: React.FC = () => (
  <div aria-hidden className="relative hidden overflow-hidden bg-pine-dark lg:block">
    <div className="absolute inset-x-[12%] bottom-0 top-[18%] flex flex-col">
      <div className="-mx-3 h-3 bg-pine-soft" />
      <div className="grid flex-1 grid-cols-8 grid-rows-4 gap-x-[3%] gap-y-[5%] bg-pine px-[5%] pb-[14%] pt-[6%]">
        {Array.from({ length: 32 }, (_, i) => {
          const isLit = LIT.includes(i);
          return (
            <span
              key={i}
              className={`rounded-sm ${isLit ? 'lit bg-lamp' : 'bg-pine-soft/60'}`}
              style={isLit ? { animationDelay: `${200 + LIT.indexOf(i) * 110}ms` } : undefined}
            />
          );
        })}
      </div>
      <span className="absolute bottom-0 left-1/2 h-[9%] w-[14%] -translate-x-1/2 bg-lamp" />
    </div>
  </div>
);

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
    <main className="grid min-h-[100dvh] bg-white font-body text-ink lg:grid-cols-2">
      <HotelAtDusk />

      <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-20">
        <div className="w-full max-w-sm max-lg:mx-auto">
          <p className="text-sm text-moss">Grand View Hotel, staff system</p>
          <h1 className="mt-2 text-4xl text-ink">Sign in</h1>

          {error && (
            <p role="alert" className="animate-shake mt-4 rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              {error}
            </p>
          )}

          <form onSubmit={submit} className="mt-8 space-y-5">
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
              <label htmlFor="password" className="mb-1 block text-[13px] font-semibold text-ink-soft">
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
                  className="absolute inset-y-0 right-0 px-3 text-moss hover:text-ink-soft"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" busy={busy} className="w-full">
              Sign in
            </Button>
          </form>
          <p className="mt-5 text-sm text-moss">Forgot your password? Ask a hotel manager.</p>
          <Link to="/" className="mt-10 inline-block text-sm font-semibold text-pine underline-offset-4 hover:underline">
            Back to the hotel website
          </Link>
        </div>
      </div>
    </main>
  );
};
