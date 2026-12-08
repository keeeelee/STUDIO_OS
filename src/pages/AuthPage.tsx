import { useState, type FormEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Clapperboard, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Field } from '@/components/Field';

export default function AuthPage({ mode }: { mode: 'signin' | 'signup' }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isSignUp = mode === 'signup';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('이메일과 비밀번호를 입력해주세요.');
      return;
    }
    if (password.length < 6) {
      setError('비밀번호는 6자 이상이어야 합니다.');
      return;
    }

    setBusy(true);
    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { display_name: displayName.trim() },
          },
        });
        if (error) throw error;
        if (data.session && data.user) {
          if (displayName.trim()) {
            await supabase
              .from('profiles')
              .update({ display_name: displayName.trim() })
              .eq('id', data.user.id);
          }
          navigate('/', { replace: true });
        } else {
          setError('가입이 완료되었습니다. 가입한 이메일의 확인 메일을 확인한 후 로그인해주세요.');
          setBusy(false);
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        navigate('/', { replace: true });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.';
      if (message.includes('already registered')) {
        setError('이미 가입된 이메일입니다. 로그인해주세요.');
      } else if (message.includes('Invalid login credentials')) {
        setError('이메일 또는 비밀번호가 올바르지 않습니다.');
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-ink-950">
      <div className="w-full max-w-sm">
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="p-2 rounded-xl bg-accent/10 border border-accent/20">
            <Clapperboard size={20} className="text-accent" />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-100">
            STUDIO <span className="text-accent">OS</span>
          </span>
        </div>

        <div className="card p-6">
          <h1 className="text-base font-semibold text-slate-100">
            {isSignUp ? '계정 만들기' : '로그인'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isSignUp
              ? '스튜디오 운영을 시작하기 위한 계정을 만드세요.'
              : '이메일과 비밀번호로 로그인하세요.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {isSignUp && (
              <Field label="이름">
                <input
                  className="input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="크리에이터 이름"
                  autoComplete="name"
                />
              </Field>
            )}
            <Field label="이메일" required>
              <input
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
              />
            </Field>
            <Field label="비밀번호" required>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="6자 이상"
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
              />
            </Field>

            {error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button type="submit" className="btn-primary w-full justify-center" disabled={busy}>
              {busy && <Loader2 size={14} className="animate-spin" />}
              {isSignUp ? '가입하기' : '로그인'}
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-sm text-slate-500">
          {isSignUp ? (
            <>
              이미 계정이 있으신가요?{' '}
              <Link to="/signin" className="text-accent hover:underline">
                로그인
              </Link>
            </>
          ) : (
            <>
              계정이 없으신가요?{' '}
              <Link to="/signup" className="text-accent hover:underline">
                가입하기
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
