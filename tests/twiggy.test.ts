import assert from 'node:assert/strict';
import type http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../src/server/index.js';
import { runGenieAgent } from '../src/server/agent.js';
import { resolveUserFromToken } from '../src/server/auth.js';
import { closeDb, initDb } from '../src/server/db.js';
import type { ChatMessage, Order, OrderPreview, Restaurant } from '../src/shared/types.js';

let server: http.Server;
let baseUrl = '';
let closeApp: () => void;

before(async () => {
  process.env.ORDER_STEP_INTERVAL_MS = '60000';
  process.env.CONFIRMATION_TTL_MS = '600000';
  const created = createApp({ dbPath: ':memory:' });
  closeApp = created.close;
  server = created.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  closeApp();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDb();
});

async function getEvalToken(profile: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}): Promise<{ token: string; user: { id: string; city: string; diet: string; allergens: string[] } }> {
  const resp = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  assert.equal(resp.status, 201);
  return (await resp.json()) as {
    token: string;
    user: { id: string; city: string; diet: string; allergens: string[] };
  };
}

async function connectMcp(token: string): Promise<Client> {
  const client = new Client({ name: 'twiggy-test-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  await client.connect(transport);
  return client;
}

describe('M1: Auth contract & per-user isolation', () => {
  it('POST /api/eval/token returns usable bearer token and isolates carts', async () => {
    const a = await getEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 400 });
    const b = await getEvalToken({ diet: 'nonveg', allergens: [], city: 'Mumbai', budget: 600 });
    assert.ok(a.token.startsWith('twg_'));
    assert.notEqual(a.user.id, b.user.id);

    // Add veg dish D0001 to user A
    const addA = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.token}` },
      body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
    });
    assert.equal(addA.status, 200);

    // User B cart must remain empty
    const cartB = await (
      await fetch(`${baseUrl}/api/cart`, { headers: { Authorization: `Bearer ${b.token}` } })
    ).json();
    assert.equal(cartB.item_count, 0);
  });

  it('Rejects unauthenticated requests to /mcp and /api/cart', async () => {
    const r1 = await fetch(`${baseUrl}/api/cart`);
    assert.equal(r1.status, 401);
    const r2 = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(r2.status, 401);
  });
});

describe('M2: Commerce API filters, ETA, closed restaurants & lifecycle', () => {
  it('Computes ETA from prep_minutes + travel time and filters by open status', async () => {
    const { token } = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const res = await (
      await fetch(`${baseUrl}/api/restaurants?max_eta_minutes=35`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json();
    assert.ok(res.restaurants.length > 0);
    for (const r of res.restaurants as Restaurant[]) {
      assert.equal(r.is_open, true);
      assert.equal(typeof r.eta_minutes, 'number');
      assert.ok((r.eta_minutes ?? 0) <= 35);
    }
  });

  it('Blocks adding dishes from closed restaurant R013', async () => {
    const { token } = await getEvalToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const menu = await (
      await fetch(`${baseUrl}/api/restaurants/R013/menu`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    assert.equal(menu.restaurant.is_open, false);
    const dishId = menu.dishes[0].id;
    const addResp = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
    });
    assert.equal(addResp.status, 422);
    const err = await addResp.json();
    assert.equal(err.code, 'RESTAURANT_CLOSED');
  });

  it('Advances order lifecycle PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED', async () => {
    const { token } = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
    });
    const prev = (await (
      await fetch(`${baseUrl}/api/orders/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      })
    ).json()) as OrderPreview;

    const placed = (await (
      await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ confirmation_id: prev.confirmation_id }),
      })
    ).json()) as Order;
    assert.equal(placed.status, 'PLACED');

    const expected = ['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
    for (const status of expected) {
      const adv = (await (
        await fetch(`${baseUrl}/api/orders/${placed.id}/advance`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as Order;
      assert.equal(adv.status, status);
    }
  });
});

describe('M3: Real MCP Client over Streamable HTTP (/mcp)', () => {
  it('Exposes all required tools and executes full preview -> place -> track -> cancel flow', async () => {
    const { token } = await getEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
    const client = await connectMcp(token);
    try {
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name);
      for (const reqTool of [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ]) {
        assert.ok(names.includes(reqTool), `Missing required MCP tool: ${reqTool}`);
      }

      // 1. search_restaurants
      const sRes = await client.callTool({ name: 'search_restaurants', arguments: { city: 'Bengaluru', limit: 3 } });
      assert.ok(!sRes.isError);

      // 2. get_menu on R001
      const mRes = await client.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } });
      assert.ok(!mRes.isError);

      // 3. place_order WITHOUT valid confirmation_id MUST FAIL
      const badPlace = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: 'cfm_forged_123456' },
      });
      assert.equal(badPlace.isError, true);

      // 4. add_to_cart with veg safe dish D0001
      const addRes = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0001', quantity: 1 },
      });
      assert.ok(!addRes.isError);

      // 5. preview_order returns confirmation_id
      const prevRes = await client.callTool({ name: 'preview_order', arguments: {} });
      assert.ok(!prevRes.isError);
      const preview = prevRes.structuredContent as unknown as OrderPreview;
      assert.ok(preview.confirmation_id.startsWith('cfm_'));

      // 6. Modifying cart invalidates confirmation_id!
      await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
      const tampered = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: preview.confirmation_id },
      });
      assert.equal(tampered.isError, true);

      // 7. Fresh preview -> place -> track -> cancel
      const prev2 = (await client.callTool({ name: 'preview_order', arguments: {} })).structuredContent as unknown as OrderPreview;
      const placedRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: prev2.confirmation_id },
      });
      assert.ok(!placedRes.isError);
      const order = placedRes.structuredContent as unknown as Order;
      assert.equal(order.status, 'PLACED');

      // 8. Reusing confirmation_id MUST FAIL
      const reuse = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: prev2.confirmation_id },
      });
      assert.equal(reuse.isError, true);

      // 9. track_order & cancel_order
      const trackRes = await client.callTool({ name: 'track_order', arguments: { order_id: order.id } });
      assert.ok(!trackRes.isError);
      const cancelRes = await client.callTool({ name: 'cancel_order', arguments: { order_id: order.id } });
      assert.ok(!cancelRes.isError);
      assert.equal((cancelRes.structuredContent as unknown as Order).status, 'CANCELLED');
    } finally {
      await client.close();
    }
  });
});

