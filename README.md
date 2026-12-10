# BizFlow — Supabase + Drizzle Setup

BizFlow is connected to **Supabase Auth** and **Supabase Postgres** via **Drizzle ORM** and an **Express** backend (`src/server.js`).

## 1. Prerequisites

- [Node.js](https://nodejs.org/) (v18 or newer)
- A [Supabase](https://supabase.com/) project

## 2. Environment Variables

Copy `.env.example` to `.env` and fill in your Supabase credentials:

```env
PORT=3000
APP_URL=http://localhost:3000
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
DATABASE_URL=postgresql://postgres.YOUR_PROJECT_REF:YOUR_DB_PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres
```

Where to find these in the Supabase Dashboard:
- `SUPABASE_URL` & `SUPABASE_ANON_KEY`: **Project Settings → API**
- `DATABASE_URL`: **Connect → Connection string (Transaction pooler / Session pooler)**

In **Authentication → URL Configuration**, add `http://localhost:3000` to **Redirect URLs** so password reset emails redirect back to the app.

## 3. Install & Push Drizzle Schema

```bash
npm install
npm run db:push
```

This creates the `profiles`, `sales`, and `calculator_configs` tables in your Supabase Postgres database.

## 4. Run the App

```bash
npm start
```

Open `http://localhost:3000` in your browser.
