const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Cartly API',
      version: '1.0.0',
      description: 'Cartly ecommerce API (Phase B: cart/order/inventory/transactions)'
    },
    servers: [{ url: process.env.API_BASE_URL || 'http://localhost:3002' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      }
    }
  },
  apis: []
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);
swaggerSpec.paths = {
  '/user/register': { post: { tags: ['Auth'], summary: 'Register user', responses: { 201: { description: 'Created' }, 409: { description: 'Duplicate' } } } },
  '/user/login': { post: { tags: ['Auth'], summary: 'Login user', responses: { 200: { description: 'OK' }, 401: { description: 'Invalid credentials' } } } },
  '/user/logout': { post: { tags: ['Auth'], summary: 'Logout (invalidate token version)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' }, 401: { description: 'Unauthorized' } } } },
  '/user/me': { get: { tags: ['Users'], summary: 'Get current user', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/user': { get: { tags: ['Users'], summary: 'List users (admin)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' }, 403: { description: 'Forbidden' } } } },
  '/user/{id}': {
    get: { tags: ['Users'], summary: 'Get user (self/admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 403: { description: 'Forbidden' } } },
    put: { tags: ['Users'], summary: 'Update user (self/admin, allowlisted fields)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 403: { description: 'Forbidden' } } },
    delete: { tags: ['Users'], summary: 'Delete user (self/admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 403: { description: 'Forbidden' } } }
  },
  '/product': { get: { tags: ['Products'], summary: 'List products', responses: { 200: { description: 'OK' } } } },
  '/product/find/{product_code}': { get: { tags: ['Products'], summary: 'Get product by code', parameters: [{ name: 'product_code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { description: 'Not found' } } } },
  '/product/create-product': { post: { tags: ['Products'], summary: 'Create product (admin)', security: [{ bearerAuth: [] }], responses: { 201: { description: 'Created' }, 403: { description: 'Forbidden' } } } },
  '/product/update/{product_code}': { put: { tags: ['Products'], summary: 'Update product (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'product_code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
  '/product/delete/{product_code}': { delete: { tags: ['Products'], summary: 'Delete product (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'product_code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
  '/cart': { get: { tags: ['Cart'], summary: 'View own cart (server-priced)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/cart/add': { post: { tags: ['Cart'], summary: 'Add to own cart (stock-validated)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/cart/update': { put: { tags: ['Cart'], summary: 'Update own cart item quantity', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/cart/remove': { delete: { tags: ['Cart'], summary: 'Remove own cart item', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/cart/clear': { delete: { tags: ['Cart'], summary: 'Clear own cart', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/order/create': { post: { tags: ['Orders'], summary: 'Create order from authenticated cart (transactional)', security: [{ bearerAuth: [] }], responses: { 201: { description: 'Created' }, 503: { description: 'Transactions not supported' } } } },
  '/order': { get: { tags: ['Orders'], summary: 'List own orders (admin: all, filterable)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } } },
  '/order/{id}': { get: { tags: ['Orders'], summary: 'Get order (owner/admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 403: { description: 'Forbidden' } } } },
  '/order/{id}/cancel': { post: { tags: ['Orders'], summary: 'Cancel eligible order (restores stock when applicable)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
  '/order/update/{id}': { put: { tags: ['Orders'], summary: 'Update order status (admin; customer cancel only)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
  '/order/delete/{id}': { delete: { tags: ['Orders'], summary: 'Delete cancelled order (admin only)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } }
};

const swaggerDocs = (app) => {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
};

module.exports = { swaggerDocs };
