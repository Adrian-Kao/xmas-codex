begin;
create schema if not exists app_private;
create extension if not exists pgcrypto with schema extensions;
revoke all on schema app_private from public, anon, authenticated;
alter default privileges for role postgres in schema app_private revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema app_private revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

create type app_private.game_mode as enum ('heaven-hell','zhuyin','emoji','keyword','secret-santa','anonymous-wishlist','draw-wishlist');
create type app_private.room_status as enum ('waiting','collecting','drawing','assigned','preparing','revealing','completed','archived','cancelled');
create type app_private.member_role as enum ('host','member');
create type app_private.membership_status as enum ('active','left','removed');
create type app_private.submission_status as enum ('draft','submitted','locked');
create type app_private.gift_type as enum ('heaven','hell');
create type app_private.media_status as enum ('pending','committed','abandoned');

create table app_private.profiles (
 id uuid primary key references auth.users(id) on delete restrict,
 display_name varchar(50) not null check (length(btrim(display_name)) between 1 and 50),
 avatar_path text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table app_private.rooms (
 id uuid primary key default gen_random_uuid(), join_code varchar(8) not null unique check (join_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
 host_id uuid not null references app_private.profiles(id) on delete restrict,
 name varchar(100) not null check(length(btrim(name)) between 1 and 100), game_mode app_private.game_mode not null,
 status app_private.room_status not null default 'waiting', max_players integer not null check(max_players between 2 and 50),
 budget_min numeric(10,2) check(budget_min>=0), budget_max numeric(10,2) check(budget_max>=0),
 currency char(3) not null default 'TWD' check(currency ~ '^[A-Z]{3}$'), settings jsonb not null default '{}',
 join_deadline timestamptz, wish_deadline timestamptz, exchange_at timestamptz,
 locked_at timestamptz, assigned_at timestamptz, revealed_at timestamptz, completed_at timestamptz, archived_at timestamptz,
 revision bigint not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(budget_min is null or budget_max is null or budget_min<=budget_max)
);
create index rooms_host_idx on app_private.rooms(host_id);
create index rooms_status_created_idx on app_private.rooms(status,created_at desc,id);
create table app_private.room_members (
 id uuid primary key default gen_random_uuid(), room_id uuid not null references app_private.rooms(id) on delete restrict,
 user_id uuid not null references app_private.profiles(id) on delete restrict,
 nickname varchar(50) not null check(length(btrim(nickname)) between 1 and 50),
 role app_private.member_role not null default 'member', membership_status app_private.membership_status not null default 'active',
 is_ready boolean not null default false, joined_at timestamptz not null default now(), last_seen_at timestamptz,
 unique(room_id,user_id), unique(room_id,id)
);
create unique index room_one_host_idx on app_private.room_members(room_id) where role='host' and membership_status='active';
create index members_user_idx on app_private.room_members(user_id,room_id);
create index members_room_status_idx on app_private.room_members(room_id,membership_status);
create table app_private.member_progress (
 member_id uuid primary key, room_id uuid not null,
 wish_submitted_at timestamptz, assignment_viewed_at timestamptz, guess_submitted_at timestamptz,
 gift_ready_at timestamptz, exchanged_at timestamptz, reveal_viewed_at timestamptz,
 updated_at timestamptz not null default now(),
 foreign key(room_id,member_id) references app_private.room_members(room_id,id) on delete restrict
);
create index progress_room_idx on app_private.member_progress(room_id,member_id);
create table app_private.assignments (
 id uuid primary key default gen_random_uuid(), room_id uuid not null references app_private.rooms(id) on delete restrict,
 giver_id uuid not null, receiver_id uuid not null, created_at timestamptz not null default now(),
 unique(room_id,id), unique(room_id,giver_id), unique(room_id,receiver_id), check(giver_id<>receiver_id),
 foreign key(room_id,giver_id) references app_private.room_members(room_id,id) on delete restrict,
 foreign key(room_id,receiver_id) references app_private.room_members(room_id,id) on delete restrict
);
create table app_private.wishes (
 id uuid primary key default gen_random_uuid(), room_id uuid not null references app_private.rooms(id) on delete restrict,
 member_id uuid not null, answer text check(length(answer)<=200), status app_private.submission_status not null default 'draft',
 revision integer not null default 0 check(revision>=0), submitted_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(room_id,id), unique(room_id,member_id),
 foreign key(room_id,member_id) references app_private.room_members(room_id,id) on delete restrict
);
create table app_private.zhuyin_clues (
 wish_id uuid primary key, room_id uuid not null, symbols text[] not null default '{}', hint text check(length(hint)<=200),
 foreign key(room_id,wish_id) references app_private.wishes(room_id,id) on delete restrict
);
create table app_private.emoji_clues (
 wish_id uuid primary key, room_id uuid not null, emojis text[] not null default '{}', hint text check(length(hint)<=200),
 foreign key(room_id,wish_id) references app_private.wishes(room_id,id) on delete restrict
);
create table app_private.keyword_clues (
 wish_id uuid primary key, room_id uuid not null, keywords text[] not null check(cardinality(keywords)=3),
 foreign key(room_id,wish_id) references app_private.wishes(room_id,id) on delete restrict
);
create table app_private.secret_santa_preferences (
 wish_id uuid primary key, room_id uuid not null, interests text[] not null default '{}', preferred_categories text[] not null default '{}',
 avoid_items text[] not null default '{}', note text check(length(note)<=500),
 foreign key(room_id,wish_id) references app_private.wishes(room_id,id) on delete restrict
);
create table app_private.wishlist_items (
 id uuid primary key default gen_random_uuid(), room_id uuid not null, wish_id uuid not null,
 product_name varchar(200) not null check(length(btrim(product_name)) between 1 and 200), product_url text not null check(length(product_url)<=2048),
 image_path text, price numeric(10,2) check(price>=0), currency char(3) not null default 'TWD' check(currency ~ '^[A-Z]{3}$'),
 description text check(length(description)<=500), category varchar(50),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(room_id,id), foreign key(room_id,wish_id) references app_private.wishes(room_id,id) on delete restrict
);
create index items_wish_idx on app_private.wishlist_items(room_id,wish_id);
create table app_private.drawings (
 id uuid primary key default gen_random_uuid(), room_id uuid not null, wish_id uuid not null unique,
 canvas_width integer not null default 800 check(canvas_width=800), canvas_height integer not null default 500 check(canvas_height=500),
 background_color varchar(7) not null default '#ffffff' check(background_color='#ffffff'),
 strokes jsonb not null default '{"version":1,"strokes":[]}', image_path text,
 revision integer not null default 0 check(revision>=0), submitted_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(room_id,id), foreign key(room_id,wish_id) references app_private.wishes(room_id,id) on delete restrict
);
create index drawings_wish_idx on app_private.drawings(room_id,wish_id);
create table app_private.gifts (
 id uuid primary key default gen_random_uuid(), room_id uuid not null references app_private.rooms(id) on delete restrict,
 owner_id uuid not null, gift_type app_private.gift_type not null, gift_number integer not null check(gift_number>0),
 description text check(length(description)<=500), image_path text, created_at timestamptz not null default now(),
 unique(room_id,gift_type,gift_number), unique(room_id,owner_id,gift_type), unique(room_id,id,gift_type), unique(room_id,id),
 foreign key(room_id,owner_id) references app_private.room_members(room_id,id) on delete restrict
);
create table app_private.draw_results (
 id uuid primary key default gen_random_uuid(), room_id uuid not null, member_id uuid not null, gift_id uuid not null unique,
 gift_type app_private.gift_type not null, allocated_at timestamptz not null default now(), drawn_at timestamptz,
 unique(room_id,member_id,gift_type),
 foreign key(room_id,member_id) references app_private.room_members(room_id,id) on delete restrict,
 foreign key(room_id,gift_id,gift_type) references app_private.gifts(room_id,id,gift_type) on delete restrict
);
create index draw_gift_scope_idx on app_private.draw_results(room_id,gift_id,gift_type);
create table app_private.guesses (
 id uuid primary key default gen_random_uuid(), room_id uuid not null, assignment_id uuid not null unique,
 guess_text text check(length(guess_text)<=200), wishlist_item_id uuid,
 status app_private.submission_status not null default 'draft', is_correct boolean,
 revision integer not null default 0, submitted_at timestamptz, updated_at timestamptz not null default now(),
 check(guess_text is null or wishlist_item_id is null),
 foreign key(room_id,assignment_id) references app_private.assignments(room_id,id) on delete restrict,
 foreign key(room_id,wishlist_item_id) references app_private.wishlist_items(room_id,id) on delete restrict
);
create index guesses_assignment_idx on app_private.guesses(room_id,assignment_id);
create index guesses_item_idx on app_private.guesses(room_id,wishlist_item_id);
create table app_private.sender_guesses (
 id uuid primary key default gen_random_uuid(), room_id uuid not null, receiver_id uuid not null, guessed_giver_id uuid not null,
 is_correct boolean, submitted_at timestamptz not null default now(), unique(room_id,receiver_id), check(receiver_id<>guessed_giver_id),
 foreign key(room_id,receiver_id) references app_private.room_members(room_id,id) on delete restrict,
 foreign key(room_id,guessed_giver_id) references app_private.room_members(room_id,id) on delete restrict
);
create index sender_guesses_giver_idx on app_private.sender_guesses(room_id,guessed_giver_id);
create table app_private.room_events (
 id uuid primary key default gen_random_uuid(), room_id uuid not null references app_private.rooms(id) on delete restrict,
 actor_member_id uuid, event_type varchar(50) not null, payload jsonb not null default '{}', created_at timestamptz not null default now(),
 foreign key(room_id,actor_member_id) references app_private.room_members(room_id,id) on delete restrict
);
create index events_room_time_idx on app_private.room_events(room_id,created_at,id);
create index events_actor_idx on app_private.room_events(room_id,actor_member_id);
create table app_private.media_uploads (
 id uuid primary key default gen_random_uuid(), room_id uuid not null, member_id uuid not null,
 purpose text not null check(purpose in ('drawing','wishlist-image','gift-image')), resource_id uuid not null, source_revision integer,
 bucket text not null check(bucket in ('drawings','wishlist-images','gift-images')), object_key text not null,
 status app_private.media_status not null default 'pending', expires_at timestamptz not null default(now()+interval '15 minutes'),
 mime_type text not null, verified_at timestamptz, sha256 text, byte_size bigint, width integer, height integer,
 created_at timestamptz not null default now(), committed_at timestamptz,
 unique(bucket,object_key), foreign key(room_id,member_id) references app_private.room_members(room_id,id) on delete restrict
);
create index media_resource_idx on app_private.media_uploads(room_id,resource_id);
create index media_member_idx on app_private.media_uploads(room_id,member_id);
create index media_cleanup_idx on app_private.media_uploads(status,expires_at);
create table app_private.request_keys (
 user_id uuid not null references app_private.profiles(id) on delete restrict, operation text not null, request_id uuid not null,
 resource_id uuid references app_private.rooms(id) on delete restrict, payload jsonb not null, created_at timestamptz not null default now(),
 primary key(user_id,operation,request_id)
);
create index requests_resource_idx on app_private.request_keys(resource_id);
create table app_private.rate_limits (
 user_id uuid not null references auth.users(id) on delete restrict, operation text not null, window_start timestamptz not null,
 attempts integer not null, primary key(user_id,operation,window_start)
);
create table public.room_sync (
 room_id uuid primary key references app_private.rooms(id) on delete restrict, revision bigint not null default 0
);

do $$ declare t record; begin
 for t in select tablename from pg_tables where schemaname='app_private' loop
  execute format('alter table app_private.%I enable row level security',t.tablename);
 end loop;
end $$;
revoke all on all tables in schema app_private from public, anon, authenticated;
revoke all on public.room_sync from public, anon, authenticated;
alter table public.room_sync enable row level security;
commit;
