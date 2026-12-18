import { createHmac, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { desc, eq, and } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { decryptSecret, encryptSecret } from '../lib/crypto.js';
import { requireActiveAccess, requireAuth } from '../middleware/auth.js';
import { securityAudit } from '../middleware/security.js';

const router = Router();

function cleanStr(val, maxLen) {
  return String(val || '')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function getWebhookUrl(req) {
  const host = req.get('host');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  return `${proto}://${host}/api/whatsapp/webhook`;
}

function verifyMetaSignature(req) {
  const appSecret = process.env.META_APP_SECRET || '';
  if (!appSecret) return true; // Skip only if META_APP_SECRET isn't configured yet
  const sigHeader = String(req.headers['x-hub-signature-256'] || '');
  if (!sigHeader.startsWith('sha256=') || !req.rawBody) return false;
  const expected =
    'sha256=' + createHmac('sha256', appSecret).update(req.rawBody).digest('hex');
  const a = Buffer.from(sigHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function extractMessageText(msg) {
  if (!msg) return '';
  if (msg.type === 'text') return String(msg.text?.body || '').slice(0, 2000);
  if (msg.type === 'button') return String(msg.button?.text || '[Button reply]').slice(0, 500);
  if (msg.type === 'interactive') {
    return String(
      msg.interactive?.button_reply?.title ||
        msg.interactive?.list_reply?.title ||
        '[Interactive reply]'
    ).slice(0, 500);
  }
  if (msg.type === 'image') return String(msg.image?.caption || '[Photo received]').slice(0, 500);
  if (msg.type === 'document') return String(msg.document?.caption || msg.document?.filename || '[Document received]').slice(0, 500);
  if (msg.type === 'audio') return '[Voice message received]';
  if (msg.type === 'location') return `[Location: ${msg.location?.name || 'Shared pin'}]`;
  return `[${msg.type || 'message'} received]`;
}

function sanitizeConfig(row, req) {
  if (!row) {
    return {
      isConnected: false,
      hasToken: false,
      phoneNumberId: '',
      wabaId: '',
      displayPhone: '',
      upiId: '',
      upiName: '',
      greeting: '',
      webhookUrl: getWebhookUrl(req),
    };
  }
  return {
    isConnected: Boolean(row.isConnected),
    hasToken: Boolean(row.accessTokenEnc),
    phoneNumberId: row.phoneNumberId || '',
    wabaId: row.wabaId || '',
    displayPhone: row.displayPhone || '',
    upiId: row.upiId || '',
    upiName: row.upiName || '',
    greeting: row.greeting || '',
    webhookUrl: getWebhookUrl(req),
  };
}

// ---------- PUBLIC META WEBHOOK (No requireAuth) ----------
router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN || '';

  if (mode === 'subscribe' && verifyToken && token === verifyToken) {
    return res.status(200).send(String(challenge || ''));
  }
  securityAudit('WA_WEBHOOK_VERIFY_FAILED', { mode: String(mode || '') });
  return res.sendStatus(403);
});

router.post('/webhook', async (req, res) => {
  if (!verifyMetaSignature(req)) {
    securityAudit('WA_WEBHOOK_BAD_SIGNATURE', {});
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  // Acknowledge quickly so Meta does not retry unnecessarily
  res.status(200).json({ received: true });

  try {
    if (!db) return;
    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        if (change?.field !== 'messages') continue;
        const value = change?.value || {};
        const phoneNumberId = String(value?.metadata?.phone_number_id || '').trim();
        const messages = Array.isArray(value?.messages) ? value.messages : [];
        if (!phoneNumberId || !messages.length) continue;

        const cfgRows = await db
          .select({ userId: schema.whatsappConfigs.userId })
          .from(schema.whatsappConfigs)
          .where(eq(schema.whatsappConfigs.phoneNumberId, phoneNumberId))
          .limit(1);

        if (!cfgRows.length) continue;
        const userId = cfgRows[0].userId;

        const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
        const nameByPhone = new Map(
          contacts.map((c) => [String(c?.wa_id || ''), cleanStr(c?.profile?.name || '', 120)])
        );

        for (const msg of messages) {
          const customerPhone = cleanStr(msg?.from || '', 30);
          const waMessageId = cleanStr(msg?.id || '', 160) || null;
          if (!customerPhone) continue;

          await db
            .insert(schema.whatsappMessages)
            .values({
              userId,
              customerPhone,
              customerName: nameByPhone.get(customerPhone) || '',
              direction: 'in',
              msgType: cleanStr(msg?.type || 'text', 30),
              body: extractMessageText(msg),
              waMessageId,
              receivedAt: msg?.timestamp
                ? new Date(Number(msg.timestamp) * 1000)
                : new Date(),
            })
            .onConflictDoNothing({ target: schema.whatsappMessages.waMessageId });
        }
      }
    }
  } catch (err) {
    console.error('[BizFlow] WhatsApp webhook error:', err);
  }
});

// ---------- AUTHENTICATED BUSINESS ENDPOINTS ----------
router.use(requireAuth, requireActiveAccess);

router.get('/config', async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(schema.whatsappConfigs)
      .where(eq(schema.whatsappConfigs.userId, req.profile.id))
      .limit(1);

    res.json({ config: sanitizeConfig(rows[0] || null, req) });
  } catch (err) {
    console.error('[BizFlow] GET /api/whatsapp/config error:', err);
    res.status(500).json({ error: 'Failed to load WhatsApp settings' });
  }
});

