# 🍕 PizzaHub — API

The REST API powering **PizzaHub**, a premium pizza ordering marketplace. Built with Node.js, Express 5, MongoDB and Better Auth, with Stripe subscriptions and ImgBB image uploads.

> The Next.js client lives in the companion [`pizzahub-client`](../pizzahub-client) repository.

## 🔗 Links

| | URL |
| --- | --- |
| API | https://pizzahub-server-ruddy.vercel.app |
| Live site | https://pizzahub-client-seven-liard.vercel.app |
| Client repository | https://github.com/UK-Biswas/pizzahub-client |
| Server repository | https://github.com/UK-Biswas/pizzahub-server |

---

## ✨ What this API does

- Email/password and Google sign in via **Better Auth** (sessions + JWT)
- Role-based access control for **customer**, **vendor** and **admin**
- Public menu browsing with search, filters, sorting, pagination and reviews
- Customer ordering with delivery details, cancellation and status history
- Vendor menu CRUD, availability toggles, order acceptance and analytics
- Free plan enforcement (3 active menu items) and **Premium** upgrades via Stripe
- Admin user blocking, menu moderation, platform stats and transaction ledger
- Image uploads proxied to **ImgBB**
- All business data stored in **MongoDB** — no static or demo data is required at runtime

---

## 🧱 Tech stack

| Layer | Technology |
| --- | --- |
| Runtime | Node.js 20+ (ES Modules) |
| Framework | Express 5 |
| Database | MongoDB (official driver) |
| Auth | Better Auth (`bearer`, `jwt` plugins, MongoDB adapter) |
| Payments | Stripe Checkout + webhooks |
| Images | ImgBB API via Multer |
| Validation | Hand-written validators with typed `HttpError`s |
| JWT verification | `jose` remote JWKS |

---

## 🗂️ Project structure

```
index.js                    # Express app, CORS, Stripe webhook, routers
scripts/
└── seed.js                 # Creates collections, indexes, admin; optional demo data
src/
├── config/env.js           # Typed environment configuration
├── db/mongo.js             # MongoDB client, collections, indexes
├── lib/auth.js             # Better Auth configuration
├── middleware/auth.js      # JWT/role guards, errors, plan checks
├── routes/
│   ├── admin.js            # Admin analytics and moderation
│   ├── me.js               # Current profile
│   ├── menu.js             # Public menu + reviews
│   ├── orders.js           # Customer orders
│   ├── subscription.js     # Stripe checkout/status/webhook
│   ├── upload.js           # ImgBB upload endpoint
│   └── vendor.js           # Vendor menu, orders, stats
└── utils/                  # Validation, order hydration, serializers
```

---

## 🚀 Getting started

### 1. Requirements

- Node.js 20+
- npm 10+
- A MongoDB database (local `mongodb://127.0.0.1:27017` or MongoDB Atlas)

### 2. Install

```bash
npm install
```

### 3. Environment

