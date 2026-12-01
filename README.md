# DailyDrop

DailyDrop is an online storefront for curated gear and limited product drops. Customers can discover products, manage a cart, apply coupons, and place orders. Administrators use a dedicated console to manage the catalog, inventory, promotions, and order fulfillment.

## Project overview

The website is built as a React Progressive Web App (PWA) backed by a Node.js/Express API and PostgreSQL database. Supabase Auth handles customer and administrator accounts. Checkout totals and stock availability are calculated by the server, and the payment flow integrates with Maya's sandbox-hosted checkout.

The AI Finder recommends products from the active catalog. If Gemini is unavailable or not configured, it falls back to matching catalog products.

## Customer features

- Register, sign in, and keep a session using Supabase Auth.
- Browse, search, filter, sort, and view product details.
- Add products to a cart, adjust quantities, and see server-calculated totals and bundle discounts.
- Apply coupons and receive clear validation errors for invalid or ineligible codes.
- Check out through Maya's hosted sandbox payment page.
- View order status and receipts after checkout.
- Ask the AI Finder for product recommendations based on the available catalog.
- Install the PWA on supported desktop and mobile browsers. The app shell and static assets can be available offline after installation, but live catalog data, accounts, cart actions, AI, and checkout require an internet connection.

## Administrator features

- View an overview of paid orders, gross sales, pending orders, and catalog stock.
- Search the product catalog and adjust inventory with stock changes recorded by the backend.
- Update product image references.
- Create percentage or fixed-amount coupons with minimum-spend and usage limits, and review existing coupons.
- Review customer orders, reconcile pending payments with Maya, and manually record a payment as paid after verifying it with Maya.
- Move orders through fulfillment statuses: ready to ship, on delivery, and delivered.

## Additional features

- Checkout reserves stock transactionally to prevent two concurrent checkouts from purchasing the last unit.
- Checkout idempotency prevents retries from creating duplicate orders or payment sessions.
- Signed Maya webhooks are verified and deduplicated before an order's payment status is updated.
- The payment-provider abstraction keeps the Maya integration separate from order and checkout logic.
- The API includes OpenAPI/Swagger documentation and a Postman collection for manual testing.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React 19, Vite, CSS |
| PWA | `vite-plugin-pwa`, Workbox service worker |
| Backend | Node.js, Express |
| Database | PostgreSQL, `pg` |
| Authentication | Supabase Auth, bearer access tokens |
| Validation | Zod |
| Payments | Maya sandbox checkout and signed webhooks |
| AI | Google Gemini API with catalog-based fallback |
| API documentation | OpenAPI, Swagger UI, Postman |
| Testing | Jest, Supertest |

## Project structure

```text
DailyDrop/
├── backend/
│   ├── db/                 # Database schema and starter seed data
│   ├── scripts/            # Database setup and administrator provisioning
│   ├── src/
│   │   ├── config/         # Database, environment, and Supabase setup
│   │   ├── controllers/    # HTTP request handlers
│   │   ├── middleware/     # Authentication and error handling
│   │   ├── patterns/       # Payment providers and AI proxy
│   │   ├── routes/         # API route definitions
│   │   ├── services/       # Cart, checkout, AI, and order workflows
│   │   ├── app.js
│   │   └── server.js
│   ├── tests/              # Backend API and service tests
│   └── openapi.yaml        # API specification
├── frontend/
│   ├── public/
│   │   ├── products/       # Product images
│   │   └── PWA icons and favicon
│   ├── src/
│   │   ├── api/             # Frontend API client
│   │   ├── components/      # Storefront, admin, cart, and AI UI
│   │   ├── context/         # Shared user, cart, and store state
│   │   ├── App.jsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.jsx
│   ├── index.html
│   └── vite.config.js
├── postman/                # Postman collection and example environment
└── README.md
```

## Run locally

Requirements: Node.js 20.19+ or 22.12+, PostgreSQL 13+, and a Supabase project with Auth enabled.

1. Copy the example environment files if local versions do not already exist:

   ```powershell
   if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
   if (-not (Test-Path frontend\.env)) { Copy-Item frontend\.env.example frontend\.env }
   ```

2. Configure `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` in `backend\.env` using keys from the same Supabase project. The legacy names `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are also accepted. Keep the secret/service-role key on the server; never put it in the frontend. Add Maya sandbox credentials to test hosted payments. `GEMINI_API_KEY` is optional because the AI Finder has a catalog fallback.

3. Install dependencies and initialize a local development database:

   ```powershell
   npm --prefix backend ci
   npm --prefix backend run db:setup
   npm --prefix frontend ci
   ```

   The setup script creates the schema from [backend/db/schema.sql](backend/db/schema.sql) and inserts starter data, including the `DROP10` coupon, from [backend/db/seed.sql](backend/db/seed.sql). Seed inserts can be rerun and do not reset existing product stock. This is not a general migration tool; back up and review existing databases before using it. Do not run setup against production.

4. To create or reset a local administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend\.env`, then run:

   ```powershell
   npm --prefix backend run admin:create
   ```

5. Start the API and frontend in separate terminals:

   ```powershell
   npm --prefix backend run dev
   npm --prefix frontend run dev
   ```

The API listens on port 4000 by default. Swagger UI is available at `http://localhost:4000/api-docs`. Set the frontend's API address with `VITE_API_BASE_URL` in `frontend\.env`.

## API documentation and tests

Import [postman/collection.json](postman/collection.json) and [postman/environment.example.json](postman/environment.example.json) into Postman to exercise customer, catalog, cart, checkout, admin, webhook, and AI flows. Maya hosted checkout and signed webhook tests require sandbox credentials and provider configuration.

Run the project checks with:

```powershell
npm --prefix backend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

Backend integration tests need a disposable development/test `DATABASE_URL`; never point them at production. Never commit `.env` files or real provider credentials.

## Reliability and implementation notes

- Checkout recalculates totals on the server and reserves stock within a database transaction. Concurrent checkouts cannot both purchase the final unit.
- Checkout idempotency prevents retries from creating duplicate orders or payment sessions.
- The Maya webhook handler verifies the signed raw request, checks payment amount and currency, and deduplicates replayed events before updating an order.
- Payment providers are separated behind [PaymentProvider.js](backend/src/patterns/PaymentProvider.js) and selected by [PaymentProviderFactory.js](backend/src/patterns/PaymentProviderFactory.js).
- AI recommendations are validated against active catalog products. The server returns database product details and falls back to catalog matches when Gemini is unavailable or returns invalid data.