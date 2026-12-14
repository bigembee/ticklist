# Ticklist

A to-do list web app with user accounts. Sign up, make lists, add items and tick them off; everything is saved on the server, so the same lists show up on any browser or device.

**Live app:** https://ticklist-one.vercel.app

**Source code:** https://github.com/bigembee/ticklist

**Test account for judges:** provided with the submission (it already has a list with a mix of done and open items).

## What was built

**Accounts**
- Sign up and log in with email and password; log out from the top bar.
- The session survives page refreshes until you log out or it expires.
- Signed-out visitors are sent to the login page and cannot load any list data.
- Clear errors for empty fields, invalid emails, short passwords, wrong credentials and duplicate accounts.

**Lists**
- Create a list (you land straight in it, ready to add the first item).
- Rename a list, inline, from the list page or the overview.
- Delete a list, with a confirmation dialog.
- The overview shows only your own lists, each with its number of open items.

**Items**
- Add, edit (inline) and delete items.
- Tick an item done and untick it again. Done items are struck through and move to the bottom.
- Each list shows how many items are open.

**Stretch goals done**
- Filter a list by All, Open and Done, plus a "Clear completed" button (with confirmation).
- Dark mode, following the device setting.
- Keyboard and screen-reader support: labelled controls, visible focus, Escape cancels an edit, a skip link, and focus kept in place as the list re-renders.
- Responsive layout from small phones to desktop.

## Stack and hosting

| Part | Choice |
| --- | --- |
| Front end | Plain HTML, CSS and JavaScript (ES modules), no framework or build step |
| Auth | Supabase Auth (email and password; passwords are hashed with bcrypt by Supabase) |
| Database | Supabase Postgres |
| Hosting | Vercel (static site, HTTPS) |

### Security

- **Row Level Security** on every table. Each row stores its owner's user id, and policies only let a signed-in user select, insert, update or delete their own rows. An item can only be added to, or moved into, a list the same user owns. Signed-out requests have no table privileges at all. This is enforced by the database, so editing URLs or calling the API directly cannot reach someone else's data. See [`supabase/schema.sql`](supabase/schema.sql).
- **No secrets in the repo.** `public/config.js` is generated at build time from environment variables. The browser only ever gets the Supabase *publishable* key, which is designed to be public; the service-role key is never used.
- **HTTPS** everywhere (Vercel and Supabase), plus security headers including a Content Security Policy (see [`vercel.json`](vercel.json)).
- User text is always inserted with `textContent`, never as HTML.

## Project layout

```
public/              the site that gets deployed
  index.html         page structure for all three screens
  styles.css         styles, including dark mode
  app.js             all app logic: routing, auth, lists, items
  config.js          generated, not committed
scripts/
  make-config.mjs    writes public/config.js from env vars
  dev.mjs            tiny local static server
supabase/schema.sql  tables, indexes and security policies
vercel.json          build settings and security headers
```

## Run it locally

You need [Node.js](https://nodejs.org) 18 or newer and a free [Supabase](https://supabase.com) project.

1. **Set up the database.** In your Supabase project, open the SQL editor, paste in `supabase/schema.sql` and run it.
2. **Turn off email confirmation** (optional but recommended for testing): Authentication > Sign In / Providers > Email > switch off "Confirm email". With it on, new users must click a link in their inbox before they can log in.
3. **Add your keys.** Copy `.env.example` to `.env` and fill in the Project URL and publishable key (Project Settings > API Keys).
4. **Start the app:**

   ```
   npm run dev
   ```

   Then open http://localhost:5173. There are no dependencies to install.

## Deploying to Vercel

1. Import the repository into Vercel. `vercel.json` already sets the build command and output folder.
2. Add the environment variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the Vercel project settings.
3. Deploy. In Supabase, set Authentication > URL Configuration > Site URL to the live URL.

## Known issues and limits

- Items keep the order they were added in; there is no drag-and-drop reordering.
- No password reset by email yet.
- Lists can't be shared between users.
- Changes made on one device show on another after a refresh, not instantly.
