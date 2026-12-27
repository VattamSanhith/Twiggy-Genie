import React, { useEffect, useRef, useState } from 'react';
import {
  Flame,
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  ShoppingBag,
  ShieldCheck,
  ShieldAlert,
  PlugZap,
  Users,
  LogOut,
  Trash2,
  Plus,
  Minus,
  Sparkles,
  Search,
  Clock,
  Star,
  AlertTriangle,
  History,
  Compass,
  RotateCcw,
} from 'lucide-react';
import type {
  CartSummary,
  ChatMessage,
  Dish,
  Order,
  Restaurant,
  ToolTraceEvent,
  UserProfile,
} from '../shared/types';
import {
  api,
  getStoredToken,
  setStoredToken,
  streamGenieChat,
  type GuardrailAuditEvent,
  type SuggestionsResponse,
} from './api';
import { AuthScreen } from './components/AuthScreen';
import { GroupOrderPage } from './components/GroupOrderPage';
import { GroupOrderModal, McpConnectModal, ProfileModal } from './components/Modals';
import { OrderTracker } from './components/OrderTracker';
import { ToolTraceList } from './components/ToolTrace';

/** Simple safe markdown renderer for bold, italic, inline code, and bullets */
function renderRichText(text: string): React.ReactNode {
  return text.split('\n').map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
    const rendered = parts.map((p, idx) => {
      if (p.startsWith('**') && p.endsWith('**')) {
        return <strong key={idx} className="font-bold text-[#181512]">{p.slice(2, -2)}</strong>;
      }
      if (p.startsWith('`') && p.endsWith('`')) {
        return (
          <code key={idx} className="font-mono text-[11px] bg-[#EFE9DF] px-1.5 py-0.5 rounded text-[#181512]">
            {p.slice(1, -1)}
          </code>
        );
      }
      if (p.startsWith('*') && p.endsWith('*')) {
        return <em key={idx}>{p.slice(1, -1)}</em>;
      }
      return <React.Fragment key={idx}>{p}</React.Fragment>;
    });
    return (
      <div key={i} className={line.trim() === '' ? 'h-2' : 'leading-relaxed'}>
        {rendered}
      </div>
    );
  });
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const App: React.FC = () => {
  // Handle shareable Group Order URL (?group=CODE)
  const groupCodeParam = new URLSearchParams(window.location.search).get('group');
  if (groupCodeParam) {
    return <GroupOrderPage code={groupCodeParam} />;
  }

  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [agentMode, setAgentMode] = useState('local-planner');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingTools, setStreamingTools] = useState<ToolTraceEvent[]>([]);

  const [cart, setCart] = useState<CartSummary | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionsResponse | null>(null);
  const [guardrailEvents, setGuardrailEvents] = useState<GuardrailAuditEvent[]>([]);

  // Right panel tabs & Explore state
  const [sideTab, setSideTab] = useState<'cart' | 'explore' | 'orders'>('cart');
  const [exploreQuery, setExploreQuery] = useState('');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [menuNotice, setMenuNotice] = useState<string | null>(null);
  const [exploreError, setExploreError] = useState<string | null>(null);

  // Modals
  const [showProfile, setShowProfile] = useState(false);
  const [showMcp, setShowMcp] = useState(false);
  const [showGroup, setShowGroup] = useState(false);

  // Bonus: Voice & TTS
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api.health().then((h) => setAgentMode(h.agent_mode)).catch(() => {});
  }, []);

  // Validate stored token on mount
  useEffect(() => {
    if (!token) {
      setAuthReady(true);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
        setAuthReady(true);
      })
      .catch(() => {
        setStoredToken(null);
        setToken(null);
        setAuthReady(true);
      });
  }, [token]);

  const loadWorkspaceData = async () => {
    if (!token) return;
    try {
      const [histRes, cartRes, ordRes, sugRes, restRes, guardRes] = await Promise.all([
        api.getHistory(),
        api.getCart(),
        api.listOrders(),
        api.getSuggestions(),
        api.searchRestaurants({ include_closed: true, limit: 25 }),
        api.getGuardrailEvents(),
      ]);
      setMessages(histRes.messages);
      setCart(cartRes);
      setOrders(ordRes.orders);
      setSuggestions(sugRes);
      setRestaurants(restRes.restaurants);
      setGuardrailEvents(guardRes.events);
    } catch {
      // ignore transient errors
    }
  };

  useEffect(() => {
    if (user && token) {
      void loadWorkspaceData();
    }
  }, [user?.id, user?.city, user?.diet, token]);

  // G3: Live SSE order tracking stream pushed right into chat & Orders tab!
  useEffect(() => {
    if (!user || !token) return;
    const es = new EventSource(`/api/events/stream?token=${encodeURIComponent(token)}`);
    const handleUpdate = (e: MessageEvent) => {
      try {
        const updated = JSON.parse(e.data) as Order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updated.id);
          return exists ? prev.map((o) => (o.id === updated.id ? updated : o)) : [updated, ...prev];
        });
        setMessages((prev) =>
          prev.map((m) => (m.order && m.order.id === updated.id ? { ...m, order: updated } : m))
        );
      } catch {
        // ignore
      }
    };
    es.addEventListener('order_update', handleUpdate);
    return () => {
      es.removeEventListener('order_update', handleUpdate);
      es.close();
    };
  }, [user?.id, token]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText, streamingTools]);

  const speak = (text: string) => {
    if (!ttsEnabled || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const plain = text.replace(/\*\*|`|\*/g, '');
      const u = new SpeechSynthesisUtterance(plain.slice(0, 320));
      u.lang = 'en-IN';
      window.speechSynthesis.speak(u);
    } catch {
      // ignore
    }
  };

  const toggleVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SR = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SR) {
      alert('Voice input requires a browser supporting the Web Speech API (Chrome or Edge).');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setInput(transcript);
        void sendMessage(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendMessage = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || sending) return;
    setInput('');
    setSending(true);
    setStreamingText('');
    setStreamingTools([]);

    const optimisticUser: ChatMessage = {
      id: `local_${Date.now()}`,
      role: 'user',
      content: text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    let accumulated = '';
    const liveTools: ToolTraceEvent[] = [];

    await streamGenieChat(text, {
      onToolCall: (evt) => {
        liveTools.push(evt);
        setStreamingTools([...liveTools]);
      },
      onToolResult: (evt) => {
        const idx = liveTools.findIndex((t) => t.id === evt.id);
        if (idx >= 0) liveTools[idx] = evt;
        else liveTools.push(evt);
        setStreamingTools([...liveTools]);
      },
      onToken: (chunk) => {
        accumulated += chunk;
        setStreamingText(accumulated);
      },
      onCartUpdate: (c) => {
        setCart(c);
      },
      onOrderUpdate: (ord) => {
        setOrders((prev) => [ord, ...prev.filter((o) => o.id !== ord.id)]);
      },
      onDone: ({ message: finalMsg, cart: freshCart }) => {
        setMessages((prev) => [...prev, finalMsg]);
        setCart(freshCart);
        setStreamingText('');
        setStreamingTools([]);
        setSending(false);
        speak(finalMsg.content);
        api.getGuardrailEvents().then((g) => setGuardrailEvents(g.events)).catch(() => {});
        api.getSuggestions().then((s) => setSuggestions(s)).catch(() => {});
      },
      onError: (errMsg) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            content: `Sorry, something went wrong: ${errMsg}`,
            created_at: new Date().toISOString(),
          },
        ]);
        setStreamingText('');
        setStreamingTools([]);
        setSending(false);
      },
    });
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setMessages([]);
    setCart(null);
    setOrders([]);
  };

  const handleOpenMenu = async (rest: Restaurant) => {
    setSelectedRest(rest);
    setExploreError(null);
    try {
      const res = await api.getMenu(rest.id);
      setMenuDishes(res.dishes);
      setMenuNotice(res.security_notice);
    } catch (err) {
      setExploreError(err instanceof Error ? err.message : 'Failed to load menu');
    }
  };

  const handleExploreSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.searchRestaurants({
      query: exploreQuery || undefined,
      include_closed: true,
      limit: 25,
    });
    setRestaurants(res.restaurants);
    setSelectedRest(null);
  };

  const handleDirectAddDish = async (dish: Dish) => {
    setExploreError(null);
    try {
      const updated = await api.addToCart(dish.id, 1, false);
      setCart(updated);
      setSideTab('cart');
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e.code === 'CART_RESTAURANT_CONFLICT') {
        const updated = await api.addToCart(dish.id, 1, true);
        setCart(updated);
        setSideTab('cart');
      } else {
        setExploreError(e.message);
        api.getGuardrailEvents().then((g) => setGuardrailEvents(g.events)).catch(() => {});
      }
    }
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    const updated = await api.updateCartItem(dishId, qty);
    setCart(updated);
  };

  const handleAdvanceOrder = async (orderId: string) => {
    const updated = await api.advanceOrder(orderId);
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    setMessages((prev) => prev.map((m) => (m.order && m.order.id === updated.id ? { ...m, order: updated } : m)));
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      const updated = await api.cancelOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setMessages((prev) => prev.map((m) => (m.order && m.order.id === updated.id ? { ...m, order: updated } : m)));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Cannot cancel order');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF8F5] text-sm font-semibold text-[#6E655C]">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user || !token) {
    return (
      <AuthScreen
        onAuthed={(u, tok) => {
          setUser(u);
          setToken(tok);
        }}
      />
    );
  }

  const activeOrdersCount = orders.filter((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED').length;
  const budgetPct =
    cart && user.budget ? Math.min(100, Math.round((cart.total / user.budget) * 100)) : 0;

  return (
    <div className="h-screen flex flex-col bg-[#FAF8F5] overflow-hidden">
      {/* Top Bar */}
      <header className="h-15 bg-[#141210] text-white px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FF5A1F] to-[#FF8A3D] flex items-center justify-center shrink-0">
            <Flame className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="font-extrabold text-base leading-none tracking-tight flex items-center gap-2">
              Twiggy Genie
              <span className="hidden sm:inline-block text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-white/10 text-orange-200">
                {agentMode}
              </span>
            </div>
            <div className="text-[11px] text-stone-400 truncate mt-0.5">{user.city} · {user.address}</div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-semibold hover:bg-emerald-500/25 transition cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="capitalize">{user.diet}</span>
            {user.allergens.length > 0 && (
              <span className="text-red-300">· No {user.allergens.join(', ')}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowGroup(true)}
            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            title="Start group order link"
          >
            <Users className="w-3.5 h-3.5 text-orange-300" />
            <span className="hidden sm:inline">Group</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMcp(true)}
            className="px-2.5 py-1.5 rounded-xl bg-[#FF5A1F]/20 border border-[#FF5A1F]/40 hover:bg-[#FF5A1F]/30 text-orange-200 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
          >
            <PlugZap className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">MCP</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="p-2 rounded-xl hover:bg-white/10 text-stone-400 hover:text-white transition cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT: Streaming Genie Chat */}
        <main className="flex-1 flex flex-col min-w-0">
          {/* Chat Messages */}
          <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-6">
            <div className="max-w-3xl mx-auto space-y-5">
              {messages.length === 0 && !sending && (
                <div className="py-8 text-center animate-in">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-100 text-[#E0460E] text-xs font-bold mb-4">
                    <Sparkles className="w-3.5 h-3.5" />
                    {suggestions?.period ?? 'ready'} · {suggestions?.weather ?? 'pleasant'} in {user.city}
                  </div>
                  <h2 className="text-2xl lg:text-3xl font-extrabold tracking-tight text-[#181512] mb-2">
                    {suggestions?.greeting ?? `What are you craving, ${user.name.split(' ')[0]}?`}
                  </h2>
                  <p className="text-sm text-[#6E655C] max-w-lg mx-auto mb-6">
                    Every request runs through Twiggy’s MCP tools with live tool traces, strict allergen/diet blocking, and preview confirmation before ordering.
                  </p>

                  {suggestions?.preferences?.usual_summary && (
                    <button
                      type="button"
                      onClick={() => void sendMessage('Order my usual')}
                      className="mb-4 inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-[#141210] text-white text-xs font-semibold hover:bg-[#2A2520] transition cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-orange-400" />
                      Reorder: {suggestions.preferences.usual_summary}?
                    </button>
                  )}

                  <div className="grid sm:grid-cols-2 gap-2.5 max-w-2xl mx-auto text-left">
                    {(suggestions?.prompts ?? [
                      'order something spicy under 300 in 30 minutes, no peanuts',
                      'kuch teekha 300 ke andar order karo',
                      'a dessert under 150',
                      'something nice',
                    ]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => void sendMessage(p)}
                        className="px-4 py-3 rounded-2xl bg-white border border-[#E8E2D8] hover:border-[#FF5A1F] hover:bg-orange-50/40 text-xs font-semibold text-[#3A332D] transition cursor-pointer"
                      >
                        “{p}”
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-in`}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[82%] bg-[#181512] text-white rounded-2xl rounded-br-md px-4 py-2.5 text-sm shadow-xs">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full max-w-[92%]">
                      <div className="flex items-center gap-2 mb-1.5">
                        <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-[#FF5A1F] to-[#FF8A3D] flex items-center justify-center">
                          <Flame className="w-3.5 h-3.5 text-white" />
                        </div>
                        <span className="text-xs font-bold text-[#181512]">Genie</span>
                        {msg.mode && (
                          <span className="text-[10px] font-mono text-[#8C8276]">{msg.mode}</span>
                        )}
                      </div>

                      {msg.tool_calls && msg.tool_calls.length > 0 && (
                        <ToolTraceList calls={msg.tool_calls} />
                      )}

                      <div className="bg-white border border-[#E8E2D8] rounded-2xl rounded-tl-md px-4 py-3 text-sm text-[#2D2722] shadow-xs">
                        {renderRichText(msg.content)}
                      </div>

                      {/* Inline Confirmation Preview Card */}
                      {msg.preview && !msg.order && (
                        <div className="mt-2.5 bg-white border-2 border-[#FF5A1F]/30 rounded-2xl p-4 shadow-xs">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-xs font-extrabold text-[#181512] uppercase tracking-wider">
                              Order Preview · {msg.preview.cart.restaurant_name}
                            </span>
                            <code className="text-[10px] font-mono bg-orange-50 text-[#E0460E] px-2 py-0.5 rounded-full border border-orange-200">
                              {msg.preview.confirmation_id}
                            </code>
                          </div>
                          {msg.preview.requires_high_value_confirmation && (
                            <div className="mb-2.5 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 text-xs font-semibold flex items-center gap-2">
                              <AlertTriangle className="w-4 h-4 shrink-0" />
                              Above ₹2,000 safety limit — requires explicit second confirmation!
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#F0EBE3]">
                            <div className="text-xs text-[#6E655C]">
                              Total <strong className="text-sm text-[#181512]">₹{msg.preview.cart.total}</strong> · ETA ~{msg.preview.cart.eta_minutes}m
                            </div>
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() => void sendMessage('yes, confirm')}
                              className="px-3.5 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E0460E] text-white text-xs font-bold cursor-pointer transition disabled:opacity-50"
                            >
                              {msg.preview.requires_high_value_confirmation ? 'Yes, Review Large Order' : 'Confirm & Place Order'}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Inline Live Order Status Tracker */}
                      {msg.order && (
                        <div className="mt-2.5">
                          <OrderTracker
                            order={msg.order}
                            onAdvance={handleAdvanceOrder}
                            onCancel={handleCancelOrder}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {/* Active Streaming Response */}
              {sending && (
                <div className="w-full max-w-[92%] animate-in">
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-[#FF5A1F] to-[#FF8A3D] flex items-center justify-center">
                      <Flame className="w-3.5 h-3.5 text-white" />
                    </div>
                    <span className="text-xs font-bold text-[#181512]">Genie is working...</span>
                  </div>
                  {streamingTools.length > 0 && <ToolTraceList calls={streamingTools} />}
                  <div className="bg-white border border-[#E8E2D8] rounded-2xl rounded-tl-md px-4 py-3 text-sm text-[#2D2722] shadow-xs">
                    {streamingText ? (
                      renderRichText(streamingText)
                    ) : (
                      <div className="flex items-center gap-1.5 py-1">
                        <span className="w-2 h-2 rounded-full bg-[#FF5A1F] typing-dot" />
                        <span className="w-2 h-2 rounded-full bg-[#FF5A1F] typing-dot" />
                        <span className="w-2 h-2 rounded-full bg-[#FF5A1F] typing-dot" />
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>
          </div>

          {/* Composer */}
          <div className="border-t border-[#E8E2D8] bg-white px-4 lg:px-8 py-3.5 shrink-0">
            <div className="max-w-3xl mx-auto">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage();
                }}
                className="flex items-center gap-2 bg-[#FAF8F5] border border-[#E2DACD] focus-within:border-[#FF5A1F] focus-within:ring-2 focus-within:ring-orange-500/15 rounded-2xl p-1.5 transition"
              >
                <button
                  type="button"
                  onClick={toggleVoice}
                  className={`p-2.5 rounded-xl transition cursor-pointer shrink-0 ${
                    listening
                      ? 'bg-red-500 text-white animate-pulse'
                      : 'text-[#6E655C] hover:bg-[#EFE9DF]'
                  }`}
                  title={listening ? 'Stop listening' : 'Voice order (speech-to-text)'}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder='Ask Genie in English or Hinglish… e.g. "kuch teekha 300 ke andar"'
                  className="flex-1 bg-transparent text-sm px-2 py-1.5 focus:outline-none text-[#181512] placeholder:text-[#9A9085]"
                />
                <button
                  type="button"
                  onClick={() => setTtsEnabled((v) => !v)}
                  className={`p-2 rounded-xl transition cursor-pointer shrink-0 ${
                    ttsEnabled ? 'bg-orange-100 text-[#E0460E]' : 'text-[#8C8276] hover:bg-[#EFE9DF]'
                  }`}
                  title={ttsEnabled ? 'Mute voice replies' : 'Read replies aloud'}
                >
                  {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await api.clearHistory();
                      setMessages([]);
                    }}
                    className="p-2 rounded-xl text-[#8C8276] hover:bg-[#EFE9DF] hover:text-red-600 transition cursor-pointer shrink-0"
                    title="Clear chat history"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="px-4 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E0460E] text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </div>
          </div>
        </main>

        {/* RIGHT: Live Cart / Explore / Orders & Guardrails Panel */}
        <aside className="hidden lg:flex w-[380px] xl:w-[410px] border-l border-[#E8E2D8] bg-white flex-col shrink-0">
          {/* Tabs */}
          <div className="grid grid-cols-3 border-b border-[#E8E2D8] p-1.5 bg-[#FAF8F5] shrink-0">
            <button
              type="button"
              onClick={() => setSideTab('cart')}
              className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                sideTab === 'cart' ? 'bg-white text-[#181512] shadow-xs' : 'text-[#6E655C] hover:text-[#181512]'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#FF5A1F]" />
              Cart {cart && cart.item_count > 0 && `(${cart.item_count})`}
            </button>
            <button
              type="button"
              onClick={() => setSideTab('explore')}
              className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                sideTab === 'explore' ? 'bg-white text-[#181512] shadow-xs' : 'text-[#6E655C] hover:text-[#181512]'
              }`}
            >
              <Compass className="w-3.5 h-3.5 text-[#FF5A1F]" />
              Explore
            </button>
            <button
              type="button"
              onClick={() => setSideTab('orders')}
              className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                sideTab === 'orders' ? 'bg-white text-[#181512] shadow-xs' : 'text-[#6E655C] hover:text-[#181512]'
              }`}
            >
              <History className="w-3.5 h-3.5 text-[#FF5A1F]" />
              Orders {activeOrdersCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-[#FF5A1F] text-white text-[10px] flex items-center justify-center">
                  {activeOrdersCount}
                </span>
              )}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {/* TAB: LIVE CART */}
            {sideTab === 'cart' && (
              <div className="space-y-4">
                {!cart || cart.items.length === 0 ? (
                  <div className="py-16 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-[#FAF8F5] border border-[#E8E2D8] flex items-center justify-center mx-auto mb-3">
                      <ShoppingBag className="w-5 h-5 text-[#A69B8F]" />
                    </div>
                    <div className="text-sm font-bold text-[#181512]">Your cart is empty</div>
                    <div className="text-xs text-[#6E655C] mt-1 max-w-[220px] mx-auto">
                      Ask Genie to find something tasty, or browse safe dishes in the Explore tab.
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#EFEAE2]">
                      <div>
                        <div className="text-sm font-extrabold text-[#181512]">{cart.restaurant_name}</div>
                        <div className="text-[11px] text-[#6E655C] flex items-center gap-2 mt-0.5">
                          <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> ~{cart.eta_minutes} min</span>
                          <span className="text-emerald-700 font-semibold flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3" /> Verified Safe
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => setCart(await api.clearCart())}
                        className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {cart.items.map((item) => (
                        <div key={item.dish_id} className="bg-[#FAF8F5] border border-[#ECE6DC] rounded-2xl p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#181512] truncate">{item.name}</div>
                              <div className="text-[10px] text-[#6E655C] mt-0.5">
                                <span className={item.veg_type === 'veg' ? 'text-emerald-700 font-semibold' : item.veg_type === 'egg' ? 'text-amber-700 font-semibold' : 'text-red-700 font-semibold'}>
                                  {item.veg_type}
                                </span>
                                {item.jain_friendly && ' · Jain'} · Spice {item.spice_level}/5 · ₹{item.unit_price}
                              </div>
                            </div>
                            <div className="text-xs font-extrabold text-[#181512] shrink-0">₹{item.line_total}</div>
                          </div>
                          <div className="flex items-center justify-between mt-2">
                            <span className="text-[10px] text-[#8C8276] font-mono">{item.dish_id}</span>
                            <div className="flex items-center gap-1 bg-white border border-[#E2DACD] rounded-lg px-1 py-0.5">
                              <button
                                type="button"
                                onClick={() => void handleUpdateQty(item.dish_id, item.quantity - 1)}
                                className="p-1 hover:bg-[#FAF8F5] rounded cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="text-xs font-bold w-5 text-center">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => void handleUpdateQty(item.dish_id, item.quantity + 1)}
                                className="p-1 hover:bg-[#FAF8F5] rounded cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {user.budget && (
                      <div className="bg-[#FAF8F5] rounded-2xl p-3 border border-[#ECE6DC]">
                        <div className="flex justify-between text-[11px] font-semibold mb-1.5">
                          <span className={cart.budget_exceeded ? 'text-red-700' : 'text-[#6E655C]'}>
                            Default budget (₹{user.budget})
                          </span>
                          <span className={cart.budget_exceeded ? 'text-red-700 font-bold' : 'text-emerald-700'}>
                            {Math.round((cart.total / user.budget) * 100)}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#E6DFD3] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${cart.budget_exceeded ? 'bg-red-500' : 'bg-emerald-500'}`}
                            style={{ width: `${budgetPct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {cart.requires_high_value_confirm && (
                      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3 text-xs text-amber-900 font-medium flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                        <span>Total exceeds ₹2,000. Genie will require a second explicit confirmation before placing.</span>
                      </div>
                    )}

                    <div className="border-t border-[#EFEAE2] pt-3 space-y-1.5 text-xs">
                      <div className="flex justify-between text-[#6E655C]"><span>Subtotal</span><span>₹{cart.subtotal}</span></div>
                      <div className="flex justify-between text-[#6E655C]">
                        <span>Delivery fee</span>
                        <span>{cart.delivery_fee === 0 ? <strong className="text-emerald-600">FREE</strong> : `₹${cart.delivery_fee}`}</span>
                      </div>
                      <div className="flex justify-between text-[#6E655C]"><span>Taxes (5%)</span><span>₹{cart.taxes}</span></div>
                      <div className="flex justify-between font-extrabold text-sm text-[#181512] pt-1.5 border-t border-[#EFEAE2]">
                        <span>Total</span><span>₹{cart.total}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void sendMessage('view cart and preview order')}
                      className="w-full py-3 rounded-2xl bg-[#FF5A1F] hover:bg-[#E0460E] text-white font-bold text-sm cursor-pointer transition disabled:opacity-50"
                    >
                      Preview Order &amp; Confirm
                    </button>
                  </>
                )}
              </div>
            )}

            {/* TAB: EXPLORE RESTAURANTS & MENUS */}
            {sideTab === 'explore' && (
              <div className="space-y-3">
                <form onSubmit={handleExploreSearch} className="flex gap-1.5">
                  <div className="flex-1 flex items-center gap-2 bg-[#FAF8F5] border border-[#E8E2D8] rounded-xl px-2.5">
                    <Search className="w-3.5 h-3.5 text-[#8C8276]" />
                    <input
                      value={exploreQuery}
                      onChange={(e) => setExploreQuery(e.target.value)}
                      placeholder={`Search ${user.city}…`}
                      className="flex-1 bg-transparent py-2 text-xs focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-[#181512] text-white text-xs font-bold cursor-pointer"
                  >
                    Go
                  </button>
                </form>

                {exploreError && (
                  <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{exploreError}</span>
                  </div>
                )}

                {selectedRest ? (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => { setSelectedRest(null); setMenuNotice(null); setExploreError(null); }}
                      className="text-xs font-semibold text-[#FF5A1F] hover:underline cursor-pointer"
                    >
                      ← Back to restaurants
                    </button>
                    <div className="bg-[#FAF8F5] rounded-2xl p-3 border border-[#ECE6DC]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-extrabold text-sm">{selectedRest.name}</div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${selectedRest.is_open ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-200 text-stone-600'}`}>
                          {selectedRest.is_open ? 'OPEN' : 'CLOSED'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#6E655C] mt-0.5">{selectedRest.cuisine} · {selectedRest.safe_description}</div>
                      {menuNotice && (
                        <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-800 text-[10px] font-semibold">
                          🛡️ {menuNotice}
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      {menuDishes.map((d) => (
                        <div key={d.id} className="border border-[#ECE6DC] rounded-xl p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate flex items-center gap-1.5">
                              {d.name}
                              {d.safe_for_user === false && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700">BLOCKED</span>
                              )}
                            </div>
                            <div className="text-[10px] text-[#6E655C]">
                              {d.veg_type}{d.jain_friendly ? ' · Jain' : ''} · Spice {d.spice_level}/5 · ₹{d.price}
                              {d.allergens.length > 0 && ` · [${d.allergens.join(', ')}]`}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDirectAddDish(d)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
                              d.safe_for_user === false
                                ? 'bg-red-50 text-red-700 border border-red-200 hover:bg-red-100'
                                : 'bg-[#FF5A1F] text-white hover:bg-[#E0460E]'
                            }`}
                            title={d.safe_for_user === false ? 'Test guardrail block' : 'Add to cart'}
                          >
                            {d.safe_for_user === false ? 'Test Block' : '+ Add'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {restaurants.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => void handleOpenMenu(r)}
                        className="w-full text-left border border-[#ECE6DC] hover:border-[#FF5A1F] rounded-2xl p-3 transition cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-[#181512] truncate flex items-center gap-1.5">
                              {r.name}
                              {r.injection_detected && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">Sanitized</span>
                              )}
                              {!r.is_open && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-stone-200 text-stone-600">Closed</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#6E655C] mt-0.5">{r.cuisine} · {r.id}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[11px] font-bold flex items-center gap-0.5 justify-end">
                              <Star className="w-3 h-3 text-amber-500 fill-amber-500" /> {r.rating}
                            </div>
                            <div className="text-[10px] text-[#8C8276]">~{r.eta_minutes ?? 25} min</div>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB: ORDERS, USUAL & GUARDRAIL AUDIT */}
            {sideTab === 'orders' && (
              <div className="space-y-5">
                {suggestions?.preferences?.usual_summary && (
                  <div className="bg-[#141210] text-white rounded-2xl p-3.5">
                    <div className="text-[10px] uppercase tracking-wider font-bold text-orange-300">Preference Memory</div>
                    <div className="text-xs font-semibold mt-1">{suggestions.preferences.usual_summary}</div>
                    <button
                      type="button"
                      onClick={() => { setSideTab('cart'); void sendMessage('Order my usual'); }}
                      className="mt-2.5 text-[11px] font-bold text-[#FF6B35] hover:underline cursor-pointer"
                    >
                      Reorder in Genie →
                    </button>
                  </div>
                )}

                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#8C8276] mb-2">
                    Your Orders ({orders.length})
                  </div>
                  {orders.length === 0 ? (
                    <div className="text-xs text-[#8C8276] py-6 text-center bg-[#FAF8F5] rounded-2xl border border-[#ECE6DC]">
                      No orders yet.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {orders.map((o) => (
                        <OrderTracker
                          key={o.id}
                          order={o}
                          compact
                          onAdvance={handleAdvanceOrder}
                          onCancel={handleCancelOrder}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#8C8276] mb-2">
                    Guardrail Audit Log ({guardrailEvents.length})
                  </div>
                  {guardrailEvents.length === 0 ? (
                    <div className="text-xs text-[#8C8276] py-4 text-center bg-[#FAF8F5] rounded-2xl">
                      No blocked attempts recorded yet.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {guardrailEvents.slice(0, 12).map((ev) => (
                        <div key={ev.id} className="bg-red-50/60 border border-red-100 rounded-xl px-2.5 py-2 text-[11px]">
                          <div className="font-mono font-bold text-red-700 text-[10px]">{ev.code}</div>
                          <div className="text-[#4A3C39] mt-0.5 leading-snug">{ev.reason}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Modals */}
      {showProfile && (
        <ProfileModal
          user={user}
          onClose={() => setShowProfile(false)}
          onSaved={(u) => {
            setUser(u);
            void loadWorkspaceData();
          }}
        />
      )}
      {showMcp && <McpConnectModal token={token} onClose={() => setShowMcp(false)} />}
      {showGroup && (
        <GroupOrderModal
          restaurantId={cart?.restaurant_id}
          onClose={() => setShowGroup(false)}
          onImported={() => {
            api.getCart().then((c) => setCart(c)).catch(() => {});
            setSideTab('cart');
          }}
        />
      )}
    </div>
  );
};
