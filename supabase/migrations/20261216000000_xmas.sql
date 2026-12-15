-- Our Christmas Journey. Everything is prefixed xmas_ so it can share a project safely.
-- Guests have no account. Each browser keeps a random secret and sends it in x-guest-key;
-- rows store only its SHA-256, so the public "owner" column cannot be used to impersonate.

create schema xmas_private;
revoke all on schema xmas_private from public;

create table xmas_private.host (id int primary key check (id = 1), pass_hash text not null);
create table xmas_private.sessions (token_hash text primary key, created_at timestamptz not null default now());
create table xmas_private.attempts (ip text not null, at timestamptz not null default now());
create table xmas_private.hits (guest text not null, ip text not null, at timestamptz not null default now());
create index on xmas_private.hits (at);
create table xmas_private.tickets (
  path text primary key,
  owner text not null,
  removable boolean not null default false,
  at timestamptz not null default now()
);

create function xmas_private.header(n text) returns text language sql stable set search_path = '' as
$$ select nullif(current_setting('request.headers', true), '')::json ->> n $$;

create function xmas_private.hash(t text) returns text language sql immutable set search_path = '' as
$$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

create function xmas_private.ip() returns text language sql stable set search_path = '' as
$$ select coalesce(xmas_private.header('cf-connecting-ip'), xmas_private.header('x-forwarded-for'), 'unknown') $$;

create function public.xmas_guest_id() returns text language sql stable security definer set search_path = '' as
$$ select case when length(xmas_private.header('x-guest-key')) between 32 and 128
   then xmas_private.hash(xmas_private.header('x-guest-key')) end $$;

create function public.xmas_is_host() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from xmas_private.sessions
   where token_hash = xmas_private.hash(xmas_private.header('x-host-key'))
     and created_at > now() - interval '60 days') $$;

create function public.xmas_host_login(passcode text) returns text
language plpgsql security definer set search_path = '' as $$
declare token text; addr text := xmas_private.ip();
begin
  delete from xmas_private.attempts where at < now() - interval '15 minutes';
  if (select count(*) from xmas_private.attempts where ip = addr) >= 10
     or (select count(*) from xmas_private.attempts) >= 200 then return 'locked'; end if;
  if not exists (select 1 from xmas_private.host where pass_hash = extensions.crypt(left(passcode, 72), pass_hash)) then
    insert into xmas_private.attempts (ip) values (addr);
    return null;
  end if;
  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into xmas_private.sessions (token_hash) values (xmas_private.hash(token));
  return token;
end $$;

create function public.xmas_host_logout() returns void language sql security definer set search_path = '' as
$$ delete from xmas_private.sessions where token_hash = xmas_private.hash(xmas_private.header('x-host-key')) $$;

-- Tables ---------------------------------------------------------------

create table public.xmas_settings (
  id int primary key check (id = 1),
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 4000)
);

create table public.xmas_rsvps (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 40),
  coming boolean not null,
  people int not null check (people between 0 and 20),
  owner text not null, created_at timestamptz not null default now()
);

create table public.xmas_dishes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 40),
  dish text not null check (length(btrim(dish)) between 1 and 80),
  course text not null check (course in ('entree', 'main', 'dessert', 'drinks')),
  needs text[] not null default '{}' check (needs <@ array['oven', 'stove', 'micro', 'fridge'] and cardinality(needs) <= 4),
  mins int not null default 0 check (mins between 0 and 300),
  diet text[] not null default '{}' check (diet <@ array['veg', 'vegan', 'gf', 'df', 'nf', 'alc', 'na'] and cardinality(diet) <= 7),
  diet_other text not null default '' check (length(diet_other) <= 60),
  note text not null default '' check (length(note) <= 80),
  owner text not null, created_at timestamptz not null default now()
);

create table public.xmas_gear (
  id uuid primary key default gen_random_uuid(),
  item text not null check (length(btrim(item)) between 1 and 60),
  cat text not null check (cat in ('furniture', 'utensils', 'other')),
  owner text not null, created_at timestamptz not null default now()
);

create table public.xmas_gear_claims (
  id uuid primary key default gen_random_uuid(),
  gear_id uuid not null references public.xmas_gear on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  owner text not null, created_at timestamptz not null default now(),
  unique (gear_id, owner)
);

create table public.xmas_songs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 80),
  artist text not null default '' check (length(artist) <= 60),
  link text not null default '' check (link = '' or (length(link) <= 200 and link ~ '^https://(open\.spotify\.com|spotify\.link)/')),
  added_by text not null default '' check (length(added_by) <= 40),
  owner text not null, created_at timestamptz not null default now()
);

create table public.xmas_photos (
  id uuid primary key default gen_random_uuid(),
  path text not null unique check (path ~ '^[0-9a-f-]{36}\.jpg$'),
  caption text not null default '' check (length(caption) <= 60),
  added_by text not null check (length(btrim(added_by)) between 1 and 40),
  width int not null check (width between 1 and 4000),
  height int not null check (height between 1 and 4000),
  owner text not null, created_at timestamptz not null default now()
);

