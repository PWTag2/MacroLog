/**
 * Builds data/foods.json.gz from USDA FoodData Central JSON downloads
 * (https://fdc.nal.usda.gov/download-datasets): Foundation, SR Legacy and Survey (FNDDS).
 *
 *   npm run foods -- sr_legacy.json foundation.json survey.json
 *
 * List the files best first: when two describe the same food, the first one wins.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { convert, type FdcFood } from './convert.ts';
import { nameStaple, STAPLE_IDS } from './staples.ts';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: npm run foods -- <USDA json files, best first>');
  process.exit(1);
}
const foods = files.flatMap((file) => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, FdcFood[]>;
  const converted = Object.values(data).flat().flatMap(convert).map(nameStaple);
  console.log(`${file}: ${converted.length} foods`);
  return converted;
});
const refs = new Set(foods.map((f) => f.ref));
const gone = STAPLE_IDS.filter((ref) => !refs.has(ref));
if (gone.length) console.warn(`These ids in staples.ts are not in the files: ${gone.join(', ')}`);
writeFileSync('data/foods.json.gz', gzipSync(JSON.stringify(foods), { level: 9 }));
console.log(`Wrote ${foods.length} foods to data/foods.json.gz`);
