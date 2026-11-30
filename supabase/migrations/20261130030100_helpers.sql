begin;
create function app_private.fail(p_code text) returns void language plpgsql set search_path='' as $$
begin raise exception using errcode='P0001', message=p_code; end $$;
create function app_private.require_uid() returns uuid language plpgsql stable set search_path='' as $$
declare u uuid:=auth.uid(); begin if u is null then perform app_private.fail('AUTH_REQUIRED'); end if; return u; end $$;
create function app_private.member(p_room uuid) returns app_private.room_members language plpgsql stable security definer set search_path='' as $$
declare m app_private.room_members; begin
 select * into m from app_private.room_members where room_id=p_room and user_id=app_private.require_uid() and membership_status='active';
 if not found then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if; return m;
end $$;
create function app_private.is_member(p_room uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.room_members where room_id=p_room and user_id=auth.uid() and membership_status='active')
$$;
create function app_private.lock_context(p_room uuid,p_host boolean default false) returns app_private.rooms language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 perform app_private.require_uid(); select * into r from app_private.rooms where id=p_room for update;
 if not found then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 m:=app_private.member(p_room);
 if p_host and (r.host_id<>auth.uid() or m.role<>'host') then perform app_private.fail('HOST_ONLY'); end if; return r;
end $$;
create function app_private.bump(p_room uuid,p_actor uuid,p_event text) returns void language plpgsql security definer set search_path='' as $$
declare v bigint; begin
 update app_private.rooms set revision=revision+1,updated_at=now() where id=p_room returning revision into v;
 insert into public.room_sync(room_id,revision) values(p_room,v) on conflict(room_id) do update set revision=excluded.revision;
 if p_event is not null then insert into app_private.room_events(room_id,actor_member_id,event_type) values(p_room,p_actor,p_event); end if;
end $$;
create function app_private.keys(p_data jsonb,p_allowed text[]) returns void language plpgsql immutable set search_path='' as $$
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>1048576 then perform app_private.fail('VALIDATION_FAILED'); end if;
 if exists(select 1 from jsonb_object_keys(p_data) k where not(k=any(p_allowed))) then perform app_private.fail('VALIDATION_FAILED'); end if;
end $$;
create function app_private.text_value(p_value text,p_min integer,p_max integer) returns text language plpgsql immutable set search_path='' as $$
declare v text:=nullif(btrim(p_value),''); begin
 if (v is null and p_min>0) or length(v)>p_max or v ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' then perform app_private.fail('VALIDATION_FAILED'); end if; return v;
