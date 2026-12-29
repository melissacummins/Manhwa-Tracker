// Where Recipes & Meals lives and where it looks things up.
//
// Everything is in one document, users/{uid}/settings/meals, which the
// existing owner-only rules already cover.
// shortcut: Firestore caps a document at 1 MB (over a thousand recipes);
// move recipes to their own subcollection, with rules, if it gets near that.

import { FieldPath, deleteField } from 'firebase/firestore';
import { db, doc, onSnapshot, setDoc } from '../firebase';
import { Change, EMPTY_MEALS, Ingredient, MealsData, nameKey, parseIngredient } from './meals';

const mealsDoc = (uid: string) => doc(db, 'users', uid, 'settings', 'meals');

export const watchMeals = (uid: string, onData: (d: MealsData) => void, onError: () => void) =>
  onSnapshot(mealsDoc(uid), snap => onData({ ...EMPTY_MEALS, ...snap.data() }), onError);

// Replaces just the named fields, so two phones editing different things don't clash
export function saveMeals(uid: string, changes: Change[]): Promise<void> {
  const body: Record<string, any> = {};
  for (const [path, value] of changes) {
    let at = body;
    for (const step of path.slice(0, -1)) at = at[step] ??= {};
    at[path[path.length - 1]] = value === undefined ? deleteField() : value;
  }
  return setDoc(mealsDoc(uid), body, { mergeFields: changes.map(([path]) => new FieldPath(...path)) });
}

// A recipe that isn't saved yet
export interface RecipeDraft { name: string; photoUrl: string | null; sourceUrl: string | null; ingredients: Ingredient[] }

export async function importRecipe(url: string): Promise<RecipeDraft> {
  const r = await fetch(`/api/recipe-import?url=${encodeURIComponent(url)}`);
  const body = await r.json().catch(() => null);
  if (!r.ok || !body) throw new Error(body?.error || 'That site could not be read. You can still type the recipe in.');
  return { name: body.name, photoUrl: body.photoUrl, sourceUrl: url, ingredients: body.ingredients.map(parseIngredient) };
}

// TheMealDB: a free recipe database with photos, no key or account needed
const MEALDB = 'https://www.themealdb.com/api/json/v1/1';
const cache = new Map<string, Promise<any[]>>();
function mealDb(path: string): Promise<any[]> {
  let hit = cache.get(path);
  if (!hit) {
    hit = fetch(`${MEALDB}/${path}`, { signal: AbortSignal.timeout(12000) })
      .then(r => { if (!r.ok) throw new Error(`TheMealDB responded with ${r.status}`); return r.json(); })
      .then(b => (Array.isArray(b.meals) ? b.meals : []));
    cache.set(path, hit);
    hit.catch(() => cache.delete(path));
  }
  return hit;
}

function toDraft(m: any): RecipeDraft {
  const ingredients: Ingredient[] = [];
  for (let n = 1; n <= 20; n++) {
    const name = (m[`strIngredient${n}`] || '').trim();
    if (name) ingredients.push({ ...parseIngredient(`${m[`strMeasure${n}`] || ''} ${name}`), name });
  }
  return {
    name: m.strMeal,
    photoUrl: m.strMealThumb || null,
    sourceUrl: /^https?:\/\//.test(m.strSource || '') ? m.strSource : null,
    ingredients,
  };
}

// New dishes built around one ingredient. The list call has no ingredients, so
// a handful are looked up in full.
export async function findIdeas(ingredient: string, count = 8): Promise<RecipeDraft[]> {
  const exact = ingredient.trim().toLowerCase().replace(/\s+/g, '_');
  let list = await mealDb(`filter.php?i=${encodeURIComponent(exact)}`);
  if (!list.length) list = await mealDb(`filter.php?i=${encodeURIComponent(nameKey(ingredient).replace(/ /g, '_'))}`);
  const some = [...list].sort(() => Math.random() - 0.5).slice(0, count);
  const full = await Promise.all(some.map(m => mealDb(`lookup.php?i=${encodeURIComponent(m.idMeal)}`).catch(() => [])));
  return full.flat().map(toDraft);
}

export const findPhotos = async (name: string): Promise<string[]> =>
  (await mealDb(`search.php?s=${encodeURIComponent(name.trim())}`)).map(m => m.strMealThumb).filter(Boolean).slice(0, 6);