Copy `.env.example` to `.env` and fill in the values:

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | no | API port (default `5000`) |
| `CLIENT_URL` | yes | Public origin of the Next.js client, e.g. `http://localhost:3000` |
| `BETTER_AUTH_URL` | yes | Auth origin — use the **client** origin so OAuth callbacks are proxied |
| `BETTER_AUTH_SECRET` | yes | Random 32+ character secret |
| `MONGODB_URI` | yes | MongoDB connection string |
| `MONGODB_DB` | no | Database name (default `pizzahub`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | Enable Google sign in |
| `STRIPE_SECRET_KEY` | for Premium | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | for Premium | Stripe webhook signing secret |
| `STRIPE_PREMIUM_PRICE_ID` | for Premium | Recurring Stripe price for the Premium plan |
| `PREMIUM_CURRENCY` / `PREMIUM_AMOUNT` | no | Display amount/currency (defaults `usd` / `999`) |
| `IMGBB_API_KEY` | for uploads | ImgBB API key |
| `JWT_ISSUER` / `JWT_AUDIENCE` | no | JWT claims (defaults `pizzahub` / `pizzahub-api`) |
| `INTERNAL_API_URL` | no | URL used to read the API's own JWKS (default `http://127.0.0.1:PORT`) |
| `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | for setup | First admin account |

Google OAuth authorized redirect URI:

```
http://localhost:3000/api/auth/callback/google
```

### 4. Set up the database

```bash
npm run setup
```

This connects to MongoDB, creates every required collection (`user`, `session`, `account`, `verification`, `menuItems`, `orders`, `transactions`), builds indexes and creates the admin account from `ADMIN_EMAIL` / `ADMIN_PASSWORD`. **No placeholder business data is inserted.**

For a local demo marketplace (demo vendors, menu items, orders and a transaction), opt in explicitly:

```bash
# PowerShell
$env:SEED_DEMO_DATA="true"; npm run seed

# macOS / Linux
SEED_DEMO_DATA=true npm run seed
```

### 5. Run

```bash
npm run dev    # nodemon
npm run start  # production
```

The API starts on `http://localhost:5000`. Health check: `GET /api/health`.

---

## 🔐 Authentication flow

1. The client signs in through Better Auth at `/api/auth/*`, proxied by Next.js to this API.
2. The API issues a session cookie **and** a bearer token (Better Auth `bearer` plugin).
3. The client exchanges the session for a short-lived JWT at `GET /api/auth/token`.
4. Business endpoints receive `Authorization: Bearer <jwt>`.
5. The JWT is verified against the API's own JWKS (`/api/auth/jwks`) using `jose`, then the user is loaded from MongoDB to check role and block status.

Public sign-up only allows the `vendor` and `customer` roles. Admin accounts are created exclusively by the setup script.

---

## 📚 API overview

### Public

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `GET` | `/api/menu` | Paginated menu (`search`, `category`, `location`, `minPrice`, `maxPrice`, `sort`) |
| `GET` | `/api/menu/:id` | Item details + related items |
| `GET` | `/api/menu/categories` | Categories with counts |
| `GET` | `/api/menu/locations` | Available locations |
| `GET` | `/api/menu/featured` | Featured items (Premium vendors first) |
| `GET` | `/api/menu/:id/reviews` | Reviews for an item |
| `POST` | `/api/menu/:id/reviews` | Review an item (customer, accepted order, once per item) |
| `GET` | `/api/menu/vendor/:vendorId` | Public vendor summary |

### Authenticated

| Method | Route | Role | Description |
| --- | --- | --- | --- |
| `GET` | `/api/me` | any | Current profile |
| `PATCH` | `/api/me` | any | Update name / business name / image |
| `GET` | `/api/orders/stats` | customer | Order stats + 6-month series |
| `GET` | `/api/orders/mine` | customer | Order history |
| `GET` | `/api/orders/:id` | owner/vendor/admin | Order details |
| `POST` | `/api/orders` | customer | Place an order |
| `PATCH` | `/api/orders/:id/cancel` | customer | Cancel a pending order |
| `GET` | `/api/vendor/stats` | vendor | Menu and order analytics |
| `GET` | `/api/vendor/meta` | vendor | Categories for the item form |
| `GET` | `/api/vendor/menu` | vendor | Own menu |
| `POST` | `/api/vendor/menu` | vendor | Create item (Free plan limit enforced) |
| `PATCH` | `/api/vendor/menu/:id` | vendor | Edit item |
| `PATCH` | `/api/vendor/menu/:id/availability` | vendor | Toggle availability |
| `DELETE` | `/api/vendor/menu/:id` | vendor | Delete item |
| `GET` | `/api/vendor/orders` | vendor | Incoming orders |
| `PATCH` | `/api/vendor/orders/:id` | vendor | Accept or reject (`action: "accept" \| "reject"`) |
| `GET` | `/api/subscription/status` | vendor | Plan + billing history |
| `POST` | `/api/subscription/checkout` | vendor | Create Stripe Checkout session |
| `GET` | `/api/subscription/checkout/:sessionId` | vendor | Verify a checkout session |
| `POST` | `/api/upload` | vendor/admin | Upload an image (`multipart/form-data`, field `image`) |
| `POST` | `/api/stripe/webhook` | Stripe | Subscription lifecycle webhook |

### Admin

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/admin/stats` | Platform stats + 6-month order series |
| `GET` | `/api/admin/users` | Search users (`search`, `role`, pagination) |
| `PATCH` | `/api/admin/users/:id/block` | Block/unblock a user |
| `GET` | `/api/admin/menu` | Moderate menu (`status`, `search`, pagination) |
| `PATCH` | `/api/admin/menu/:id/status` | Approve/reject an item |
| `DELETE` | `/api/admin/menu/:id` | Delete an item |
| `GET` | `/api/admin/transactions` | Transaction ledger |

---

## 🗄️ Data model

| Collection | Purpose |
| --- | --- |
| `user` | Accounts with `role`, `isBlocked`, `businessName`, `subscriptionPlan`, `subscriptionExpiresAt` |
| `session`, `account`, `verification` | Better Auth managed |
| `menuItems` | Dishes (images, price, category, location, status, embedded reviews) |
| `orders` | Customer orders with delivery details and status |
| `transactions` | Stripe subscription payments |

Business records use string UUID `_id`s so they can be joined with Better Auth user ids.

---

## 💳 Stripe setup

1. Create a recurring **Price** in Stripe for the Premium plan and set `STRIPE_PREMIUM_PRICE_ID`.
2. Add a webhook endpoint pointing to `POST /api/stripe/webhook` with these events:
   - `checkout.session.completed`
   - `invoice.payment_succeeded`
   - `invoice.payment_failed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
3. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.

Premium lasts 30 days per payment, lifts the 3-item limit and gives featured placement plus a Premium badge.

When `STRIPE_WEBHOOK_SECRET` is set, **Premium is activated only by a verified
webhook event** (`checkout.session.completed`, renewals, cancellations and
expiry). The direct session lookup in `GET /api/subscription/checkout/:sessionId`
is only used as a local-development fallback when no webhook secret is configured;
it still verifies the session with Stripe and never trusts the browser redirect.

---

## ☁️ Deployment (Render)

### Vercel (current deployment)

The API runs on Vercel as a Node function. Use these production values:

```env
NODE_ENV=production
CLIENT_URL=https://pizzahub-client-seven-liard.vercel.app
BETTER_AUTH_URL=https://pizzahub-client-seven-liard.vercel.app
INTERNAL_API_URL=https://pizzahub-server-ruddy.vercel.app
```

- `BETTER_AUTH_URL` is the **client** origin because Google redirects through the
  proxied `/api/auth/callback/google` route.
- `INTERNAL_API_URL` must be the **public API** origin. Leaving it as
  `http://127.0.0.1:5000` makes JWKS verification depend on localhost inside the
  function and breaks intermittently on cold starts.
- `CLIENT_URL` must be the deployed client origin; it is used for CORS and for
  Stripe success/cancel redirects.
- The Vercel **client** project also needs `API_URL` and `NEXT_PUBLIC_APP_URL`.
  The client rewrites `/api/*` to `API_URL` at build time, so redeploy the client
  after changing it.

Google OAuth authorized redirect URIs (Google Cloud Console → APIs & Services →
Credentials → your **Web application** OAuth 2.0 Client → Authorized redirect URIs):

```
http://localhost:3000/api/auth/callback/google                              # development
https://pizzahub-client-seven-liard.vercel.app/api/auth/callback/google      # production
```

The values must match exactly: `https` (not `http`), no trailing slash and no
port on the production host. Registering only the site origin
(`https://your-client.vercel.app/`) does **not** authorize the callback path:
Google compares the complete redirect URI, including `/api/auth/callback/google`.
If the OAuth client is a **Desktop app** instead of a **Web application**,
Google rejects every `https` redirect URI with `redirect_uri_mismatch` even if
the URI is listed.

Verify what Google currently accepts:

```bash
npm run check:oauth
npm run check:oauth -- https://pizzahub-client-seven-liard.vercel.app
```

#### Troubleshooting: `Error 400: redirect_uri_mismatch`

This error is rendered by Google before the request ever reaches PizzaHub, which
means the OAuth client does not have the exact redirect URI that Better Auth
generated. The API logs the generated value on boot:

```
Google OAuth redirect URI: https://<client-origin>/api/auth/callback/google
```

Fix it by registering that exact URI on the OAuth client whose **Client ID**
matches `GOOGLE_CLIENT_ID` in the Vercel project, saving, then retrying after a
few minutes (Google can take a while to propagate client changes). Use an
incognito window to rule out a stale consent screen.

### Render / Railway (alternative)

- Build command: `npm install`
- Start command: `npm start`
- Set every environment variable from the table above.
- Use `CLIENT_URL` and `BETTER_AUTH_URL` = your deployed client origin.
- Set `INTERNAL_API_URL` to the deployed API origin so JWKS verification works.
- Add the production Google callback and Stripe webhook URLs.

---

## 🧪 Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start with nodemon |
| `npm run start` | Start production server |
| `npm run setup` | Create collections, indexes and the admin account |
| `npm run seed` | Same as setup, plus demo data when `SEED_DEMO_DATA=true` |
| `npm run check:oauth` | Verify Google accepts the OAuth redirect URI for an origin |

---

## 🧩 Challenge requirements

### 1. Advanced search and sorting

`GET /api/menu` accepts `search`, `category`, `location`, `minPrice`, `maxPrice`,
`sort` and `page`. `menu.js` validates the category, escapes the search term and
builds a MongoDB aggregation pipeline (`$match` → price filter → `$sort` →
`$skip`/`$limit`). Supported sorts are `price_asc`, `price_desc`, `rating`,
`name_asc` and `newest`; Premium vendors are ranked first for featured placement.
`GET /api/menu/locations` and `GET /api/menu/categories` supply the filter values.

### 2. JWT verification middleware

1. Better Auth issues a session cookie and bearer token.
2. `GET /api/auth/token` exchanges the session for a short-lived JWT.
3. `requireAuth` (`src/middleware/auth.js`) verifies signature, issuer and
   audience with `jose` against the API's remote JWKS, then reloads the user from
   MongoDB and rejects blocked accounts with **403**.
4. `requireRole(...)` enforces Admin/Vendor/Customer access on protected routers;
   handlers re-check resource ownership before updates and deletes.
5. Missing, invalid or expired tokens return **401**.

### 3. Professional API design

Consistent `HttpError` responses, hand-written server-side validators, MongoDB
indexes for search/order queries, hydration helpers that join users and menu
items safely, and a typed environment configuration that never exposes secrets
to the client.

---

## 📄 License

Built for the PizzaHub assignment. Free to use and adapt.
