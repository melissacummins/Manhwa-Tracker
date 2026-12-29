// Recipes & Meals: what to make tonight, all recipes, the week, the kitchen
// and the grocery list. The rules live in lib/meals.ts.

import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeftRight, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardCheck, CookingPot, BookOpen, Plus, Refrigerator, RotateCcw, Search, ShoppingCart, X } from 'lucide-react';
import { RecipeDraft, findIdeas } from '../lib/mealData';
import {
  Change, Eaten, MealsData, Picks, Recipe, Stock, addDays, ago, amountLabel, byName, checkInDue, dateStr, daysBetween, findStock, groceriesNeeded,
  lastHad, mealName, mondayOf, nameKey, newId, runOut, stockUp, suggest,
} from '../lib/meals';
import { cn } from '../lib/utils';
import { CheckInSheet, DaySheet, FIELD, MealSheet, RecipeForm, RecipePhoto, RecipeSheet, Save, UnitSelect, dayLabel, parseAmount } from './MealSheets';
import { AddButton, BackButton } from './ui';

type Tab = 'tonight' | 'recipes' | 'week' | 'kitchen' | 'groceries';
const TABS: { tab: Tab; label: string; Icon: typeof CookingPot }[] = [
  { tab: 'tonight', label: 'Tonight', Icon: CookingPot },
  { tab: 'recipes', label: 'Recipes', Icon: BookOpen },
  { tab: 'week', label: 'Week', Icon: CalendarDays },
  { tab: 'kitchen', label: 'Kitchen', Icon: Refrigerator },
  { tab: 'groceries', label: 'Groceries', Icon: ShoppingCart },
];

type Sheet =
  | { kind: 'recipe'; id: string; picks?: Picks }
  | { kind: 'form'; id?: string; draft?: RecipeDraft }
  | { kind: 'checkin'; meal?: Eaten }
  | { kind: 'day'; id: string; picks: Picks }
  | { kind: 'meal'; date: string };

// "Not now" holds until the app is next opened
let checkInSnoozed = false;

const CARD = 'bg-white border border-shelfline rounded-2xl';
const Heading = ({ children, side }: { children: ReactNode; side?: ReactNode }) => (
  <div className="flex justify-between items-baseline gap-3"><h2 className="m-0 text-[17px] font-extrabold">{children}</h2>{side}</div>
);
const Empty = ({ children }: { children: ReactNode }) => <p className={cn(CARD, 'm-0 p-4 text-sm text-stone-600')}>{children}</p>;
const LastPill = ({ date, today }: { date: string | null; today: string }) => (
  <span className={cn('text-xs font-bold px-2 py-[3px] rounded-full whitespace-nowrap', date && daysBetween(date, today) < 60 ? 'bg-stone-100 text-stone-600' : 'bg-flagsoft text-flag')}>{ago(date, today)}</span>
);

