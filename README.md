# BizFlow — Separate Frontend & Vercel API (Supabase + Drizzle ORM)

BizFlow is split into two independent deployable folders:

- `backend/` — Express + Drizzle ORM + Supabase Auth API (ready for **Vercel Serverless** via `backend/api/index.js` and `backend/vercel.json`, or local `npm start`)
- `frontend/` — Static HTML/CSS/JS app (`index.html`, `style.css`, `script.js`, `config.js`, `logo.png`)

---

## 1. Deploy the Backend API on Vercel

1. Create a new Vercel project from this repo and set **Root Directory** to `backend`.
2. Add these **Environment Variables** in Vercel Project Settings:
   - `SUPABASE_URL` — from Supabase **Project Settings → API**
   - `SUPABASE_ANON_KEY` — publishable/anon key from Supabase **Project Settings → API**
   - `DATABASE_URL` — **Transaction pooler** connection string from Supabase **Connect**
   - `APP_URL` — your deployed frontend URL (e.g. `https://your-frontend.vercel.app`)
   - `CORS_ORIGIN` — comma-separated allowed frontend URLs (e.g. `https://your-frontend.vercel.app,http://localhost:5500`)
3. Deploy! Copy your deployed API URL (e.g. `https://bizflow-api.vercel.app`).
4. Verify by visiting `https://bizflow-api.vercel.app/api/health`.

---

## 2. Deploy the Frontend on Vercel

1. Update `frontend/config.js` with your deployed backend URL:
   ```js
   window.BIZFLOW_API_URL = 'https://bizflow-api.vercel.app';
   ```
2. Push to GitHub, create a second Vercel project from this repo, and set **Root Directory** to `frontend` (Framework Preset: **Other**).
3. In **Supabase Dashboard → Authentication → URL Configuration**, add your frontend URL (e.g. `https://your-frontend.vercel.app`) to **Redirect URLs** for password reset links.

---

## 3. Run Locally

### Backend (`http://localhost:3000`)
```powershell
cd backend
npm install
# Fill DATABASE_URL in backend/.env first
npm start
```

### Frontend (`http://localhost:5500`)
Serve `frontend/` with any static server (e.g. VS Code Live Server or `npx serve frontend`). When `window.BIZFLOW_API_URL` is empty on `localhost`, it automatically calls `http://localhost:3000`.

### Drizzle Schema Sync
Tables (`profiles`, `sales`, `calculator_configs`) are defined in `backend/src/db/schema.js`. If you change the schema later, run inside `backend/`:
```powershell
npm run db:push
```
