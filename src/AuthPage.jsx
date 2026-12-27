import { useState } from 'react'
import { supabase, supabaseConfigured } from './supabase.js'
import './AuthPage.css'

function AuthPage({ passwordRecovery = false, initialError = '', onPasswordUpdated }) {
  const [view, setView] = useState(passwordRecovery ? 'update-password' : 'sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(initialError)
  const [busy, setBusy] = useState(false)
  const currentView = passwordRecovery ? 'update-password' : view

  function changeView(nextView) {
    setView(nextView)
    setMessage('')
    setError('')
    setPassword('')
    setConfirmPassword('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setMessage('')

    if (!supabase) {
      setError('Authentication is not configured. Check the Supabase settings in the project .env file.')
      return
    }
    if ((currentView === 'sign-up' || currentView === 'update-password') && password.length < 8) {
      setError('Use a password with at least 8 characters.')
      return
    }
    if ((currentView === 'sign-up' || currentView === 'update-password') && password !== confirmPassword) {
      setError('The passwords do not match.')
      return
    }

    setBusy(true)
    try {
      if (currentView === 'sign-in') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })
        if (signInError) throw signInError
      } else if (currentView === 'sign-up') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        })
        if (signUpError) throw signUpError
        setPassword('')
        setConfirmPassword('')
        setMessage(data.session
          ? 'Your account is ready.'
          : 'Check your email to confirm your account, then sign in.')
      } else if (currentView === 'forgot-password') {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        })
        if (resetError) throw resetError
        setMessage('If an account exists for that email, a password reset link is on its way.')
      } else {
        const { error: updateError } = await supabase.auth.updateUser({ password })
        if (updateError) throw updateError
        setPassword('')
        setConfirmPassword('')
        setMessage('Password updated. Your account is ready.')
        onPasswordUpdated?.()
      }
    } catch (authError) {
      setError(authError.message || 'Authentication could not be completed. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function signInWithGoogle() {
    if (!supabase) {
      setError('Authentication is not configured. Check the Supabase settings in the project .env file.')
      return
    }
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
      if (oauthError) throw oauthError
    } catch (authError) {
      setError(authError.message || 'Google sign-in could not be started. Try again.')
      setBusy(false)
    }
  }

  const isUpdate = currentView === 'update-password'
  const isForgot = currentView === 'forgot-password'
  const isSignUp = currentView === 'sign-up'
  const heading = isUpdate
    ? 'Choose a new password'
    : isForgot
      ? 'Reset your password'
      : isSignUp
        ? 'Create your account'
        : 'Welcome back'

  return (
    <main className="auth-page">
      <div className="auth-glow auth-glow-one" aria-hidden="true"></div>
      <div className="auth-glow auth-glow-two" aria-hidden="true"></div>
      <a className="auth-brand" href="/" aria-label="Tariani Voice home">
        <span className="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <span>Tariani Voice</span>
      </a>

      <div className="auth-layout">
        <section className="auth-intro">
          <span className="auth-eyebrow">YOUR VOICE. YOUR SPACE.</span>
          <h1>Stories sound<br />better <em>your way.</em></h1>
          <p>Sign in to create stories, explore voices, and turn videos into study guides.</p>
          <div className="auth-waveform" aria-hidden="true">
            {[18, 31, 22, 45, 29, 54, 37, 20, 48, 30, 56, 25, 42, 18, 34, 51, 26, 40, 19, 33, 48, 23, 37, 55, 27, 43, 19].map((height, index) => (
              <i key={index} style={{ height }}></i>
            ))}
          </div>
          <div className="auth-benefits">
            <span><i aria-hidden="true">01</i> Pick from cloud and local voices</span>
            <span><i aria-hidden="true">02</i> Save stories and study guides</span>
            <span><i aria-hidden="true">03</i> Keep your account private</span>
          </div>
        </section>

        <section className="auth-card" aria-labelledby="auth-heading">
          <div className="auth-card-heading">
            <span className="auth-card-kicker">TARIANI VOICE</span>
            <h2 id="auth-heading">{heading}</h2>
            <p>
              {isUpdate
                ? 'Set a new password for your account.'
                : isForgot
                  ? 'We’ll email you a secure password reset link.'
                  : isSignUp
                    ? 'Create an account to get started.'
                    : 'Sign in to continue to your studio.'}
            </p>
          </div>

          {!supabaseConfigured && (
            <div className="auth-setup-note" role="alert">
              <b>Connect Supabase to enable secure accounts.</b>
              <span>Set SUPABASE_URL, SUPABASE_ANON_KEY, VITE_SUPABASE_URL, and VITE_SUPABASE_ANON_KEY in .env, then restart the dev server. Use the same project URL and public key; never put a service-role key in the browser.</span>
            </div>
          )}

          {!isUpdate && !isForgot && (
            <>
              <div className="auth-mode-tabs" role="group" aria-label="Account action">
                <button type="button" className={!isSignUp ? 'active' : ''} onClick={() => changeView('sign-in')} aria-pressed={!isSignUp}>Sign in</button>
                <button type="button" className={isSignUp ? 'active' : ''} onClick={() => changeView('sign-up')} aria-pressed={isSignUp}>Create account</button>
              </div>
              <button className="auth-google-button" type="button" onClick={signInWithGoogle} disabled={busy || !supabaseConfigured}>
                <span className="google-mark" aria-hidden="true">G</span>
                Continue with Google
              </button>
              <div className="auth-divider"><span>or continue with email</span></div>
            </>
          )}

          <form className="auth-form" onSubmit={handleSubmit}>
            {!isUpdate && (
              <label>
                <span>Email address</span>
                <input
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  disabled={busy || !supabaseConfigured}
                />
              </label>
            )}
            {!isForgot && (
              <label>
                <span>{isUpdate ? 'New password' : 'Password'}</span>
                <input
                  type="password"
                  autoComplete={isSignUp || isUpdate ? 'new-password' : 'current-password'}
                  minLength={isSignUp || isUpdate ? 8 : undefined}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={isSignUp || isUpdate ? 'At least 8 characters' : 'Enter your password'}
                  disabled={busy || !supabaseConfigured}
                />
              </label>
            )}
            {(isSignUp || isUpdate) && (
              <label>
                <span>Confirm password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Enter your password again"
                  disabled={busy || !supabaseConfigured}
                />
              </label>
            )}
            {error && <p className="auth-feedback auth-error" role="alert">{error}</p>}
            {message && <p className="auth-feedback auth-message" role="status">{message}</p>}
            <button className="auth-submit" type="submit" disabled={busy || !supabaseConfigured}>
              {busy ? <><span className="auth-spinner" aria-hidden="true"></span>Working...</> : isUpdate ? 'Update password' : isForgot ? 'Send reset link' : isSignUp ? 'Create account' : 'Sign in'}
            </button>
          </form>

          {currentView === 'sign-in' && (
            <button className="auth-text-button auth-forgot" type="button" onClick={() => changeView('forgot-password')}>Forgot password?</button>
          )}
          {(isForgot || isUpdate) && (
            <button className="auth-text-button auth-back" type="button" onClick={() => {
              changeView('sign-in')
              if (isUpdate) onPasswordUpdated?.()
            }}>Back to sign in</button>
          )}
          <p className="auth-privacy">Your Gemini key stays on the server. Your password is managed by Supabase.</p>
        </section>
      </div>
      <footer className="auth-footer"><span>© Tariani Voice</span><span>Stories, voices, and study in one place.</span></footer>
    </main>
  )
}

export default AuthPage
