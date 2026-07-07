import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, MessageCircle, Send } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';

export default function AuthPage({ mode }) {
  const isSignup = mode === 'signup';
  const navigate = useNavigate();
  const { login, signup, requestSignupOtp } = useAuth();
  const [form, setForm] = useState({ username: '', email: '', password: '', confirmPassword: '', otp: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setInfo('');
    if (!form.email || !form.password || (isSignup && !form.username)) {
      setError('Fill in every required field.');
      return;
    }
    if (isSignup && form.password.length < 8) {
      setError('Password is weak. Use at least 8 characters.');
      return;
    }
    const passwordIssue = isSignup ? getPasswordStrengthIssue(form.password) : '';
    if (passwordIssue) {
      setError(passwordIssue);
      return;
    }
    if (isSignup && form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setLoading(true);
      if (isSignup) {
        if (!otpSent) {
          const { confirmPassword, otp, ...signupPayload } = form;
          await requestSignupOtp(signupPayload);
          setOtpSent(true);
          setInfo(`We sent a 6-digit code to ${form.email}.`);
          return;
        }
        if (!/^\d{6}$/.test(form.otp.trim())) {
          setError('Enter the 6-digit verification code from Gmail.');
          return;
        }
        await signup({ email: form.email, otp: form.otp.trim() });
      }
      else await login(form.email, form.password);
      navigate('/');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not reach the API. Check that the server is running and CORS allows this browser URL.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-shell">
      <section className="auth-panel">
        <div className="brand-lockup">
          <div className="brand-copy">
            <span className="brand-mark"><MessageCircle size={24} /></span>
            <h1>ChatSphere</h1>
            <p>Real-time rooms for focused teams and close circles.</p>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="signal-bird">
              <Send size={74} strokeWidth={1.7} />
            </div>
            <span className="spark spark-one" />
            <span className="spark spark-two" />
            <span className="spark spark-three" />
          </div>
        </div>

        <form onSubmit={submit} className="auth-form">
          <h2>{isSignup ? 'Create your account' : 'Welcome back'}</h2>
          {isSignup && (
            <label>
              Username
              <input
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                minLength={3}
                maxLength={32}
                required
              />
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
          </label>
          <label>
            Password
            <PasswordField
              value={form.password}
              visible={showPassword}
              onToggle={() => setShowPassword((value) => !value)}
              onChange={(password) => setForm({ ...form, password })}
              minLength={isSignup ? 8 : undefined}
            />
          </label>
          {isSignup && form.password && <PasswordHint password={form.password} />}
          {isSignup && (
            <label>
              Confirm password
              <PasswordField
                value={form.confirmPassword}
                visible={showConfirmPassword}
                onToggle={() => setShowConfirmPassword((value) => !value)}
                onChange={(confirmPassword) => setForm({ ...form, confirmPassword })}
                minLength={8}
              />
            </label>
          )}
          {isSignup && otpSent && (
            <label>
              Gmail OTP
              <input
                value={form.otp}
                onChange={(e) => setForm({ ...form, otp: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                inputMode="numeric"
                maxLength={6}
                placeholder="6-digit code"
                required
              />
            </label>
          )}
          {info && <p className="form-info">{info}</p>}
          {error && <p className="form-error">{error}</p>}
          <button className="primary-btn" disabled={loading}>
            {loading ? 'Please wait...' : isSignup ? otpSent ? 'Verify and create account' : 'Send Gmail OTP' : 'Sign in'}
          </button>
          {isSignup && otpSent && (
            <button
              type="button"
              className="text-btn"
              disabled={loading}
              onClick={async () => {
                setError('');
                setInfo('');
                try {
                  setLoading(true);
                  const { confirmPassword, otp, ...signupPayload } = form;
                  await requestSignupOtp(signupPayload);
                  setInfo(`A fresh code was sent to ${form.email}.`);
                } catch (err) {
                  setError(err.response?.data?.message || 'Could not resend the code.');
                } finally {
                  setLoading(false);
                }
              }}
            >
              Resend OTP
            </button>
          )}
          <p className="switch-copy">
            {isSignup ? 'Already have an account?' : 'New to ChatSphere?'}{' '}
            <Link to={isSignup ? '/login' : '/signup'}>{isSignup ? 'Sign in' : 'Create one'}</Link>
          </p>
        </form>
      </section>
    </main>
  );
}

function getPasswordStrengthIssue(password) {
  if (!password || password.length < 8) return 'Password is weak. Use at least 8 characters.';
  if (/^\d+$/.test(password)) return 'Password is weak. Add letters or symbols, not only numbers.';
  if (/^[a-zA-Z]+$/.test(password)) return 'Password is weak. Add numbers or symbols.';
  if (/^(password|password123|12345678|123456789|qwerty123|admin1234)$/i.test(password)) {
    return 'Password is weak. Avoid common passwords.';
  }

  const variety = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^a-zA-Z0-9]/.test(password)
  ].filter(Boolean).length;

  if (variety < 2) return 'Password is weak. Mix letters, numbers, or symbols.';
  return '';
}

function PasswordHint({ password }) {
  const issue = getPasswordStrengthIssue(password);
  return (
    <p className={issue ? 'password-hint weak' : 'password-hint strong'}>
      {issue || 'Password strength looks good.'}
    </p>
  );
}

function PasswordField({ value, visible, onToggle, onChange, minLength }) {
  return (
    <span className="password-field">
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        minLength={minLength}
        required
      />
      <button type="button" onClick={onToggle} title={visible ? 'Hide password' : 'Show password'}>
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </span>
  );
}
