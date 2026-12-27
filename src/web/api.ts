import type {
  CartSummary,
  ChatMessage,
  Dish,
  GroupOrder,
  Order,
  OrderPreview,
  Restaurant,
  ToolTraceEvent,
  UserProfile,
} from '../shared/types';

const TOKEN_KEY = 'twiggy_genie_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) ?? {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await fetch(path, { ...init, headers });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!resp.ok) {
    const err = new Error(data.error || `Request failed (${resp.status})`) as Error & {
      code?: string;
      status?: number;
    };
    err.code = data.code;
    err.status = resp.status;
    throw err;
  }
  return data;
}

export interface DemoUserSummary {
  email: string;
  name: string;
  city: string;
  diet: string;
  allergens: string[];
  budget: number | null;
  password: string;
}

export interface SuggestionsResponse {
  period: string;
  weather: string;
  greeting: string;
  prompts: string[];
  preferences: {
    favorite_restaurants: Array<{ restaurant_id: string; restaurant_name: string; order_count: number }>;
    frequent_dishes: Array<{ dish_id: string; name: string; restaurant_id: string; restaurant_name: string; count: number; last_ordered_at: string }>;
    total_orders: number;
    usual_summary: string | null;
  };
}

export interface GuardrailAuditEvent {
  id: number;
  source: string;
  code: string;
  reason: string;
  metadata_json: string;
  created_at: string;
}

export const api = {
  health: () => request<{ ok: boolean; agent_mode: string; mcp_endpoint: string; mcp_tools: string[] }>('/api/health'),

  getDemoUsers: () => request<{ demos: DemoUserSummary[] }>('/api/auth/demo-users'),

  signup: (body: {
    email: string;
    password: string;
    name: string;
    city: string;
    diet: string;
    allergens: string[];
    budget: number | null;
    address?: string;
  }) => request<{ token: string; user: UserProfile }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(body) }),

  login: (email: string, password: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => request<{ user: UserProfile; preferences: SuggestionsResponse['preferences'] }>('/api/auth/me'),

  updateProfile: (patch: Partial<Pick<UserProfile, 'name' | 'city' | 'address' | 'diet' | 'allergens' | 'budget'>>) =>
    request<{ user: UserProfile }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(patch) }),

  searchRestaurants: (params: Record<string, string | number | boolean | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') q.set(k, String(v));
    }
    return request<{ restaurants: Restaurant[]; total_matching: number; user_city: string }>(
      `/api/restaurants?${q.toString()}`
    );
  },

  getMenu: (restaurantId: string) =>
    request<{ restaurant: Restaurant; dishes: Dish[]; total_dishes: number; security_notice: string | null }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`
    ),

  getCart: () => request<CartSummary>('/api/cart'),

  addToCart: (dishId: string, quantity = 1, replaceCart = false) =>
    request<CartSummary>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id: dishId, quantity, replace_cart: replaceCart }),
    }),

  updateCartItem: (dishId: string, quantity: number) =>
    request<CartSummary>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  clearCart: () => request<CartSummary>('/api/cart', { method: 'DELETE' }),

  previewOrder: () => request<OrderPreview>('/api/orders/preview', { method: 'POST', body: JSON.stringify({}) }),

  placeOrder: (confirmationId: string, highValueConfirmed = false) =>
    request<Order>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id: confirmationId, high_value_confirmed: highValueConfirmed }),
    }),

  listOrders: () => request<{ orders: Order[] }>('/api/orders'),

  cancelOrder: (orderId: string) => request<Order>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' }),

  advanceOrder: (orderId: string) => request<Order>(`/api/orders/${encodeURIComponent(orderId)}/advance`, { method: 'POST' }),

  getHistory: () => request<{ messages: ChatMessage[] }>('/api/genie/history'),

  clearHistory: () => request<{ ok: boolean }>('/api/genie/history', { method: 'DELETE' }),

  getSuggestions: () => request<SuggestionsResponse>('/api/genie/suggestions'),

  getGuardrailEvents: () => request<{ events: GuardrailAuditEvent[] }>('/api/guardrails/events'),

  createGroupOrder: (title?: string, restaurantId?: string) =>
    request<GroupOrder>('/api/group-orders', {
      method: 'POST',
      body: JSON.stringify({ title, restaurant_id: restaurantId }),
    }),

  getGroupOrder: (code: string) =>
    request<{
      group: GroupOrder;
      restaurants: Array<{ id: string; name: string; cuisine: string; rating: number }>;
      dishes: Array<Dish>;
    }>(`/api/group-orders/${encodeURIComponent(code)}`),

  addGroupItem: (code: string, memberName: string, dishId: string, quantity = 1) =>
    request<GroupOrder>(`/api/group-orders/${encodeURIComponent(code)}/items`, {
      method: 'POST',
      body: JSON.stringify({ member_name: memberName, dish_id: dishId, quantity }),
    }),

  importGroupOrder: (code: string) =>
    request<{ cart: CartSummary; skipped: Array<{ dish_name: string; reason: string }> }>(
      `/api/group-orders/${encodeURIComponent(code)}/import`,
      { method: 'POST' }
    ),
};

export interface StreamHandlers {
  onToolCall: (evt: ToolTraceEvent) => void;
  onToolResult: (evt: ToolTraceEvent) => void;
  onToken: (text: string) => void;
  onCartUpdate: (cart: CartSummary) => void;
  onOrderUpdate: (order: Order) => void;
  onDone: (payload: { message: ChatMessage; cart: CartSummary }) => void;
  onError: (message: string) => void;
}

export async function streamGenieChat(message: string, handlers: StreamHandlers): Promise<void> {
  const token = getStoredToken();
  const resp = await fetch('/api/genie/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message }),
  });

  if (!resp.ok || !resp.body) {
    const errText = await resp.text().catch(() => 'Stream failed');
    handlers.onError(errText);
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      let event = 'message';
      let dataRaw = '';
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
      }
      if (!dataRaw) continue;
      try {
        const payload = JSON.parse(dataRaw);
        if (event === 'tool_call') handlers.onToolCall(payload as ToolTraceEvent);
        else if (event === 'tool_result') handlers.onToolResult(payload as ToolTraceEvent);
        else if (event === 'token') handlers.onToken((payload as { text: string }).text);
        else if (event === 'cart_update') handlers.onCartUpdate(payload as CartSummary);
        else if (event === 'order_update') handlers.onOrderUpdate(payload as Order);
        else if (event === 'done') handlers.onDone(payload as { message: ChatMessage; cart: CartSummary });
        else if (event === 'error') handlers.onError((payload as { message: string }).message);
      } catch {
        // ignore malformed chunk
      }
    }
  }
}
