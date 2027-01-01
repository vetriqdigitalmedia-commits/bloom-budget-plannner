import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Cloud,
  CloudOff,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TriangleAlert,
  UserPlus,
} from 'lucide-react';
import { useBloom } from '../store/BloomProvider';
import { BloomLogo, BloomMark, VetriqCredit } from './Logo';
import { Button, Card, Field, IconButton, InfoNote, Input, Spinner } from './ui';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ------------------------------------------------------------------ */
/* Shared layout                                                       */
/* ------------------------------------------------------------------ */

function AuthLayout({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="gate">
      <div className="gate-panel">
        <div className="gate-brand">
          <BloomLogo />
        </div>
        <div className="gate-content">{children}</div>
        <footer className="gate-foot">
          <span className="gate-foot-points">
            <span>Private by design</span>
            <span aria-hidden="true">·</span>
            <span>Your data, your account</span>
          </span>
          <VetriqCredit className="gate-vetriq" />
        </footer>
      </div>
      <aside className="gate-aside" aria-label="About Bloom">
        {aside ?? (
          <>
            <div className="gate-aside-glow" aria-hidden="true" />
            <div className="gate-aside-inner">
              <div className="gate-kicker"><Sparkles size={15} aria-hidden="true" /> Your money, in full bloom</div>
              <h2>Every rupee with a plan — and a little room to breathe.</h2>
              <p>
                Budgets, bills, goals, investments and cover, gathered into one calm workspace that syncs
                privately to your own account.
              </p>
              <ul className="gate-points">
                <li><ShieldCheck size={18} aria-hidden="true" /><span><strong>Private cloud workspace.</strong> Row-level security keeps every record tied to your sign-in.</span></li>
                <li><Cloud size={18} aria-hidden="true" /><span><strong>Synced everywhere.</strong> Changes save as you go, with a clear sync status you can trust.</span></li>
                <li><Sparkles size={18} aria-hidden="true" /><span><strong>Planners that teach.</strong> SIP, life cover, emergency fund and debt payoff — with honest estimates.</span></li>
              </ul>
              <div className="gate-art" aria-hidden="true">
                <span className="gate-petal p1" />
                <span className="gate-petal p2" />
                <span className="gate-petal p3" />
                <span className="gate-petal p4" />
                <span className="gate-petal p5" />
              </div>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Splash                                                              */
/* ------------------------------------------------------------------ */

export function SplashScreen({ label = 'Opening your workspace…' }: { label?: string }) {
  return (
    <div className="splash" role="status" aria-live="polite">
      <BloomMark size={56} />
      <div className="splash-name">Bloom</div>
      <div className="splash-label"><Spinner label={label} /> {label}</div>
      <div className="splash-credit"><VetriqCredit /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Supabase setup gate                                                 */
/* ------------------------------------------------------------------ */

export function ConnectScreen() {
  const { config, enterDevicePreview } = useBloom();
  const invalid = config.status === 'invalid';

  return (
    <AuthLayout
      aside={
        <>
          <div className="gate-aside-glow" aria-hidden="true" />
          <div className="gate-aside-inner">
            <div className="gate-kicker"><Cloud size={15} aria-hidden="true" /> Setup guide</div>
            <h2>Three steps to your private cloud workspace.</h2>
            <ol className="gate-steps">
              <li>
                <span className="gate-step-n">1</span>
                <div><strong>Create a Supabase project</strong><p>Go to supabase.com/dashboard, create a project and open the SQL editor.</p></div>
              </li>
              <li>
                <span className="gate-step-n">2</span>
                <div><strong>Run the Bloom schema</strong><p>Paste <code>supabase/schema.sql</code> from this repository and run it. It creates every table, trigger and row-level security policy.</p></div>
              </li>
              <li>
                <span className="gate-step-n">3</span>
                <div><strong>Add two environment variables</strong><p>Copy your project URL and anon (publishable) key into <code>.env.local</code>, then restart or redeploy.</p></div>
              </li>
            </ol>
            <pre className="gate-code" aria-label="Required environment variables">{`VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key`}</pre>
            <p className="gate-aside-small">
              <Lock size={14} aria-hidden="true" /> Only the public anon key belongs in the browser. Never paste a service-role key into frontend env vars — Bloom refuses to boot with one.
            </p>
          </div>
        </>
      }
    >
      <Card className="auth-card">
        <div className="auth-icon"><Cloud size={22} aria-hidden="true" /></div>
        <h1>Connect Bloom to Supabase</h1>
        <p className="auth-sub">
          Cloud accounts and sync need a Supabase project. This build has no Supabase credentials configured yet,
          so sign-in is switched off for now.
        </p>

        {invalid && config.status === 'invalid' && (
          <InfoNote tone="danger" title="Configuration problem">
            {config.reason}
          </InfoNote>
        )}

        <ol className="setup-list">
          <li><Database size={17} aria-hidden="true" /><span>Run <code>supabase/schema.sql</code> in your project’s SQL editor.</span></li>
          <li><KeyRound size={17} aria-hidden="true" /><span>Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>.</span></li>
          <li><Sparkles size={17} aria-hidden="true" /><span>Restart the dev server or redeploy. Sign-up, sign-in and sync turn on automatically.</span></li>
        </ol>

        <InfoNote tone="neutral" title="Want to look around first?">
          Device-only preview saves everything in this browser’s local storage. Nothing is uploaded, and it is not cloud backup —
          use Settings → Backup to keep a copy.
        </InfoNote>

        <Button
          variant="primary"
          size="lg"
          fullWidth
          icon={<Smartphone size={18} />}
          iconAfter={<ArrowRight size={17} />}
          onClick={enterDevicePreview}
        >
          Open device-only preview
        </Button>
        <p className="auth-fine">
          The full setup guide lives in <code>README.md</code>. Device preview works offline and never touches the network.
        </p>
      </Card>
    </AuthLayout>
  );
}

/* ------------------------------------------------------------------ */
/* Sign in / sign up / forgot password                                 */
/* ------------------------------------------------------------------ */

type AuthMode = 'signin' | 'signup' | 'forgot';

export function AuthScreen() {
  const { signIn, signUp, requestPasswordReset, authNotice, clearAuthNotice, enterDevicePreview } = useBloom();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setInfo(null);
    setErrors({});
    setPassword('');
    setConfirm('');
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address.';
    if (mode !== 'forgot') {
      if (!password) next.password = 'Enter your password.';
      else if (mode === 'signup' && password.length < 8) next.password = 'Use at least 8 characters.';
    }
    if (mode === 'signup' && confirm !== password) next.confirm = 'Passwords do not match.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setInfo(null);
    if (!validate()) return;
    setBusy(true);
    try {
      if (mode === 'signin') {
        const result = await signIn(email, password);
        if (!result.ok) setError(result.error ?? 'Unable to sign in.');
      } else if (mode === 'signup') {
        const result = await signUp(email, password, name);
        if (!result.ok) {
          setError(result.error ?? 'Unable to create your account.');
        } else if (result.needsConfirmation) {
          setInfo(
            `Almost there! We sent a confirmation link to ${email.trim()}. Open it to activate your account, then sign in here.`,
          );
          setMode('signin');
          setPassword('');
          setConfirm('');
        }
      } else {
        const result = await requestPasswordReset(email);
        if (!result.ok) setError(result.error ?? 'Unable to send the reset email.');
        else setInfo(`If an account exists for ${email.trim()}, a password reset link is on its way. Open it in this browser to choose a new password.`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <Card className="auth-card">
        {authNotice && (
          <InfoNote tone="warning" className="auth-notice">
            <div className="auth-notice-row">
              <span>{authNotice}</span>
              <button type="button" className="text-btn" onClick={clearAuthNotice}>Dismiss</button>
            </div>
          </InfoNote>
        )}

        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'is-active' : ''} onClick={() => switchMode('signin')}>
            Sign in
          </button>
          <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'is-active' : ''} onClick={() => switchMode('signup')}>
            Create account
          </button>
        </div>

        <div className="auth-heading">
          <h1>
            {mode === 'signin' ? 'Welcome back' : mode === 'signup' ? 'Start your Bloom account' : 'Reset your password'}
          </h1>
          <p className="auth-sub">
            {mode === 'signin'
              ? 'Sign in to open your private cloud workspace.'
              : mode === 'signup'
                ? 'One account keeps your budget, bills and plans safely synced.'
                : 'Enter the email you signed up with. We’ll send a secure reset link.'}
          </p>
        </div>

        <form onSubmit={onSubmit} noValidate className="auth-form">
          {mode === 'signup' && (
            <Field label="Your name" htmlFor="auth-name" hint="Shown in your workspace greeting. You can change it later.">
              <Input
                id="auth-name"
                autoComplete="name"
                placeholder="e.g. Priya Sharma"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={60}
              />
            </Field>
          )}

          <Field label="Email address" htmlFor="auth-email" error={errors.email} required>
            <div className="input-with-icon">
              <Mail size={16} aria-hidden="true" />
              <Input
                id="auth-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? 'auth-email-error' : undefined}
                data-autofocus
              />
            </div>
          </Field>

          {mode !== 'forgot' && (
            <Field label="Password" htmlFor="auth-password" error={errors.password} required hint={mode === 'signup' ? 'At least 8 characters.' : undefined}>
              <div className="input-with-icon input-with-action">
                <Lock size={16} aria-hidden="true" />
                <Input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  placeholder={mode === 'signin' ? 'Your password' : 'Create a strong password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={errors.password ? true : undefined}
                />
                <IconButton
                  label={showPassword ? 'Hide password' : 'Show password'}
                  size="sm"
                  tabIndex={-1}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </IconButton>
              </div>
            </Field>
          )}

          {mode === 'signup' && (
            <Field label="Confirm password" htmlFor="auth-confirm" error={errors.confirm} required>
              <div className="input-with-icon">
                <Lock size={16} aria-hidden="true" />
                <Input
                  id="auth-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  aria-invalid={errors.confirm ? true : undefined}
                />
              </div>
            </Field>
          )}

          {error && (
            <div className="auth-error" role="alert">
              <TriangleAlert size={16} aria-hidden="true" /> <span>{error}</span>
            </div>
          )}
          {info && (
            <div className="auth-info" role="status">
              <BadgeCheck size={16} aria-hidden="true" /> <span>{info}</span>
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={busy}
            icon={mode === 'signin' ? <LogIn size={18} /> : mode === 'signup' ? <UserPlus size={18} /> : <Mail size={18} />}
          >
            {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create my account' : 'Send reset link'}
          </Button>
        </form>

        <div className="auth-links">
          {mode === 'signin' && (
            <>
              <button type="button" className="text-btn" onClick={() => switchMode('forgot')}>Forgot password?</button>
              <span className="auth-links-sep" aria-hidden="true">·</span>
              <span className="auth-links-text">New to Bloom?</span>
              <button type="button" className="text-btn text-btn-strong" onClick={() => switchMode('signup')}>Create account</button>
            </>
          )}
          {mode === 'signup' && (
            <>
              <span className="auth-links-text">Already have an account?</span>
              <button type="button" className="text-btn text-btn-strong" onClick={() => switchMode('signin')}>Sign in</button>
            </>
          )}
          {mode === 'forgot' && (
            <>
              <span className="auth-links-text">Remembered it?</span>
              <button type="button" className="text-btn text-btn-strong" onClick={() => switchMode('signin')}>Back to sign in</button>
            </>
          )}
        </div>

        <div className="auth-divider"><span>or</span></div>
        <button type="button" className="auth-preview-link" onClick={enterDevicePreview}>
          <Smartphone size={15} aria-hidden="true" />
          <span>Just looking? Open a device-only preview</span>
          <CloudOff size={14} aria-hidden="true" />
        </button>
      </Card>
    </AuthLayout>
  );
}

/* ------------------------------------------------------------------ */
/* Password recovery                                                   */
/* ------------------------------------------------------------------ */

export function RecoveryScreen() {
  const { completePasswordReset, cancelRecovery } = useBloom();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const next: Record<string, string> = {};
    if (password.length < 8) next.password = 'Use at least 8 characters.';
    if (confirm !== password) next.confirm = 'Passwords do not match.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      const result = await completePasswordReset(password);
      if (!result.ok) setError(result.error ?? 'Unable to update your password.');
    } finally {
      setBusy(false);
    }
  };

  const onCancel = async () => {
    setBusy(true);
    try {
      await cancelRecovery();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <Card className="auth-card">
        <div className="auth-icon"><KeyRound size={22} aria-hidden="true" /></div>
        <div className="auth-heading">
          <h1>Choose a new password</h1>
          <p className="auth-sub">You opened a secure reset link. Pick a new password for your Bloom account.</p>
        </div>
        <form onSubmit={onSubmit} noValidate className="auth-form">
          <Field label="New password" htmlFor="recovery-password" error={errors.password} required hint="At least 8 characters.">
            <div className="input-with-icon input-with-action">
              <Lock size={16} aria-hidden="true" />
              <Input
                id="recovery-password"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                data-autofocus
              />
              <IconButton label={show ? 'Hide password' : 'Show password'} size="sm" tabIndex={-1} onClick={() => setShow((value) => !value)}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </IconButton>
            </div>
          </Field>
          <Field label="Confirm new password" htmlFor="recovery-confirm" error={errors.confirm} required>
            <div className="input-with-icon">
              <Lock size={16} aria-hidden="true" />
              <Input
                id="recovery-confirm"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </div>
          </Field>
          {error && (
            <div className="auth-error" role="alert"><TriangleAlert size={16} aria-hidden="true" /> <span>{error}</span></div>
          )}
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy} icon={<ShieldCheck size={18} />}>
            Save new password & open Bloom
          </Button>
          <Button variant="ghost" fullWidth onClick={onCancel} disabled={busy}>
            Cancel and return to sign in
          </Button>
        </form>
      </Card>
    </AuthLayout>
  );
}

/* ------------------------------------------------------------------ */
/* Workspace loading & error                                           */
/* ------------------------------------------------------------------ */

export function WorkspaceLoadingScreen() {
  return (
    <div className="splash" role="status" aria-live="polite">
      <BloomMark size={56} />
      <div className="splash-name">Bloom</div>
      <div className="splash-label"><Spinner label="Loading your workspace" /> Unlocking your workspace…</div>
      <div className="splash-skeleton" aria-hidden="true">
        <span /><span /><span />
      </div>
      <div className="splash-credit"><VetriqCredit /></div>
    </div>
  );
}

export function LoadErrorScreen() {
  const { loadError, retryLoad, signOut } = useBloom();
  return (
    <div className="splash">
      <BloomMark size={56} />
      <div className="splash-name">Bloom</div>
      <Card className="load-error-card">
        <div className="auth-icon auth-icon-danger"><CloudOff size={22} aria-hidden="true" /></div>
        <h1>We couldn’t open your workspace</h1>
        <p>{loadError ?? 'Something went wrong while loading your data.'}</p>
        <InfoNote tone="info" title="Your data is safe">
          Nothing has been changed or deleted. This usually clears up with a retry or a stable connection.
        </InfoNote>
        <div className="load-error-actions">
          <Button variant="primary" icon={<Cloud size={17} />} onClick={retryLoad}>Try again</Button>
          <Button variant="secondary" onClick={() => void signOut()}>Sign out</Button>
        </div>
      </Card>
      <div className="splash-credit"><VetriqCredit /></div>
    </div>
  );
}
