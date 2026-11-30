begin;
create function app_private.draw_payload(p_room uuid,p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a jsonb; at_time timestamptz; n integer; begin
 select count(*),min(d.drawn_at),jsonb_object_agg(d.gift_type,jsonb_build_object('result_id',d.id,'gift_number',g.gift_number,'label',(case d.gift_type when 'heaven' then 'H' else 'D' end)||lpad(g.gift_number::text,2,'0'))) into n,at_time,a from app_private.draw_results d join app_private.gifts g on g.id=d.gift_id and g.room_id=d.room_id where d.room_id=p_room and d.member_id=p_member and d.drawn_at is not null;
 if n=0 then return null; end if;
 if n<>2 then perform app_private.fail('INTERNAL_ERROR'); end if;
 return a||jsonb_build_object('drawn_at',at_time);
end $$;
create function public.get_my_gift_labels(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m app_private.room_members; r app_private.rooms; a jsonb; begin
 m:=app_private.member(p_room_id); select * into r from app_private.rooms where id=p_room_id;
 if r.game_mode<>'heaven-hell' then perform app_private.fail('INVALID_PHASE'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('gift_id',g.id,'gift_type',g.gift_type,'gift_number',g.gift_number,'label',(case g.gift_type when 'heaven' then 'H' else 'D' end)||lpad(g.gift_number::text,2,'0'),'description',g.description,'image_asset_id',(select u.id from app_private.media_uploads u where u.resource_id=g.id and u.object_key=g.image_path and u.status='committed')) order by g.gift_type),'[]') into a from app_private.gifts g where g.room_id=r.id and g.owner_id=m.id;
 return jsonb_build_object('gifts',a);
end $$;
create function public.update_my_gift(p_room_id uuid,p_gift_type text,p_description text default null,p_upload_id uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; g app_private.gifts; u app_private.media_uploads; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.game_mode<>'heaven-hell' or r.status<>'drawing' or exists(select 1 from app_private.draw_results where room_id=r.id and member_id=m.id and drawn_at is not null) then perform app_private.fail('INVALID_PHASE'); end if;
 select * into g from app_private.gifts where room_id=r.id and owner_id=m.id and gift_type::text=p_gift_type;
 if g.id is null then perform app_private.fail('VALIDATION_FAILED'); end if;
 if p_upload_id is not null then
  select * into u from app_private.media_uploads where id=p_upload_id and room_id=r.id and member_id=m.id and resource_id=g.id and purpose='gift-image' and status='committed';
  if not found then perform app_private.fail('MEDIA_NOT_READY'); end if;
 end if;
 update app_private.gifts set description=app_private.text_value(p_description,0,500),image_path=coalesce(u.object_key,image_path) where id=g.id;
 return public.get_my_gift_labels(r.id);
end $$;
create function public.get_my_draw_results(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m app_private.room_members; begin
 m:=app_private.member(p_room_id);
 if not exists(select 1 from app_private.rooms where id=p_room_id and game_mode='heaven-hell') then perform app_private.fail('INVALID_PHASE'); end if;
 return app_private.draw_payload(p_room_id,m.id);
end $$;
create function public.get_draw_status(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m app_private.room_members; begin
 m:=app_private.member(p_room_id);
 if not exists(select 1 from app_private.rooms where id=p_room_id and game_mode='heaven-hell') then perform app_private.fail('INVALID_PHASE'); end if;
 return jsonb_build_object('drawn_count',(select count(distinct member_id) from app_private.draw_results where room_id=p_room_id and drawn_at is not null),'my_drawn',exists(select 1 from app_private.draw_results where room_id=p_room_id and member_id=m.id and drawn_at is not null));
end $$;
create function public.draw_heaven_hell(p_room_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; result jsonb; n integer; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.game_mode<>'heaven-hell' then perform app_private.fail('INVALID_PHASE'); end if;
 result:=app_private.draw_payload(r.id,m.id); if result is not null then return result; end if;
 if r.status<>'drawing' then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.draw_results set drawn_at=now() where room_id=r.id and member_id=m.id and drawn_at is null;
 get diagnostics n=row_count; if n<>2 then perform app_private.fail('INTERNAL_ERROR'); end if;
 perform app_private.bump(r.id,m.id,'draw_revealed'); return app_private.draw_payload(r.id,m.id);
end $$;
create function public.begin_exchange(p_room_id uuid,p_confirm_incomplete boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; n integer; done integer; begin
 r:=app_private.lock_context(p_room_id,true);
 if r.status='revealing' then return public.get_room_state(r.id); end if;
 if r.status not in ('preparing','drawing') then perform app_private.fail('INVALID_PHASE'); end if;
 select count(*) into n from app_private.room_members where room_id=r.id and membership_status='active';
 if r.game_mode='heaven-hell' then
  select count(distinct member_id) into done from app_private.draw_results where room_id=r.id and drawn_at is not null;
  if done<>n then perform app_private.fail('DRAWS_INCOMPLETE'); end if;
 else
  select count(*) into done from app_private.member_progress where room_id=r.id and gift_ready_at is not null;
  if done<n and not coalesce(p_confirm_incomplete,false) then perform app_private.fail('VALIDATION_FAILED'); end if;
 end if;
 update app_private.guesses set status='locked' where room_id=r.id and status='submitted';
 update app_private.rooms set status='revealing' where id=r.id;
 perform app_private.bump(r.id,(app_private.member(r.id)).id,'exchange_started'); return public.get_room_state(r.id);
end $$;
create function public.mark_exchanged(p_room_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.status not in ('revealing','completed') then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.member_progress set exchanged_at=coalesce(exchanged_at,now()),updated_at=now() where member_id=m.id;
 perform app_private.bump(r.id,m.id,'member_exchanged'); return public.get_room_state(r.id);
end $$;
create function public.get_room_history(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r app_private.rooms; a jsonb; gifts jsonb; items jsonb; events jsonb; begin
 perform app_private.member(p_room_id); select * into r from app_private.rooms where id=p_room_id;
 if r.revealed_at is null then return jsonb_build_object('room_id',r.id,'name',r.name,'mode',r.game_mode,'status',r.status,'revealed_at',null,'summary_only',true); end if;
 select coalesce(jsonb_agg(jsonb_build_object('assignment_id',x.id,'giver',jsonb_build_object('id',g.id,'nickname',g.nickname),'receiver',jsonb_build_object('id',v.id,'nickname',v.nickname),'wish',jsonb_build_object('answer',w.answer,'clue',case when r.game_mode='secret-santa' then jsonb_build_object('mode',r.game_mode) else app_private.clue(r.id,v.id) end),'guess',case when q.id is not null then jsonb_build_object('guess_text',q.guess_text,'wishlist_item_id',q.wishlist_item_id,'is_correct',q.is_correct) else null end,'sender_guess',case when sg.id is not null then jsonb_build_object('guessed_giver_id',sg.guessed_giver_id,'is_correct',sg.is_correct) else null end) order by x.id),'[]') into a
 from app_private.assignments x join app_private.room_members g on g.id=x.giver_id and g.room_id=x.room_id join app_private.room_members v on v.id=x.receiver_id and v.room_id=x.room_id
 left join app_private.wishes w on w.room_id=x.room_id and w.member_id=x.receiver_id and w.status='locked'
 left join app_private.guesses q on q.assignment_id=x.id and q.status='locked'
 left join app_private.sender_guesses sg on sg.room_id=x.room_id and sg.receiver_id=x.receiver_id where x.room_id=r.id;
 select coalesce(jsonb_agg(jsonb_build_object('label',(case g.gift_type when 'heaven' then 'H' else 'D' end)||lpad(g.gift_number::text,2,'0'),'gift_type',g.gift_type,'owner',jsonb_build_object('id',o.id,'nickname',o.nickname),'recipient',jsonb_build_object('id',m.id,'nickname',m.nickname),'image_asset_id',(select u.id from app_private.media_uploads u where u.resource_id=g.id and u.object_key=g.image_path and u.status='committed')) order by g.gift_type,g.gift_number),'[]') into gifts from app_private.gifts g join app_private.draw_results d on d.gift_id=g.id and d.room_id=g.room_id join app_private.room_members o on o.id=g.owner_id and o.room_id=g.room_id join app_private.room_members m on m.id=d.member_id and m.room_id=d.room_id where g.room_id=r.id;
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'owner',jsonb_build_object('id',m.id,'nickname',m.nickname),'product_name',i.product_name,'product_url',i.product_url,'price',i.price,'currency',i.currency,'description',i.description,'image_asset_id',(select u.id from app_private.media_uploads u where u.resource_id=i.id and u.object_key=i.image_path and u.status='committed')) order by i.id),'[]') into items from app_private.wishlist_items i join app_private.wishes w on w.id=i.wish_id and w.room_id=i.room_id and w.status='locked' join app_private.room_members m on m.id=w.member_id and m.room_id=w.room_id where i.room_id=r.id;
 select coalesce(jsonb_agg(jsonb_build_object('type',event_type,'at',created_at) order by created_at,id),'[]') into events from app_private.room_events where room_id=r.id and event_type in ('room_created','room_locked','assignments_generated','exchange_started','room_revealed','room_completed','room_archived');
 return jsonb_build_object('room_id',r.id,'name',r.name,'mode',r.game_mode,'status',r.status,'revealed_at',r.revealed_at,'summary_only',false,'assignments',a,'gifts',gifts,'items',items,'events',events);
end $$;
create function public.reveal_results(p_room_id uuid,p_confirm_early boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id,true); m:=app_private.member(r.id);
 if r.revealed_at is not null then return public.get_room_history(r.id); end if;
 if r.status<>'revealing' then perform app_private.fail('INVALID_PHASE'); end if;
 if r.exchange_at>now() and not coalesce(p_confirm_early,false) then perform app_private.fail('VALIDATION_FAILED'); end if;
 if r.game_mode='anonymous-wishlist' then
  update app_private.guesses q set is_correct=(w.member_id=a.receiver_id),updated_at=now() from app_private.assignments a,app_private.wishlist_items i,app_private.wishes w where q.room_id=r.id and q.assignment_id=a.id and a.room_id=r.id and q.wishlist_item_id=i.id and i.room_id=r.id and w.id=i.wish_id and w.room_id=r.id and q.status='locked';
 end if;
 update app_private.sender_guesses s set is_correct=(s.guessed_giver_id=a.giver_id) from app_private.assignments a where s.room_id=r.id and a.room_id=r.id and a.receiver_id=s.receiver_id;
 update app_private.rooms set status='completed',revealed_at=now(),completed_at=now() where id=r.id;
 perform app_private.bump(r.id,m.id,'room_revealed'); insert into app_private.room_events(room_id,actor_member_id,event_type) values(r.id,m.id,'room_completed');
 return public.get_room_history(r.id);
end $$;
create function public.confirm_guess_accuracy(p_room_id uuid,p_assignment_id uuid,p_is_correct boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.revealed_at is null or r.game_mode not in ('zhuyin','emoji','keyword','draw-wishlist') then perform app_private.fail('INVALID_PHASE'); end if;
 if p_is_correct is null or not exists(select 1 from app_private.assignments where room_id=r.id and id=p_assignment_id and receiver_id=m.id) then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 update app_private.guesses set is_correct=p_is_correct,updated_at=now() where room_id=r.id and assignment_id=p_assignment_id and status='locked';
 if not found then perform app_private.fail('VALIDATION_FAILED'); end if;
 perform app_private.bump(r.id,m.id,'guess_accuracy_confirmed'); return jsonb_build_object('confirmed',true);
end $$;
create function public.mark_reveal_viewed(p_room_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.revealed_at is null then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.member_progress set reveal_viewed_at=coalesce(reveal_viewed_at,now()),updated_at=now() where member_id=m.id;
 return jsonb_build_object('viewed',true);
end $$;
do $$ declare f record; begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname=any(array['get_my_gift_labels','update_my_gift','get_my_draw_results','get_draw_status','draw_heaven_hell','begin_exchange','mark_exchanged','get_room_history','reveal_results','confirm_guess_accuracy','mark_reveal_viewed']) loop
  execute format('revoke all on function %s from public,anon',f.signature); execute format('grant execute on function %s to authenticated',f.signature);
 end loop;
end $$;
commit;
