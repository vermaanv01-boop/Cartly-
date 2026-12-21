const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Cartly API',
      version: '1.0.0',
      description: 'Cartly ecommerce API (Phase C: catalog, categories, wishlist + Phase B cart/orders)'
    },
    servers: [{ url: process.env.API_BASE_URL || 'http://localhost:3002' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }
      },
      schemas: {
        ErrorResponse: { type: 'object', properties: { success: { type: 'boolean', example: false }, message: { type: 'string' } } },
        Category: { type: 'object', properties: { _id: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' }, isActive: { type: 'boolean' } } },
        Product: { type: 'object', properties: { _id: { type: 'string' }, product_code: { type: 'string' }, name: { type: 'string' }, price: { type: 'number' }, description: { type: 'string' }, stock: { type: 'integer' }, category: { type: 'string' }, categoryRef: { type: 'string' }, images: { type: 'array', items: { type: 'string' } }, isActive: { type: 'boolean' }, popularity: { type: 'number' }, averageRating: { type: 'number' }, reviewCount: { type: 'integer' } } },
        Wishlist: { type: 'object', properties: { user: { type: 'string' }, products: { type: 'array', items: { $ref: '#/components/schemas/Product' } } } },
        ValidationErrorResponse: { type: 'object', properties: { success: { type: 'boolean', example: false }, message: { type: 'string', example: 'Validation failed' }, errors: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, message: { type: 'string' } } } } } },
        PaymentFailureResponse: { type: 'object', properties: { success: { type: 'boolean', example: false }, message: { type: 'string', example: 'Payment has not been captured' } } },
        PaymentCheckout: { type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' }, keyId: { type: 'string', description: 'Public Razorpay key id only' }, orderId: { type: 'string' }, razorpayOrderId: { type: 'string' }, amount: { type: 'integer', format: 'int64', description: 'Amount in paise, derived from the database order' }, currency: { type: 'string', example: 'INR' }, idempotencyKey: { type: 'string', nullable: true } } },
        PaymentVerification: { type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' }, payment: { type: 'object', properties: { orderId: { type: 'string' }, paymentStatus: { type: 'string', example: 'Paid' }, razorpayOrderId: { type: 'string' }, razorpayPaymentId: { type: 'string' }, method: { type: 'string', nullable: true }, captureResolution: { type: 'string', example: 'none' } } } } },
        PaymentStatusResponse: { type: 'object', properties: { success: { type: 'boolean' }, orderId: { type: 'string' }, paymentStatus: { type: 'string', enum: ['Unpaid', 'Paid', 'RefundPending', 'Refunded', 'RefundRequired'] }, cancellationRequested: { type: 'boolean' }, payments: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string', enum: ['created', 'attempted', 'captured', 'failed'] }, amount: { type: 'integer' }, currency: { type: 'string' }, razorpayOrderId: { type: 'string', nullable: true }, razorpayPaymentId: { type: 'string', nullable: true }, method: { type: 'string', nullable: true }, refundStatus: { type: 'string', enum: ['none', 'reserved', 'pending', 'processed', 'failed'] }, refundId: { type: 'string', nullable: true }, refundRequestId: { type: 'string', nullable: true }, captureResolution: { type: 'string', enum: ['none', 'refund_required', 'resolved'] }, attemptState: { type: 'string' }, failureReason: { type: 'string', nullable: true } } } } } },
        RefundResult: { type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' }, orderId: { type: 'string' }, paymentStatus: { type: 'string', example: 'RefundPending' }, refundRequestId: { type: 'string' }, refund: { type: 'object', properties: { id: { type: 'string', nullable: true }, status: { type: 'string', example: 'pending' }, amount: { type: 'integer' }, currency: { type: 'string', example: 'INR' } } } } },
        WebhookAcknowledgement: { type: 'object', properties: { received: { type: 'boolean' }, event: { type: 'string' }, duplicate: { type: 'boolean' }, ignored: { type: 'boolean' }, idempotent: { type: 'boolean' }, busy: { type: 'boolean' }, retryable: { type: 'boolean' } } }
      }
    }
  },
  apis: []
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);
const err = (description) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } });
swaggerSpec.paths = {
  '/user/register': { post: { tags: ['Auth'], summary: 'Register user', responses: { 201: { description: 'Created' }, 409: err('Duplicate') } } },
  '/user/login': { post: { tags: ['Auth'], summary: 'Login user', responses: { 200: { description: 'OK' }, 401: err('Invalid credentials') } } },
  '/user/logout': { post: { tags: ['Auth'], summary: 'Logout (invalidate token version)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' }, 401: err('Unauthorized') } } },
  '/user/me': { get: { tags: ['Users'], summary: 'Get current user', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/user': { get: { tags: ['Users'], summary: 'List users (admin)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' }, 403: err('Forbidden') } } },
  '/user/{id}': {
    get: { tags: ['Users'], summary: 'Get user (self/admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 403: err('Forbidden') } },
    put: { tags: ['Users'], summary: 'Update user (self/admin, allowlisted fields)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 403: err('Forbidden') } },
    delete: { tags: ['Users'], summary: 'Delete user (self/admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 403: err('Forbidden') } }
  },

  '/category': {
    get: { tags: ['Categories'], summary: 'List categories (public; admin can include inactive)', parameters: [{ name: 'includeInactive', in: 'query', schema: { type: 'boolean' }, description: 'Admin only' }], responses: { 200: { description: 'OK' } } },
    post: { tags: ['Categories'], summary: 'Create category (admin)', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, description: { type: 'string' }, isActive: { type: 'boolean' } } } } } }, responses: { 201: { description: 'Created' }, 409: err('Duplicate') } }
  },
  '/category/{id}': {
    get: { tags: ['Categories'], summary: 'Get category by id', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: err('Not found') } },
    put: { tags: ['Categories'], summary: 'Update category (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, isActive: { type: 'boolean' } } } } } }, responses: { 200: { description: 'OK' }, 409: err('Duplicate name') } },
    delete: { tags: ['Categories'], summary: 'Delete category (admin). Requires reassignTo when active products exist.', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { reassignTo: { type: 'string', description: 'Category ObjectId to reassign active products to' } } } } } }, responses: { 200: { description: 'Deleted' }, 409: err('Category has active products') } }
  },

  '/product': { get: { tags: ['Products'], summary: 'List products (pagination, search, filters, sorting)', parameters: [
    { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
    { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
    { name: 'search', in: 'query', schema: { type: 'string' }, description: 'Matches name/description/product_code' },
    { name: 'category', in: 'query', schema: { type: 'string' }, description: 'Category id or name' },
    { name: 'minPrice', in: 'query', schema: { type: 'number' } },
    { name: 'maxPrice', in: 'query', schema: { type: 'number' } },
    { name: 'inStock', in: 'query', schema: { type: 'boolean' } },
    { name: 'sort', in: 'query', schema: { type: 'string', enum: ['price_asc','price_desc','newest','oldest','popularity','rating','name_asc','name_desc'] } },
    { name: 'includeInactive', in: 'query', schema: { type: 'boolean' }, description: 'Admin only' }
  ], responses: { 200: { description: 'OK' } } } },
  '/product/find/{product_code}': { get: { tags: ['Products'], summary: 'Get product detail by code (inactive hidden from public)', parameters: [{ name: 'product_code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: err('Not found') } } },
  '/product/{product_code}/related': { get: { tags: ['Products'], summary: 'Get related products by category', parameters: [{ name: 'product_code', in: 'path', required: true, schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 8, maximum: 20 } }], responses: { 200: { description: 'OK' }, 404: err('Not found') } } },
  '/product/create-product': { post: { tags: ['Products'], summary: 'Create product (admin)', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['product_code','name','price','description','stock','category'], properties: { product_code: { type: 'string' }, name: { type: 'string' }, price: { type: 'number' }, description: { type: 'string' }, stock: { type: 'integer' }, category: { type: 'string', description: 'Category id or name' }, images: { type: 'array', items: { type: 'string' } }, isActive: { type: 'boolean' } } } } } }, responses: { 201: { description: 'Created' }, 403: err('Forbidden') } } },
  '/product/update/{product_code}': { put: { tags: ['Products'], summary: 'Update product (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'product_code', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, price: { type: 'number' }, description: { type: 'string' }, stock: { type: 'integer' }, category: { type: 'string' }, images: { type: 'array', items: { type: 'string' } }, isActive: { type: 'boolean' } } } } } }, responses: { 200: { description: 'OK' } } } },
  '/product/{product_code}/active': { patch: { tags: ['Products'], summary: 'Activate/deactivate product (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'product_code', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['isActive'], properties: { isActive: { type: 'boolean' } } } } } }, responses: { 200: { description: 'OK' } } } },
  '/product/delete/{product_code}': { delete: { tags: ['Products'], summary: 'Delete product (admin). Deactivates if referenced by orders.', security: [{ bearerAuth: [] }], parameters: [{ name: 'product_code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Deleted or deactivated' } } } },

  '/wishlist': { get: { tags: ['Wishlist'], summary: 'Get authenticated user wishlist', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/wishlist/add': { post: { tags: ['Wishlist'], summary: 'Add product to wishlist (deduped)', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { productId: { type: 'string' }, product_code: { type: 'string' } }, description: 'Provide productId or product_code' } } } }, responses: { 200: { description: 'OK' }, 404: err('Product not found/unavailable') } } },
  '/wishlist/remove/{productId}': { delete: { tags: ['Wishlist'], summary: 'Remove product from wishlist', security: [{ bearerAuth: [] }], parameters: [{ name: 'productId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: err('Not found') } } },
  '/wishlist/clear': { delete: { tags: ['Wishlist'], summary: 'Clear wishlist', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },

  '/cart': { get: { tags: ['Cart'], summary: 'View own cart (server-priced)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/cart/add': { post: { tags: ['Cart'], summary: 'Add to own cart (stock-validated)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/cart/update': { put: { tags: ['Cart'], summary: 'Update own cart item quantity', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/cart/remove': { delete: { tags: ['Cart'], summary: 'Remove own cart item', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/cart/clear': { delete: { tags: ['Cart'], summary: 'Clear own cart', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/order/create': { post: { tags: ['Orders'], summary: 'Create order from authenticated cart (transactional)', security: [{ bearerAuth: [] }], responses: { 201: { description: 'Created' }, 503: err('Transactions not supported') } } },
  '/order': { get: { tags: ['Orders'], summary: 'List own orders (admin: all, filterable)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/order/{id}': { get: { tags: ['Orders'], summary: 'Get order (owner/admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 403: err('Forbidden') } } },
  '/order/{id}/cancel': { post: { tags: ['Orders'], summary: 'Cancel eligible order (restores stock when applicable)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
  '/order/update/{id}': { put: { tags: ['Orders'], summary: 'Update order status (admin; customer cancel only)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
  '/order/delete/{id}': { delete: { tags: ['Orders'], summary: 'Delete cancelled order (admin only)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },

  '/payment/create': {
    post: {
      tags: ['Payments'], summary: 'Create a Razorpay order for a Cartly order (owner only)', security: [{ bearerAuth: [] }],
      description: 'Amount and currency are always derived from the database order. Client-supplied amount/currency/payment status are rejected.',
      parameters: [{ name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string', maxLength: 128 } }],
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['orderId'], properties: { orderId: { type: 'string' } } } } } },
      responses: { 201: { description: 'Checkout created', content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentCheckout' } } } }, 200: { description: 'Idempotent replay of an existing checkout', content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentCheckout' } } } }, 400: { description: 'Validation failed', content: { 'application/json': { schema: { $ref: '#/components/schemas/ValidationErrorResponse' } } } }, 401: err('Authentication required'), 403: err('Not the order owner'), 409: err('Order paid/cancelled or duplicate payment'), 503: err('Payment configuration missing') }
    }
  },
  '/payment/verify': {
    post: {
      tags: ['Payments'], summary: 'Verify Razorpay signature and captured payment status (owner only)', security: [{ bearerAuth: [] }],
      description: 'Uses constant-time HMAC SHA256 verification and fetches the payment from Razorpay before marking the order Paid.',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['orderId', 'razorpayOrderId', 'razorpayPaymentId', 'signature'], properties: { orderId: { type: 'string' }, razorpayOrderId: { type: 'string' }, razorpayPaymentId: { type: 'string' }, signature: { type: 'string' } } } } } },
      responses: { 200: { description: 'Payment verified', content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentVerification' } } } }, 400: err('Invalid signature or uncaptured payment'), 401: err('Authentication required'), 403: err('Not the order owner'), 404: err('Payment record not found'), 409: err('Payment ID/amount mismatch or duplicate success'), 503: err('Payment configuration missing') }
    }
  },
  '/payment/webhook': {
    post: {
      tags: ['Payments'], summary: 'Razorpay webhook receiver (HMAC signed raw body)',
      description: 'Raw request body is verified with RAZORPAY_WEBHOOK_SECRET before parsing. Handles payment.captured, payment.failed, refund.failed and refund.processed idempotently by event id.',
      parameters: [{ name: 'x-razorpay-signature', in: 'header', required: true, schema: { type: 'string' } }],
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { event: { type: 'string' }, event_id: { type: 'string' }, payload: { type: 'object' } } } } } },
      responses: { 200: { description: 'Accepted, duplicate or ignored', content: { 'application/json': { schema: { $ref: '#/components/schemas/WebhookAcknowledgement' } } } }, 400: err('Invalid payload'), 401: err('Invalid webhook signature'), 503: err('Webhook configuration missing') }
    }
  },
  '/payment/refund': {
    post: {
      tags: ['Payments'], summary: 'Initiate a full refund for a paid order (admin only)', security: [{ bearerAuth: [] }],
      description: 'A refund attempt is reserved atomically before Razorpay is called. The gateway request uses X-Refund-Idempotency with a stable internal request id; final status is confirmed by gateway response or a verified refund.processed webhook.',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['orderId'], properties: { orderId: { type: 'string' }, reason: { type: 'string', maxLength: 300 } } } } } },
      responses: { 202: { description: 'Refund initiated (pending)', content: { 'application/json': { schema: { $ref: '#/components/schemas/RefundResult' } } } }, 400: { description: 'Validation failed', content: { 'application/json': { schema: { $ref: '#/components/schemas/ValidationErrorResponse' } } } }, 401: err('Authentication required'), 403: err('Admin only'), 409: err('Order not paid or refund already requested'), 503: err('Payment configuration missing') }
    }
  },
  '/payment/refund/reconcile': {
    post: {
      tags: ['Payments'], summary: 'Resolve an ambiguous refund reservation from Razorpay (admin only)', security: [{ bearerAuth: [] }],
      description: 'Fetches refunds for the payment and matches the reserved internal request id or receipt. Never creates a new gateway refund.',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['orderId'], properties: { orderId: { type: 'string' } } } } } },
      responses: { 200: { description: 'Refund reservation resolved', content: { 'application/json': { schema: { $ref: '#/components/schemas/RefundResult' } } } }, 401: err('Authentication required'), 403: err('Admin only'), 409: err('No matching gateway refund found'), 503: err('Payment configuration missing') }
    }
  },
  '/payment/order/{orderId}': {
    get: {
      tags: ['Payments'], summary: 'List payment attempts for an order (owner/admin)', security: [{ bearerAuth: [] }],
      parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }],
      responses: { 200: { description: 'Payment status and attempts', content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentStatusResponse' } } } }, 401: err('Authentication required'), 403: err('Access denied'), 404: err('Order not found') }
    }
  }
};

const swaggerDocs = (app) => {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
};

module.exports = { swaggerDocs };