end $$;
create function app_private.text_array(p_data jsonb,p_max integer,p_length integer) returns text[] language plpgsql immutable set search_path='' as $$
declare a text[]:='{}'; t jsonb; v text; begin
 if p_data is null then return a; end if;
 if jsonb_typeof(p_data)<>'array' or jsonb_array_length(p_data)>p_max then perform app_private.fail('VALIDATION_FAILED'); end if;
 for t in select value from jsonb_array_elements(p_data) loop
  if jsonb_typeof(t)<>'string' then perform app_private.fail('VALIDATION_FAILED'); end if;
  v:=app_private.text_value(t#>>'{}',0,p_length); a:=array_append(a,coalesce(v,''));
 end loop; return a;
end $$;
create function app_private.valid_url(p_url text) returns boolean language sql immutable set search_path='' as $$
 select p_url is not null and length(p_url) between 9 and 2048
 and p_url !~ '[[:space:][:cntrl:]]' and p_url !~ '\\' and p_url !~* '%(?:0[0-9a-f]|1[0-9a-f]|7f)'
 and p_url ~* '^https?://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
 and split_part(split_part(p_url,'://',2),'/',1) !~ '@'
$$;
create function app_private.settings(p_mode text,p_data jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare allowed text[]; k text; d jsonb; begin
 allowed:=case p_mode when 'heaven-hell' then array['exclude_own_gifts','heaven_budget_max','hell_budget_max']
 when 'anonymous-wishlist' then array['max_items_per_member','allow_sender_guess']
 when 'emoji' then array['max_emojis','allow_hint','allow_sender_guess']
 when 'zhuyin' then array['allow_hint','allow_sender_guess']
 when 'secret-santa' then array['require_preferences','allow_sender_guess'] else array['allow_sender_guess'] end;
 perform app_private.keys(p_data,allowed);
 for k in select jsonb_object_keys(p_data) loop
  if k in ('max_items_per_member','max_emojis') then
   if jsonb_typeof(p_data->k)<>'number' or (p_data->>k)!~'^[0-9]+$' or (p_data->>k)::int not between 1 and (case k when 'max_items_per_member' then 3 else 8 end) then perform app_private.fail('VALIDATION_FAILED'); end if;
  elsif k in ('heaven_budget_max','hell_budget_max') then
   if jsonb_typeof(p_data->k)<>'number' or (p_data->>k)::numeric<0 or (p_data->>k)::numeric>99999999 then perform app_private.fail('VALIDATION_FAILED'); end if;
  elsif jsonb_typeof(p_data->k)<>'boolean' then perform app_private.fail('VALIDATION_FAILED'); end if;
 end loop;
 d:=case p_mode when 'heaven-hell' then '{"exclude_own_gifts":true}'::jsonb
 when 'anonymous-wishlist' then '{"max_items_per_member":1,"allow_sender_guess":true}'::jsonb
 when 'emoji' then '{"max_emojis":5,"allow_hint":true,"allow_sender_guess":true}'::jsonb
 when 'zhuyin' then '{"allow_hint":true,"allow_sender_guess":true}'::jsonb
 when 'secret-santa' then '{"require_preferences":false,"allow_sender_guess":true}'::jsonb else '{"allow_sender_guess":true}'::jsonb end;
 return d||p_data;
end $$;
create function app_private.random_below(p_max integer) returns integer language plpgsql volatile set search_path='' as $$
declare v integer; cutoff integer; begin
 if p_max not between 1 and 50 then perform app_private.fail('INTERNAL_ERROR'); end if;
 cutoff:=(256/p_max)*p_max;
 loop v:=get_byte(extensions.gen_random_bytes(1),0); if v<cutoff then return (v%p_max)+1; end if; end loop;
end $$;
create function app_private.permutation(p_ids uuid[],p_exclude_self boolean default true) returns uuid[] language plpgsql volatile set search_path='' as $$
declare a uuid[]; n integer:=cardinality(p_ids); i integer; j integer; tmp uuid; valid boolean; begin
 if n not between 2 and 50 then perform app_private.fail('VALIDATION_FAILED'); end if;
 for attempt in 1..10000 loop
  a:=p_ids;
  for i in reverse n..2 loop j:=app_private.random_below(i); tmp:=a[i]; a[i]:=a[j]; a[j]:=tmp; end loop;
  valid:=true;
  if p_exclude_self then for i in 1..n loop if a[i]=p_ids[i] then valid:=false; exit; end if; end loop; end if;
  if valid then return a; end if;
 end loop; perform app_private.fail('INTERNAL_ERROR'); return null;
end $$;
create function app_private.pair(p_room uuid) returns void language plpgsql security definer set search_path='' as $$
declare a uuid[]; b uuid[]; i integer; begin
 select array_agg(id order by id) into a from app_private.room_members where room_id=p_room and membership_status='active';
 b:=app_private.permutation(a,true);
 for i in 1..cardinality(a) loop insert into app_private.assignments(room_id,giver_id,receiver_id) values(p_room,a[i],b[i]); end loop;
 update app_private.wishes set status='locked',updated_at=now() where room_id=p_room and status='submitted';
 update app_private.rooms set status='assigned',assigned_at=now() where id=p_room;
end $$;
create function app_private.editable(p_room app_private.rooms) returns void language plpgsql set search_path='' as $$
begin
 if p_room.status<>'collecting' then perform app_private.fail('INVALID_PHASE'); end if;
 if p_room.wish_deadline is not null and p_room.wish_deadline<now() then perform app_private.fail('DEADLINE_PASSED'); end if;
end $$;
create function app_private.validate_strokes(p_strokes jsonb,p_complete boolean default false) returns void language plpgsql immutable set search_path='' as $$
declare s jsonb; p jsonb; points integer:=0; ink boolean:=false; first_point jsonb; begin
 perform app_private.keys(p_strokes,array['version','strokes']);
 if not(p_strokes ?& array['version','strokes']) or p_strokes->'version' is distinct from '1'::jsonb or jsonb_typeof(p_strokes->'strokes') is distinct from 'array' or jsonb_array_length(p_strokes->'strokes')>1000 then perform app_private.fail('VALIDATION_FAILED'); end if;
 for s in select value from jsonb_array_elements(p_strokes->'strokes') loop
  perform app_private.keys(s,array['tool','color','width','points']);
  if not(s ?& array['tool','color','width','points']) or jsonb_typeof(s->'tool') is distinct from 'string' or jsonb_typeof(s->'color') is distinct from 'string' or s->>'tool' not in ('pen','eraser') or s->>'color' !~ '^#[0-9a-fA-F]{6}$' or jsonb_typeof(s->'width')<>'number' or (s->>'width')::numeric not between 1 and 64 or jsonb_typeof(s->'points')<>'array' or jsonb_array_length(s->'points')<1 then perform app_private.fail('VALIDATION_FAILED'); end if;
  first_point:=s->'points'->0;
  for p in select value from jsonb_array_elements(s->'points') loop
   perform app_private.keys(p,array['x','y']); points:=points+1;
   if not(p ?& array['x','y']) or points>20000 or jsonb_typeof(p->'x')<>'number' or jsonb_typeof(p->'y')<>'number' or (p->>'x')::numeric not between 0 and 1 or (p->>'y')::numeric not between 0 and 1 then perform app_private.fail('VALIDATION_FAILED'); end if;
   if s->>'tool'='pen' and lower(s->>'color')<>'#ffffff' and p<>first_point then ink:=true; end if;
  end loop;
 end loop;
 if p_complete and not ink then perform app_private.fail('VALIDATION_FAILED'); end if;
end $$;
create function app_private.validate_wish(p_wish uuid,p_complete boolean) returns void language plpgsql security definer set search_path='' as $$
declare w app_private.wishes; r app_private.rooms; a text[]; t text; h text; n integer; d app_private.drawings; begin
 select * into w from app_private.wishes where id=p_wish; select * into r from app_private.rooms where id=w.room_id;
 if p_complete and r.game_mode in ('zhuyin','emoji','keyword','draw-wishlist') and nullif(btrim(w.answer),'') is null then perform app_private.fail('VALIDATION_FAILED'); end if;
 if r.game_mode='zhuyin' then
  select symbols,hint into a,h from app_private.zhuyin_clues where wish_id=w.id;
  if a is null or cardinality(a)>20 or (p_complete and cardinality(a)<1) then perform app_private.fail('VALIDATION_FAILED'); end if;
  foreach t in array a loop if t !~ '^[ㄅ-ㄩˉˊˇˋ˙]{1,8}$' or t !~ '[ㄅ-ㄩ]' then perform app_private.fail('VALIDATION_FAILED'); end if; end loop;
 elsif r.game_mode='emoji' then
  select emojis,hint into a,h from app_private.emoji_clues where wish_id=w.id;
  if a is null or cardinality(a)>(r.settings->>'max_emojis')::int or (p_complete and cardinality(a)<1) then perform app_private.fail('VALIDATION_FAILED'); end if;
  foreach t in array a loop
   if length(t)>32 or t !~ U&'^[\+01F000-\+01FAFF\2600-\27BF\200D\FE0F\20E30-9#*]+$' or t !~ U&'[\+01F000-\+01FAFF\2600-\27BF\20E3]' then perform app_private.fail('VALIDATION_FAILED'); end if;
  end loop;
 elsif r.game_mode='keyword' then
  select keywords into a from app_private.keyword_clues where wish_id=w.id;
  if cardinality(a)<>3 or a is null then perform app_private.fail('VALIDATION_FAILED'); end if;
  if p_complete and (exists(select 1 from unnest(a) x where length(btrim(x))<1 or lower(btrim(x))=lower(btrim(w.answer))) or (select count(distinct lower(btrim(x))) from unnest(a) x)<>3) then perform app_private.fail('VALIDATION_FAILED'); end if;
 elsif r.game_mode='secret-santa' then
  if p_complete and (r.settings->>'require_preferences')::boolean then
   select cardinality(interests)+cardinality(preferred_categories)+cardinality(avoid_items)+case when note is null then 0 else 1 end into n from app_private.secret_santa_preferences where wish_id=w.id;
   if coalesce(n,0)=0 then perform app_private.fail('VALIDATION_FAILED'); end if;
  end if;
 elsif r.game_mode='anonymous-wishlist' then
  select count(*) into n from app_private.wishlist_items where wish_id=w.id;
  if n>(r.settings->>'max_items_per_member')::int or (p_complete and n<1) then perform app_private.fail('VALIDATION_FAILED'); end if;
  if exists(select 1 from app_private.wishlist_items where wish_id=w.id and not app_private.valid_url(product_url)) then perform app_private.fail('VALIDATION_FAILED'); end if;
 elsif r.game_mode='draw-wishlist' then
  select * into d from app_private.drawings where wish_id=w.id;
  if d.id is null then perform app_private.fail('VALIDATION_FAILED'); end if;
  perform app_private.validate_strokes(d.strokes,p_complete);
  if p_complete and d.image_path is null then perform app_private.fail('MEDIA_NOT_READY'); end if;
 else perform app_private.fail('INVALID_PHASE'); end if;
 if r.game_mode in ('zhuyin','emoji') and not(r.settings->>'allow_hint')::boolean and h is not null then perform app_private.fail('VALIDATION_FAILED'); end if;
end $$;
create function app_private.wish_payload(p_wish uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare w app_private.wishes; r app_private.rooms; payload jsonb; begin
 select * into w from app_private.wishes where id=p_wish; if not found then return null; end if;
 select * into r from app_private.rooms where id=w.room_id;
 case r.game_mode
 when 'zhuyin' then select jsonb_build_object('symbols',symbols,'hint',hint) into payload from app_private.zhuyin_clues where wish_id=w.id;
 when 'emoji' then select jsonb_build_object('emojis',emojis,'hint',hint) into payload from app_private.emoji_clues where wish_id=w.id;
 when 'keyword' then select jsonb_build_object('keywords',keywords) into payload from app_private.keyword_clues where wish_id=w.id;
 when 'secret-santa' then select jsonb_build_object('interests',interests,'preferred_categories',preferred_categories,'avoid_items',avoid_items,'note',note) into payload from app_private.secret_santa_preferences where wish_id=w.id;
 when 'anonymous-wishlist' then
  select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('id',i.id,'product_name',i.product_name,'product_url',i.product_url,'price',i.price,'currency',i.currency,'description',i.description,'category',i.category,'image_asset_id',(select u.id from app_private.media_uploads u where u.resource_id=i.id and u.object_key=i.image_path and u.status='committed')) order by i.id),'[]')) into payload from app_private.wishlist_items i where i.wish_id=w.id;
 when 'draw-wishlist' then
  select jsonb_build_object('drawing_id',d.id,'revision',d.revision,'canvas_width',d.canvas_width,'canvas_height',d.canvas_height,'background_color',d.background_color,'strokes',d.strokes,'image_asset_id',(select u.id from app_private.media_uploads u where u.resource_id=d.id and u.object_key=d.image_path and u.status='committed')) into payload from app_private.drawings d where d.wish_id=w.id;
 else payload:='{}'; end case;
 return jsonb_build_object('id',w.id,'mode',r.game_mode,'answer',w.answer,'status',w.status,'revision',w.revision,'payload',coalesce(payload,'{}'));
