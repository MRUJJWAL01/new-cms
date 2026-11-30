import express from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import pinoHttp from 'pino-http';
import env from './config/env.js';
import logger from './config/logger.js';
import { securityMiddleware, apiLimiter } from './middleware/security.js';
import authRoutes from './routes/authRoutes.js';
import systemRoutes from './routes/systemRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import foodRoutes from './routes/foodRoutes.js';
import memberRoutes from './routes/memberRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import canteenRoutes from './routes/canteenRoutes.js';
import { requireAuth } from './middleware/auth.js';
import { requireCanteenScope } from './middleware/canteenScope.js';
import supplierRoutes from './routes/supplierRoutes.js';
import purchaseRoutes from './routes/purchaseRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import invoiceRoutes from './routes/invoiceRoutes.js';
import recipeRoutes from './routes/recipeRoutes.js';
import ingredientRoutes from './routes/ingredientRoutes.js';
import productionRoutes from './routes/productionRoutes.js';
import foodCostRoutes from './routes/foodCostRoutes.js';
import contractRoutes from './routes/contractRoutes.js';
import managerRoutes from './routes/managerRoutes.js';
import dailySaleRoutes from './routes/dailySaleRoutes.js';
import gasRoutes from './routes/gasRoutes.js';
import consumptionRoutes from './routes/consumptionRoutes.js';
import expenseRoutes from './routes/expenseRoutes.js';
import vendorPaymentRoutes from './routes/vendorPaymentRoutes.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';
import { idempotency } from './middleware/idempotency.js';
import { responseEnvelope } from './middleware/responseEnvelope.js';

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  req.id = req.get('x-request-id') || crypto.randomUUID();
  res.setHeader('x-request-id', req.id);
  next();
});

app.use(pinoHttp({ logger }));
app.use(responseEnvelope);

for (const middleware of securityMiddleware) app.use(middleware);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());

app.use(systemRoutes);
app.use('/api/v1', apiLimiter);
app.use('/api/v1', idempotency);
app.use('/api/v1/auth', authRoutes);
const scopedOperationalPaths=['/api/v1/categories','/api/v1/foods','/api/v1/staff','/api/v1/purchases','/api/v1/vendor-payments','/api/v1/inventory','/api/v1/orders','/api/v1/payments','/api/v1/reports','/api/v1/notifications','/api/v1/invoices','/api/v1/recipes','/api/v1/ingredients','/api/v1/production','/api/v1/food-cost','/api/v1/contracts','/api/v1/daily-sales','/api/v1/gas','/api/v1/consumption','/api/v1/expenses'];
app.use(scopedOperationalPaths, requireAuth, requireCanteenScope);
app.use('/api/v1/categories', categoryRoutes);
app.use('/api/v1/foods', foodRoutes);
app.use('/api/v1/members', memberRoutes);
app.use('/api/v1/staff', staffRoutes);
app.use('/api/v1/canteens', canteenRoutes);
app.use('/api/v1/managers', managerRoutes);
app.use('/api/v1/suppliers', supplierRoutes);
app.use('/api/v1/purchases', purchaseRoutes);
app.use('/api/v1/vendor-payments', vendorPaymentRoutes);
app.use('/api/v1/inventory', inventoryRoutes);
app.use('/api/v1/orders', orderRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/reports', reportRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/invoices', invoiceRoutes);
app.use('/api/v1/recipes', recipeRoutes);
app.use('/api/v1/ingredients', ingredientRoutes);
app.use('/api/v1/production', productionRoutes);
app.use('/api/v1/food-cost', foodCostRoutes);
app.use('/api/v1/contracts', contractRoutes);
app.use('/api/v1/daily-sales', dailySaleRoutes);
app.use('/api/v1/gas', gasRoutes);
app.use('/api/v1/consumption', consumptionRoutes);
app.use('/api/v1/expenses', expenseRoutes);

app.get('/api/v1', (req, res) => {
  res.json({
    success: true,
    service: 'canteen-erp-api',
    version: 'v1'
  });
});

app.use(notFound);
app.use(errorHandler);

export default app;