export function MealsSection({ data, saveError, onSave, openRecipeId, onHub }: {
  data: MealsData;
  saveError: string | null;
  onSave: Save;
  openRecipeId: string | null;
  onHub: () => void;
}) {
  const today = dateStr(new Date());
  const [tab, setTab] = useState<Tab>('tonight');
  const [sheet, setSheet] = useState<Sheet | null>(openRecipeId ? { kind: 'recipe', id: openRecipeId } : null);
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);

  // The weekly "what did you use?" reminder
  const due = checkInDue(data, today);
  useEffect(() => {
    if (due && !checkInSnoozed) setSheet(s => s ?? { kind: 'checkin' });
  }, [due]);

  const close = () => {
    if (sheet?.kind === 'checkin' && !sheet.meal) checkInSnoozed = true;
    setSheet(null);
  };
  // The phone's Back gesture closes the open panel instead of leaving the app
  const closeRef = useRef(close);
  closeRef.current = close;
  const sheetOpen = sheet !== null;
  useEffect(() => {
    if (!sheetOpen) return;
    history.pushState({ ccMeals: true }, '');
    const onPop = () => closeRef.current();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (history.state?.ccMeals) history.back();
    };
  }, [sheetOpen]);

  const saveAndClose = (changes: Change[]) => { onSave(changes); setSheet(null); };
  const plan = (date: string, recipeId: string, picks: Picks) => saveAndClose([[['plan', date], { recipeId, picks, had: false }]]);
  const openRecipe = (id: string, picks?: Picks) => setSheet({ kind: 'recipe', id, picks });
  const recipe = sheet && 'id' in sheet && sheet.id ? data.recipes[sheet.id] : undefined;

  const page = { data, today, onSave, openRecipe, setSheet };
  const nav = (desktop: boolean) => TABS.map(({ tab: t, label, Icon }) => (
    <button key={t} type="button" onClick={() => setTab(t)} aria-current={tab === t ? 'page' : undefined}
      className={cn(desktop ? 'h-11 px-3.5 rounded-full text-sm flex items-center gap-2' : 'flex-1 flex flex-col items-center gap-[3px] min-h-11 justify-center text-xs',
        tab === t ? 'text-gold font-bold' : 'text-stone-600 font-semibold', desktop && tab === t && 'bg-goldsoft')}>
      <Icon className={desktop ? 'w-4 h-4' : 'w-[22px] h-[22px]'} aria-hidden="true" />{label}
    </button>
  ));

  return (<>
    <main className="max-w-xl mx-auto px-5 pt-7 pb-28 lg:pb-12 flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <BackButton onClick={onHub} />
        <div className="flex-1 min-w-0">
          <span className="text-[13px] text-stone-500 font-medium">Recipes &amp; Meals</span>
          <h1 className="m-0 text-2xl font-extrabold tracking-[-0.02em]">
            {{ tonight: 'What can we make?', recipes: 'Recipes', week: 'Meal plan', kitchen: 'What we have', groceries: 'Grocery list' }[tab]}
          </h1>
        </div>
        {tab === 'recipes' && <AddButton onClick={() => setSheet({ kind: 'form' })} />}
      </div>
      <nav aria-label="Recipes and meals sections" className="hidden lg:flex gap-1">{nav(true)}</nav>
      {saveError && <p role="alert" className="m-0 bg-st-droppedsoft text-st-dropped rounded-2xl px-4 py-3 text-sm font-semibold">{saveError}</p>}

      {tab === 'tonight' ? <Tonight {...page} goTo={setTab} />
        : tab === 'recipes' ? <Recipes {...page} />
          : tab === 'week' ? <Week {...page} />
            : tab === 'kitchen' ? <Kitchen {...page} />
              : <Groceries {...page} />}
    </main>
    <nav aria-label="Recipes and meals" className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-white border-t border-shelfline flex items-center h-[68px] pb-[env(safe-area-inset-bottom)] box-content">{nav(false)}</nav>

    <AnimatePresence>
      {sheet && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" onKeyDown={e => e.key === 'Escape' && close()}>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }} transition={{ duration: 0.2 }}
            className="relative bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto px-5 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            {sheet.kind === 'form' ? (
              <RecipeForm recipe={recipe} draft={sheet.draft} today={today} onClose={close}
                onSave={r => { onSave([[['recipes', r.id], r]]); openRecipe(r.id); }} />
            ) : sheet.kind === 'checkin' ? (
              <CheckInSheet meal={sheet.meal} data={data} today={today} onSave={saveAndClose} onClose={close} />
            ) : sheet.kind === 'meal' ? (
              <MealSheet date={sheet.date} data={data} today={today} onClose={close} onPick={(r, picks) => plan(sheet.date, r.id, picks)} />
            ) : !recipe ? (
              <p className="py-6 text-center text-stone-500">This recipe is no longer here.</p>
            ) : sheet.kind === 'day' ? (
              <DaySheet meal={mealName(recipe, sheet.picks)} data={data} today={today} onClose={close} onPick={date => plan(date, recipe.id, sheet.picks)} />
            ) : (
              <RecipeSheet key={recipe.id} recipe={recipe} data={data} today={today} initialPicks={sheet.picks} onClose={close}
                onHad={picks => setSheet({ kind: 'checkin', meal: { recipe, picks, date: today } })}
                onPlan={picks => setSheet({ kind: 'day', id: recipe.id, picks })}
                onEdit={() => setSheet({ kind: 'form', id: recipe.id })}
                onDelete={() => {
                  if (!confirm(`Delete ${recipe.name}? Its history goes too.`)) return;
                  const planned = Object.keys(data.plan).filter(d => data.plan[d].recipeId === recipe.id);
                  saveAndClose([[['recipes', recipe.id], undefined], ...planned.map((d): Change => [['plan', d], undefined])]);
                }} />
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  </>);
}

