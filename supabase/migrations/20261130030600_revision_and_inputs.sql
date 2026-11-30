begin;
-- Preserve per-room nicknames when an existing account creates another room.
drop function public.create_room(text,text,integer,uuid,numeric,numeric,text,jsonb,timestamptz,timestamptz,timestamptz);
create function public.create_room(p_name text,p_mode text,p_max_players integer,p_request_id uuid,p_budget_min numeric default null,p_budget_max numeric default null,p_currency text default 'TWD',p_settings jsonb default '{}',p_join_deadline timestamptz default null,p_wish_deadline timestamptz default null,p_exchange_at timestamptz default null,p_nickname text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=app_private.require_uid(); rid uuid; mid uuid; code text; a text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; fingerprint jsonb; req app_private.request_keys; settings jsonb; begin
 perform public.ensure_profile();
 if p_nickname is not null then perform app_private.text_value(p_nickname,1,50); end if;
 if p_mode<>all(enum_range(null::app_private.game_mode)::text[]) or p_mode is null or p_max_players not between 2 and 50 or p_max_players is null or p_request_id is null or p_currency !~ '^[A-Z]{3}$' or p_currency is null then perform app_private.fail('VALIDATION_FAILED'); end if;
 perform app_private.text_value(p_name,1,100);
 if p_budget_min<0 or p_budget_max<0 or p_budget_min>p_budget_max or p_budget_min>99999999 or p_budget_max>99999999 or not coalesce(isfinite(p_join_deadline),true) or not coalesce(isfinite(p_wish_deadline),true) or not coalesce(isfinite(p_exchange_at),true) or p_join_deadline>p_wish_deadline then perform app_private.fail('VALIDATION_FAILED'); end if;
 settings:=app_private.settings(p_mode,p_settings);
 fingerprint:=jsonb_build_object('name',btrim(p_name),'mode',p_mode,'max',p_max_players,'min',p_budget_min,'max_budget',p_budget_max,'currency',p_currency,'settings',settings,'join',p_join_deadline,'wish',p_wish_deadline,'exchange',p_exchange_at);
 if p_nickname is not null then fingerprint:=fingerprint||jsonb_build_object('nickname',btrim(p_nickname)); end if;
 insert into app_private.request_keys(user_id,operation,request_id,payload) values(u,'create_room',p_request_id,fingerprint) on conflict do nothing;
 select * into req from app_private.request_keys where user_id=u and operation='create_room' and request_id=p_request_id for update;
 if req.payload<>fingerprint then perform app_private.fail('VALIDATION_FAILED'); end if;
 if req.resource_id is not null then
  select id into mid from app_private.room_members where room_id=req.resource_id and user_id=u;
  select join_code into code from app_private.rooms where id=req.resource_id;
  return jsonb_build_object('room_id',req.resource_id,'join_code',code,'my_member_id',mid);
 end if;
 for attempt in 1..20 loop
  code:=''; for i in 1..8 loop code:=code||substr(a,(get_byte(extensions.gen_random_bytes(1),0)%32)+1,1); end loop;
  begin
   insert into app_private.rooms(join_code,host_id,name,game_mode,max_players,budget_min,budget_max,currency,settings,join_deadline,wish_deadline,exchange_at) values(code,u,btrim(p_name),p_mode::app_private.game_mode,p_max_players,p_budget_min,p_budget_max,p_currency,settings,p_join_deadline,p_wish_deadline,p_exchange_at) returning id into rid;
   exit;
  exception when unique_violation then if attempt=20 then perform app_private.fail('INTERNAL_ERROR'); end if;
  end;
 end loop;
 insert into app_private.room_members(room_id,user_id,nickname,role) select rid,u,coalesce(nullif(btrim(p_nickname),''),display_name),'host' from app_private.profiles where id=u returning id into mid;
 insert into app_private.member_progress(room_id,member_id) values(rid,mid);
 update app_private.request_keys set resource_id=rid where user_id=u and operation='create_room' and request_id=p_request_id;
 perform app_private.bump(rid,mid,'room_created');
 return jsonb_build_object('room_id',rid,'join_code',code,'my_member_id',mid);
end $$;
revoke all on function public.create_room(text,text,integer,uuid,numeric,numeric,text,jsonb,timestamptz,timestamptz,timestamptz,text) from public,anon;
grant execute on function public.create_room(text,text,integer,uuid,numeric,numeric,text,jsonb,timestamptz,timestamptz,timestamptz,text) to authenticated;

-- A single pen dot is valid ink; the image decoder additionally rejects blank PNGs.
create or replace function app_private.validate_strokes(p_strokes jsonb,p_complete boolean default false) returns void language plpgsql immutable set search_path='' as $$
declare s jsonb; p jsonb; points integer:=0; ink boolean:=false; begin
 perform app_private.keys(p_strokes,array['version','strokes']);
 if not(p_strokes ?& array['version','strokes']) or p_strokes->'version' is distinct from '1'::jsonb or jsonb_typeof(p_strokes->'strokes') is distinct from 'array' or jsonb_array_length(p_strokes->'strokes')>1000 then perform app_private.fail('VALIDATION_FAILED'); end if;
 for s in select value from jsonb_array_elements(p_strokes->'strokes') loop
  perform app_private.keys(s,array['tool','color','width','points']);
  if not(s ?& array['tool','color','width','points']) or jsonb_typeof(s->'tool') is distinct from 'string' or jsonb_typeof(s->'color') is distinct from 'string' or s->>'tool' not in ('pen','eraser') or s->>'color' !~ '^#[0-9a-fA-F]{6}$' or jsonb_typeof(s->'width')<>'number' or (s->>'width')::numeric not between 1 and 64 or jsonb_typeof(s->'points')<>'array' or jsonb_array_length(s->'points')<1 then perform app_private.fail('VALIDATION_FAILED'); end if;
  for p in select value from jsonb_array_elements(s->'points') loop
   perform app_private.keys(p,array['x','y']); points:=points+1;
   if not(p ?& array['x','y']) or points>20000 or jsonb_typeof(p->'x')<>'number' or jsonb_typeof(p->'y')<>'number' or (p->>'x')::numeric not between 0 and 1 or (p->>'y')::numeric not between 0 and 1 then perform app_private.fail('VALIDATION_FAILED'); end if;
   if s->>'tool'='pen' and lower(s->>'color')<>'#ffffff' then ink:=true; end if;
  end loop;
 end loop;
 if p_complete and not ink then perform app_private.fail('VALIDATION_FAILED'); end if;
end $$;

-- A committed photo is a draft mutation and must invalidate stale editors.
create function app_private.photo_revision() returns trigger language plpgsql set search_path='' as $$
begin
 if new.image_path is distinct from old.image_path then
  update app_private.wishes set revision=revision+1,updated_at=now() where id=new.wish_id and room_id=new.room_id;
 end if;
 return new;
end $$;
create trigger wishlist_photo_revision after update of image_path on app_private.wishlist_items for each row execute function app_private.photo_revision();

create or replace function app_private.valid_url(p_url text) returns boolean language plpgsql immutable set search_path='' as $$
declare port text; begin
 if p_url is null or length(p_url) not between 9 and 2048 or p_url ~ '[[:space:][:cntrl:]]' or p_url ~ '\\' or p_url ~* '%(?:0[0-9a-f]|1[0-9a-f]|7f)' then return false; end if;
 if p_url !~* '^https?://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?(:[0-9]{1,5})?([/?#][^[:space:]]*)?$' then return false; end if;
 port:=substring(p_url from '^https?://[^/?#:]+:([0-9]+)');
 return port is null or port::integer between 1 and 65535;
end $$;
commit;
