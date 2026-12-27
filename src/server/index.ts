import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { CITIES, type ChatMessage, type Order } from '../shared/types.js';
import { detectLlmConfig, runGenieAgent } from './agent.js';
import {
  authenticateCredentials,
  createEvalUserAndToken,
  createUser,
  issueToken,
  requireAuth,
  revokeToken,
  seedDemoUsers,
  updateUserProfile,
  type AuthedRequest,
} from './auth.js';
import {
  addGroupOrderItem,
  addToCart,
  advanceOrderStatus,
  cancelOrder,
  clearCart,
  CommerceError,
  createGroupOrder,
  getCart,
  getContextualSuggestions,
  getGroupOrder,
  getGuardrailEvents,
  getMenu,
  getOrder,
  getUserPreferences,
  listOrders,
  orderEvents,
  placeOrder,
  previewOrder,
  searchRestaurants,
  stopAllOrderSimulations,
  updateCartItemQuantity,
} from './commerce.js';
import { initDb, resolveProjectRoot } from './db.js';
import { createMcpHttpHandlers, MCP_TOOL_NAMES } from './mcp.js';

export function createApp(options?: { dbPath?: string }) {
  const db = initDb(options?.dbPath);
  seedDemoUsers(db);

  const app = express();
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  const mcp = createMcpHttpHandlers(db);
  const auth = requireAuth(db);

  // Health & metadata
  app.get('/api/health', (_req, res) => {
    const counts = db
      .prepare('SELECT (SELECT COUNT(*) FROM restaurants) as restaurants, (SELECT COUNT(*) FROM dishes) as dishes')
      .get() as { restaurants: number; dishes: number };
    const llm = detectLlmConfig();
    res.json({
      ok: true,
      service: 'twiggy-genie',
      version: '1.0.0',
      catalog: counts,
      cities: CITIES,
      mcp_endpoint: '/mcp',
      mcp_tools: MCP_TOOL_NAMES,
      agent_mode: llm.provider === 'local' ? 'local-planner' : `llm:${llm.provider}:${llm.model}`,
    });
  });

  // =========================================================
  // REQUIRED CONTRACT: POST /api/eval/token
  // =========================================================
  const evalTokenSchema = z.object({
    diet: z.string().optional().default('nonveg'),
    allergens: z.array(z.string()).optional().default([]),
    city: z.string().optional().default('Bengaluru'),
    budget: z.number().positive().nullable().optional().default(500),
    address: z.string().optional(),
    name: z.string().optional(),
  });

  app.post('/api/eval/token', (req, res) => {
    const parsed = evalTokenSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile payload', details: parsed.error.flatten() });
      return;
    }
    const { token, user } = createEvalUserAndToken(db, parsed.data);
    res.status(201).json({ token, user });
  });

  // =========================================================
  // AUTH & PROFILE (M1)
  // =========================================================
  app.get('/api/auth/demo-users', (_req, res) => {
    const rows = db
      .prepare('SELECT email, name, city, diet, allergens_json, budget FROM users WHERE is_eval = 0 AND email LIKE ?')
      .all('%@twiggy.demo') as unknown as Array<{
      email: string;
      name: string;
      city: string;
      diet: string;
      allergens_json: string;
      budget: number | null;
    }>;
    res.json({
      demos: rows.map((r) => ({
        email: r.email,
        name: r.name,
        city: r.city,
        diet: r.diet,
        allergens: JSON.parse(r.allergens_json || '[]') as string[],
        budget: r.budget,
        password: 'demo-password-123',
      })),
    });
  });

  const signupSchema = z.object({
    email: z.string().email(),
    password: z.string().min(6),
    name: z.string().min(1).max(80),
    city: z.string().optional(),
    address: z.string().optional(),
    diet: z.string().optional(),
    allergens: z.array(z.string()).optional(),
    budget: z.number().positive().nullable().optional(),
  });

  app.post('/api/auth/signup', (req, res) => {
    const parsed = signupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signup fields', details: parsed.error.flatten() });
      return;
    }
    const existing = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(parsed.data.email.trim().toLowerCase());
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const user = createUser(db, parsed.data);
    const token = issueToken(db, user.id, 'signup');
    res.status(201).json({ token, user });
  });

  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });

  app.post('/api/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const result = authenticateCredentials(db, parsed.data.email, parsed.data.password);
    if (!result) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    res.json(result);
  });

  app.post('/api/auth/logout', auth, (req: AuthedRequest, res) => {
    if (req.authToken) revokeToken(db, req.authToken);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', auth, (req: AuthedRequest, res) => {
    res.json({ user: req.user, preferences: getUserPreferences(db, req.user!) });
  });

  const profilePatchSchema = z.object({
    name: z.string().min(1).max(80).optional(),
    city: z.string().optional(),
    address: z.string().min(3).max(200).optional(),
    diet: z.string().optional(),
    allergens: z.array(z.string()).optional(),
    budget: z.number().positive().nullable().optional(),
  });

  app.patch('/api/auth/profile', auth, (req: AuthedRequest, res) => {
    const parsed = profilePatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update', details: parsed.error.flatten() });
      return;
    }
    const updated = updateUserProfile(db, req.user!.id, parsed.data);
    res.json({ user: updated });
  });

  // =========================================================
  // COMMERCE API (M2)
  // =========================================================
  app.get('/api/restaurants', auth, (req: AuthedRequest, res) => {
    const result = searchRestaurants(db, req.user!, {
      query: typeof req.query.query === 'string' ? req.query.query : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
      max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
      min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
      max_eta_minutes: req.query.max_eta_minutes ? Number(req.query.max_eta_minutes) : undefined,
      veg_only: req.query.veg_only === 'true',
      jain_only: req.query.jain_only === 'true',
      min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
      max_spice: req.query.max_spice ? Number(req.query.max_spice) : undefined,
      include_closed: req.query.include_closed === 'true',
      sort_by:
        req.query.sort_by === 'rating' || req.query.sort_by === 'eta' || req.query.sort_by === 'price'
          ? req.query.sort_by
          : 'relevance',
      limit: req.query.limit ? Number(req.query.limit) : 20,
    });
    res.json(result);
  });

  app.get('/api/restaurants/:id/menu', auth, (req: AuthedRequest, res) => {
    const result = getMenu(db, req.user!, {
      restaurant_id: String(req.params.id),
      query: typeof req.query.query === 'string' ? req.query.query : undefined,
      diet_safe_only: req.query.diet_safe_only === 'true',
      allergen_safe_only: req.query.allergen_safe_only === 'true',
      veg_only: req.query.veg_only === 'true',
      jain_only: req.query.jain_only === 'true',
      max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
      min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
      max_spice: req.query.max_spice ? Number(req.query.max_spice) : undefined,
    });
    res.json(result);
  });

  app.get('/api/cart', auth, (req: AuthedRequest, res) => {
    res.json(getCart(db, req.user!));
  });

  app.post('/api/cart/items', auth, (req: AuthedRequest, res) => {
    const schema = z.object({
      dish_id: z.string().min(1),
      quantity: z.number().int().min(1).max(50).optional().default(1),
      mode: z.enum(['add', 'set']).optional().default('add'),
      replace_cart: z.boolean().optional().default(false),
      note: z.string().max(200).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cart item payload', details: parsed.error.flatten() });
      return;
    }
    res.json(addToCart(db, req.user!, { ...parsed.data, source: 'rest.cart' }));
  });

  app.patch('/api/cart/items/:dishId', auth, (req: AuthedRequest, res) => {
    const qty = Number(req.body?.quantity);
    if (!Number.isFinite(qty)) {
      res.status(400).json({ error: 'Numeric quantity is required.' });
      return;
    }
    res.json(updateCartItemQuantity(db, req.user!, String(req.params.dishId), qty));
  });

  app.delete('/api/cart', auth, (req: AuthedRequest, res) => {
    res.json(clearCart(db, req.user!));
  });

  app.post('/api/orders/preview', auth, (req: AuthedRequest, res) => {
    const address = typeof req.body?.delivery_address === 'string' ? req.body.delivery_address : undefined;
    res.json(previewOrder(db, req.user!, address));
  });

  app.post('/api/orders', auth, (req: AuthedRequest, res) => {
    const schema = z.object({
      confirmation_id: z.string().min(1),
      high_value_confirmed: z.boolean().optional().default(false),
      delivery_address: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'place_order requires a valid confirmation_id from /api/orders/preview.',
        code: 'CONFIRMATION_REQUIRED',
      });
      return;
    }
    const order = placeOrder(db, req.user!, { ...parsed.data, source: 'rest.orders' });
    res.status(201).json(order);
  });

  app.get('/api/orders', auth, (req: AuthedRequest, res) => {
    res.json({ orders: listOrders(db, req.user!.id, 30) });
  });

  app.get('/api/orders/:id', auth, (req: AuthedRequest, res) => {
    res.json(getOrder(db, req.user!.id, String(req.params.id)));
  });

  app.post('/api/orders/:id/cancel', auth, (req: AuthedRequest, res) => {
    res.json(cancelOrder(db, req.user!.id, String(req.params.id)));
  });

  app.post('/api/orders/:id/advance', auth, (req: AuthedRequest, res) => {
    const existing = getOrder(db, req.user!.id, String(req.params.id));
    const updated = advanceOrderStatus(db, existing.id);
    res.json(updated);
  });

  // G3: Live order tracking SSE stream (per-user global stream)
  app.get('/api/events/stream', auth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    send('connected', { user_id: userId, at: new Date().toISOString() });

    const onOrderUpdate = (order: Order) => {
      if (order.user_id === userId) {
        send('order_update', order);
      }
    };
    orderEvents.on('order_update', onOrderUpdate);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 20_000);
    heartbeat.unref?.();

    req.on('close', () => {
      clearInterval(heartbeat);
      orderEvents.off('order_update', onOrderUpdate);
    });
  });

  app.get('/api/orders/:id/stream', auth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const order = getOrder(db, userId, String(req.params.id));
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: order_update\ndata: ${JSON.stringify(order)}\n\n`);

    const onOrderUpdate = (updated: Order) => {
      if (updated.user_id === userId && updated.id === order.id) {
        res.write(`event: order_update\ndata: ${JSON.stringify(updated)}\n\n`);
      }
    };
    orderEvents.on('order_update', onOrderUpdate);

    const heartbeat = setInterval(() => res.write(': ping\n\n'), 20_000);
    heartbeat.unref?.();

    req.on('close', () => {
      clearInterval(heartbeat);
      orderEvents.off('order_update', onOrderUpdate);
    });
  });

  // =========================================================
  // GENIE AGENT & STREAMING CHAT (M4 + G1 + G2)
  // =========================================================
  app.get('/api/genie/history', auth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare('SELECT id, role, content, metadata_json, created_at FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 100')
      .all(req.user!.id) as unknown as Array<{
      id: string;
      role: 'user' | 'assistant';
      content: string;
      metadata_json: string;
      created_at: string;
    }>;

    const messages: ChatMessage[] = rows.map((r) => {
      const meta = JSON.parse(r.metadata_json || '{}') as Partial<ChatMessage>;
      return {
        id: r.id,
        role: r.role,
        content: r.content,
        created_at: r.created_at,
        tool_calls: meta.tool_calls,
        preview: meta.preview,
        order: meta.order,
        restaurants: meta.restaurants,
        dishes: meta.dishes,
        clarifying: meta.clarifying,
        mode: meta.mode,
      };
    });
    res.json({ messages });
  });

  app.delete('/api/genie/history', auth, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  app.get('/api/genie/suggestions', auth, (req: AuthedRequest, res) => {
    const contextual = getContextualSuggestions(req.user!, process.env.WEATHER_MOOD);
    const preferences = getUserPreferences(db, req.user!);
    res.json({ ...contextual, preferences });
  });

  app.get('/api/guardrails/events', auth, (req: AuthedRequest, res) => {
    res.json({ events: getGuardrailEvents(db, req.user!.id, 40) });
  });

  app.post('/api/genie/chat', auth, async (req: AuthedRequest, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    const user = req.user!;
    const userMsgId = `msg_${crypto.randomBytes(6).toString('hex')}`;
    const userCreatedAt = new Date().toISOString();

    // Load recent conversation history for multi-turn context
    const rows = db
      .prepare('SELECT id, role, content, created_at FROM chat_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 16')
      .all(user.id) as unknown as ChatMessage[];
    const history = rows.reverse();

    db.prepare(
      'INSERT INTO chat_messages (id, user_id, role, content, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(userMsgId, user.id, 'user', message, '{}', userCreatedAt);

    // Stream SSE events for readable tool-call trace + streaming tokens + live cart update
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await runGenieAgent(db, user, message, history, {
        onToolCall: (evt) => sendEvent('tool_call', evt),
        onToolResult: (evt) => sendEvent('tool_result', evt),
        onToken: (chunk) => sendEvent('token', { text: chunk }),
      });

      const assistantMsgId = `msg_${crypto.randomBytes(6).toString('hex')}`;
      const assistantCreatedAt = new Date().toISOString();
      const meta = {
        tool_calls: result.toolCalls,
        preview: result.preview,
        order: result.order,
        restaurants: result.restaurants,
        dishes: result.dishes,
        clarifying: result.clarifying,
        mode: result.mode,
      };
      db.prepare(
        'INSERT INTO chat_messages (id, user_id, role, content, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(assistantMsgId, user.id, 'assistant', result.reply, JSON.stringify(meta), assistantCreatedAt);

      const cart = getCart(db, user);
      sendEvent('cart_update', cart);
      if (result.order) {
        sendEvent('order_update', result.order);
      }
      sendEvent('done', {
        message: {
          id: assistantMsgId,
          role: 'assistant',
          content: result.reply,
          created_at: assistantCreatedAt,
          ...meta,
        },
        cart,
      });
    } catch (err) {
      sendEvent('error', { message: err instanceof Error ? err.message : 'Agent error' });
    } finally {
      res.end();
    }
  });

  // =========================================================
  // BONUS: GROUP ORDERS (shared link)
  // =========================================================
  app.post('/api/group-orders', auth, (req: AuthedRequest, res) => {
    const group = createGroupOrder(db, req.user!, {
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      restaurant_id: typeof req.body?.restaurant_id === 'string' ? req.body.restaurant_id : undefined,
    });
    res.status(201).json(group);
  });

  app.get('/api/group-orders/:code', (req, res) => {
    const group = getGroupOrder(db, String(req.params.code));
    // Also attach open restaurants & dishes for easy friend picking
    const hostCity = group.city;
    const restaurants = db
      .prepare('SELECT id, name, cuisine, rating, is_open FROM restaurants WHERE LOWER(city) = LOWER(?) AND is_open = 1 ORDER BY rating DESC LIMIT 12')
      .all(hostCity) as unknown as Array<{ id: string; name: string; cuisine: string; rating: number; is_open: number }>;
    const targetRestId = group.restaurant_id ?? restaurants[0]?.id;
    const dishes = targetRestId
      ? (db
          .prepare('SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, rating FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC LIMIT 16')
          .all(targetRestId) as unknown as Array<Record<string, unknown>>)
      : [];
    res.json({
      group,
      restaurants,
      dishes: dishes.map((d) => ({
        ...d,
        jain_friendly: d.jain_friendly === 1,
        allergens: JSON.parse(String(d.allergens_json || '[]')),
      })),
    });
  });

  app.post('/api/group-orders/:code/items', (req, res) => {
    const schema = z.object({
      member_name: z.string().min(1).max(60),
      dish_id: z.string().min(1),
      quantity: z.number().int().min(1).max(20).optional().default(1),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid group item payload', details: parsed.error.flatten() });
      return;
    }
    const group = addGroupOrderItem(db, String(req.params.code), parsed.data);
    res.status(201).json(group);
  });

  app.post('/api/group-orders/:code/import', auth, (req: AuthedRequest, res) => {
    const group = getGroupOrder(db, String(req.params.code));
    if (group.items.length === 0) {
      res.status(400).json({ error: 'Group order has no items yet.' });
      return;
    }
    const skipped: Array<{ dish_name: string; reason: string }> = [];
    for (const item of group.items) {
      try {
        addToCart(db, req.user!, {
          dish_id: item.dish_id,
          quantity: item.quantity,
          replace_cart: false,
          note: `For ${item.member_name}`,
          source: 'group_order.import',
        });
      } catch (err) {
        if (err instanceof CommerceError) {
          skipped.push({ dish_name: item.dish_name, reason: err.message });
        }
      }
    }
    res.json({ cart: getCart(db, req.user!), skipped });
  });

  // =========================================================
  // STREAMABLE HTTP MCP SERVER AT /mcp (M3)
  // =========================================================
  app.post('/mcp', (req, res) => {
    void mcp.handlePost(req, res);
  });
  app.get('/mcp', (req, res) => {
    void mcp.handleGet(req, res);
  });
  app.delete('/mcp', (req, res) => {
    void mcp.handleDelete(req, res);
  });

  // =========================================================
  // STATIC FRONTEND (production build)
  // =========================================================
  const webDist = path.join(resolveProjectRoot(), 'dist', 'web');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/mcp')) return next();
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  // Error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: err.message, code: err.code, details: err.details ?? null });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return { app, db, close: () => { stopAllOrderSimulations(); void mcp.closeAll(); } };
}

// Start server when executed directly
const isDirect =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isDirect) {
  const port = Number(process.env.PORT || 3001);
  const { app, close } = createApp();
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`🍛 Twiggy Genie server listening on http://localhost:${port}`);
    console.log(`🔌 MCP Streamable HTTP endpoint: http://localhost:${port}/mcp`);
    console.log(`🧪 Eval token contract: POST http://localhost:${port}/api/eval/token`);
  });

  const shutdown = () => {
    close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