-- Spam limits: per browser, per network (a whole party shares one wifi), and in total.
create function xmas_private.rate_limit(g text) returns void
language plpgsql security definer set search_path = '' as $$
declare addr text := xmas_private.ip();
begin
  delete from xmas_private.hits where at < now() - interval '10 minutes';
  if (select count(*) from xmas_private.hits where guest = g) >= 120
     or (select count(*) from xmas_private.hits where ip = addr) >= 600 then
    raise exception 'Too many entries, please wait a few minutes' using errcode = 'P0001';
  end if;
  insert into xmas_private.hits (guest, ip) values (g, addr);
end $$;

create function xmas_private.before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare g text := public.xmas_guest_id(); n int;
begin
  if g is null then raise exception 'Missing guest key' using errcode = '42501'; end if;
  perform xmas_private.rate_limit(g);
  execute format('select count(*) from %I.%I', tg_table_schema, tg_table_name) into n;
  if n >= 600 then raise exception 'This list is full' using errcode = 'P0001'; end if;
  new.owner := g;
  new.created_at := now();
  return new;
end $$;

create function xmas_private.before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.id := old.id; new.owner := old.owner; new.created_at := old.created_at;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['xmas_rsvps', 'xmas_dishes', 'xmas_gear', 'xmas_gear_claims', 'xmas_songs', 'xmas_photos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to anon, authenticated', t);
    execute format('create policy "everyone reads" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "guests add their own" on public.%I for insert to anon, authenticated with check (owner = (select public.xmas_guest_id()))', t);
    execute format('create policy "own or host updates" on public.%I for update to anon, authenticated using (owner = (select public.xmas_guest_id()) or (select public.xmas_is_host()))', t);
    execute format('create policy "own or host deletes" on public.%I for delete to anon, authenticated using (owner = (select public.xmas_guest_id()) or (select public.xmas_is_host()))', t);
    execute format('create trigger stamp before insert on public.%I for each row execute function xmas_private.before_insert()', t);
    execute format('create trigger keep before update on public.%I for each row execute function xmas_private.before_update()', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

-- A published photo's file never changes.
revoke update on public.xmas_photos from anon, authenticated;

alter table public.xmas_settings enable row level security;
revoke all on public.xmas_settings from anon, authenticated;
grant select, update on public.xmas_settings to anon, authenticated;
create policy "everyone reads" on public.xmas_settings for select to anon, authenticated using (true);
create policy "host updates" on public.xmas_settings for update to anon, authenticated using ((select public.xmas_is_host()));
alter publication supabase_realtime add table public.xmas_settings;

-- Photo files ----------------------------------------------------------
-- 1. xmas_photo_ticket() reserves a secret path. 2. The file is uploaded to it.
-- 3. The photo row publishes it. Deleting the row is what makes the file deletable.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('xmas-photos', 'xmas-photos', true, 1572864, array['image/jpeg']);

create function public.xmas_photo_ticket() returns text
language plpgsql security definer set search_path = '' as $$
declare g text := public.xmas_guest_id(); p text := gen_random_uuid() || '.jpg';
begin
  if g is null then raise exception 'Missing guest key' using errcode = '42501'; end if;
  perform xmas_private.rate_limit(g);
  delete from xmas_private.tickets t where t.at < now() - interval '1 day'
    and not exists (select 1 from storage.objects o where o.bucket_id = 'xmas-photos' and o.name = t.path);
  if (select count(*) from xmas_private.tickets) >= 600 then
    raise exception 'The photo wall is full' using errcode = 'P0001';
  end if;
  insert into xmas_private.tickets (path, owner) values (p, g);
  return p;
end $$;

create function public.xmas_can_upload(p text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from xmas_private.tickets where path = p and not removable and at > now() - interval '1 hour') $$;

create function public.xmas_can_remove(p text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from xmas_private.tickets where path = p and removable) $$;

create policy "xmas guests upload to a reserved path" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'xmas-photos' and public.xmas_can_upload(name));
create policy "xmas removed photos are visible to delete" on storage.objects for select to anon, authenticated
  using (bucket_id = 'xmas-photos' and public.xmas_can_remove(name));
create policy "xmas removed photos can be deleted" on storage.objects for delete to anon, authenticated
  using (bucket_id = 'xmas-photos' and public.xmas_can_remove(name));

create function xmas_private.photo_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from xmas_private.tickets where path = new.path and owner = public.xmas_guest_id() and not removable)
     or not exists (select 1 from storage.objects where bucket_id = 'xmas-photos' and name = new.path) then
    raise exception 'Upload the photo first' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger zz_photo_check before insert on public.xmas_photos for each row execute function xmas_private.photo_check();

create function xmas_private.photo_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update xmas_private.tickets set removable = true where path = old.path;
  return null;
end $$;
create trigger photo_removed after delete on public.xmas_photos for each row execute function xmas_private.photo_removed();
