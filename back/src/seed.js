import bcrypt from 'bcryptjs';
import { connectDB, disconnectDB, db } from './config/db.js';
import env from './config/env.js';
import logs from './config/logger.js';

if (env.nodeEnv === 'production') {
  throw new Error('Development seed is disabled in production.');
}

const seedPassword =
  process.env.SEED_ADMIN_PASSWORD || 'Admin@12345';

await connectDB();

try {
  const passwordHash = await bcrypt.hash(
    seedPassword,
    env.bcryptRounds
  );

  // MASTER_ADMIN is operator-level and intentionally has no fixed canteen.
  // Admin can access/switch across all canteens.
  const admin = await db.user.upsert({
  where: {
    email: 'admin@canteen.local',
  },

  update: {
    name: 'Krishna Facility Admin',
    passwordHash,
    role: 'MASTER_ADMIN',
    status: 'ACTIVE',
  },

  create: {
    name: 'Krishna Facility Admin',
    email: 'admin@canteen.local',
    passwordHash,
    role: 'MASTER_ADMIN',
    status: 'ACTIVE',
  },
});

  logs.info(
    {
      adminEmail: admin.email,
      role: admin.role,
    },
    'Krishna Facility development admin seed complete'
  );
} catch (error) {
  logs.error(
    {
      code: error.code,
      message: error.message,
    },
    'Development admin seed failed'
  );

  throw error;
} finally {
  await disconnectDB();
}