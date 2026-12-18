import {
  pgTable,
  uuid,
  text,
  serial,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  username: text('username').notNull(),
  businessName: text('business_name').notNull().default(''),
  role: text('role').notNull().default('user'),
  accessStatus: text('access_status').notNull().default('trial'),
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  businessType: text('business_type').notNull().default(''),
  lastView: text('last_view').notNull().default('dashboard'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const sales = pgTable(
  'sales',
  {
    id: serial('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    price: doublePrecision('price').notNull(),
    cost: doublePrecision('cost').notNull().default(0),
    qty: integer('qty').notNull().default(1),
    soldAt: timestamp('sold_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('sales_user_sold_idx').on(table.userId, table.soldAt)]
);

export const calculatorConfigs = pgTable('calculator_configs', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  materials: jsonb('materials').notNull().default([]),
  settings: jsonb('settings').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const whatsappConfigs = pgTable('whatsapp_configs', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  phoneNumberId: text('phone_number_id').notNull().unique(),
  wabaId: text('waba_id').notNull().default(''),
  displayPhone: text('display_phone').notNull().default(''),
  accessTokenEnc: text('access_token_enc').notNull(),
  upiId: text('upi_id').notNull().default(''),
  upiName: text('upi_name').notNull().default(''),
  greeting: text('greeting').notNull().default(''),
  isConnected: boolean('is_connected').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const whatsappMessages = pgTable(
  'whatsapp_messages',
  {
    id: serial('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    customerPhone: text('customer_phone').notNull(),
    customerName: text('customer_name').notNull().default(''),
    direction: text('direction').notNull().default('in'),
    msgType: text('msg_type').notNull().default('text'),
    body: text('body').notNull(),
    waMessageId: text('wa_message_id').unique(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('wa_msgs_user_received_idx').on(table.userId, table.receivedAt),
    index('wa_msgs_user_phone_idx').on(table.userId, table.customerPhone),
  ]
);