end $$;
create function app_private.clue(p_room uuid,p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r app_private.rooms; w app_private.wishes; a jsonb; begin
 select * into r from app_private.rooms where id=p_room;
 select * into w from app_private.wishes where room_id=p_room and member_id=p_member and status='locked';
 case r.game_mode
 when 'zhuyin' then select jsonb_build_object('symbols',symbols,'hint',hint) into a from app_private.zhuyin_clues where wish_id=w.id;
 when 'emoji' then select jsonb_build_object('emojis',emojis,'hint',hint) into a from app_private.emoji_clues where wish_id=w.id;
 when 'keyword' then select jsonb_build_object('keywords',keywords) into a from app_private.keyword_clues where wish_id=w.id;
 when 'secret-santa' then select jsonb_build_object('interests',interests,'preferred_categories',preferred_categories,'avoid_items',avoid_items,'note',note) into a from app_private.secret_santa_preferences where wish_id=w.id;
  a:=coalesce(a,'{"interests":[],"preferred_categories":[],"avoid_items":[],"note":null}');
 when 'anonymous-wishlist' then a:='{}';
 when 'draw-wishlist' then select jsonb_build_object('image_asset_id',u.id) into a from app_private.drawings d join app_private.media_uploads u on u.resource_id=d.id and u.object_key=d.image_path and u.status='committed' where d.wish_id=w.id;
 else perform app_private.fail('INVALID_PHASE'); end case;
 return jsonb_build_object('mode',r.game_mode)||coalesce(a,'{}');
end $$;
do $$ declare t text; begin
 foreach t in array array['zhuyin_clues','emoji_clues','keyword_clues','secret_santa_preferences'] loop
  execute format('create index %I on app_private.%I(room_id,wish_id)',t||'_scope_idx',t);
 end loop;
end $$;
revoke all on all functions in schema app_private from public,anon,authenticated;
grant usage on schema app_private to authenticated;
grant execute on function app_private.is_member(uuid) to authenticated;
grant select on public.room_sync to authenticated;
create policy room_sync_members on public.room_sync for select to authenticated using(app_private.is_member(room_id));
commit;