router.put('/config', async (req, res) => {
  try {
    const phoneNumberId = cleanStr(req.body?.phoneNumberId, 64);
    const wabaId = cleanStr(req.body?.wabaId, 64);
    const accessTokenRaw = String(req.body?.accessToken || '').trim();
    const upiId = cleanStr(req.body?.upiId, 120);
    const upiName = cleanStr(req.body?.upiName, 120);
    const greeting = cleanStr(req.body?.greeting, 500);

    if (!/^\d{5,32}$/.test(phoneNumberId)) {
      return res.status(400).json({ error: 'Enter a valid numeric Meta Phone Number ID.' });
    }

    // Prevent another user from claiming the same Phone Number ID
    const claimed = await db
      .select({ userId: schema.whatsappConfigs.userId })
      .from(schema.whatsappConfigs)
      .where(eq(schema.whatsappConfigs.phoneNumberId, phoneNumberId))
      .limit(1);

    if (claimed.length && claimed[0].userId !== req.profile.id) {
      return res.status(409).json({ error: 'This Phone Number ID is already connected to another account.' });
    }

    const existing = await db
      .select()
      .from(schema.whatsappConfigs)
      .where(eq(schema.whatsappConfigs.userId, req.profile.id))
      .limit(1);

    let accessTokenEnc = existing[0]?.accessTokenEnc || '';
    if (accessTokenRaw) {
      if (accessTokenRaw.length < 20 || accessTokenRaw.length > 2048) {
        return res.status(400).json({ error: 'Enter a valid Meta Permanent Access Token.' });
      }
      accessTokenEnc = encryptSecret(accessTokenRaw);
    }

    if (!accessTokenEnc) {
      return res.status(400).json({ error: 'Access Token is required for initial connection.' });
    }

    const saved = await db
      .insert(schema.whatsappConfigs)
      .values({
        userId: req.profile.id,
        phoneNumberId,
        wabaId,
        accessTokenEnc,
        upiId,
        upiName,
        greeting,
        isConnected: existing[0]?.phoneNumberId === phoneNumberId ? existing[0].isConnected : false,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.whatsappConfigs.userId,
        set: {
          phoneNumberId,
          wabaId,
          accessTokenEnc,
          upiId,
          upiName,
          greeting,
          updatedAt: new Date(),
        },
      })
      .returning();

    res.json({ config: sanitizeConfig(saved[0], req) });
  } catch (err) {
    console.error('[BizFlow] PUT /api/whatsapp/config error:', err);
    res.status(500).json({ error: err.message || 'Failed to save WhatsApp settings' });
  }
});

