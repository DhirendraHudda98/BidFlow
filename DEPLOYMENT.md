# BidFlow Deployment Guide (No Docker)

BidFlow deploys as three stateless/managed components:
1. **MongoDB Atlas** (Database)
2. **Upstash Redis** (Socket.IO Adapter + BullMQ + Rate Limiting)
3. **Render or Railway** (Two Node services from the same repo: API server + BullMQ worker)
4. **Vercel** (React + Vite Frontend)

---

## 1. MongoDB Atlas
1. Create a free M0 cluster on [MongoDB Atlas](https://www.mongodb.com/atlas).
2. Create a database user and allow network access (`0.0.0.0/0` or your Render/Railway outbound IPs).
3. Copy the connection string (`MONGO_URI`), e.g.:
   `mongodb+srv://<user>:<pass>@cluster.mongodb.net/bidflow?retryWrites=true&w=majority`

## 2. Upstash Redis
1. Create a Redis database on [Upstash](https://upstash.com/).
2. Copy the `rediss://default:<password>@<host>:<port>` URL (`REDIS_URL`).

## 3. Backend API & Worker (Render or Railway)
Deploy **two services** from the same Git repository (root directory `/`):

### Service A: API Server
- **Build Command:** `npm install && npm --prefix server install`
- **Start Command:** `npm run server` (or `node server/src/index.js`)
- **WebSockets:** Enabled (default on Render/Railway)
- **Environment Variables:**
  - `NODE_ENV=production`
  - `PORT=5000`
  - `MONGO_URI=<atlas-uri>`
  - `REDIS_URL=<upstash-rediss-url>`
  - `JWT_SECRET=<random-32-char-secret>`
  - `JWT_REFRESH_SECRET=<random-32-char-secret>`
  - `CLIENT_URL=https://<your-vercel-domain>.vercel.app`
  - Optional: `CLOUDINARY_*`, `SMTP_*`

### Service B: BullMQ Worker
- **Build Command:** `npm install && npm --prefix server install`
- **Start Command:** `npm run worker`
- **Environment Variables:** Same `MONGO_URI`, `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CLIENT_URL`, `SMTP_*` as Service A.

## 4. Frontend (Vercel)
1. Import the repository in [Vercel](https://vercel.com/).
2. Set **Root Directory** to `client`.
3. **Build Command:** `npm run build`
4. **Output Directory:** `dist`
5. **Environment Variables:**
   - `VITE_API_URL=https://<your-api-service>.onrender.com/api`
   - `VITE_SOCKET_URL=https://<your-api-service>.onrender.com`
6. Deploy, then verify `CLIENT_URL` on Service A matches your Vercel URL.
