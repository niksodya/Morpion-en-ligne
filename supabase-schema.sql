-- Morpion en ligne — schéma Supabase
-- À coller tel quel dans Supabase > SQL Editor, puis Run.
-- Le serveur utilise la clé service_role (qui contourne la RLS).
-- RLS activée sans policy publique : personne d'autre ne peut lire/écrire.

create table if not exists public.users (
  name         text primary key,              -- nom en minuscules (clé)
  display_name text not null,                 -- nom affiché
  salt         text not null,
  hash         text not null,                 -- mot de passe haché scrypt, jamais en clair
  wins         int  not null default 0,
  losses       int  not null default 0,
  played       int  not null default 0,
  created_at   timestamptz not null default now(),
  last_seen    timestamptz
);

create table if not exists public.sessions (
  token_hash text primary key,                -- jeton de session haché SHA-256
  user_name  text not null references public.users(name) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.history (
  id         bigint generated always as identity primary key,
  user_name  text not null references public.users(name) on delete cascade,
  opponent   text not null,
  result     text not null check (result in ('win', 'loss')),
  manche     int  not null,
  code       text,
  created_at timestamptz not null default now()
);

create index if not exists history_user_idx on public.history (user_name, created_at);
create index if not exists sessions_user_idx on public.sessions (user_name);

alter table public.users    enable row level security;
alter table public.sessions enable row level security;
alter table public.history  enable row level security;
-- Aucune policy : seul le serveur (clé service_role) accède aux tables.
