import React, { useEffect, useState } from 'react';
import { Flame, Plus, Users, ArrowLeft, CheckCircle2 } from 'lucide-react';
import type { Dish, GroupOrder } from '../../shared/types';
import { api } from '../api';

export const GroupOrderPage: React.FC<{ code: string }> = ({ code }) => {
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [memberName, setMemberName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [addedMsg, setAddedMsg] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await api.getGroupOrder(code);
      setGroup(res.group);
      setDishes(res.dishes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Group order not found');
    }
  };

  useEffect(() => {
    void load();
  }, [code]);

  const add = async (dish: Dish) => {
    if (!memberName.trim()) {
      setError('Enter your name first so the host knows who ordered what.');
      return;
    }
    setError(null);
    try {
      const updated = await api.addGroupItem(code, memberName.trim(), dish.id, 1);
      setGroup(updated);
      setAddedMsg(`Added ${dish.name} for ${memberName.trim()}!`);
      setTimeout(() => setAddedMsg(null), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add item');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] p-6">
      <div className="max-w-3xl mx-auto">
        <a href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6E655C] hover:text-[#181512] mb-4">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Twiggy Genie
        </a>

        <div className="bg-[#141210] text-white rounded-3xl p-6 mb-6 flex items-center justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 text-orange-300 text-xs font-semibold mb-1">
              <Users className="w-4 h-4" /> Group Order · <code className="font-mono">{code}</code>
            </div>
            <h1 className="text-2xl font-extrabold">{group?.title ?? 'Loading...'}</h1>
            {group && (
              <p className="text-xs text-stone-400 mt-1">
                Hosted by {group.host_name} in {group.city}
                {group.restaurant_name ? ` · Locked to ${group.restaurant_name}` : ''}
              </p>
            )}
          </div>
          <div className="w-12 h-12 rounded-2xl bg-[#FF5A1F] flex items-center justify-center">
            <Flame className="w-6 h-6" />
          </div>
        </div>

        {error && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
            {error}
          </div>
        )}
        {addedMsg && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> {addedMsg}
          </div>
        )}

        <div className="grid md:grid-cols-12 gap-6">
          <div className="md:col-span-7 space-y-4">
            <div className="bg-white border border-[#E8E2D8] rounded-2xl p-4">
              <label className="block text-xs font-bold text-[#6E655C] mb-1.5">Your name</label>
              <input
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="e.g. Rohan"
                className="w-full px-3.5 py-2 rounded-xl border border-[#E8E2D8] text-sm"
              />
            </div>

            <div className="space-y-2.5">
              {dishes.map((d) => (
                <div key={d.id} className="bg-white border border-[#E8E2D8] rounded-2xl p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#181512]">{d.name}</div>
                    <div className="text-[11px] text-[#6E655C] mt-0.5">
                      <span className={d.veg_type === 'veg' ? 'text-emerald-700 font-semibold' : d.veg_type === 'egg' ? 'text-amber-700 font-semibold' : 'text-red-700 font-semibold'}>
                        {d.veg_type}
                      </span>
                      {d.jain_friendly && ' · Jain'} · Spice {d.spice_level}/5 · ₹{d.price}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => add(d)}
                    className="px-3 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E0460E] text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="md:col-span-5">
            <div className="bg-white border border-[#E8E2D8] rounded-2xl p-5 sticky top-6">
              <h2 className="text-sm font-extrabold mb-3">Shared Cart ({group?.items.length ?? 0})</h2>
              {group && group.items.length > 0 ? (
                <div className="space-y-2 mb-4">
                  {group.items.map((i) => (
                    <div key={i.id} className="flex justify-between text-xs bg-[#FAF8F5] rounded-xl px-3 py-2">
                      <div>
                        <div className="font-bold text-[#181512]">{i.dish_name}</div>
                        <div className="text-[#6E655C]">by {i.member_name} · qty {i.quantity}</div>
                      </div>
                      <div className="font-bold">₹{i.line_total}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[#8C8276] py-6 text-center">No dishes added yet. Be the first!</div>
              )}
              <div className="border-t border-[#E8E2D8] pt-3 flex justify-between font-extrabold text-sm">
                <span>Group Total</span>
                <span>₹{group?.total ?? 0}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
