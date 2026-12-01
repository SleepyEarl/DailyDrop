# DailyDrop

DailyDrop is a React storefront backed by an Express/PostgreSQL API. The backend calculates cart and checkout totals, reserves stock in a database transaction, creates Maya sandbox checkout sessions, verifies signed payment webhooks, and validates AI recommendations against the product catalog.

## Run locally

Requirements: Node.js 20.19+ or 22.12+, PostgreSQL 13+, a PostgreSQL database URL, and a Supabase project with Auth enabled.

1. Copy the example environment files only if they do not already exist (preserve any existing local settings):

   ```powershell
   if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
   if (-not (Test-Path frontend\.env)) { Copy-Item frontend\.env.example frontend\.env }
   ```

2. Set `DATABASE_URL` to a local development database, and configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` in `backend\.env`. Keep the secret key server-side; never put it in frontend environment variables. Do not point the setup command at production. Add Maya sandbox credentials to test hosted payments; `GEMINI_API_KEY` is optional because the Finder has a catalog fallback.
3. Install dependencies and initialize the database without manually creating tables:

   ```powershell
   npm --prefix backend ci
   npm --prefix backend run db:setup
   npm --prefix frontend ci
   ```

   `db:setup` bootstraps a fresh database from [backend/db/schema.sql](backend/db/schema.sql) and inserts the starter catalog and `DROP10` coupon from [backend/db/seed.sql](backend/db/seed.sql). Seed inserts are safe to rerun and do not reset existing product stock. This is not a general migration tool for arbitrary existing schemas; review and back up an existing database before using it.

4. To provision or reset the local administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend\.env`, then run:

   ```powershell
   npm --prefix backend run admin:create
   ```

   This creates or updates the administrator in Supabase Auth and `public.users` with the same user ID. It never creates an administrator through public registration.

Existing accounts that still have a bcrypt password hash are migrated to Supabase Auth the first time they sign in with their existing password. The password is verified against the existing hash before a Supabase Auth account is created or updated.

5. Start the API and frontend in separate terminals:

   ```powershell
   npm --prefix backend run dev
   npm --prefix frontend run dev
   ```

The API listens on port 4000 by default. Swagger UI is at `http://localhost:4000/api-docs`. The frontend API URL is set in `frontend\.env` as `VITE_API_BASE_URL`.

Never commit `.env` files or real provider credentials. Use a disposable development database when running the integration tests.

## Acceptance walkthrough

Import [postman/collection.json](postman/collection.json) and [postman/environment.example.json](postman/environment.example.json) into Postman. Set the environment's admin email and password to the account provisioned above.

1. Run **Register Customer** (or **Sign In Customer**); Postman saves the Supabase access token.
2. Run **List Categories**, **Search and Filter Products**, and **Get Product Details**. The first matching product ID is saved for later requests.
3. Run **Add or Set Cart Quantity** and **Get Cart and Server-Calculated Total**. The response includes item line totals, subtotal, bundle discount, and estimated total.
4. Run **Reject an Invalid Coupon** after adding a cart item. It should return `422` and `INVALID_COUPON` without clearing the cart.
5. Run **Create Maya Sandbox Checkout** with valid Maya sandbox credentials and the seeded `DROP10` coupon. Open the returned `checkoutUrl` and complete the sandbox payment. The customer receipt is available on the success page and from **View receipt** in that customer's order list.
6. Retry **Replay Checkout with the Same Idempotency Key**. It returns the same order and checkout URL; it does not create another payment session or order.
7. Maya posts the signed webhook to `/api/v1/webhooks/maya`. To demonstrate deduplication, replay the exact same raw event body and signature/timestamp headers using the two requests in **Maya Webhook Replay**. The second response reports `deduplicated: true`. Do not edit the body after copying it; signatures are checked against the exact payload and a recent timestamp.
8. For the last-unit race check, use two customer accounts and add the same product to both carts while it has stock. Use the admin stock-adjustment endpoint to set that product to one remaining unit, then submit both checkout requests at nearly the same time with different idempotency keys. Exactly one checkout should succeed; the other should return `409 OUT_OF_STOCK`. The product row is locked with `FOR UPDATE` inside each checkout transaction, and the database rejects negative stock.
9. Run **Sign In Administrator**, then use the requests in **Administration** to manage products, stock, coupons, and order fulfillment. Reconcile checks Maya against the exact order reference and verifies amount/currency. An admin can also manually record payment as paid after checking it with Maya; this changes the order record and does not transfer funds to the admin. Progress paid orders through ready to ship, on delivery, and delivered.
10. Run **Find Grounded Product Recommendations**. With Gemini configured it returns catalog product IDs validated against current active stock. Without a key or when Gemini is unavailable, the response contains catalog matches and identifies itself as a fallback.

