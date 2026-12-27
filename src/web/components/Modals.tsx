import React, { useState } from 'react';
import { X, Copy, Check, ShieldCheck, PlugZap, Users, Link2 } from 'lucide-react';
import { ALLERGENS, CITIES, type DietType, type GroupOrder, type UserProfile } from '../../shared/types';
import { api } from '../api';

export const ProfileModal: React.FC<{
  user: UserProfile;
  onClose: () => void;
  onSaved: (user: UserProfile) => void;
}> = ({ user, onClose, onSaved }) => {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.budget ? String(user.budget) : '');
  const [saving, setSaving] = useState(false);

  const toggle = (a: string) =>
    setAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateProfile({
        name,
        city,
        address,
        diet,
        allergens,
        budget: budget ? Number(budget) : null,
      });
      onSaved(res.user);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl border border-[#E8E2D8] w-full max-w-md p-6 shadow-xl animate-in">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <h2 className="text-lg font-extrabold">Profile &amp; Guardrails</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#F3EFE8] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={save} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#6E655C] mb-1">Display name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E8E2D8] text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#6E655C] mb-1">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E8E2D8] text-sm bg-white"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#6E655C] mb-1">Diet (hard enforced)</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="w-full px-3 py-2 rounded-xl border border-[#E8E2D8] text-sm bg-white"
              >
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-veg</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6E655C] mb-1">Delivery address</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E8E2D8] text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6E655C] mb-1.5">Blocked allergens (never added to cart)</label>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggle(a)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer transition ${
                      active
                        ? 'bg-red-50 border-red-300 text-red-700'
                        : 'bg-[#FAF8F5] border-[#E8E2D8] text-[#6E655C]'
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
              placeholder="500"
              className="w-full px-3 py-2 rounded-xl border border-[#E8E2D8] text-sm"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-[#E8E2D8] text-sm font-semibold hover:bg-[#F3EFE8] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E0460E] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const McpConnectModal: React.FC<{
  token: string;
  onClose: () => void;
}> = ({ token, onClose }) => {
  const [copied, setCopied] = useState<string | null>(null);
  const mcpUrl = `${window.location.origin}/mcp`;

  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy_genie: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const copy = (label: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(label);
    setTimeout(() => setCopied(null), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl border border-[#E8E2D8] w-full max-w-lg p-6 shadow-xl animate-in">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <PlugZap className="w-5 h-5 text-[#FF5A1F]" />
            <h2 className="text-lg font-extrabold">Connect Any AI Assistant (MCP)</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#F3EFE8] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-[#6E655C] mb-4">
          Use this Streamable HTTP endpoint from Claude Desktop, Cursor, MCP Inspector, or automated evaluators.
          All tool calls run under your authenticated user profile and code-enforced guardrails.
        </p>

        <div className="space-y-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#8C8276] mb-1">MCP Endpoint</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-[#FAF8F5] border border-[#E8E2D8] rounded-xl px-3 py-2 text-xs font-mono truncate">
                {mcpUrl}
              </code>
              <button
                type="button"
                onClick={() => copy('url', mcpUrl)}
                className="px-3 py-2 rounded-xl border border-[#E8E2D8] hover:bg-[#F3EFE8] text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                {copied === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                Copy
              </button>
            </div>
          </div>

          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#8C8276] mb-1">Your Bearer Token</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-[#FAF8F5] border border-[#E8E2D8] rounded-xl px-3 py-2 text-xs font-mono truncate">
                {token}
              </code>
              <button
                type="button"
                onClick={() => copy('tok', token)}
                className="px-3 py-2 rounded-xl border border-[#E8E2D8] hover:bg-[#F3EFE8] text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                {copied === 'tok' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                Copy
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#8C8276]">Cursor / Claude Config</span>
              <button
                type="button"
                onClick={() => copy('cfg', claudeConfig)}
                className="text-[11px] font-semibold text-[#FF5A1F] hover:underline flex items-center gap-1 cursor-pointer"
              >
                {copied === 'cfg' ? 'Copied!' : 'Copy JSON'}
              </button>
            </div>
            <pre className="bg-[#141210] text-orange-100 rounded-2xl p-3.5 text-[11px] font-mono overflow-x-auto">
              {claudeConfig}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};

export const GroupOrderModal: React.FC<{
  restaurantId?: string | null;
  onClose: () => void;
  onImported: () => void;
}> = ({ restaurantId, onClose, onImported }) => {
  const [title, setTitle] = useState('Team Lunch Feast');
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const create = async () => {
    setLoading(true);
    try {
      const g = await api.createGroupOrder(title, restaurantId ?? undefined);
      setGroup(g);
    } finally {
      setLoading(false);
    }
  };

  const refresh = async () => {
    if (!group) return;
    const res = await api.getGroupOrder(group.code);
    setGroup(res.group);
  };

  const importToCart = async () => {
    if (!group) return;
    setLoading(true);
    try {
      const res = await api.importGroupOrder(group.code);
      setMsg(
        res.skipped.length > 0
          ? `Imported! Skipped ${res.skipped.length} item(s) due to your diet/allergen guardrails.`
          : 'All group items imported into your cart!'
      );
      onImported();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setLoading(false);
    }
  };

  const shareUrl = group ? `${window.location.origin}/?group=${group.code}` : '';

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl border border-[#E8E2D8] w-full max-w-md p-6 shadow-xl animate-in">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#FF5A1F]" />
            <h2 className="text-lg font-extrabold">Group Order Link</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#F3EFE8] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {!group ? (
          <div className="space-y-4">
            <p className="text-xs text-[#6E655C]">
              Create a shared link so friends can add their dishes without signing in. When you import, Twiggy still runs your safety guardrails!
            </p>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Friday Lunch"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D8] text-sm"
            />
            <button
              type="button"
              onClick={create}
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E0460E] text-white font-bold text-sm cursor-pointer"
            >
              {loading ? 'Creating...' : 'Create Shared Link'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="bg-orange-50 border border-orange-200 rounded-2xl p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#E0460E]">Shareable Link</div>
              <div className="flex items-center gap-2 mt-1.5">
                <code className="flex-1 text-xs font-mono bg-white rounded-lg px-2.5 py-1.5 border border-orange-200 truncate">
                  {shareUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(shareUrl).catch(() => {});
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#FF5A1F] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" /> {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block text-[11px] text-[#E0460E] font-semibold mt-2 hover:underline"
              >
                Open friend view in new tab →
              </a>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#181512]">
                {group.items.length} item(s) · ₹{group.total}
              </span>
              <button type="button" onClick={refresh} className="text-[#FF5A1F] font-semibold hover:underline cursor-pointer">
                Refresh
              </button>
            </div>

            {group.items.length > 0 && (
              <div className="max-h-40 overflow-y-auto space-y-1.5">
                {group.items.map((i) => (
                  <div key={i.id} className="flex justify-between text-xs bg-[#FAF8F5] rounded-xl px-3 py-2">
                    <span>
                      <strong>{i.member_name}</strong>: {i.quantity}× {i.dish_name}
                    </span>
                    <span className="font-semibold">₹{i.line_total}</span>
                  </div>
                ))}
              </div>
            )}

            {msg && <div className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">{msg}</div>}

            <button
              type="button"
              onClick={importToCart}
              disabled={loading || group.items.length === 0}
              className="w-full py-2.5 rounded-xl bg-[#181512] hover:bg-[#2B2621] text-white font-bold text-sm cursor-pointer disabled:opacity-40"
            >
              Import Items into My Cart
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
