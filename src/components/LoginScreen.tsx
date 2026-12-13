import { BookOpenText, LogIn } from 'lucide-react';
import { motion } from 'motion/react';
import { login } from '../firebase';

export function LoginScreen() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-paper p-5">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white border border-shelfline rounded-3xl p-8 sm:p-10 max-w-sm w-full flex flex-col gap-5"
      >
        <div className="w-14 h-14 bg-gold text-onaccent rounded-2xl flex items-center justify-center">
          <BookOpenText className="w-7 h-7" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 text-[30px] font-extrabold tracking-[-0.02em]">Life Hub</h1>
          <p className="m-0 text-[15px] text-stone-500 leading-relaxed">
            Your manhwa, anime, books, movies and shows — all in one place, with covers. Sign in to open yours.
          </p>
        </div>
        <button
          onClick={login}
          className="h-[54px] rounded-2xl bg-gold text-onaccent text-base font-extrabold flex items-center justify-center gap-2 hover:opacity-90"
        >
          <LogIn className="w-5 h-5" aria-hidden="true" />
          Sign in with Google
        </button>
      </motion.div>
    </div>
  );
}
