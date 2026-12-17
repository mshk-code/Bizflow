import {
  pgTable,
  uuid,
  text,
  serial,
  integer,
  doublePrecision,
  timestamp,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  username: text('username').notNull(),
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
