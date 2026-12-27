import React, { useEffect, useState } from 'react';
import { ShieldCheck, Sparkles, PlugZap, ArrowRight, Flame } from 'lucide-react';
import { ALLERGENS, CITIES, type DietType, type UserProfile } from '../../shared/types';
import { api, setStoredToken, type DemoUserSummary } from '../api';

interface AuthScreenProps {
  onAuthed: (user: UserProfile, token: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthed }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [demos, setDemos] = useState<DemoUserSummary[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState<string>('Bengaluru');
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState('500');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.getDemoUsers().then((r) => setDemos(r.demos)).catch(() => {});
  }, []);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.signup({
              email,
              password,
              name: name || 'Twiggy Diner',
              city,
              diet,
              allergens,
              budget: budget ? Number(budget) : null,
            });
      setStoredToken(res.token);
      onAuthed(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async (demo: DemoUserSummary) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(demo.email, demo.password);
      setStoredToken(res.token);
      onAuthed(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#FAF8F5]">
      {/* Left Brand Hero */}
      <div className="lg:col-span-6 bg-[#141210] text-white p-8 lg:p-14 flex flex-col justify-between relative overflow-hidden">
        <div
          className="absolute -top-24 -right-24 w-96 h-96 rounded-full opacity-25 blur-3xl pointer-events-none"
          style={{ background: 'radial-gradient(circle, #FF5A1F 0%, transparent 70%)' }}
        />
        <div
          className="absolute -bottom-32 -left-24 w-96 h-96 rounded-full opacity-20 blur-3xl pointer-events-none"
          style={{ background: 'radial-gradient(circle, #F59E0B 0%, transparent 70%)' }}
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FF5A1F] to-[#FF8A3D] flex items-center justify-center shadow-lg shadow-orange-500/20">
            <Flame className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-extrabold text-xl tracking-tight">Twiggy Genie</div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-orange-300/80 font-semibold">
              MCP Food Commerce Platform
            </div>
          </div>
        </div>

        <div className="relative z-10 my-12 max-w-lg">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs text-orange-200 mb-6">
            <Sparkles className="w-3.5 h-3.5" />
            120 restaurants · 3,000 dishes · 6 Indian cities
          </div>
          <h1 className="text-4xl lg:text-5xl font-extrabold leading-[1.08] tracking-tight mb-5">
            Order safely from <span className="text-[#FF6B35]">any AI assistant</span>, over MCP.
          </h1>
          <p className="text-stone-300 text-base leading-relaxed mb-8">
            Ask in English or Hinglish — <em>“order something spicy under ₹300 in 30 mins, no peanuts, I’m vegetarian”</em>.
            Every cart mutation passes hard diet, allergen, open-status, prompt-injection, and confirmation-ID guardrails in code.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 text-sm">
            <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
              <ShieldCheck className="w-5 h-5 text-emerald-400 mb-2" />
              <div className="font-semibold text-white">Code-enforced guardrails</div>
              <div className="text-stone-400 text-xs mt-1">Allergen traps, diet violations, ₹2,000 double-confirm &amp; injection defense.</div>
            </div>
            <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
              <PlugZap className="w-5 h-5 text-orange-400 mb-2" />
              <div className="font-semibold text-white">Streamable HTTP MCP</div>
              <div className="text-stone-400 text-xs mt-1">Works natively with Claude Desktop, Cursor, MCP Inspector &amp; Genie chat.</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-stone-500">
          Remote endpoint: <code className="text-stone-300 bg-white/10 px-2 py-0.5 rounded">/mcp</code> · Per-user Bearer auth
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md animate-in">
          <div className="bg-white border border-[#E8E2D8] rounded-3xl p-7 shadow-sm">
            <div className="flex bg-[#F3EFE8] p-1 rounded-xl mb-6">
              <button
                type="button"
                onClick={() => { setMode('login'); setError(null); }}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                  mode === 'login' ? 'bg-white text-[#181512] shadow-sm' : 'text-[#6E655C] hover:text-[#181512]'
                }`}
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setError(null); }}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                  mode === 'signup' ? 'bg-white text-[#181512] shadow-sm' : 'text-[#6E655C] hover:text-[#181512]'
                }`}
              >
                Create profile
              </button>
            </div>

            {error && (
              <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div>
                  <label className="block text-xs font-semibold text-[#6E655C] mb-1">Full name</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Priya Verma"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D8] text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-[#FF5A1F]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#6E655C] mb-1">Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D8] text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-[#FF5A1F]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6E655C] mb-1">Password</label>
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : '••••••••'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D8] text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-[#FF5A1F]"
                />
              </div>

              {mode === 'signup' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#6E655C] mb-1">City</label>
                      <select
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#E8E2D8] text-sm bg-white focus:outline-none focus:border-[#FF5A1F]"
                      >
                        {CITIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#6E655C] mb-1">Diet</label>
                      <select
                        value={diet}
                        onChange={(e) => setDiet(e.target.value as DietType)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#E8E2D8] text-sm bg-white focus:outline-none focus:border-[#FF5A1F]"
                      >
                        <option value="veg">Vegetarian</option>
                        <option value="jain">Jain</option>
                        <option value="eggetarian">Eggetarian</option>
                        <option value="nonveg">Non-veg</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#6E655C] mb-1.5">Allergens to strictly block</label>
                    <div className="flex flex-wrap gap-1.5">
                      {ALLERGENS.map((a) => {
                        const active = allergens.includes(a);
                        return (
                          <button
                            key={a}
                            type="button"
                            onClick={() => toggleAllergen(a)}
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                              active
                                ? 'bg-red-50 border-red-300 text-red-700'
                                : 'bg-[#FAF8F5] border-[#E8E2D8] text-[#6E655C] hover:border-stone-400'
                            }`}
                          >
                            {a.replace('_', ' ')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#6E655C] mb-1">Default budget (₹)</label>
                    <input
                      type="number"
                      min={100}
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D8] text-sm focus:outline-none focus:border-[#FF5A1F]"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#E0460E] text-white font-bold text-sm transition flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Signing in...' : mode === 'login' ? 'Open Genie Chat' : 'Create Profile & Start'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {demos.length > 0 && (
              <div className="mt-6 pt-5 border-t border-[#EFEAE2]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#8C8276] mb-3">
                  Instant Demo Profiles
                </div>
                <div className="space-y-2">
                  {demos.map((d) => (
                    <button
                      key={d.email}
                      type="button"
                      disabled={loading}
                      onClick={() => handleDemoLogin(d)}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl border border-[#E8E2D8] hover:border-[#FF5A1F] hover:bg-orange-50/40 transition flex items-center justify-between cursor-pointer"
                    >
                      <div>
                        <div className="text-sm font-semibold text-[#181512]">
                          {d.name} <span className="text-xs font-normal text-[#6E655C]">· {d.city}</span>
                        </div>
                        <div className="text-[11px] text-[#6E655C] mt-0.5">
                          <span className="capitalize font-medium text-emerald-700">{d.diet}</span>
                          {d.allergens.length > 0 && (
                            <span className="text-red-600"> · No {d.allergens.join(', ')}</span>
                          )}
                          {d.budget && <span> · ₹{d.budget} budget</span>}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#FF5A1F] shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