The Maya hosted checkout and actual signed webhook require the provider's sandbox credentials and delivery configuration. Other catalog, cart, coupon-validation, admin, and AI-fallback flows can be exercised locally.

## Implementation map

| Requirement | Implementation |
| --- | --- |
| Customer registration, Supabase sign-in, and refreshable sessions | [authControllers.js](backend/src/controllers/authControllers.js), [auth.js](backend/src/middleware/auth.js), [supabase.js](backend/src/config/supabase.js) |
| Product search, filters, and details | [productController.js](backend/src/controllers/productController.js), [productRoutes.js](backend/src/routes/productRoutes.js) |
| Cart totals and stock validation | [cartService.js](backend/src/services/cartService.js), [cartController.js](backend/src/controllers/cartController.js) |
| Coupon validation and checkout totals | [checkoutService.js](backend/src/services/checkoutService.js) |
| Stock reservation and checkout idempotency | [checkoutService.js](backend/src/services/checkoutService.js), [schema.sql](backend/db/schema.sql) |
| Payment-provider abstraction and factory | [PaymentProvider.js](backend/src/patterns/PaymentProvider.js), [PaymentProviderFactory.js](backend/src/patterns/PaymentProviderFactory.js) |
| Maya hosted checkout and signature verification | [MayaSandboxProvider.js](backend/src/patterns/MayaSandboxProvider.js), [app.js](backend/src/app.js) |
| Webhook replay protection and order transitions | [orderLifecycleService.js](backend/src/services/orderLifecycleService.js) |
| Admin catalog, stock, coupons, and orders | [adminRoutes.js](backend/src/routes/adminRoutes.js), [adminController.js](backend/src/controllers/adminController.js) |
| AI grounding, output validation, and fallback | [aiDiscoveryService.js](backend/src/services/aiDiscoveryService.js), [AiDiscoveryProxy.js](backend/src/patterns/AiDiscoveryProxy.js) |
| OpenAPI/Swagger and runnable Postman requests | [openapi.yaml](backend/openapi.yaml), [collection.json](postman/collection.json) |

### Patterns and payment abstraction

`PaymentProvider` is the abstract class: it prevents direct instantiation and declares the checkout, webhook-verification, and payment-status methods. `MayaSandboxProvider` implements those operations for Maya. `SandboxTestProvider` supplies a local test double, and `PaymentProviderFactory` selects the implementation from the checkout's provider value.

The webhook route in `app.js` uses `express.raw()` so the verifier receives the original JSON bytes. `MayaSandboxProvider.verifyWebhookSignature()` checks the signed payload and five-minute timestamp using Maya's published public keys. `processMayaWebhook()` records a unique event ID and locks the order in one transaction, checks amount/currency, then changes the order state. A duplicate event is acknowledged without applying the transition again.

AI recommendations are grounded in active, in-stock database candidates. The service only accepts product IDs in that candidate set, then returns the database's product details rather than trusting generated prices or stock. Missing configuration, provider errors, and invalid output fall back to catalog candidates.

## Tests

```powershell
npm --prefix backend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

Backend integration tests need the development/test `DATABASE_URL`; do not point them at production. Focused unit tests cover coupon validation, checkout idempotency replay, webhook replay handling, and Maya lookup timeouts.
