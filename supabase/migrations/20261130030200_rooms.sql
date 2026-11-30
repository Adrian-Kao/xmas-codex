begin;
create function public.ensure_profile(p_display_name text default '聖誕訪客') returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=app_private.require_uid(); p app_private.profiles; begin
 insert into app_private.profiles(id,display_name) values(u,app_private.text_value(p_display_name,1,50)) on conflict(id) do nothing;
 select * into p from app_private.profiles where id=u;
 return jsonb_build_object('id',p.id,'display_name',p.display_name,'avatar_path',p.avatar_path);
end $$;

create function public.get_room_state(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; members jsonb; progress jsonb; mine jsonb; sg jsonb; begin
 m:=app_private.member(p_room_id); select * into r from app_private.rooms where id=p_room_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'nickname',nickname,'role',role,'is_ready',is_ready) order by joined_at,id),'[]') into members from app_private.room_members where room_id=r.id and membership_status='active';
 select jsonb_build_object('member_count',count(*),'submitted_count',count(p.wish_submitted_at),'drawn_count',(select count(distinct member_id) from app_private.draw_results where room_id=r.id and drawn_at is not null),'gift_ready_count',count(p.gift_ready_at),'exchanged_count',count(p.exchanged_at)) into progress from app_private.room_members x join app_private.member_progress p on p.member_id=x.id where x.room_id=r.id and x.membership_status='active';
 select jsonb_build_object('wish_submitted_at',wish_submitted_at,'assignment_viewed_at',assignment_viewed_at,'guess_submitted_at',guess_submitted_at,'gift_ready_at',gift_ready_at,'exchanged_at',exchanged_at,'reveal_viewed_at',reveal_viewed_at) into mine from app_private.member_progress where member_id=m.id;
 select jsonb_build_object('guessed_giver_id',guessed_giver_id,'is_correct',case when r.revealed_at is not null then is_correct else null end) into sg from app_private.sender_guesses where room_id=r.id and receiver_id=m.id;
 return jsonb_build_object(
  'room',jsonb_build_object('id',r.id,'name',r.name,'game_mode',r.game_mode,'status',r.status,'max_players',r.max_players,'budget_min',r.budget_min,'budget_max',r.budget_max,'currency',r.currency,'settings',r.settings,'join_deadline',r.join_deadline,'wish_deadline',r.wish_deadline,'exchange_at',r.exchange_at,'locked_at',r.locked_at,'assigned_at',r.assigned_at,'revealed_at',r.revealed_at,'completed_at',r.completed_at,'archived_at',r.archived_at,'revision',r.revision,'created_at',r.created_at,'join_code',case when m.role='host' then r.join_code else null end),
  'my_member',jsonb_build_object('id',m.id,'nickname',m.nickname,'role',m.role,'is_ready',m.is_ready),
  'members',members,'progress',progress,'my_progress',mine,'my_sender_guess',sg,
  'permissions',jsonb_build_object('can_submit_wish',r.status='collecting' and (r.wish_deadline is null or r.wish_deadline>=now()),'can_draw',r.status='drawing','can_reveal',m.role='host' and r.status='revealing','can_manage',m.role='host'));
end $$;

