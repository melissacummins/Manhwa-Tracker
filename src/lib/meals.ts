// Recipes & Meals: the data shapes and every rule about matching, amounts and
// suggestions. No Firebase or network here, so scripts/check-meals.ts can run it.

export interface Ingredient { name: string; amount: number | null; unit: string; swaps: string[] }
export interface Recipe {
  id: string;
  name: string;
  photoUrl: string | null;
  sourceUrl: string | null;
  ingredients: Ingredient[];
  history: { date: string; used: string[] }[]; // used = what the swappable ingredients were that time
}
// amount null = "we have some", without tracking how much
export interface Stock { id: string; name: string; amount: number | null; unit: string }
export type Picks = Record<string, string>; // ingredient name -> the option chosen for it
export interface Planned { recipeId: string; picks: Picks; had: boolean }
export interface MealsData {
  recipes: Record<string, Recipe>;
  pantry: Record<string, Stock>;
  grocery: Record<string, Stock>;
  plan: Record<string, Planned>; // keyed by local date, YYYY-MM-DD
  lastCheckIn: string | null;
}
// One field to replace; undefined deletes it
export type Change = [path: string[], value: unknown];

export const EMPTY_MEALS: MealsData = { recipes: {}, pantry: {}, grocery: {}, plan: {}, lastCheckIn: null };
export const newId = () => crypto.randomUUID();