router.post('/test', async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(schema.whatsappConfigs)
      .where(eq(schema.whatsappConfigs.userId, req.profile.id))
      .limit(1);

    if (!rows.length) {
      return res.status(404).json({ error: 'Save your Phone Number ID and Access Token first.' });
    }

    const cfg = rows[0];
    const token = decryptSecret(cfg.accessTokenEnc);
    const metaRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.phoneNumberId)}?fields=display_phone_number,verified_name`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    const metaJson = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      await db
        .update(schema.whatsappConfigs)
        .set({ isConnected: false, updatedAt: new Date() })
        .where(eq(schema.whatsappConfigs.userId, req.profile.id));
      return res.status(400).json({
        error: metaJson?.error?.message || 'Meta API rejected the Phone Number ID or Access Token.',
      });
    }

    const displayPhone = cleanStr(metaJson.display_phone_number || '', 40);
    const updated = await db
      .update(schema.whatsappConfigs)
      .set({
        isConnected: true,
        displayPhone,
        updatedAt: new Date(),
      })
      .where(eq(schema.whatsappConfigs.userId, req.profile.id))
      .returning();

    res.json({
      ok: true,
      verifiedName: metaJson.verified_name || '',
      config: sanitizeConfig(updated[0], req),
    });
  } catch (err) {
    console.error('[BizFlow] POST /api/whatsapp/test error:', err);
    res.status(500).json({ error: err.message || 'Connection test failed' });
  }
});

router.get('/messages', async (req, res) => {
  try {
    const selectedPhone = cleanStr(req.query?.phone || '', 30);

    const allRows = await db
      .select({
        id: schema.whatsappMessages.id,
        customerPhone: schema.whatsappMessages.customerPhone,
        customerName: schema.whatsappMessages.customerName,
        direction: schema.whatsappMessages.direction,
        msgType: schema.whatsappMessages.msgType,
        body: schema.whatsappMessages.body,
        receivedAt: schema.whatsappMessages.receivedAt,
      })
      .from(schema.whatsappMessages)
      .where(eq(schema.whatsappMessages.userId, req.profile.id))
      .orderBy(desc(schema.whatsappMessages.receivedAt))
      .limit(200);

    const convMap = new Map();
    for (const m of allRows) {
      if (!convMap.has(m.customerPhone)) {
        convMap.set(m.customerPhone, {
          customerPhone: m.customerPhone,
          customerName: m.customerName || m.customerPhone,
          lastMessage: m.body,
          lastAt: m.receivedAt,
          count: 1,
        });
      } else {
        const c = convMap.get(m.customerPhone);
        c.count += 1;
        if (!c.customerName && m.customerName) c.customerName = m.customerName;
      }
    }

    const conversations = [...convMap.values()];
    const activePhone = selectedPhone || conversations[0]?.customerPhone || '';

    const messages = activePhone
      ? allRows
          .filter((m) => m.customerPhone === activePhone)
          .slice()
          .reverse()
      : [];

    res.json({ conversations, activePhone, messages });
  } catch (err) {
    console.error('[BizFlow] GET /api/whatsapp/messages error:', err);
    res.status(500).json({ error: 'Failed to load WhatsApp messages' });
  }
});

router.delete('/config', async (req, res) => {
  try {
    await db
      .delete(schema.whatsappConfigs)
      .where(eq(schema.whatsappConfigs.userId, req.profile.id));
    res.json({ ok: true, config: sanitizeConfig(null, req) });
  } catch (err) {
    console.error('[BizFlow] DELETE /api/whatsapp/config error:', err);
    res.status(500).json({ error: 'Failed to disconnect WhatsApp' });
  }
});

export default router;
