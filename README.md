# Media Command Center

A personal tracker for manhwa (and soon movies, shows, and more), built with React, Vite, Tailwind, and Firebase.

See `AUDIT.md` for the project audit and `BUILD_DIRECTIVE.md` for the phased build plan.

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:
   `npm install`
2. (Phase 1+) Copy `.env.example` to `.env.local` and set `VITE_TMDB_API_KEY` for movie/TV search.
3. Run the app:
   `npm run dev`

## List sync (MyAnimeList + AniList)

- **Pull** (Sync → "Sync now"): reads your public MAL and/or AniList lists by
  username. Needs `MAL_CLIENT_ID` in Vercel for the MAL half.
- **Push to AniList**: needs `VITE_ANILIST_CLIENT_ID` in Vercel, then
  Sync → AniList → Connect.
- **Push to MyAnimeList**: in your MAL app settings
  (myanimelist.net/apiconfig), set the **App Redirect URL** to your site's
  root with a trailing slash (e.g. `https://your-site.vercel.app/`). If the
  app type is "web", also add its secret as `MAL_CLIENT_SECRET` in Vercel and
  redeploy. Then Sync → MyAnimeList → Connect.