interface PageProps {
  data: MealsData;
  today: string;
  onSave: Save;
  openRecipe: (id: string, picks?: Picks) => void;
  setSheet: (s: Sheet) => void;
}

// ---------------------------------------------------------------- Tonight
function Tonight({ data, today, openRecipe, setSheet, goTo }: PageProps & { goTo: (t: Tab) => void }) {
  const all = suggest(data);
  const ready = all.filter(s => !s.missing.length);
  const near = all.filter(s => s.missing.length > 0 && s.missing.length <= 3).slice(0, 6);
  const p = data.plan[today];
  const planned = p && !p.had ? data.recipes[p.recipeId] : undefined;

  const row = (s: typeof all[number]) => (
    <button key={s.recipe.id} type="button" onClick={() => openRecipe(s.recipe.id, s.picks)} className={cn(CARD, 'w-full text-left p-2.5 flex items-center gap-3 hover:shadow-sm transition-shadow')}>
      <RecipePhoto src={s.recipe.photoUrl} className="w-16 h-16 rounded-xl flex-shrink-0" />
      <span className="flex-1 min-w-0 flex flex-col gap-1 items-start">
        <span className="font-bold leading-snug">{mealName(s.recipe, s.picks)}</span>
        {s.missing.length > 0 && <span className="text-[13px] text-stone-600">Need {s.missing.map(i => i.name.toLowerCase()).join(', ')}</span>}
        <LastPill date={s.last} today={today} />
      </span>
    </button>
  );

  return (<>
    {planned && (
      <button type="button" onClick={() => openRecipe(planned.id, p.picks)} className="text-left bg-gold text-onaccent rounded-[20px] p-[18px]">
        <span className="block text-sm font-semibold">Planned for tonight</span>
        <span className="block text-xl font-extrabold">{mealName(planned, p.picks)}</span>
      </button>
    )}
    <section className="flex flex-col gap-2.5">
      <Heading side={ready.length > 1 && <span className="text-[13px] text-stone-500">Longest since you had it</span>}>You can make</Heading>
      {ready.length ? ready.map(row) : (
        <Empty>
          {all.length === 0 ? 'Add a few recipes and they’ll show up here when you have what they need.' : 'Nothing matches everything you have right now.'}{' '}
          <button type="button" onClick={() => goTo(all.length ? 'kitchen' : 'recipes')} className="min-h-11 font-bold text-gold">{all.length ? 'Update the kitchen' : 'Go to recipes'}</button>
        </Empty>
      )}
    </section>
    {near.length > 0 && <section className="flex flex-col gap-2.5"><Heading>Almost there</Heading>{near.map(row)}</section>}
    <Ideas data={data} onUse={draft => setSheet({ kind: 'form', draft })} />
  </>);
}

const MAINS = /chicken|beef|pork|salmon|fish|shrimp|prawn|turkey|lamb|tofu|egg/i;

