import bcrypt from 'bcryptjs';
import { connectDB, disconnectDB, db } from './config/db.js';
import env from './config/env.js';
import logs from './config/logger.js';

if (env.nodeEnv === 'production') {
  throw new Error('Demo seed is disabled in production.');
}

const seedPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@12345';

const upsertFood = async ({ name, price, categoryId, quantity, reorderLevel = 10, adminId, canteenId }) => {
  let food = await db.food.findFirst({ where: { name, categoryId } });
  if (food) {
    food = await db.food.update({
      where: { id: food.id },
      data: { price, status: 'ACTIVE' },
    });
  } else {
    food = await db.food.create({ data: { name, price, categoryId, status: 'ACTIVE' } });
  }

  await db.inventory.upsert({
    where: { foodId: food.id, canteenId },
    update: { quantity, reorderLevel, lastUpdatedById: adminId, updatedAtStock: new Date() },
    create: { foodId: food.id, canteenId, quantity, reorderLevel, lastUpdatedById: adminId },
  });
  return food;
};

await connectDB();
try {
  const passwordHash = await bcrypt.hash(seedPassword, env.bcryptRounds);
  const defaultCanteen = await db.canteen.findFirst({ where: { canteenCode: 'CAN-000001' } });
  if (!defaultCanteen) throw new Error('Default canteen missing; run migrations before seed');

  // Development-only identities. Updating passwordHash makes reruns deterministic
  // when SEED_ADMIN_PASSWORD changes in a local/demo environment.
  const admin = await db.user.upsert({
    where: { email: 'admin@canteen.local' },
    update: { name: 'Demo Master Admin', passwordHash, role: 'MASTER_ADMIN', status: 'ACTIVE' },
    create: {
      name: 'Demo Master Admin',
      email: 'admin@canteen.local',
      passwordHash,
      role: 'MASTER_ADMIN',
      status: 'ACTIVE',
    },
  });

  const member = await db.user.upsert({
    where: { email: 'member@canteen.local' },
    update: { name: 'Demo Member', passwordHash, role: 'MEMBER', status: 'ACTIVE' },
    create: {
      name: 'Demo Member',
      email: 'member@canteen.local',
      passwordHash,
      role: 'MEMBER',
      status: 'ACTIVE',
    },
  });

  const categories = {};
  for (const name of ['Breakfast', 'Lunch', 'Snacks', 'Beverages']) {
    categories[name] = await db.category.upsert({
      where: { name },
      update: { status: 'ACTIVE' },
      create: { name, status: 'ACTIVE' },
    });
  }

  const foodRows = [
    { name: 'Poha', price: '40.00', category: 'Breakfast', quantity: '50.000', reorderLevel: '10.000' },
    { name: 'Idli Sambar', price: '60.00', category: 'Breakfast', quantity: '35.000', reorderLevel: '10.000' },
    { name: 'Veg Thali', price: '120.00', category: 'Lunch', quantity: '30.000', reorderLevel: '8.000' },
    { name: 'Samosa', price: '25.00', category: 'Snacks', quantity: '80.000', reorderLevel: '15.000' },
    { name: 'Tea', price: '20.00', category: 'Beverages', quantity: '100.000', reorderLevel: '20.000' },
    { name: 'Coffee', price: '30.00', category: 'Beverages', quantity: '60.000', reorderLevel: '15.000' },
  ];

  const foods = {};
  for (const row of foodRows) {
    foods[row.name] = await upsertFood({
      name: row.name,
      price: row.price,
      categoryId: categories[row.category].id,
      quantity: row.quantity,
      reorderLevel: row.reorderLevel,
      adminId: admin.id,
      canteenId: defaultCanteen.id,
    });
  }

  // Small authoritative ingredient/recipe dataset so the existing food-cost
  // screen has meaningful demo data without expanding the feature set.
  const ingredients = {};
  for (const row of [
    { name: 'Poha Rice', sku: 'ING-POHA-RICE', baseUnit: 'g', cost: '0.0600', reorder: '500.0000' },
    { name: 'Cooking Oil', sku: 'ING-OIL', baseUnit: 'ml', cost: '0.1200', reorder: '1000.0000' },
    { name: 'Onion', sku: 'ING-ONION', baseUnit: 'g', cost: '0.0400', reorder: '500.0000' },
  ]) {
    ingredients[row.name] = await db.ingredient.upsert({
      where: { name: row.name },
      update: {
        sku: row.sku,
        baseUnit: row.baseUnit,
        costPerBaseUnit: row.cost,
        reorderLevel: row.reorder,
        active: true,
      },
      create: {
        name: row.name,
        sku: row.sku,
        baseUnit: row.baseUnit,
        costPerBaseUnit: row.cost,
        reorderLevel: row.reorder,
        active: true,
      },
    });
  }

  const pohaRecipe = await db.recipe.upsert({
    where: { foodId: foods.Poha.id },
    update: { yieldQuantity: '1.0000', yieldUnit: 'portion', active: true, notes: 'Development demo recipe' },
    create: {
      foodId: foods.Poha.id,
      yieldQuantity: '1.0000',
      yieldUnit: 'portion',
      active: true,
      notes: 'Development demo recipe',
    },
  });

  for (const line of [
    { ingredient: ingredients['Poha Rice'], quantity: '100.0000', unit: 'g' },
    { ingredient: ingredients['Cooking Oil'], quantity: '10.0000', unit: 'ml' },
    { ingredient: ingredients.Onion, quantity: '25.0000', unit: 'g' },
  ]) {
    await db.recipeIngredient.upsert({
      where: { recipeId_ingredientId: { recipeId: pohaRecipe.id, ingredientId: line.ingredient.id } },
      update: { quantity: line.quantity, unit: line.unit, wastePercent: '0.00' },
      create: {
        recipeId: pohaRecipe.id,
        ingredientId: line.ingredient.id,
        quantity: line.quantity,
        unit: line.unit,
        wastePercent: '0.00',
      },
    });
  }

  logs.info({ adminEmail: admin.email, memberEmail: member.email }, 'Development/demo seed complete');
} catch (error) {
  logs.error({ code: error.code }, 'Development/demo seed failed');
  throw error;
} finally {
  await disconnectDB();
}
