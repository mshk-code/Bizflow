import { Router } from 'express';
import { and, asc, eq } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { formatProfile, invalidateAuthCache, requireActiveAccess, requireAuth } from '../middleware/auth.js';

const router = Router();
const RESTORABLE_VIEWS = new Set(['dashboard', 'calculator', 'bill']);

function computeMonthly(saleRows) {
  const monthly = Array(12).fill(0);
  const now = new Date();
  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth();

  for (const s of saleRows) {
    const dt = s.soldAt ? new Date(s.soldAt) : now;
    const diff = (nowYear - dt.getUTCFullYear()) * 12 + (nowMonth - dt.getUTCMonth());
    if (diff >= 0 && diff < 12) {
      monthly[11 - diff] += Number(s.price) * Number(s.qty);
    }
  }
  return monthly;
}

async function getUserSalesAndMonthly(userId) {
  const rows = await db
    .select()
    .from(schema.sales)
    .where(eq(schema.sales.userId, userId))
    .orderBy(asc(schema.sales.soldAt), asc(schema.sales.id));

  return {
    sales: rows.map((r) => ({
      id: r.id,
      name: r.name,
      price: Number(r.price),
      cost: Number(r.cost),
      qty: Number(r.qty),
      soldAt: r.soldAt,
    })),
    monthly: computeMonthly(rows),
  };
}

router.use(requireAuth, requireActiveAccess);

router.get('/bootstrap', async (req, res) => {
  try {
    const [{ sales, monthly }, calcRows] = await Promise.all([
      getUserSalesAndMonthly(req.profile.id),
      db
        .select()
        .from(schema.calculatorConfigs)
        .where(eq(schema.calculatorConfigs.userId, req.profile.id))
        .limit(1),
    ]);

    const calc = calcRows[0]
      ? { mats: calcRows[0].materials, f: calcRows[0].settings }
      : null;

    res.json({
      user: formatProfile(req.profile),
      sales,
      monthly,
      calculator: calc,
    });
  } catch (err) {
    console.error('[BizFlow] GET /api/bootstrap error:', err);
    res.status(500).json({ error: 'Failed to load dashboard data' });
  }
});

router.patch('/profile', async (req, res) => {
  try {
    const updates = { updatedAt: new Date() };

    if (typeof req.body?.businessType === 'string') {
      const bt = req.body.businessType.trim();
      if (!bt) {
        return res.status(400).json({ error: 'Please choose your business type.' });
      }
      updates.businessType = bt.slice(0, 100);
    }

    if (typeof req.body?.lastView === 'string' && RESTORABLE_VIEWS.has(req.body.lastView)) {
      updates.lastView = req.body.lastView;
    }

    const updated = await db
      .update(schema.profiles)
      .set(updates)
      .where(eq(schema.profiles.id, req.profile.id))
      .returning();

    invalidateAuthCache(req.accessToken, req.profile.id);
    res.json({ user: formatProfile(updated[0]) });
  } catch (err) {
    console.error('[BizFlow] PATCH /api/profile error:', err);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

router.post('/sales', async (req, res) => {
  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [req.body];
    if (!rawItems.length || rawItems.length > 100) {
      return res.status(400).json({ error: 'Provide between 1 and 100 sale items per request.' });
    }

    const toInsert = [];
    for (const item of rawItems) {
      const name = String(item?.name || '').trim();
      const price = Number(item?.price);
      const cost = Number(item?.cost ?? 0);
      const qty = Math.round(Number(item?.qty ?? 1));

      if (
        !name ||
        !Number.isFinite(price) ||
        price <= 0 ||
        price > 1e9 ||
        !Number.isFinite(cost) ||
        cost < 0 ||
        cost > 1e9 ||
        !Number.isFinite(qty) ||
        qty <= 0 ||
        qty > 100000
      ) {
        return res.status(400).json({
          error: 'Each sale must have a valid name, price (0–1B), cost (>= 0), and qty (1–100,000).',
        });
      }

      toInsert.push({
        userId: req.profile.id,
        name: name.slice(0, 160),
        price,
        cost,
        qty,
      });
    }

    const inserted = await db.insert(schema.sales).values(toInsert).returning();
    const { sales, monthly } = await getUserSalesAndMonthly(req.profile.id);

    res.status(201).json({
      inserted: inserted.map((r) => ({
        id: r.id,
        name: r.name,
        price: Number(r.price),
        cost: Number(r.cost),
        qty: Number(r.qty),
        soldAt: r.soldAt,
      })),
      sales,
      monthly,
    });
  } catch (err) {
    console.error('[BizFlow] POST /api/sales error:', err);
    res.status(500).json({ error: 'Failed to save sale' });
  }
});

router.delete('/sales/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid sale id' });
    }

    const deleted = await db
      .delete(schema.sales)
      .where(and(eq(schema.sales.id, id), eq(schema.sales.userId, req.profile.id)))
      .returning();

    if (!deleted.length) {
      return res.status(404).json({ error: 'Sale not found' });
    }

    const { sales, monthly } = await getUserSalesAndMonthly(req.profile.id);
    res.json({ ok: true, sales, monthly });
  } catch (err) {
    console.error('[BizFlow] DELETE /api/sales/:id error:', err);
    res.status(500).json({ error: 'Failed to delete sale' });
  }
});

router.put('/calculator', async (req, res) => {
  try {
    const rawMats = Array.isArray(req.body?.mats) ? req.body.mats.slice(0, 100) : [];
    const mats = rawMats.map((m) => ({
      n: String(m?.n || '').slice(0, 120),
      p: Number.isFinite(Number(m?.p)) ? Math.max(0, Math.min(1e9, Number(m.p))) : 0,
      b: Number.isFinite(Number(m?.b)) ? Math.max(0, Math.min(1e7, Number(m.b))) : 0,
      u: Number.isFinite(Number(m?.u)) ? Math.max(0, Math.min(1e7, Number(m.u))) : '',
    }));

    const rawF = req.body?.f && typeof req.body.f === 'object' ? req.body.f : {};
    const f = {};
    for (const [k, v] of Object.entries(rawF)) {
      if (typeof k !== 'string' || k.length > 40) continue;
      if (typeof v === 'string') f[k] = v.slice(0, 100);
      else if (typeof v === 'number' && Number.isFinite(v)) f[k] = v;
      else if (typeof v === 'boolean') f[k] = v;
    }

    await db
      .insert(schema.calculatorConfigs)
      .values({
        userId: req.profile.id,
        materials: mats,
        settings: f,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.calculatorConfigs.userId,
        set: {
          materials: mats,
          settings: f,
          updatedAt: new Date(),
        },
      });

    res.json({ ok: true });
  } catch (err) {
    console.error('[BizFlow] PUT /api/calculator error:', err);
    res.status(500).json({ error: 'Failed to save calculator state' });
  }
});

export default router;
