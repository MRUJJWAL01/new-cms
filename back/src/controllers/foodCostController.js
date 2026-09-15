import { money as D, decimalToNumber as number } from '../utils/money.js';
import { db } from '../config/db.js';


export async function list(req, res) {
  // Keep the original food-cost contract, but source every value from the
  // relational Food -> Recipe -> RecipeIngredient -> Ingredient graph.
  const foods = await db.food.findMany({
    where: { status: 'ACTIVE' },
    select: {
      id: true,
      name: true,
      price: true,
      recipe: {
        select: {
          active: true,
          yieldQuantity: true,
          ingredients: {
            select: {
              quantity: true,
              ingredient: { select: { costPerBaseUnit: true } },
            },
          },
        },
      },
    },
    orderBy: { name: 'asc' },
  });

  const report = foods.map((food) => {
    const recipe = food.recipe?.active ? food.recipe : null;
    const yieldQuantity = recipe ? D(recipe.yieldQuantity) : D(1);

    const ingredientCost = recipe
      ? recipe.ingredients.reduce((sum, line) => {
          const lineCost = D(line.quantity)
            .div(yieldQuantity)
            .mul(D(line.ingredient.costPerBaseUnit));
          return sum.add(lineCost);
        }, D(0))
      : D(0);

    const sellingPrice = D(food.price);
    const grossMargin = sellingPrice.sub(ingredientCost);
    const foodCostPercent = sellingPrice.gt(0)
      ? ingredientCost.div(sellingPrice).mul(100)
      : D(0);

    // Preserve the existing API's numeric response shape while keeping all
    // authoritative calculations Decimal-safe until serialization.
    return {
      foodId: food.id,
      name: food.name,
      sellingPrice: number(sellingPrice),
      ingredientCost: number(ingredientCost),
      grossMargin: number(grossMargin),
      foodCostPercent: number(foodCostPercent),
      recipeConfigured: Boolean(recipe),
    };
  });

  res.json({ success: true, data: { report } });
}
