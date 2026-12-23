/** The boxes for browsing foods. Mixed dishes, sweets and drinks aren't in any and are found by searching. */
export const FOOD_TYPES = {
  meat: 'Meat and poultry',
  fish: 'Fish and seafood',
  dairy: 'Eggs and dairy',
  grains: 'Bread, rice, pasta',
  vegetables: 'Vegetables',
  fruit: 'Fruit',
  nuts: 'Nuts, beans, oils',
} as const;

export type FoodType = keyof typeof FOOD_TYPES;

export const isFoodType = (value: unknown): value is FoodType => typeof value === 'string' && value in FOOD_TYPES;

/** USDA category names, from both the ingredient datasets and the survey dataset. */
const CATEGORIES: [FoodType, RegExp][] = [
  ['meat', /^(beef|pork|poultry|lamb, veal|sausages?|chicken, whole|chicken patties|turkey, duck|bacon|cold cuts|ground beef|frankfurters$|lamb, goat|liver)/i],
  ['fish', /^(finfish|fish$|shellfish$)/i],
  ['dairy', /^(dairy|cheese$|cottage|eggs and|milk,|yogurt|butter and|cream)/i],
  ['grains', /^(cereal grains|breakfast cereals|baked products|yeast breads|rice$|pasta, noodles|rolls|bagels|oatmeal|ready-to-eat|tortillas|grits)/i],
  ['vegetables', /^(vegetables and|broccoli|cabbage|carrots|corn$|lettuce|onions|other (dark green|red and orange|starchy|vegetables)|spinach|string beans|tomatoes|white potatoes)/i],
  ['fruit', /^(fruits and|apples|bananas|blueberries|citrus fruits|dried fruits|grapes|mango|melons|other fruits|peaches|pears|pineapple|strawberries)/i],
  ['nuts', /^(legumes|nut and seed|nuts and|fats and oils|beans, peas|soy and|salad dressings)/i],
];

export const foodType = (category: string): FoodType | undefined =>
  CATEGORIES.find(([, pattern]) => pattern.test(category))?.[0];
