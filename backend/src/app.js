const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');

const env = require('./config/env');
const { attachRequestId, errorHandler } = require('./middleware/errorHandler');
const { ok } = require('./utils/response');
const AiDiscoveryService = require('./services/aiDiscoveryService');
const AiDiscoveryProxy = require('./patterns/AiDiscoveryProxy');
const { processMayaWebhook } = require('./services/orderLifecycleService');

const authRoutes = require('./routes/authRoutes');
const productRoutes = require('./routes/productRoutes');
const cartRoutes = require('./routes/cartRoutes');
const orderRoutes = require('./routes/orderRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
app.set('trust proxy', 1);

const aiProxy = new AiDiscoveryProxy(new AiDiscoveryService());
const openApiDoc = YAML.load(path.join(__dirname, '..', 'openapi.yaml'));


const allowedOrigins = [
  env.frontendUrl,
  process.env.FRONTEND_URL,
  'https://daily-drop-jet.vercel.app',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
]
  .filter(Boolean)
  .map((url) => url.trim().replace(/\/+$/, '').toLowerCase());

app.use(
  cors({
    origin: (origin, cb) => {
      const normalizedOrigin = origin
        ? origin.trim().replace(/\/+$/, '').toLowerCase()
        : null;

      if (!normalizedOrigin || allowedOrigins.includes(normalizedOrigin)) {
        return cb(null, true);
      }

      console.warn('Blocked CORS origin:', origin);
      return cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);


app.use(attachRequestId);
app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openApiDoc));


app.post(
  '/api/v1/webhooks/maya',
  express.raw({ type: 'application/json' }),
  async (req, res, next) => {
    try {
      const rawBody = req.body ? req.body.toString('utf8') : '';

      const signature =
        req.headers['x-maya-webhook-signature'] || '';

      const timestamp =
        req.headers['x-maya-webhook-timestamp'] || '';

      const result = await processMayaWebhook(
        rawBody,
        signature,
        timestamp
      );

      return ok(res, result);
    } catch (err) {
      return next(err);
    }
  }
);


app.use(express.json({ limit: '1mb' }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 50 });
app.use('/api/v1/auth', authLimiter);

app.get('/api/v1/health', (_req, res) => {
  return ok(res, { status: 'ok', service: 'dailydrop-api' });
});

app.post('/api/v1/ai/discover', async (req, res, next) => {
  try {
    const query = String(req.body?.query || '').trim();
    if (!query || query.length > 300) {
      return res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Query must be between 1 and 300 characters' },
        requestId: req.requestId,
      });
    }
    const data = await aiProxy.discover(req.ip || 'anon', query, req.body?.maxBudget);
    return ok(res, data);
  } catch (err) {
    return next(err);
  }
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1', productRoutes);
app.use('/api/v1/cart', cartRoutes);
app.use('/api/v1', orderRoutes);
app.use('/api/v1/admin', adminRoutes);

app.use(errorHandler);

module.exports = app;