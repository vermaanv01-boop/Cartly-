Changed files (E6, frontend only)
- client/src/pages/ordersPage.js — order/payment statuses shown separately, refresh, clearer empty/error/401 handling, cancelled/refunded details remain accessible.
- client/src/pages/orderPage.js — separate order vs payment status display, refund-state messaging, refresh, guarded unpaid cancellation, admin-only paid-cancel/refund trigger (backend-gated), no premature refund claims/retries.
- client/src/pages/paymentPage.js — auth-expiry redirect on payment-panel auth error.
- client/src/styles/main.css — small warning style.
Integrated endpoints (existing, confirmed)
- GET /order?status=&paymentStatus=&page=&limit= (orders history/filters)
- GET /order/:id (order detail/ownership enforced by backend)
- POST /order/:id/cancel body {reason} (unpaid cancel; paid/refund-required admin workflow -> 202 refund initiated; customer paid-cancel blocked by backend)
- GET /payment/order/:orderId (separate payment status + attempts/refund fields)
- Payment panel (unchanged E5): POST /payment/create, POST /payment/verify, GET /payment/order/:orderId
Lifecycle / UX behavior
- Order status (Pending/Confirmed/Shipped/Delivered/Cancelled) and payment status (Unpaid/Paid/RefundPending/RefundRequired/Refunded) rendered separately.
- Unpaid eligible order: confirm + single-submit cancel, then reload order/payment status.
- Paid/RefundRequired: no customer refund action exposed (backend admin-only); admin sees explicit backend refund-workflow action with confirmation; UI shows RefundPending until backend confirmation; RefundRequired shown as reconciliation-needed; Refunded shown only from backend status.
- No auto refund retries; repeated submissions guarded by busy/disabled state; refresh/page reload re-fetches server status.
Exact tests
- cd client && npm.cmd run check — PASS (OK: 32 client JS files syntax-checked)
- cd client && npm.cmd test — PASS (11 tests, 11 pass, 0 fail)
- cd server && npm.cmd test -- tests/phaseD.test.js — PASS (script runs configured full suite; 57 tests, 57 pass, 0 fail; includes refund/cancel/payment webhook regressions)
Limitations
- No dedicated browser/E2E tests for the new order-lifecycle UI (client tests are service-level only); E6 flows validated by backend-contract inspection + existing automated suites.
- Paid-order self-cancel/refund cannot be triggered for normal users because backend correctly restricts it to admin; UI shows guidance instead.
- Real Razorpay/popup and live webhook timing not exercised in this CLI run; status accuracy still depends on backend/provider confirmation. E7 not started.