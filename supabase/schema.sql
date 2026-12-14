-- Ticklist database schema.
-- Run this once in the Supabase SQL editor (or with the Supabase CLI) on a new project.
--
-- Security model: every row stores the id of the user who owns it, and Row Level
-- Security policies only ever let a signed-in user read or write their own rows.
-- Signed-out visitors (the "anon" role) get no access at all. This holds even if
-- someone edits URLs or calls the API directly with the public key.

create table public.lists (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now()
);

create table public.items (
  id         uuid primary key default gen_random_uuid(),
  list_id    uuid not null references public.lists (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text       text not null check (char_length(btrim(text)) between 1 and 500),
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

create index lists_user_id_idx on public.lists (user_id, created_at);
create index items_list_id_idx on public.items (list_id, created_at);
create index items_user_id_idx on public.items (user_id);

alter table public.lists enable row level security;
alter table public.items enable row level security;

-- Only signed-in users get table privileges; anon gets nothing.
revoke all on public.lists, public.items from anon;
grant select, insert, update, delete on public.lists, public.items to authenticated;

-- Lists: owner only.
create policy "Users read their own lists" on public.lists
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users create their own lists" on public.lists
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own lists" on public.lists
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own lists" on public.lists
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Items: owner only, and an item can only live in a list the same user owns.
create policy "Users read their own items" on public.items
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users create items in their own lists" on public.items
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.lists l
      where l.id = list_id and l.user_id = (select auth.uid())
    )
  );

create policy "Users update their own items" on public.items
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.lists l
      where l.id = list_id and l.user_id = (select auth.uid())
    )
  );

create policy "Users delete their own items" on public.items
  for delete to authenticated
  using ((select auth.uid()) = user_id);
