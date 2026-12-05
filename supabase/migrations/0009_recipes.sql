-- Nicholasfit: saved recipes (from a recipe link or pasted ingredients), shared between your iPhone, iPad and browser.
-- One row per user holding a small JSON document. Safe to run more than once.
-- Run in the Supabase dashboard: SQL Editor > New query > paste > Run.

create table if not exists public.recipes (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.recipes enable row level security;
drop policy if exists "Own recipes" on public.recipes;
create policy "Own recipes" on public.recipes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
