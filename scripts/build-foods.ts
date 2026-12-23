/**
 * Builds data/foods.json.gz from USDA FoodData Central JSON downloads
 * (https://fdc.nal.usda.gov/download-datasets): Foundation, SR Legacy and Survey (FNDDS).
 *
 *   npm run foods -- foundation.json sr_legacy.json survey.json
 *
 * List the files best first: when two describe the same food, the first one wins.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { convert, type FdcFood } from './convert.ts';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: npm run foods -- <USDA json files, best first>');
  process.exit(1);
}
const foods = files.flatMap((file) => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, FdcFood[]>;
  const converted = Object.values(data).flat().flatMap(convert);
  console.log(`${file}: ${converted.length} foods`);
  return converted;
});
writeFileSync('data/foods.json.gz', gzipSync(JSON.stringify(foods), { level: 9 }));
console.log(`Wrote ${foods.length} foods to data/foods.json.gz`);