create function public.create_room(p_name text,p_mode text,p_max_players integer,p_request_id uuid,p_budget_min numeric default null,p_budget_max numeric default null,p_currency text default 'TWD',p_settings jsonb default '{}',p_join_deadline timestamptz default null,p_wish_deadline timestamptz default null,p_exchange_at timestamptz default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=app_private.require_uid(); rid uuid; mid uuid; code text; a text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; fingerprint jsonb; req app_private.request_keys; settings jsonb; begin
 perform public.ensure_profile();
 if p_mode<>all(enum_range(null::app_private.game_mode)::text[]) or p_mode is null or p_max_players not between 2 and 50 or p_max_players is null or p_request_id is null or p_currency !~ '^[A-Z]{3}$' or p_currency is null then perform app_private.fail('VALIDATION_FAILED'); end if;
 perform app_private.text_value(p_name,1,100);
 if p_budget_min<0 or p_budget_max<0 or p_budget_min>p_budget_max or p_budget_min>99999999 or p_budget_max>99999999 or not coalesce(isfinite(p_join_deadline),true) or not coalesce(isfinite(p_wish_deadline),true) or not coalesce(isfinite(p_exchange_at),true) or p_join_deadline>p_wish_deadline then perform app_private.fail('VALIDATION_FAILED'); end if;
 settings:=app_private.settings(p_mode,p_settings);
 fingerprint:=jsonb_build_object('name',btrim(p_name),'mode',p_mode,'max',p_max_players,'min',p_budget_min,'max_budget',p_budget_max,'currency',p_currency,'settings',settings,'join',p_join_deadline,'wish',p_wish_deadline,'exchange',p_exchange_at);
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
 insert into app_private.room_members(room_id,user_id,nickname,role) select rid,u,display_name,'host' from app_private.profiles where id=u returning id into mid;
 insert into app_private.member_progress(room_id,member_id) values(rid,mid);
 update app_private.request_keys set resource_id=rid where user_id=u and operation='create_room' and request_id=p_request_id;
 perform app_private.bump(rid,mid,'room_created');
 return jsonb_build_object('room_id',rid,'join_code',code,'my_member_id',mid);
end $$;

create function public.join_room(p_join_code text,p_nickname text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=app_private.require_uid(); r app_private.rooms; m app_private.room_members; attempts integer; window_at timestamptz:=date_trunc('minute',now()); code text:=upper(btrim(p_join_code)); begin
 insert into app_private.rate_limits(user_id,operation,window_start,attempts) values(u,'join',window_at,1)
 on conflict(user_id,operation,window_start) do update set attempts=app_private.rate_limits.attempts+1 returning rate_limits.attempts into attempts;
 -- Return errors instead of raising here: failed invitation attempts must retain their rate-limit writes.
 if attempts>20 then return jsonb_build_object('error',jsonb_build_object('code','RATE_LIMITED')); end if;
 if code is null or code !~ '^[A-HJ-NP-Z2-9]{8}$' then return jsonb_build_object('error',jsonb_build_object('code','INVALID_JOIN_CODE')); end if;
 select * into r from app_private.rooms where join_code=code for update;
 if not found then return jsonb_build_object('error',jsonb_build_object('code','INVALID_JOIN_CODE')); end if;
 select * into m from app_private.room_members where room_id=r.id and user_id=u;
 if found and m.membership_status='active' then return jsonb_build_object('room_id',r.id,'my_member_id',m.id); end if;
 if m.membership_status='removed' or r.status<>'waiting' or r.join_deadline<now() then return jsonb_build_object('error',jsonb_build_object('code','ROOM_UNAVAILABLE')); end if;
 if (select count(*) from app_private.room_members where room_id=r.id and membership_status='active')>=r.max_players then return jsonb_build_object('error',jsonb_build_object('code','ROOM_FULL')); end if;
 perform public.ensure_profile(p_nickname);
 if m.id is null then insert into app_private.room_members(room_id,user_id,nickname) values(r.id,u,app_private.text_value(p_nickname,1,50)) returning * into m;
 else update app_private.room_members set nickname=app_private.text_value(p_nickname,1,50),membership_status='active',is_ready=false where id=m.id returning * into m; end if;
 insert into app_private.member_progress(room_id,member_id) values(r.id,m.id) on conflict do nothing;
 perform app_private.bump(r.id,m.id,'member_joined');
 return jsonb_build_object('room_id',r.id,'my_member_id',m.id);
end $$;

create function public.get_my_rooms(p_cursor uuid default null,p_limit integer default 20,p_filter text default 'all') returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=app_private.require_uid(); a jsonb; begin
 if p_limit is null or p_filter is null or p_limit not between 1 and 50 or p_filter not in ('all','active','history') then perform app_private.fail('VALIDATION_FAILED'); end if;
 select coalesce(jsonb_agg(x.dto order by x.created_at desc,x.id desc),'[]') into a from (
 select r.id,r.created_at,jsonb_build_object('id',r.id,'name',r.name,'game_mode',r.game_mode,'status',r.status,'role',m.role,'nickname',m.nickname,'created_at',r.created_at,'revealed_at',r.revealed_at) dto
 from app_private.rooms r join app_private.room_members m on m.room_id=r.id and m.user_id=u and m.membership_status='active'
 where (p_filter='all' or (p_filter='active' and r.status in ('waiting','collecting','drawing','assigned','preparing','revealing')) or (p_filter='history' and r.status in ('completed','archived','cancelled')))
 and (p_cursor is null or (r.created_at,r.id)<(select c.created_at,c.id from app_private.rooms c where c.id=p_cursor and app_private.is_member(c.id)))
 order by r.created_at desc,r.id desc limit p_limit
 ) x;
 return jsonb_build_object('rooms',a,'next_cursor',case when jsonb_array_length(a)=p_limit then a->(jsonb_array_length(a)-1)->>'id' else null end);
end $$;

create function public.update_room_settings(p_room_id uuid,p_expected_revision bigint,p_patch jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; mode text; settings jsonb; begin
 r:=app_private.lock_context(p_room_id,true);
 if r.status<>'waiting' then perform app_private.fail('INVALID_PHASE'); end if;
 if r.revision is distinct from p_expected_revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 perform app_private.keys(p_patch,array['name','game_mode','max_players','budget_min','budget_max','currency','settings','join_deadline','wish_deadline','exchange_at']);
 mode:=coalesce(p_patch->>'game_mode',r.game_mode::text);
 if mode<>all(enum_range(null::app_private.game_mode)::text[]) then perform app_private.fail('VALIDATION_FAILED'); end if;
 settings:=app_private.settings(mode,coalesce(p_patch->'settings',case when mode<>r.game_mode::text then '{}'::jsonb else r.settings end));
 update app_private.rooms set name=case when p_patch?'name' then app_private.text_value(p_patch->>'name',1,100) else name end,
 game_mode=mode::app_private.game_mode,settings=settings,
 max_players=case when p_patch?'max_players' then (p_patch->>'max_players')::int else max_players end,
 budget_min=case when p_patch?'budget_min' then (p_patch->>'budget_min')::numeric else budget_min end,
 budget_max=case when p_patch?'budget_max' then (p_patch->>'budget_max')::numeric else budget_max end,
 currency=case when p_patch?'currency' then p_patch->>'currency' else currency end,
 join_deadline=case when p_patch?'join_deadline' then (p_patch->>'join_deadline')::timestamptz else join_deadline end,
 wish_deadline=case when p_patch?'wish_deadline' then (p_patch->>'wish_deadline')::timestamptz else wish_deadline end,
 exchange_at=case when p_patch?'exchange_at' then (p_patch->>'exchange_at')::timestamptz else exchange_at end where id=r.id returning * into r;
 if r.max_players<(select count(*) from app_private.room_members where room_id=r.id and membership_status='active') or r.join_deadline>r.wish_deadline or not coalesce(isfinite(r.join_deadline),true) or not coalesce(isfinite(r.wish_deadline),true) or not coalesce(isfinite(r.exchange_at),true) then perform app_private.fail('VALIDATION_FAILED'); end if;
 perform app_private.bump(r.id,(app_private.member(r.id)).id,'settings_updated'); return public.get_room_state(r.id);
end $$;
create function public.extend_wish_deadline(p_room_id uuid,p_new_deadline timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; begin
 r:=app_private.lock_context(p_room_id,true);
 if r.status<>'collecting' then perform app_private.fail('INVALID_PHASE'); end if;
 if p_new_deadline is null or not isfinite(p_new_deadline) or p_new_deadline<=now() or p_new_deadline<=r.wish_deadline then perform app_private.fail('VALIDATION_FAILED'); end if;
 update app_private.rooms set wish_deadline=p_new_deadline where id=r.id;
 perform app_private.bump(r.id,(app_private.member(r.id)).id,'deadline_extended'); return public.get_room_state(r.id);
end $$;
create function public.set_member_ready(p_room_id uuid,p_ready boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.status<>'waiting' or p_ready is null then perform app_private.fail('INVALID_PHASE'); end if;
 if m.is_ready is distinct from p_ready then update app_private.room_members set is_ready=p_ready where id=m.id; perform app_private.bump(r.id,m.id,'member_ready'); end if;
 return public.get_room_state(r.id);
end $$;
create function public.leave_room(p_room_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.status<>'waiting' or m.role='host' then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.room_members set membership_status='left',is_ready=false where id=m.id;
 perform app_private.bump(r.id,m.id,'member_left'); return jsonb_build_object('left',true);
end $$;
create function public.remove_member(p_room_id uuid,p_member_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id,true); m:=app_private.member(r.id);
 if r.status<>'waiting' then perform app_private.fail('INVALID_PHASE'); end if;
 if p_member_id=m.id or not exists(select 1 from app_private.room_members where room_id=r.id and id=p_member_id and role='member') then perform app_private.fail('VALIDATION_FAILED'); end if;
 update app_private.room_members set membership_status='removed',is_ready=false where room_id=r.id and id=p_member_id;
 perform app_private.bump(r.id,m.id,'member_removed'); return public.get_room_state(r.id);
end $$;

create function public.lock_room(p_room_id uuid,p_confirm_under_capacity boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; ids uuid[]; recipients uuid[]; gift uuid; t app_private.gift_type; n integer; i integer; begin
 r:=app_private.lock_context(p_room_id,true); m:=app_private.member(r.id);
 if r.locked_at is not null then return public.get_room_state(r.id); end if;
 if r.status<>'waiting' then perform app_private.fail('INVALID_PHASE'); end if;
 select array_agg(id order by id) into ids from app_private.room_members where room_id=r.id and membership_status='active'; n:=cardinality(ids);
 if n<2 or (n<r.max_players and not coalesce(p_confirm_under_capacity,false)) then perform app_private.fail('VALIDATION_FAILED'); end if;
 update app_private.rooms set locked_at=now() where id=r.id;
 if r.game_mode='heaven-hell' then
  foreach t in array enum_range(null::app_private.gift_type) loop
   recipients:=app_private.permutation(ids,(r.settings->>'exclude_own_gifts')::boolean);
   for i in 1..n loop
    insert into app_private.gifts(room_id,owner_id,gift_type,gift_number) values(r.id,ids[i],t,i) returning id into gift;
    insert into app_private.draw_results(room_id,member_id,gift_id,gift_type) values(r.id,recipients[i],gift,t);
   end loop;
  end loop;
  update app_private.rooms set status='drawing',assigned_at=now() where id=r.id;
 elsif r.game_mode='secret-santa' and not(r.settings->>'require_preferences')::boolean then perform app_private.pair(r.id);
 else update app_private.rooms set status='collecting' where id=r.id; end if;
 perform app_private.bump(r.id,m.id,'room_locked'); return public.get_room_state(r.id);
end $$;
create function public.generate_assignments(p_room_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; w record; n integer; begin
 r:=app_private.lock_context(p_room_id,true);
 if r.assigned_at is not null then return public.get_room_state(r.id); end if;
 if r.status<>'collecting' or r.game_mode='heaven-hell' then perform app_private.fail('INVALID_PHASE'); end if;
 select count(*) into n from app_private.room_members where room_id=r.id and membership_status='active';
 if n<>(select count(*) from app_private.wishes where room_id=r.id and status='submitted') then perform app_private.fail('WISHES_INCOMPLETE'); end if;
 for w in select id from app_private.wishes where room_id=r.id loop perform app_private.validate_wish(w.id,true); end loop;
 perform app_private.pair(r.id); perform app_private.bump(r.id,(app_private.member(r.id)).id,'assignments_generated'); return public.get_room_state(r.id);
end $$;
create function public.start_preparing(p_room_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; begin
 r:=app_private.lock_context(p_room_id,true);
 if r.status in ('preparing','revealing','completed') then return public.get_room_state(r.id); end if;
 if r.status<>'assigned' then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.rooms set status='preparing' where id=r.id;
 perform app_private.bump(r.id,(app_private.member(r.id)).id,'preparing_started'); return public.get_room_state(r.id);
end $$;
create function public.cancel_room(p_room_id uuid,p_confirm boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; begin
 r:=app_private.lock_context(p_room_id,true);
 if r.status='cancelled' then return public.get_room_state(r.id); end if;
 if not coalesce(p_confirm,false) or r.revealed_at is not null or r.status in ('completed','archived') then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.rooms set status='cancelled' where id=r.id; perform app_private.bump(r.id,(app_private.member(r.id)).id,'room_cancelled'); return public.get_room_state(r.id);
end $$;
create function public.archive_room(p_room_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; begin
 r:=app_private.lock_context(p_room_id,true);
 if r.status='archived' then return public.get_room_state(r.id); end if;
 if r.status not in ('completed','cancelled') then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.rooms set status='archived',archived_at=now() where id=r.id; perform app_private.bump(r.id,(app_private.member(r.id)).id,'room_archived'); return public.get_room_state(r.id);
end $$;
do $$ declare f record; begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname=any(array['ensure_profile','get_room_state','create_room','join_room','get_my_rooms','update_room_settings','extend_wish_deadline','set_member_ready','leave_room','remove_member','lock_room','generate_assignments','start_preparing','cancel_room','archive_room']) loop
  execute format('revoke all on function %s from public,anon',f.signature);
  execute format('grant execute on function %s to authenticated',f.signature);
 end loop;
end $$;
commit;
