import { LibraryBig, LogOut, Plus, Settings } from 'lucide-react';
import { logout, User } from '../firebase';

export function Header({
  user,
  activePage,
  onNavigate,
  onOpenSettings,
  onAdd,
}: {
  user: User;
  activePage: 'continue' | 'excited' | 'shelves' | 'discover';
  onNavigate: (page: 'continue' | 'excited' | 'shelves' | 'discover') => void;
  onOpenSettings: () => void;
  onAdd: () => void;
}) {
  const firstName = user.displayName?.split(' ')[0];
  // Desktop: tabs sit in the header row. Phone: they get their own row
  // underneath, so the header never runs off the side of the screen.
  const tab = (page: 'continue' | 'excited' | 'shelves' | 'discover', label: string, mobile = false) => (
    <button
      key={page}
      onClick={() => onNavigate(page)}
      className={[
        'text-sm border-b-2 whitespace-nowrap',
        mobile ? 'pb-[10px] -mb-px' : 'pb-[19px] -mb-[21px]',
        activePage === page
          ? 'font-bold text-wine border-wine'
          : 'font-medium text-stone-500 hover:text-stone-700 border-transparent',
      ].join(' ')}
    >
      {label}
    </button>
  );
  const tabs = (mobile = false) => [
    tab('continue', 'Continue', mobile),
    tab('excited', 'Excited', mobile),
    tab('shelves', 'Shelves', mobile),
    tab('discover', 'Discover', mobile),
  ];
  return (
    <header className="sticky top-0 z-30 bg-cream/85 backdrop-blur-md border-b border-shelfline">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">
          <div className="flex items-center gap-2.5">
            <LibraryBig className="w-7 h-7 text-gold" />
            <span className="font-serif text-xl font-semibold whitespace-nowrap">
              {firstName ? `${firstName}’s ` : 'My '}<span className="text-gold">Library</span>
            </span>
            <nav className="hidden lg:flex items-center gap-5 ml-8">
              {tabs()}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-4">
            <button
              onClick={onAdd}
              className="btn-primary flex items-center gap-1.5 px-3 sm:px-4"
              title="Add a title"
            >
              <Plus className="w-5 h-5" />
              <span className="hidden sm:inline">Add</span>
            </button>
            <button
              onClick={onOpenSettings}
              className="p-2 text-stone-500 hover:bg-stone-100 rounded-xl transition-colors"
            >
              <Settings className="w-5 h-5" />
            </button>
            <div className="hidden sm:block h-8 w-px bg-stone-200" />
            <div className="flex items-center gap-3">
              <img
                src={user.photoURL || ''}
                alt={user.displayName || ''}
                className="w-8 h-8 rounded-full border border-stone-200"
                referrerPolicy="no-referrer"
              />
              <button
                onClick={logout}
                className="hidden sm:flex items-center gap-2 whitespace-nowrap text-sm font-medium text-stone-600 hover:text-red-600 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
        <nav className="lg:hidden flex items-end gap-6 h-9 -mt-1 overflow-x-auto">
          {tabs(true)}
        </nav>
      </div>
    </header>
  );
}
