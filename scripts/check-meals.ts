// Self-check for the Recipes & Meals rules: npm run check:meals
import assert from 'node:assert/strict';
import { EMPTY_MEALS, type MealsData, type Recipe, addDays, ago, checkInDue, groceriesNeeded, mealName, mondayOf, nameKey, parseIngredient, recordMeals, runOut, stockUp, suggest, unconfirmed, usedBy, lastHadThisWay } from '../src/lib/meals.ts';
// @ts-ignore - plain JS serverless function
import { assertPublic, parseRecipe } from '../api/recipe-import.js';

const parsed = (s: string) => { const { name, amount, unit } = parseIngredient(s); return [amount, unit, name]; };
assert.deepEqual(parsed('2 1/2 cups all-purpose flour, sifted'), [2.5, 'cup', 'All-purpose flour']);
assert.deepEqual(parsed('1½ lbs. ground beef'), [1.5, 'lb', 'Ground beef']);
assert.deepEqual(parsed('2-3 cloves garlic'), [3, 'clove', 'Garlic']);
assert.deepEqual(parsed('1 (14 oz) can tomatoes'), [1, 'can', 'Tomatoes']);
assert.deepEqual(parsed('4 chicken breasts (, 150 - 180g / 5 oz each (Note 1))'), [4, '', 'Chicken breasts']);
assert.deepEqual(parsed('500g pasta'), [500, 'g', 'Pasta']);
assert.deepEqual(parsed('175g/6oz butter'), [175, 'g', 'Butter']);
assert.deepEqual(parsed('4 boneless, skinless chicken breasts'), [4, '', 'Skinless chicken breasts']);
assert.deepEqual(parsed('Salt to taste'), [null, '', 'Salt']);
assert.equal(nameKey('Boneless skinless chicken breasts'), nameKey('chicken'));
assert.notEqual(nameKey('chicken broth'), nameKey('chicken'));
assert.equal(nameKey('Potatoes'), nameKey('potato'));

const T = '2026-12-29'; // a Tuesday
assert.equal(mondayOf(T), '2026-12-28');
assert.equal(mondayOf('2027-01-03'), '2026-12-28');
assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.equal(ago('2026-11-18', T), '6 weeks ago');

const ing = (name: string, amount: number | null = null, unit = '', swaps: string[] = []) => ({ name, amount, unit, swaps });
const recipe = (id: string, name: string, ingredients: Recipe['ingredients'], last?: string): Recipe =>
  ({ id, name, photoUrl: null, sourceUrl: null, ingredients, history: last ? [{ date: last, used: ['Rice'] }] : [] });
const fried = recipe('fried', 'Fried chicken', [ing('Chicken', 1, 'kg', ['Pork']), ing('Pasta', 2, 'cup', ['Rice', 'Bread']), ing('Salt')], '2026-11-18');
const soup = recipe('soup', 'Chicken soup', [ing('Chicken', 500, 'g'), ing('Broth', 1, 'l')], '2026-12-01');
const data: MealsData = {
  ...EMPTY_MEALS,
  recipes: { fried, soup },
  pantry: { c: { id: 'c', name: 'Chicken', amount: 2, unit: 'kg' }, r: { id: 'r', name: 'Rice', amount: null, unit: '' } },
  plan: { [T]: { recipeId: 'fried', picks: { Pasta: 'Rice' }, had: false }, '2026-12-31': { recipeId: 'soup', picks: {}, had: false }, '2026-12-27': { recipeId: 'soup', picks: {}, had: false } },
};
const pantry = Object.values(data.pantry);

// Swaps to what's in the kitchen, and says what else is needed
const [first, second] = suggest(data);
assert.equal(mealName(first.recipe, first.picks), 'Fried chicken with rice');
assert.equal(mealName(fried, { Chicken: 'Pork', Pasta: 'Bread' }), 'Fried pork with bread');
assert.equal(first.missing.length, 0);
assert.deepEqual(second.missing.map(i => i.name), ['Broth']);

// The 2 kg - 1 kg example, across units
assert.deepEqual(usedBy([{ recipe: fried, picks: first.picks, date: T }, { recipe: soup, picks: {}, date: T }], pantry), { c: 1.5, r: 0 });

// Groceries: only what's short
assert.deepEqual(groceriesNeeded(data, T).map(n => [n.name, n.amount, n.unit]), [['Broth', 1, 'l']]);
const low = { ...data, pantry: { c: { ...data.pantry.c, amount: 1 }, r: data.pantry.r } };
assert.deepEqual(groceriesNeeded(low, T).map(n => [n.name, n.amount, n.unit]), [['Broth', 1, 'l'], ['Chicken', 0.5, 'kg']]);

// Topping up converts units; running out moves it to the grocery list
assert.deepEqual(stockUp(data, { name: 'chicken', amount: 500, unit: 'g' }, T)[0], [['pantry', 'c'], { ...data.pantry.c, amount: 2.5 }]);
const out = runOut(data, data.pantry.r);
assert.deepEqual(out[0], [['pantry', 'r'], undefined]);
assert.equal((out[1][1] as { name: string }).name, 'Rice');

// Having a meal is remembered per combination
const changes = recordMeals(data, [{ recipe: fried, picks: { Pasta: 'Rice' }, date: T }]);
assert.deepEqual(changes[0], [['plan', T], { recipeId: 'fried', picks: { Pasta: 'Rice' }, had: true }]);
const after = { ...fried, history: changes[1][1] as Recipe['history'] };
assert.equal(lastHadThisWay(after, { Pasta: 'Rice' }), T);
assert.equal(lastHadThisWay(after, { Pasta: 'Bread' }), null);
assert.deepEqual(unconfirmed(data, T), ['2026-12-27']);
assert.equal(checkInDue({ ...data, lastCheckIn: '2026-12-22' }, T), true);
assert.equal(checkInDue({ ...data, lastCheckIn: '2026-12-23' }, T), false);

const html = `<script type="application/ld+json">{bad</script><script type="application/ld+json" class="x">${JSON.stringify({
  '@graph': [{ '@type': 'WebPage' }, { '@type': ['Recipe'], name: 'Mac &amp; cheese', image: [{ url: 'http://x.com/a.jpg' }], recipeIngredient: ['&frac12; lb pasta', '2 cups <b>milk</b>'] }],
})}</script>`;
assert.deepEqual(parseRecipe(html), { name: 'Mac & cheese', photoUrl: 'https://x.com/a.jpg', ingredients: ['½ lb pasta', '2 cups milk'] });
assert.equal(parseRecipe('<p>hi</p>'), null);
for (const bad of ['http://127.0.0.1/', 'http://localhost/', 'http://169.254.169.254/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'https://8.8.8.8:8080/', 'ftp://8.8.8.8/']) {
  await assert.rejects(assertPublic(new URL(bad)), undefined, bad);
}
await assertPublic(new URL('https://8.8.8.8/'));
console.log('meals: all checks passed');