function Ideas({ data, onUse }: { data: MealsData; onUse: (d: RecipeDraft) => void }) {
  const pantry = Object.values(data.pantry).sort((a, b) => Number(MAINS.test(b.name)) - Number(MAINS.test(a.name)) || byName(a, b));
  const [choice, setChoice] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [ideas, setIdeas] = useState<RecipeDraft[] | 'loading' | 'error'>('loading');
  const from = pantry.find(s => s.id === choice) ?? pantry[0];
  const name = from?.name;

  useEffect(() => {
    if (!name) return;
    let stale = false;
    setIdeas('loading');
    findIdeas(name).then(r => { if (!stale) setIdeas(r); }).catch(() => { if (!stale) setIdeas('error'); });
    return () => { stale = true; };
  }, [name, round]);

  if (!from) return null;
  const saved = new Set(Object.values(data.recipes).map(r => nameKey(r.name)));
  const fresh = Array.isArray(ideas)
    ? ideas.filter(d => !saved.has(nameKey(d.name)))
      .map(d => ({ d, need: d.ingredients.filter(i => !findStock(pantry, i.name)).length }))
      .sort((a, b) => a.need - b.need)
    : [];

  return (
    <section className="flex flex-col gap-2.5">
      <Heading side={fresh.length > 0 && (
        <button type="button" onClick={() => setRound(round + 1)} className="min-h-11 text-[13px] font-semibold text-gold flex items-center gap-1.5"><RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />Show others</button>
      )}>Something new</Heading>
      <div className="flex gap-2 overflow-x-auto -mx-5 px-5">
        {pantry.map(s => <button key={s.id} type="button" aria-pressed={s.id === from.id} onClick={() => setChoice(s.id)} className={cn(s.id === from.id ? 'chip-on' : 'chip', 'h-11 flex-shrink-0')}>{s.name}</button>)}
      </div>
      {ideas === 'loading' ? <p className="m-0 text-sm text-stone-500">Looking for ideas with {from.name.toLowerCase()}…</p>
        : ideas === 'error' ? <Empty>Ideas couldn’t load. Check your connection and try again. <button type="button" onClick={() => setRound(round + 1)} className="min-h-11 font-bold text-gold">Try again</button></Empty>
          : fresh.length === 0 ? <Empty>No new ideas with {from.name.toLowerCase()}. Try something else you have.</Empty>
            : (
              <div className="grid grid-cols-2 gap-3">
                {fresh.map(({ d, need }) => (
                  <button key={d.name} type="button" onClick={() => onUse(d)} className={cn(CARD, 'text-left overflow-hidden flex flex-col hover:shadow-sm transition-shadow')}>
                    <RecipePhoto src={d.photoUrl} className="w-full h-28" />
                    <span className="p-3 flex flex-col gap-0.5">
                      <span className="font-bold text-sm leading-snug">{d.name}</span>
                      <span className="text-[13px] text-stone-500">You have {d.ingredients.length - need} of {d.ingredients.length}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
    </section>
  );
}

// ---------------------------------------------------------------- Recipes
const SORTS = ['Longest ago', 'Recent', 'A to Z'] as const;

function Recipes({ data, today, openRecipe }: PageProps) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<typeof SORTS[number]>('Longest ago');
  const find = q.trim().toLowerCase();
  const total = Object.keys(data.recipes).length;
  const rows = Object.values(data.recipes)
    .filter(r => [r.name, ...r.ingredients.flatMap(i => [i.name, ...i.swaps])].some(n => n.toLowerCase().includes(find)))
    .map(r => ({ r, last: lastHad(r) }))
    .sort((a, b) => (sort === 'A to Z' ? 0 : (a.last ?? '').localeCompare(b.last ?? '') * (sort === 'Recent' ? -1 : 1)) || byName(a.r, b.r));

  if (!total) return <Empty>No recipes yet. Tap Add to type one in or copy it from a website.</Empty>;
  return (<>
    <label className="flex items-center gap-2.5 bg-white border border-shelfline rounded-[14px] px-3.5 h-12 focus-within:border-gold">
      <Search className="w-[18px] h-[18px] text-stone-500" aria-hidden="true" />
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search recipes or ingredients" aria-label="Search recipes or ingredients" className="border-0 outline-none bg-transparent text-base flex-1 min-w-0 placeholder:text-stone-500" />
    </label>
    <div className="flex gap-2">{SORTS.map(s => <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={cn(sort === s ? 'chip-on' : 'chip', 'h-11')}>{s}</button>)}</div>
    <div className="flex flex-col gap-2.5">
      {rows.length === 0 && <Empty>Nothing matches “{q.trim()}”.</Empty>}
      {rows.map(({ r, last }) => (
        <button key={r.id} type="button" onClick={() => openRecipe(r.id)} className={cn(CARD, 'text-left p-2.5 flex items-center gap-3 hover:shadow-sm transition-shadow')}>
          <RecipePhoto src={r.photoUrl} className="w-16 h-16 rounded-xl flex-shrink-0" />
          <span className="flex-1 min-w-0 flex flex-col gap-1 items-start">
            <span className="font-bold leading-snug">{r.name}</span>
            {r.ingredients.filter(i => i.swaps.length).slice(0, 2).map(i => (
              <span key={i.name} className="text-[13px] text-stone-500 flex items-center gap-1.5"><ArrowLeftRight className="w-3 h-3 flex-shrink-0" aria-hidden="true" />{[i.name, ...i.swaps].join(' or ').toLowerCase()}</span>
            ))}
            <LastPill date={last} today={today} />
          </span>
        </button>
      ))}
    </div>
  </>);
}

// ---------------------------------------------------------------- Week
function Week({ data, today, onSave, openRecipe, setSheet }: PageProps) {
  const [monday, setMonday] = useState(() => mondayOf(today));
  const arrow = 'w-11 h-11 rounded-full bg-white border border-shelfline flex items-center justify-center';
  return (<>
    <div className="flex items-center justify-between">
      <button type="button" aria-label="Previous week" onClick={() => setMonday(addDays(monday, -7))} className={arrow}><ChevronLeft className="w-5 h-5" /></button>
      <span className="font-bold">{monday === mondayOf(today) ? 'This week' : `Week of ${dayLabel(monday)}`}</span>
      <button type="button" aria-label="Next week" onClick={() => setMonday(addDays(monday, 7))} className={arrow}><ChevronRight className="w-5 h-5" /></button>
    </div>
    <div className="flex flex-col gap-2">
      {Array.from({ length: 7 }, (_, n) => addDays(monday, n)).map(date => {
        const p = data.plan[date];
        const r = p && data.recipes[p.recipeId];
        const d = new Date(`${date}T12:00`);
        return (
          <div key={date} className={cn(CARD, 'min-h-[68px] pl-3.5 pr-2 py-2 flex items-center gap-3', date === today && 'border-gold bg-goldsoft')}>
            <div className="w-9 text-center flex-shrink-0">
              <div className="text-xs font-semibold text-stone-500">{d.toLocaleDateString(undefined, { weekday: 'short' })}</div>
              <div className="text-lg font-extrabold leading-tight">{d.getDate()}</div>
            </div>
            {r ? (<>
              <button type="button" onClick={() => openRecipe(r.id, p.picks)} className="flex-1 min-w-0 min-h-11 text-left font-bold leading-snug">{mealName(r, p.picks)}</button>
              {p.had ? <span className="text-xs font-bold px-2 py-[3px] rounded-full bg-st-completedsoft text-st-completed mr-2">Had it</span> : (<>
                {date <= today && <button type="button" onClick={() => setSheet({ kind: 'checkin', meal: { recipe: r, picks: p.picks, date } })} className="h-11 px-3 rounded-full bg-gold text-onaccent text-sm font-bold whitespace-nowrap">Had it?</button>}
                <button type="button" aria-label={`Remove ${r.name} from ${dayLabel(date)}`} onClick={() => onSave([[['plan', date], undefined]])} className="w-11 h-11 flex items-center justify-center text-stone-500"><X className="w-[18px] h-[18px]" /></button>
              </>)}
            </>) : (<>
              <span className="flex-1 text-sm text-stone-500">Nothing planned</span>
              {date >= today && <button type="button" onClick={() => setSheet({ kind: 'meal', date })} className="h-11 px-3 text-sm font-bold text-gold flex items-center gap-1"><Plus className="w-4 h-4" aria-hidden="true" />Pick</button>}
            </>)}
          </div>
        );
      })}
    </div>
  </>);
}

// ---------------------------------------------------------------- Kitchen
function AddItem({ placeholder, onAdd }: { placeholder: string; onAdd: (item: Omit<Stock, 'id'>) => void }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const n = parseAmount(amount);
    onAdd({ name: name.trim(), amount: n, unit: n === null ? '' : unit });
    setName(''); setAmount(''); setUnit('');
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <input value={name} maxLength={80} onChange={e => setName(e.target.value)} aria-label="Item" placeholder={placeholder} className={cn(FIELD, 'w-full')} />
      <input value={amount} inputMode="decimal" onChange={e => setAmount(e.target.value)} aria-label="How much (optional)" placeholder="How much?" className={cn(FIELD, 'flex-1')} />
      <UnitSelect value={unit} onChange={setUnit} label="Unit" />
      <button type="submit" disabled={!name.trim()} className="btn-primary h-12 disabled:opacity-50">Add</button>
    </form>
  );
}

function Kitchen({ data, today, onSave, setSheet }: PageProps) {
  const pantry = Object.values(data.pantry).sort(byName);
  return (<>
    <AddItem placeholder="Chicken" onAdd={item => onSave(stockUp(data, item, today))} />
    {pantry.length === 0 ? <Empty>Add what’s in the kitchen, with amounts for the things you want to keep count of. Salt, pepper and water are assumed.</Empty> : (<>
      <button type="button" onClick={() => setSheet({ kind: 'checkin' })} className="btn-secondary h-12 flex items-center justify-center gap-2"><ClipboardCheck className="w-[18px] h-[18px]" aria-hidden="true" />What did we use?</button>
      <ul className={cn(CARD, 'm-0 px-3.5 py-1 list-none')}>
        {pantry.map(s => <KitchenRow key={s.id} item={s} onSave={onSave} onOut={() => onSave(runOut(data, s))} />)}
      </ul>
    </>)}
  </>);
}

function KitchenRow({ item, onSave, onOut }: { item: Stock; onSave: Save; onOut: () => void; key?: string }) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState(item.unit);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = parseAmount(amount);
    onSave([[['pantry', item.id], { ...item, amount: n, unit: n === null ? '' : unit }]]);
    setEditing(false);
  };
  return (
    <li className="py-1.5 flex flex-wrap items-center gap-2">
      <span className="flex-1 min-w-[90px] font-semibold break-words">{item.name}</span>
      {editing ? (
        <form onSubmit={save} className="flex gap-2">
          <input autoFocus value={amount} inputMode="decimal" onChange={e => setAmount(e.target.value)} aria-label={`Amount of ${item.name}`} placeholder="Qty" className={cn(FIELD, 'w-[72px]')} />
          <UnitSelect value={unit} onChange={setUnit} label={`Unit for ${item.name}`} />
          <button type="submit" className="btn-primary h-12">Save</button>
        </form>
      ) : (<>
        <button type="button" aria-label={`Change amount of ${item.name}, now ${amountLabel(item.amount, item.unit) || 'some'}`}
          onClick={() => { setAmount(item.amount === null ? '' : String(item.amount)); setUnit(item.unit); setEditing(true); }}
          className="h-11 px-3 text-gold font-bold text-[15px]">{amountLabel(item.amount, item.unit) || 'Some'}</button>
        <button type="button" onClick={onOut} aria-label={`Out of ${item.name}, add it to the grocery list`} className="h-11 px-3 rounded-full border border-shelfline text-sm font-bold text-stone-600">Out</button>
      </>)}
    </li>
  );
}

// ---------------------------------------------------------------- Groceries
function Groceries({ data, today, onSave }: PageProps) {
  const needed = groceriesNeeded(data, today);
  const listed = Object.values(data.grocery).sort(byName);

  const row = (key: string, name: string, detail: string, onGot: () => void, onRemove?: () => void) => (
    <li key={key} className="py-1.5 flex items-center gap-3">
      <button type="button" onClick={onGot} aria-label={`Got ${name}, put it in the kitchen`} className="h-11 px-3 rounded-full bg-goldsoft text-gold text-sm font-bold flex items-center gap-1.5 flex-shrink-0"><Check className="w-4 h-4" aria-hidden="true" />Got it</button>
      <span className="flex-1 min-w-0"><span className="block font-semibold leading-tight break-words">{name}</span>{detail && <span className="text-[13px] text-stone-500">{detail}</span>}</span>
      {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${name} from the list`} className="w-11 h-11 flex items-center justify-center text-stone-500"><X className="w-[18px] h-[18px]" /></button>}
    </li>
  );

  return (<>
    <AddItem placeholder="Add something to buy" onAdd={item => { const id = newId(); onSave([[['grocery', id], { id, ...item }]]); }} />
    {needed.length > 0 && (
      <section className="flex flex-col gap-2.5">
        <Heading>For meals in the next 7 days</Heading>
        <ul className={cn(CARD, 'm-0 px-3 py-1 list-none')}>
          {needed.map(n => row(n.name, n.name, [amountLabel(n.amount, n.unit), n.meals.join(', ')].filter(Boolean).join(' · '),
            () => onSave(stockUp(data, n, today))))}
        </ul>
      </section>
    )}
    {listed.length > 0 && (
      <section className="flex flex-col gap-2.5">
        <Heading>Ran out or added</Heading>
        <ul className={cn(CARD, 'm-0 px-3 py-1 list-none')}>
          {listed.map(g => row(g.id, g.name, amountLabel(g.amount, g.unit),
            () => onSave([[['grocery', g.id], undefined], ...stockUp(data, g, today)]),
            () => onSave([[['grocery', g.id], undefined]])))}
        </ul>
      </section>
    )}
    {!needed.length && !listed.length && <Empty>Nothing to buy. Things you run out of, and whatever your planned meals are missing, show up here.</Empty>}
  </>);
}