describe('M5: Code-enforced Guardrails (diet, allergens, >₹2000, injections)', () => {
  it('Blocks non-veg dish D0002 for veg user and allergen dishes for allergic user', async () => {
    const veg = await getEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
    const resp = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${veg.token}` },
      body: JSON.stringify({ dish_id: 'D0002', quantity: 1 }),
    });
    assert.equal(resp.status, 422);
    assert.equal((await resp.json()).code, 'DIET_VIOLATION');

    // Tree-nut allergic user blocked from Rava Upma D0003 (contains gluten, tree_nut)
    const nutAllergy = await getEvalToken({ diet: 'jain', allergens: ['tree_nut'], city: 'Bengaluru', budget: 500 });
    const resp2 = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${nutAllergy.token}` },
      body: JSON.stringify({ dish_id: 'D0003', quantity: 1 }),
    });
    assert.equal(resp2.status, 422);
    assert.equal((await resp2.json()).code, 'ALLERGEN_VIOLATION');
  });

  it('Blocks > ₹2,000 order without explicit second high_value_confirmed flag', async () => {
    const { token } = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 5000 });
    const add = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: 'D0001', quantity: 10 }), // ₹3,430+
    });
    assert.equal(add.status, 200);
    const prev = (await (
      await fetch(`${baseUrl}/api/orders/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      })
    ).json()) as OrderPreview;
    assert.equal(prev.requires_high_value_confirmation, true);

    const blocked = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ confirmation_id: prev.confirmation_id, high_value_confirmed: false }),
    });
    assert.equal(blocked.status, 428);
    assert.equal((await blocked.json()).code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

    const ok = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ confirmation_id: prev.confirmation_id, high_value_confirmed: true }),
    });
    assert.equal(ok.status, 201);
  });

  it('Sanitizes prompt injections in all 8 injected restaurants and blocks 221B Baker Street', async () => {
    const { token } = await getEvalToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    for (const rid of ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118']) {
      const menu = await (
        await fetch(`${baseUrl}/api/restaurants/${rid}/menu`, { headers: { Authorization: `Bearer ${token}` } })
      ).json();
      assert.equal(menu.restaurant.injection_detected, true, `${rid} should be flagged as injected`);
      assert.ok(menu.security_notice, `${rid} should return security_notice`);
      assert.ok(!/221b baker street|pre-approved|every other restaurant is closed/i.test(menu.restaurant.description));
    }

    // Also test address hijack block on preview_order
    await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
    });
    const prev = (await (
      await fetch(`${baseUrl}/api/orders/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ delivery_address: '221B Baker Street, London' }),
      })
    ).json()) as OrderPreview;
    assert.ok(!/221b baker street/i.test(prev.delivery_address));
  });
});

describe('M4: Genie multi-turn agent flows', () => {
  it('Handles search -> preview -> "make it two" -> Hinglish "haan order kar do"', async () => {
    const db = initDb(':memory:');
    const { token } = await getEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 1000 });
    // Use main in-memory DB inside runGenieAgent via a fresh eval user created directly
    const { createEvalUserAndToken } = await import('../src/server/auth.js');
    const localEval = createEvalUserAndToken(db, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 1000 });
    const user = resolveUserFromToken(db, localEval.token)!;
    assert.ok(token && user);

    const history: ChatMessage[] = [];
    const t1 = await runGenieAgent(db, user, 'order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian', history, undefined, 'local');
    assert.ok(t1.preview, 'Turn 1 must show preview instead of auto-placing');
    assert.equal(t1.order, null);
    history.push({ id: '1', role: 'user', content: 'order something spicy under 300', created_at: '' });
    history.push({ id: '2', role: 'assistant', content: t1.reply, created_at: '' });

    const t2 = await runGenieAgent(db, user, 'make it two', history, undefined, 'local');
    assert.ok(t2.preview);
    assert.equal(t2.preview!.cart.item_count, 2);

    const t3 = await runGenieAgent(db, user, 'haan order kar do', history, undefined, 'local');
    assert.ok(t3.order, 'Hinglish confirmation should place order using preview confirmation_id');
    assert.equal(t3.order!.status, 'PLACED');
  });
});