// ---------------------------------------------------------------- Dates
export const dateStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return dateStr(new Date(y, m - 1, d + n));
};
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
export const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T12:00`).getDay() + 6) % 7));

export const lastHad = (r: Recipe): string | null => r.history.map(h => h.date).sort().pop() ?? null;
export function ago(date: string | null, today: string): string {
  if (!date) return 'Not had yet';
  const d = daysBetween(date, today);
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return `${Math.round(d / 30)} months ago`;
}

// ---------------------------------------------------------------- Amounts
const MASS: Record<string, number> = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };
const VOLUME: Record<string, number> = { ml: 1, l: 1000, tsp: 4.93, tbsp: 14.79, cup: 236.6 };
export const UNITS = ['', 'g', 'kg', 'oz', 'lb', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'can', 'pack', 'bag', 'bunch', 'clove', 'slice'];
const UNIT_ALIASES: Record<string, string> = {
  gram: 'g', gm: 'g', kilogram: 'kg', kilo: 'kg', ounce: 'oz', pound: 'lb', millilitre: 'ml', milliliter: 'ml',
  litre: 'l', liter: 'l', teaspoon: 'tsp', tablespoon: 'tbsp', tbs: 'tbsp', tblsp: 'tbsp', tin: 'can',
  package: 'pack', packet: 'pack', pkg: 'pack',
};

// null when the two can't be compared (a cup of something vs a kilo of it)
export function convert(amount: number, from: string, to: string): number | null {
  if (from === to) return amount;
  for (const table of [MASS, VOLUME]) if (table[from] && table[to]) return (amount * table[from]) / table[to];
  return null;
}
export const round = (n: number) => Math.round(n * 100) / 100;
export const amountLabel = (amount: number | null, unit: string) =>
  amount === null ? '' : `${round(amount)}${unit ? ` ${unit}` : ''}`;
export const stepFor = (unit: string) => (unit === 'g' || unit === 'ml' ? 100 : ['kg', 'l', 'lb'].includes(unit) ? 0.5 : 1);

// ---------------------------------------------------------------- Names
// Words that don't change what you'd reach for, so "boneless skinless chicken
// breasts" on a website still matches "chicken" in the kitchen.
const DESCRIPTORS = new Set(('boneless skinless fresh freshly chopped minced diced sliced grated shredded large medium small extra virgin '
  + 'whole dried cooked raw frozen kosher sea unsalted salted all purpose plain white brown long grain basmati jasmine breast thigh '
  + 'fillet drumstick wing leg ripe organic peeled lean finely roughly thinly of').split(' '));
const singular = (w: string) =>
  w.length < 4 || w.endsWith('ss') ? w
    : w.endsWith('ies') ? `${w.slice(0, -3)}y`
      : /(o|ch|sh|x|ss)es$/.test(w) ? w.slice(0, -2)
        : w.replace(/s$/, '');
const words = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').split(/[\s-]+/).filter(Boolean).map(singular);
const keptWords = (s: string) => words(s).filter(w => !DESCRIPTORS.has(w));
export const nameKey = (s: string) => (keptWords(s).join(' ') || words(s).join(' '));

// Always assumed to be in the house
const STAPLES = new Set(['salt', 'pepper', 'black pepper', 'ground black pepper', 'salt and pepper', 'salt and black pepper', 'water']);

const FRACTIONS: Record<string, string> = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅛': '1/8' };
const NUMBER = String.raw`\d+\s+\d+/\d+|\d+/\d+|\d*\.?\d+`;
const toNumber = (s: string) => s.trim().split(/\s+/).reduce((sum, part) => {
  const [a, b] = part.split('/').map(Number);
  return sum + (b ? a / b : a);
}, 0);

// "2 1/2 cups flour, sifted" -> 2.5 cup flour
export function parseIngredient(line: string): Ingredient {
  // Brackets go twice, because sites nest notes inside them
  let rest = line.replace(/[½⅓⅔¼¾⅛]/g, f => ` ${FRACTIONS[f]}`).replace(/\([^()]*\)/g, ' ').replace(/\([^()]*\)/g, ' ')
    .replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  let amount: number | null = null;
  let unit = '';
  // A range ("2-3 cloves") counts as the larger number
  const num = new RegExp(`^(${NUMBER})(?:\\s*(?:-|–|to)\\s*(${NUMBER}))?\\s*`).exec(rest);
  if (num) {
    const n = toNumber(num[2] || num[1]);
    amount = Number.isFinite(n) && n > 0 ? n : null;
    rest = rest.slice(num[0].length);
    const word = /^([a-z]+)\.?(?:\/\S+)?(?:\s+|$)/i.exec(rest);
    const raw = word?.[1].toLowerCase().replace(/(.)s$/, '$1') ?? '';
    const known = UNIT_ALIASES[raw] ?? (raw && UNITS.includes(raw) ? raw : null);
    if (word && known) { unit = known; rest = rest.slice(word[0].length); }
  }
  const segments = rest.replace(/\bto taste\b.*/i, '').replace(/^of\s+/i, '').split(',').map(s => s.trim()).filter(Boolean);
  // "boneless, skinless chicken" - the food is the first part that isn't only description
  const name = segments.find(s => keptWords(s).length > 0) ?? segments[0] ?? line.trim();
  return { name: name.charAt(0).toUpperCase() + name.slice(1, 80), amount, unit, swaps: [] };
}

// ---------------------------------------------------------------- Kitchen
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function findStock(stock: Stock[], name: string, unit = ''): Stock | undefined {
  const key = nameKey(name);
  const same = stock.filter(s => nameKey(s.name) === key);
  return same.find(s => convert(1, unit, s.unit) !== null) ?? same[0];
}

function enough(pantry: Stock[], i: Ingredient): boolean {
  if (STAPLES.has(nameKey(i.name))) return true;
  const have = findStock(pantry, i.name, i.unit);
  if (!have) return false;
  if (have.amount === null || i.amount === null) return true;
  const need = convert(i.amount, i.unit, have.unit);
  return need === null || have.amount >= need - 0.005;
}

const optionsOf = (i: Ingredient) => [i.name, ...i.swaps];
// A swap keeps a weight ("2 lb"), but 2 cups of rice isn't 2 cups of bread
const asOption = (i: Ingredient, name: string): Ingredient =>
  name === i.name || MASS[i.unit] ? { ...i, name } : { ...i, name, amount: null, unit: '' };

export const resolve = (r: Recipe, picks: Picks): Ingredient[] =>
  r.ingredients.map(i => asOption(i, optionsOf(i).includes(picks[i.name]) ? picks[i.name] : i.name));

// For each swappable ingredient, the first option that's in the kitchen
export function bestPicks(r: Recipe, pantry: Stock[]): Picks {
  const picks: Picks = {};
  for (const i of r.ingredients) {
    if (i.swaps.length) picks[i.name] = optionsOf(i).find(o => enough(pantry, asOption(i, o))) ?? i.name;
  }
  return picks;
}

export const missingFor = (r: Recipe, picks: Picks, pantry: Stock[]) => resolve(r, picks).filter(i => !enough(pantry, i));

export const swapsUsed = (r: Recipe, picks: Picks) =>
  resolve(r, picks).filter((_, n) => r.ingredients[n].swaps.length > 0).map(i => i.name);

export function lastHadThisWay(r: Recipe, picks: Picks): string | null {
  const key = (names: string[]) => names.map(nameKey).sort().join('|');
  const want = key(swapsUsed(r, picks));
  return r.history.filter(h => key(h.used) === want).map(h => h.date).sort().pop() ?? null;
}

// "Fried chicken" + rice -> "Fried chicken with rice"; + pork -> "Fried pork with rice"
export function mealName(r: Recipe, picks: Picks): string {
  let name = r.name;
  const extra: string[] = [];
  resolve(r, picks).forEach((chosen, n) => {
    const i = r.ingredients[n];
    if (!i.swaps.length) return;
    const at = name.toLowerCase().indexOf(i.name.toLowerCase());
    if (at >= 0) name = name.slice(0, at) + (at ? chosen.name.toLowerCase() : chosen.name) + name.slice(at + i.name.length);
    else extra.push(chosen.name.toLowerCase());
  });
  return extra.length ? `${name} with ${extra.join(' and ')}` : name;
}

export interface Suggestion { recipe: Recipe; picks: Picks; missing: Ingredient[]; last: string | null }
// What you can make now comes first, then what needs the least; ties go to
// whatever you haven't had for longest
export function suggest(data: MealsData): Suggestion[] {
  const pantry = Object.values(data.pantry);
  return Object.values(data.recipes)
    .filter(r => r.ingredients.length > 0)
    .map(recipe => {
      const picks = bestPicks(recipe, pantry);
      return { recipe, picks, missing: missingFor(recipe, picks, pantry), last: lastHad(recipe) };
    })
    .sort((a, b) => a.missing.length - b.missing.length || (a.last ?? '').localeCompare(b.last ?? '') || byName(a.recipe, b.recipe));
}

// ---------------------------------------------------------------- Groceries
export interface Need { name: string; amount: number | null; unit: string; meals: string[] }
// Everything the next 7 days of planned meals call for, minus the kitchen
export function groceriesNeeded(data: MealsData, today: string): Need[] {
  const needs = new Map<string, Need>();
  for (let n = 0; n < 7; n++) {
    const p = data.plan[addDays(today, n)];
    const recipe = p && !p.had ? data.recipes[p.recipeId] : undefined;
    if (!recipe) continue;
    for (const i of resolve(recipe, p.picks)) {
      const key = nameKey(i.name);
      if (STAPLES.has(key)) continue;
      const seen = needs.get(key);
      if (!seen) { needs.set(key, { name: i.name, amount: i.amount, unit: i.unit, meals: [recipe.name] }); continue; }
      const more = i.amount === null || seen.amount === null ? null : convert(i.amount, i.unit, seen.unit);
      seen.amount = more === null ? null : seen.amount! + more;
      if (seen.amount === null) seen.unit = '';
      if (!seen.meals.includes(recipe.name)) seen.meals.push(recipe.name);
    }
  }
  const pantry = Object.values(data.pantry);
  const listed = Object.values(data.grocery);
  return [...needs.values()].flatMap(need => {
    if (findStock(listed, need.name)) return []; // already on the list by hand
    const have = findStock(pantry, need.name, need.unit);
    if (!have) return [need];
    if (have.amount === null || need.amount === null) return [];
    const got = convert(have.amount, have.unit, need.unit);
    if (got === null || got >= need.amount - 0.005) return [];
    return [{ ...need, amount: round(need.amount - got) }];
  }).sort(byName);
}

// Put something in the kitchen, topping up what's there when the units allow
export function stockUp(data: MealsData, item: Omit<Stock, 'id'>, today: string): Change[] {
  const have = findStock(Object.values(data.pantry), item.name, item.unit);
  const added = have && have.amount !== null && item.amount !== null ? convert(item.amount, item.unit, have.unit) : null;
  let next: Stock;
  if (have && added !== null) next = { ...have, amount: round(have.amount! + added) };
  else if (have && item.amount === null) next = have;
  else if (have && have.amount === null) next = { ...have, amount: item.amount, unit: item.unit };
  else next = { id: newId(), name: item.name, amount: item.amount, unit: item.unit };
  const changes: Change[] = [[['pantry', next.id], next]];
  // The weekly reminder counts from the first thing you add
  if (!data.lastCheckIn) changes.push([['lastCheckIn'], today]);
  return changes;
}

// Gone from the kitchen, so onto the grocery list
export function runOut(data: MealsData, item: Stock): Change[] {
  const changes: Change[] = [[['pantry', item.id], undefined]];
  if (!findStock(Object.values(data.grocery), item.name)) {
    const id = newId();
    changes.push([['grocery', id], { id, name: item.name, amount: null, unit: '' }]);
  }
  return changes;
}

// ---------------------------------------------------------------- Check-in
export interface Eaten { recipe: Recipe; picks: Picks; date: string }

// How much of each kitchen item these meals used, in that item's own unit
export function usedBy(meals: Eaten[], pantry: Stock[]): Record<string, number> {
  const used: Record<string, number> = {};
  for (const m of meals) {
    for (const i of resolve(m.recipe, m.picks)) {
      const have = findStock(pantry, i.name, i.unit);
      if (!have) continue;
      used[have.id] = (used[have.id] ?? 0) + (i.amount === null ? 0 : convert(i.amount, i.unit, have.unit) ?? 0);
    }
  }
  return used;
}

export function recordMeals(data: MealsData, meals: Eaten[]): Change[] {
  const history: Record<string, Recipe['history']> = {};
  const changes: Change[] = [];
  for (const m of meals) {
    const before = history[m.recipe.id] ?? m.recipe.history;
    history[m.recipe.id] = [...before.filter(h => h.date !== m.date), { date: m.date, used: swapsUsed(m.recipe, m.picks) }];
    const planned = data.plan[m.date];
    if (planned?.recipeId === m.recipe.id) changes.push([['plan', m.date], { ...planned, picks: m.picks, had: true }]);
  }
  for (const id in history) changes.push([['recipes', id, 'history'], history[id]]);
  return changes;
}

// Planned meals whose day has passed without anyone saying they happened
export const unconfirmed = (data: MealsData, today: string) =>
  Object.keys(data.plan).filter(d => d < today && !data.plan[d].had && data.recipes[data.plan[d].recipeId]).sort();

export const checkInDue = (data: MealsData, today: string) =>
  Object.keys(data.pantry).length > 0 && data.lastCheckIn !== null && daysBetween(data.lastCheckIn, today) >= 7;
