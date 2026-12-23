import type { Food } from '../shared/food.ts';

/**
 * Everyday foods, by USDA id. USDA names them awkwardly ("Chicken, broiler or fryers, breast, ...") and
 * sometimes differently for raw and cooked, which would split one food in two. These get one plain
 * name each, which joins their raw and cooked versions and puts them first in search results.
 */
const STAPLES: Record<string, number[]> = {
  'Chicken breast, skinless': [171077, 171534, 171477, 331960, 171078, 171478],
  'Chicken thigh, skinless': [173627, 172388, 172853, 172387, 172389],
  'Ground chicken': [171116, 171117],
  'Sirloin steak, lean and fat': [168726, 168727],
  'Sirloin steak, lean only': [174055, 174054],
  'Ribeye steak, lean and fat': [173402, 172164],
  'Ribeye steak, lean only': [172143, 172142],
  'Pork chop, boneless, lean only': [168251, 168253, 168252, 168294],
  'Pork tenderloin, lean only': [168249, 168250, 168313],
  Bacon: [168277, 168322, 167914, 168321],
  'Salmon, Atlantic, farmed': [175167, 175168],
  Tilapia: [175176, 175177],
  Cod: [171955, 171956],
  Shrimp: [175179, 175180],
  'Egg, whole': [171287, 173423, 173424, 172187, 172186],
  'Egg white': [172183],
  'White rice, long-grain': [168877, 168878],
  'Brown rice, long-grain': [169703, 169704],
  'Oats (oatmeal)': [173904, 173905],
  Pasta: [169736, 169737],
  'Whole wheat pasta': [169738, 168910],
  'Potato, with skin': [170026, 170093, 170094],
  'Potato, without skin': [2346401, 170033, 170438, 170440, 170441],
  'Sweet potato': [168482, 168483, 168484],
  Banana: [173944],
  'Apple, with skin': [171688],
  'Milk, whole': [746782],
  'Milk, 2% (reduced fat)': [746778],
  'Milk, 1% (lowfat)': [746772],
  'Milk, skim (nonfat)': [746776],
  'Greek yogurt, plain, nonfat': [170894],
  'Greek yogurt, plain, lowfat': [170903],
  'Greek yogurt, plain, whole milk': [171304],
  'Cheddar cheese': [173414],
  'Mozzarella cheese, part-skim': [170847],
  'Cottage cheese, creamed': [172179],
  'Butter, salted': [173410],
  'Butter, unsalted': [173430],
  'White bread': [174924, 174925],
  'Whole wheat bread': [172688, 172689],
  'Peanut butter, smooth': [174266],
  Almonds: [170567, 170158, 168596],
  Walnuts: [170187],
  'Tofu, firm': [172475],
};

/** Foods whose USDA name is already plain. These also rank first. */
const PLAIN = new Set(
  `Broccoli|Carrots|Spinach|Cauliflower|Asparagus|Zucchini|Celery|Cucumber|Kale|Beets|Eggplant|Garlic|Onions|Mushrooms|Tomatoes
  |Lettuce|Cabbage|Brussels sprouts|Green beans|Corn|Peas, green|Avocado|Blueberries|Strawberries|Raspberries|Blackberries|Grapes
  |Watermelon|Pineapple|Mango|Pear|Peach|Orange|Kiwi fruit|Cherries|Grapefruit|Lemon|Cantaloupe|Olive oil|Quinoa|Lentils|Tuna
  |Peanuts|Beans, black|Walnuts|Pecans|Cashews|Canola oil|Coconut oil|Hummus|Lobster|Crab|Scallops|Trout|Halibut|Swiss cheese`
    .split('|')
    .map((name) => name.trim().toLowerCase()),
);

const NAMES = new Map(Object.entries(STAPLES).flatMap(([name, ids]) => ids.map((id) => [`usda:${id}`, name])));

export function nameStaple(food: Food): Food {
  const staple = NAMES.get(food.ref);
  if (staple) return { ...food, name: staple, common: true };
  if (PLAIN.has(food.name.toLowerCase())) return { ...food, common: true };
  // "Beef, ground, 80% lean meat / 20% fat" and "Turkey, ground, 93% lean, 7% fat"
  const ground = food.name.match(/^(Beef|Turkey), ground, (\d+)% lean( meat)?,?( ?\/ ?| )(\d+)% fat$/i);
  if (ground) return { ...food, name: `Ground ${ground[1]!.toLowerCase()}, ${ground[2]}% lean`, common: true };
  return food;
}

export const STAPLE_IDS = [...NAMES.keys()];
