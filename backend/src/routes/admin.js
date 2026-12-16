import { Router } from 'express';
import { desc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { formatProfile, requireAdmin } from '../middleware/auth.js';

const router = Router();
const VALID_ROLES = new Set(['user', 'admin']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.use(requireAdmin);

/**
 * GET /api/admin/overview
 * Returns platform-wide metrics and all user profiles with aggregated sales stats.
 */
router.get('/overview', async (_req, res) => {
  try {
    const [profileRows, salesAggRows] = await Promise.all([
      db.select().from(schema.profiles).orderBy(desc(schema.profiles.createdAt)),
      db
        .select({
          userId: schema.sales.userId,
          salesCount: sql`count(*)::int`,
          revenue: sql`coalesce(sum(${schema.sales.price} * ${schema.sales.qty}), 0)::double precision`,
          profit: sql`coalesce(sum((${schema.sales.price} - ${schema.sales.cost}) * ${schema.sales.qty}), 0)::double precision`,
        })
        .from(schema.sales)
        .groupBy(schema.sales.userId),
    ]);

    const aggByUser = new Map(salesAggRows.map((row) => [row.userId, row]));

    let totalAdmins = 0;
    let totalSales = 0;
    let totalRevenue = 0;
    let totalProfit = 0;

    const users = profileRows.map((p) => {
      const agg = aggByUser.get(p.id);
      const salesCount = Number(agg?.salesCount || 0);
      const revenue = Number(agg?.revenue || 0);
      const profit = Number(agg?.profit || 0);
      const role = p.role || 'user';

      if (role === 'admin') totalAdmins += 1;
      totalSales += salesCount;
      totalRevenue += revenue;
      totalProfit += profit;

      return {
        id: p.id,
        email: p.email,
        username: p.username,
        role,
        businessType: p.businessType || '',
        createdAt: p.createdAt,
        salesCount,
        revenue,
        profit,
      };
    });

    res.json({
      stats: {
        totalUsers: users.length,
        totalAdmins,
        totalSales,
        totalRevenue,
        totalProfit,
      },
      users,
    });
  } catch (err) {
    console.error('[BizFlow] GET /api/admin/overview error:', err);
    res.status(500).json({ error: 'Failed to load admin overview' });
  }
});

/**
 * PATCH /api/admin/users/:id/role
 * Promotes or demotes a user between 'user' and 'admin'.
 */
router.patch('/users/:id/role', async (req, res) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const role = String(req.body?.role || '').trim().toLowerCase();

    if (!UUID_RE.test(targetId)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    if (!VALID_ROLES.has(role)) {
      return res.status(400).json({ error: "Role must be 'user' or 'admin'." });
    }
    if (targetId === req.profile.id && role !== 'admin') {
      return res.status(400).json({ error: 'You cannot remove your own admin role.' });
    }

    const updated = await db
      .update(schema.profiles)
      .set({ role, updatedAt: new Date() })
      .where(eq(schema.profiles.id, targetId))
      .returning();

    if (!updated.length) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({ user: formatProfile(updated[0]) });
  } catch (err) {
    console.error('[BizFlow] PATCH /api/admin/users/:id/role error:', err);
    res.status(500).json({ error: 'Failed to update user role' });
  }
});

export default router;
