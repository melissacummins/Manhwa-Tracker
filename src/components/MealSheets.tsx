// The panels that slide up inside Recipes & Meals: a recipe, the add/edit
// form, the "what did you use?" check-in, and the two pickers.

import { FormEvent, ReactNode, useState } from 'react';
import { ArrowLeftRight, CalendarDays, Check, CookingPot, ExternalLink, Image as ImageIcon, Link as LinkIcon, Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { RecipeDraft, findPhotos, importRecipe } from '../lib/mealData';
import {
  Change, Eaten, Ingredient, MealsData, Picks, Recipe, UNITS, addDays, ago, amountLabel, bestPicks, byName, lastHad, lastHadThisWay,
  mealName, missingFor, newId, recordMeals, resolve, round, runOut, stepFor, suggest, unconfirmed, usedBy,
} from '../lib/meals';
import { cn } from '../lib/utils';

export type Save = (changes: Change[]) => void;
export const FIELD = 'h-12 px-3.5 rounded-xl border border-shelfline bg-white text-base min-w-0 outline-none focus:border-gold placeholder:text-stone-500';
const PRIMARY = 'btn-primary h-12 flex items-center justify-center gap-2 disabled:opacity-50';
const SECONDARY = 'btn-secondary h-12 flex items-center justify-center gap-2 disabled:opacity-50';

export const dayLabel = (date: string) => new Date(`${date}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function RecipePhoto({ src, className }: { src: string | null; className: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (src && broken !== src) {
    return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} className={cn('object-cover bg-stone-200', className)} />;
  }
  return <div aria-hidden="true" className={cn('bg-flagsoft flex items-center justify-center', className)}><CookingPot className="w-6 h-6 text-flag" /></div>;
}

export function UnitSelect({ value, onChange, label }: { value: string; onChange: (u: string) => void; label: string }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} aria-label={label} className={cn(FIELD, 'px-2 w-[84px]')}>
      {UNITS.map(u => <option key={u} value={u}>{u || 'count'}</option>)}
    </select>
  );
}

export const parseAmount = (s: string): number | null => {
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? round(n) : null;
};

function SheetHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <h2 className="m-0 text-xl font-extrabold leading-tight pt-2">{title}</h2>
      <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-2 flex items-center justify-center rounded-full hover:bg-stone-100 flex-shrink-0">
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- One recipe
export function RecipeSheet({ recipe, data, today, initialPicks, onHad, onPlan, onEdit, onDelete, onClose }: {
  recipe: Recipe;
  data: MealsData;
  today: string;
  initialPicks?: Picks;
  onHad: (picks: Picks) => void;
  onPlan: (picks: Picks) => void;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const pantry = Object.values(data.pantry);
  const [picks, setPicks] = useState<Picks>(() => initialPicks ?? bestPicks(recipe, pantry));
  const last = lastHad(recipe);
  const thisWay = lastHadThisWay(recipe, picks);
  const missing = new Set(missingFor(recipe, picks, pantry).map(i => i.name));
  const swappable = recipe.ingredients.filter(i => i.swaps.length > 0);

  return (
    <div className="flex flex-col gap-5">
      <SheetHead title={mealName(recipe, picks)} onClose={onClose} />
      {recipe.photoUrl && <RecipePhoto src={recipe.photoUrl} className="w-full h-48 rounded-2xl" />}

      <div className="bg-flagsoft text-flag rounded-2xl px-4 py-3">
        <div className="text-lg font-extrabold">{last ? `Last had: ${ago(last, today).toLowerCase()}` : 'Not had yet'}</div>
        {last && swappable.length > 0 && (
          <div className="text-sm">{thisWay ? `This way: ${ago(thisWay, today).toLowerCase()}` : 'Never had it this way'}</div>
        )}
      </div>

      {swappable.map(i => (
        <div key={i.name} className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-stone-500 flex items-center gap-1.5"><ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />Swap {i.name.toLowerCase()}</span>
          <div className="flex flex-wrap gap-2">
            {[i.name, ...i.swaps].map(o => {
              const on = (picks[i.name] ?? i.name) === o;
              return <button key={o} type="button" aria-pressed={on} onClick={() => setPicks({ ...picks, [i.name]: o })} className={cn(on ? 'chip-on' : 'chip', 'h-11')}>{o}</button>;
            })}
          </div>
        </div>
      ))}

      <div>
        <h3 className="m-0 mb-1 text-[17px] font-extrabold">Ingredients</h3>
        <ul className="m-0 p-0 list-none">
          {resolve(recipe, picks).map((i, n) => (
            <li key={n} className="flex justify-between gap-3 py-2 text-[15px]">
              <span className="font-semibold">{i.name}{missing.has(i.name) && <span className="ml-2 text-xs font-bold text-flag">Need</span>}</span>
              <span className="text-stone-500 whitespace-nowrap">{amountLabel(i.amount, i.unit)}</span>
            </li>
          ))}
        </ul>
        {recipe.sourceUrl && (
          <a href={recipe.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-gold">
            <ExternalLink className="w-4 h-4" aria-hidden="true" />Original recipe
          </a>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <button type="button" onClick={() => onHad(picks)} className={PRIMARY}><Check className="w-[18px] h-[18px]" />We had this today</button>
        <button type="button" onClick={() => onPlan(picks)} className={SECONDARY}><CalendarDays className="w-[18px] h-[18px]" />Put it on the week</button>
        <div className="flex gap-2.5">
          <button type="button" onClick={onEdit} className={cn(SECONDARY, 'flex-1')}><Pencil className="w-4 h-4" />Edit</button>
          <button type="button" onClick={onDelete} className={cn(SECONDARY, 'flex-1 text-st-dropped')}><Trash2 className="w-4 h-4" />Delete</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Add / edit
interface Row { id: string; name: string; amount: string; unit: string; swaps: string }
const toRow = (i: Ingredient): Row => ({ id: newId(), name: i.name, amount: i.amount === null ? '' : String(round(i.amount)), unit: i.unit, swaps: i.swaps.join(', ') });
const blankRow = (): Row => ({ id: newId(), name: '', amount: '', unit: '', swaps: '' });

export function RecipeForm({ recipe, draft, today, onSave, onClose }: {
  recipe?: Recipe;
  draft?: RecipeDraft;
  today: string;
  onSave: (r: Recipe) => void;
  onClose: () => void;
}) {
  const start = recipe ?? draft;
  const last = recipe ? lastHad(recipe) : null;
  const [name, setName] = useState(start?.name ?? '');
  const [photo, setPhoto] = useState(start?.photoUrl ?? '');
  const [source, setSource] = useState(start?.sourceUrl ?? null);
  const [rows, setRows] = useState<Row[]>(() => start ? start.ingredients.map(toRow) : [blankRow(), blankRow(), blankRow()]);
  const [had, setHad] = useState(last ?? '');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<'link' | 'photo' | null>(null);
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const setRow = (id: string, change: Partial<Row>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...change } : r)));

  const doImport = async () => {
    setBusy('link'); setMessage('');
    try {
      const d = await importRecipe(link.trim());
      setName(d.name); setPhoto(d.photoUrl ?? ''); setSource(d.sourceUrl); setRows(d.ingredients.map(toRow));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'That site could not be read.');
    }
    setBusy(null);
  };
  const doPhotos = async () => {
    setBusy('photo'); setMessage('');
    const found = await findPhotos(name).catch(() => []);
    setPhotos(found);
    if (!found.length) setMessage(`No photo found for “${name.trim()}”. Try a simpler name, or paste a photo link.`);
    setBusy(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const seen = new Set<string>();
    const ingredients = rows.flatMap((r): Ingredient[] => {
      const n = r.name.trim();
      if (!n || seen.has(n.toLowerCase())) return [];
      seen.add(n.toLowerCase());
      const swaps = [...new Set(r.swaps.split(',').map(s => s.trim()).map(s => s.charAt(0).toUpperCase() + s.slice(1)).filter(s => s && s.toLowerCase() !== n.toLowerCase()))];
      return [{ name: n, amount: parseAmount(r.amount), unit: r.unit, swaps }];
    });
    if (!ingredients.length) { setMessage('Add at least one ingredient.'); return; }
    // The date field edits the most recent time only
    const latest = recipe?.history.find(h => h.date === last);
    const others = (recipe?.history ?? []).filter(h => h.date !== last && h.date !== had);
    onSave({
      id: recipe?.id ?? newId(),
      name: name.trim(),
      photoUrl: /^https:\/\//.test(photo.trim()) ? photo.trim() : null,
      sourceUrl: source,
      ingredients,
      history: had ? [...others, { date: had, used: latest?.used ?? [] }] : others,
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <SheetHead title={recipe ? 'Edit recipe' : 'Add a recipe'} onClose={onClose} />

      {!start && (
        <div className="bg-goldsoft rounded-2xl p-3.5 flex flex-col gap-2.5">
          <label htmlFor="recipe-link" className="text-sm font-bold flex items-center gap-1.5"><LinkIcon className="w-4 h-4" aria-hidden="true" />Copy it from a website</label>
          <div className="flex gap-2">
            <input id="recipe-link" type="url" value={link} onChange={e => setLink(e.target.value)} placeholder="Paste the recipe link" className={cn(FIELD, 'flex-1')} />
            <button type="button" onClick={doImport} disabled={!link.trim() || busy !== null} className={PRIMARY}>{busy === 'link' ? 'Reading…' : 'Get it'}</button>
          </div>
        </div>
      )}
      {message && <p role="alert" className="m-0 text-sm font-semibold text-flag">{message}</p>}

      <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-stone-500">Name
        <input required maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder="Fried chicken" className={cn(FIELD, 'text-walnut font-bold')} />
      </label>

      <div className="flex flex-col gap-2">
        <div className="flex items-end gap-2">
          {photo && <RecipePhoto src={photo} className="w-12 h-12 rounded-xl flex-shrink-0" />}
          <label className="flex-1 min-w-0 flex flex-col gap-1.5 text-[13px] font-semibold text-stone-500">Photo link (optional)
            <input type="url" value={photo} onChange={e => setPhoto(e.target.value)} placeholder="https://" className={cn(FIELD, 'text-walnut w-full')} />
          </label>
          <button type="button" onClick={doPhotos} disabled={!name.trim() || busy !== null} className={cn(SECONDARY, 'px-3')}><ImageIcon className="w-4 h-4" />{busy === 'photo' ? 'Looking…' : 'Find one'}</button>
        </div>
        {photos.length > 0 && (
          <div className="flex gap-2 overflow-x-auto">
            {photos.map((p, n) => (
              <button key={p} type="button" aria-label={`Use photo ${n + 1}`} aria-pressed={photo === p} onClick={() => setPhoto(p)} className={cn('rounded-xl border-[3px] flex-shrink-0', photo === p ? 'border-gold' : 'border-transparent')}>
                <RecipePhoto src={p} className="w-20 h-20 rounded-lg" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <h3 className="m-0 text-[17px] font-extrabold">Ingredients and swaps</h3>
        {rows.map((r, n) => (
          <div key={r.id} className="border border-shelfline rounded-2xl p-3 flex flex-col gap-2">
            <div className="flex gap-2">
              <input value={r.name} maxLength={80} onChange={e => setRow(r.id, { name: e.target.value })} aria-label={`Ingredient ${n + 1}`} placeholder={['Chicken', 'Rice'][n] ?? 'Ingredient'} className={cn(FIELD, 'flex-1 font-semibold')} />
              <button type="button" onClick={() => setRows(rows.filter(x => x.id !== r.id))} aria-label={`Remove ${r.name || `ingredient ${n + 1}`}`} className="w-11 h-12 flex items-center justify-center text-stone-500 hover:text-st-dropped flex-shrink-0"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex gap-2">
              <input value={r.amount} inputMode="decimal" onChange={e => setRow(r.id, { amount: e.target.value })} aria-label={`Amount of ${r.name || `ingredient ${n + 1}`}`} placeholder="Qty" className={cn(FIELD, 'w-[72px]')} />
              <UnitSelect value={r.unit} onChange={unit => setRow(r.id, { unit })} label={`Unit for ${r.name || `ingredient ${n + 1}`}`} />
              <input value={r.swaps} onChange={e => setRow(r.id, { swaps: e.target.value })} aria-label={`Swaps for ${r.name || `ingredient ${n + 1}`}, separated by commas`} placeholder={!start && n === 1 ? 'or pasta, bread' : 'or swap with…'} className={cn(FIELD, 'flex-1')} />
            </div>
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, blankRow()])} className="h-12 rounded-xl border-[1.5px] border-dashed border-stone-400 text-stone-600 font-semibold flex items-center justify-center gap-2"><Plus className="w-[18px] h-[18px]" />Add an ingredient</button>
      </div>

      <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-stone-500">Last time you had it (optional)
        <input type="date" max={today} value={had} onChange={e => setHad(e.target.value)} className={cn(FIELD, 'text-walnut w-full')} />
      </label>
      <button type="submit" className={PRIMARY}>Save recipe</button>
    </form>
  );
}

// ---------------------------------------------------------------- Check-in
// With a meal: what that meal used. Without: the weekly "what did you use?"
export function CheckInSheet({ meal, data, today, onSave, onClose }: {
  meal?: Eaten;
  data: MealsData;
  today: string;
  onSave: Save;
  onClose: () => void;
}) {
  const pantry = Object.values(data.pantry).sort(byName);
  const [planned] = useState<Eaten[]>(() => meal ? [] : unconfirmed(data, today).map(date => {
    const p = data.plan[date];
    return { recipe: data.recipes[p.recipeId], picks: p.picks, date };
  }));
  const [skipped, setSkipped] = useState<string[]>([]);
  const [edits, setEdits] = useState<Record<string, number | null>>({}); // new amount; 0 = all gone

  const meals = meal ? [meal] : planned.filter(m => !skipped.includes(m.date));
  const used = usedBy(meals, pantry);
  const rows = meal ? pantry.filter(s => s.id in used) : pantry;
  const left = (s: typeof pantry[number]) =>
    s.id in edits ? edits[s.id] : s.amount === null ? null : Math.max(0, round(s.amount - (used[s.id] ?? 0)));

  const save = () => {
    const changes = recordMeals(data, meals);
    for (const date of skipped) changes.push([['plan', date], undefined]);
    for (const s of rows) {
      const amount = left(s);
      if (amount === 0) changes.push(...runOut(data, s));
      else if (amount !== s.amount) changes.push([['pantry', s.id], { ...s, amount }]);
    }
    if (!meal) changes.push([['lastCheckIn'], today]);
    onSave(changes);
  };

  return (
    <div className="flex flex-col gap-5">
      <SheetHead title={meal ? mealName(meal.recipe, meal.picks) : 'What did you use this week?'} onClose={onClose} />

      {planned.length > 0 && (
        <fieldset className="border-0 m-0 p-0 flex flex-col gap-1">
          <legend className="text-[17px] font-extrabold p-0 mb-1">Did you have these?</legend>
          {planned.map(m => (
            <label key={m.date} className="flex items-center gap-3 min-h-11">
              <input type="checkbox" checked={!skipped.includes(m.date)} onChange={e => setSkipped(e.target.checked ? skipped.filter(d => d !== m.date) : [...skipped, m.date])} className="w-5 h-5 accent-gold" />
              <span className="font-semibold">{mealName(m.recipe, m.picks)}</span>
              <span className="ml-auto text-[13px] text-stone-500 whitespace-nowrap">{dayLabel(m.date)}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="flex flex-col gap-1">
        <h3 className="m-0 text-[17px] font-extrabold">{rows.length ? 'What’s left' : 'Nothing to update'}</h3>
        <p className="m-0 mb-1 text-sm text-stone-500">
          {rows.length ? 'Fix anything that’s off. Items you’re out of go on the grocery list.' : 'None of these ingredients are in your kitchen list.'}
        </p>
        {rows.map(s => {
          const amount = left(s);
          const gone = amount === 0;
          const step = stepFor(s.unit);
          return (
            <div key={s.id} className="flex items-center gap-2 py-1.5">
              <div className="flex-1 min-w-0">
                <div className={cn('font-semibold leading-tight break-words', gone && 'line-through text-stone-500')}>{s.name}</div>
                {s.amount !== null && amount !== s.amount && <div className="text-[13px] text-stone-500">was {amountLabel(s.amount, s.unit)}</div>}
              </div>
              {s.amount !== null && (<>
                <button type="button" disabled={gone} aria-label={`Less ${s.name}`} onClick={() => setEdits({ ...edits, [s.id]: Math.max(0, round(amount! - step)) })} className="w-11 h-11 rounded-full border border-shelfline flex items-center justify-center disabled:opacity-40"><Minus className="w-4 h-4" /></button>
                <span aria-live="polite" className="w-[62px] text-center text-sm font-bold">{amountLabel(amount, s.unit)}</span>
                <button type="button" aria-label={`More ${s.name}`} onClick={() => setEdits({ ...edits, [s.id]: round(amount! + step) })} className="w-11 h-11 rounded-full border border-shelfline flex items-center justify-center"><Plus className="w-4 h-4" /></button>
              </>)}
              <button type="button" aria-pressed={gone} aria-label={`Out of ${s.name}`}
                onClick={() => {
                  const { [s.id]: _, ...rest } = edits;
                  setEdits(gone && s.id in edits ? rest : { ...edits, [s.id]: gone ? s.amount : 0 });
                }}
                className={cn('h-11 px-3 rounded-full text-sm font-bold border', gone ? 'bg-flag text-paper border-flag' : 'border-shelfline text-stone-600')}>Out</button>
            </div>
          );
        })}
      </div>

      <div className="flex gap-2.5">
        <button type="button" onClick={onClose} className={cn(SECONDARY, 'flex-1')}>{meal ? 'Cancel' : 'Not now'}</button>
        <button type="button" onClick={save} className={cn(PRIMARY, 'flex-1')}>Save</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Pickers
function PickRow({ onClick, children }: { onClick: () => void; children: ReactNode; key?: string }) {
  return <button type="button" onClick={onClick} className="w-full text-left min-h-14 py-2 flex items-center gap-3 hover:bg-stone-50 rounded-xl">{children}</button>;
}

export function DaySheet({ meal, data, today, onPick, onClose }: { meal: string; data: MealsData; today: string; onPick: (date: string) => void; onClose: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <SheetHead title={`${meal}: which day?`} onClose={onClose} />
      {Array.from({ length: 7 }, (_, n) => addDays(today, n)).map(date => {
        const p = data.plan[date];
        const r = p && data.recipes[p.recipeId];
        return (
          <PickRow key={date} onClick={() => onPick(date)}>
            <span className="font-bold w-28 flex-shrink-0">{date === today ? 'Today' : dayLabel(date)}</span>
            <span className="text-sm text-stone-500">{r ? `Replaces ${mealName(r, p.picks)}` : 'Free'}</span>
          </PickRow>
        );
      })}
    </div>
  );
}

export function MealSheet({ date, data, today, onPick, onClose }: { date: string; data: MealsData; today: string; onPick: (r: Recipe, picks: Picks) => void; onClose: () => void }) {
  const options = suggest(data);
  return (
    <div className="flex flex-col gap-2">
      <SheetHead title={`Pick a meal for ${dayLabel(date)}`} onClose={onClose} />
      {options.length === 0 && <p className="text-sm text-stone-500">Add a recipe first, then you can plan it here.</p>}
      {options.map(s => (
        <PickRow key={s.recipe.id} onClick={() => onPick(s.recipe, s.picks)}>
          <RecipePhoto src={s.recipe.photoUrl} className="w-12 h-12 rounded-xl flex-shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block font-bold leading-tight">{mealName(s.recipe, s.picks)}</span>
            <span className="text-[13px] text-stone-500">{s.missing.length ? `Need ${s.missing.map(i => i.name.toLowerCase()).join(', ')}` : 'You have everything'} · {ago(s.last, today)}</span>
          </span>
        </PickRow>
      ))}
    </div>
  );
}
