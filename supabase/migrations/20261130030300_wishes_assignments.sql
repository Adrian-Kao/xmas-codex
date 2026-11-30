begin;
create function app_private.field(p_data jsonb,p_key text,p_min integer,p_max integer) returns text language plpgsql immutable set search_path='' as $$
begin
 if p_data?p_key and jsonb_typeof(p_data->p_key) not in ('string','null') then perform app_private.fail('VALIDATION_FAILED'); end if;
 return app_private.text_value(p_data->>p_key,p_min,p_max);
end $$;
create function public.get_my_wish(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m app_private.room_members; w uuid; begin
 m:=app_private.member(p_room_id); select id into w from app_private.wishes where room_id=p_room_id and member_id=m.id;
 return app_private.wish_payload(w);
end $$;
create function public.save_wish(p_room_id uuid,p_expected_revision integer,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; w app_private.wishes; allowed text[]; a text[]; item jsonb; iid uuid; keep uuid[]:='{}'; amount numeric; curr text; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id); perform app_private.editable(r);
 allowed:=case r.game_mode when 'zhuyin' then array['answer','symbols','hint'] when 'emoji' then array['answer','emojis','hint'] when 'keyword' then array['answer','keywords'] when 'secret-santa' then array['answer','interests','preferred_categories','avoid_items','note'] when 'anonymous-wishlist' then array['answer','items'] else null end;
 if allowed is null then perform app_private.fail('INVALID_PHASE'); end if;
 perform app_private.keys(p_payload,allowed);
 select * into w from app_private.wishes where room_id=r.id and member_id=m.id for update;
 if w.id is null then
  if p_expected_revision is distinct from 0 then perform app_private.fail('REVISION_CONFLICT'); end if;
  insert into app_private.wishes(room_id,member_id) values(r.id,m.id) returning * into w;
 elsif w.revision is distinct from p_expected_revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 if w.status<>'draft' then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.wishes set answer=app_private.field(p_payload,'answer',0,200),revision=revision+1,updated_at=now() where id=w.id;
 case r.game_mode
 when 'zhuyin' then
  insert into app_private.zhuyin_clues(wish_id,room_id,symbols,hint) values(w.id,r.id,app_private.text_array(p_payload->'symbols',20,8),app_private.field(p_payload,'hint',0,200)) on conflict(wish_id) do update set symbols=excluded.symbols,hint=excluded.hint;
 when 'emoji' then
  insert into app_private.emoji_clues(wish_id,room_id,emojis,hint) values(w.id,r.id,app_private.text_array(p_payload->'emojis',8,32),app_private.field(p_payload,'hint',0,200)) on conflict(wish_id) do update set emojis=excluded.emojis,hint=excluded.hint;
 when 'keyword' then
  a:=app_private.text_array(p_payload->'keywords',3,30); while cardinality(a)<3 loop a:=array_append(a,''); end loop;
  insert into app_private.keyword_clues(wish_id,room_id,keywords) values(w.id,r.id,a) on conflict(wish_id) do update set keywords=excluded.keywords;
 when 'secret-santa' then
  insert into app_private.secret_santa_preferences(wish_id,room_id,interests,preferred_categories,avoid_items,note)
  values(w.id,r.id,app_private.text_array(p_payload->'interests',10,50),app_private.text_array(p_payload->'preferred_categories',10,50),app_private.text_array(p_payload->'avoid_items',10,50),app_private.field(p_payload,'note',0,500))
  on conflict(wish_id) do update set interests=excluded.interests,preferred_categories=excluded.preferred_categories,avoid_items=excluded.avoid_items,note=excluded.note;
 when 'anonymous-wishlist' then
  if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items')>(r.settings->>'max_items_per_member')::int then perform app_private.fail('VALIDATION_FAILED'); end if;
  for item in select value from jsonb_array_elements(p_payload->'items') loop
   perform app_private.keys(item,array['id','product_name','product_url','price','currency','description','category']);
   iid:=nullif(item->>'id','')::uuid;
   if iid is not null and not exists(select 1 from app_private.wishlist_items where id=iid and room_id=r.id and wish_id=w.id) then perform app_private.fail('VALIDATION_FAILED'); end if;
   if not app_private.valid_url(app_private.field(item,'product_url',1,2048)) then perform app_private.fail('VALIDATION_FAILED'); end if;
   if item?'price' and jsonb_typeof(item->'price') not in ('number','null') then perform app_private.fail('VALIDATION_FAILED'); end if;
   amount:=(item->>'price')::numeric; curr:=coalesce(app_private.field(item,'currency',0,3),r.currency);
   if amount<0 or amount>99999999 or curr !~ '^[A-Z]{3}$' then perform app_private.fail('VALIDATION_FAILED'); end if;
   if iid is null then
    insert into app_private.wishlist_items(room_id,wish_id,product_name,product_url,price,currency,description,category) values(r.id,w.id,app_private.field(item,'product_name',1,200),item->>'product_url',amount,curr,app_private.field(item,'description',0,500),app_private.field(item,'category',0,50)) returning id into iid;
   else
    update app_private.wishlist_items set product_name=app_private.field(item,'product_name',1,200),product_url=item->>'product_url',price=amount,currency=curr,description=app_private.field(item,'description',0,500),category=app_private.field(item,'category',0,50),updated_at=now() where id=iid;
   end if;
   if iid=any(keep) then perform app_private.fail('VALIDATION_FAILED'); end if; keep:=array_append(keep,iid);
  end loop;
  delete from app_private.wishlist_items where wish_id=w.id and not(id=any(keep));
 else perform app_private.fail('INVALID_PHASE'); end case;
 perform app_private.validate_wish(w.id,false);
 return app_private.wish_payload(w.id);
end $$;
create function public.submit_wish(p_room_id uuid,p_expected_revision integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; w app_private.wishes; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id); perform app_private.editable(r);
 if r.game_mode in ('heaven-hell','draw-wishlist') then perform app_private.fail('INVALID_PHASE'); end if;
 select * into w from app_private.wishes where room_id=r.id and member_id=m.id for update;
 if w.id is null or w.revision is distinct from p_expected_revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 if w.status<>'draft' then perform app_private.fail('INVALID_PHASE'); end if;
 perform app_private.validate_wish(w.id,true);
 update app_private.wishes set status='submitted',revision=revision+1,submitted_at=now(),updated_at=now() where id=w.id;
 update app_private.member_progress set wish_submitted_at=now(),updated_at=now() where member_id=m.id;
 perform app_private.bump(r.id,m.id,'wish_submitted'); return app_private.wish_payload(w.id);
end $$;
create function public.withdraw_wish(p_room_id uuid,p_expected_revision integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; w app_private.wishes; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id); perform app_private.editable(r);
 select * into w from app_private.wishes where room_id=r.id and member_id=m.id for update;
 if w.id is null or w.revision is distinct from p_expected_revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 if w.status='locked' then perform app_private.fail('INVALID_PHASE'); end if;
 if w.status='draft' then return app_private.wish_payload(w.id); end if;
 update app_private.wishes set status='draft',revision=revision+1,submitted_at=null,updated_at=now() where id=w.id;
 update app_private.drawings set revision=revision+1,submitted_at=null,updated_at=now() where wish_id=w.id;
 update app_private.member_progress set wish_submitted_at=null,updated_at=now() where member_id=m.id;
 perform app_private.bump(r.id,m.id,'wish_withdrawn'); return app_private.wish_payload(w.id);
end $$;
create function public.save_drawing(p_room_id uuid,p_expected_revision integer,p_answer text,p_strokes jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; w app_private.wishes; d app_private.drawings; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id); perform app_private.editable(r);
 if r.game_mode<>'draw-wishlist' then perform app_private.fail('INVALID_PHASE'); end if;
 perform app_private.validate_strokes(p_strokes,false); perform app_private.text_value(p_answer,0,200);
 select * into w from app_private.wishes where room_id=r.id and member_id=m.id for update;
 if w.id is null then
  if p_expected_revision is distinct from 0 then perform app_private.fail('REVISION_CONFLICT'); end if;
  insert into app_private.wishes(room_id,member_id) values(r.id,m.id) returning * into w;
  insert into app_private.drawings(room_id,wish_id) values(r.id,w.id) returning * into d;
 else select * into d from app_private.drawings where wish_id=w.id for update; end if;
 if d.revision is distinct from p_expected_revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 if w.status<>'draft' then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.drawings set strokes=p_strokes,revision=revision+1,updated_at=now() where id=d.id returning * into d;
 update app_private.wishes set answer=nullif(btrim(p_answer),''),revision=revision+1,updated_at=now() where id=w.id;
 return jsonb_build_object('drawing_id',d.id,'revision',d.revision,'wish',app_private.wish_payload(w.id));
end $$;
create function public.get_my_assignment(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; a app_private.assignments; receiver app_private.room_members; g jsonb; begin
 m:=app_private.member(p_room_id); select * into r from app_private.rooms where id=p_room_id;
 if r.game_mode='heaven-hell' or r.status not in ('assigned','preparing','revealing','completed','archived') or (r.status='archived' and r.revealed_at is null) then perform app_private.fail('INVALID_PHASE'); end if;
 select * into a from app_private.assignments where room_id=r.id and giver_id=m.id;
 if a.id is null then perform app_private.fail('INVALID_PHASE'); end if;
 select * into receiver from app_private.room_members where room_id=r.id and id=a.receiver_id;
 select jsonb_build_object('guess_text',guess_text,'wishlist_item_id',wishlist_item_id,'status',status,'revision',revision,'is_correct',case when r.revealed_at is not null then is_correct else null end) into g from app_private.guesses where assignment_id=a.id;
 return jsonb_build_object('assignment_id',a.id,'receiver',jsonb_build_object('id',receiver.id,'nickname',receiver.nickname),'guess',g);
end $$;
create function public.get_my_target_clue(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m app_private.room_members; target uuid; begin
 perform public.get_my_assignment(p_room_id); m:=app_private.member(p_room_id);
 select receiver_id into target from app_private.assignments where room_id=p_room_id and giver_id=m.id;
 return app_private.clue(p_room_id,target);
end $$;
create function public.get_anonymous_wishlist(p_room_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r app_private.rooms; items jsonb; begin
 perform app_private.member(p_room_id); select * into r from app_private.rooms where id=p_room_id;
 if r.game_mode<>'anonymous-wishlist' or r.assigned_at is null or r.status='cancelled' or (r.status='archived' and r.revealed_at is null) then perform app_private.fail('INVALID_PHASE'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'product_name',i.product_name,'product_url',i.product_url,'price',i.price,'currency',i.currency,'description',i.description,'category',i.category,'image_asset_id',(select u.id from app_private.media_uploads u where u.resource_id=i.id and u.object_key=i.image_path and u.status='committed')) order by i.id),'[]') into items from app_private.wishlist_items i join app_private.wishes w on w.id=i.wish_id where i.room_id=r.id and w.status='locked';
 return jsonb_build_object('items',items);
end $$;
create function public.submit_guess(p_room_id uuid,p_expected_revision integer,p_guess_text text default null,p_wishlist_item_id uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; a app_private.assignments; g app_private.guesses; owner uuid; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.status<>'preparing' or r.game_mode in ('secret-santa','heaven-hell') then perform app_private.fail('INVALID_PHASE'); end if;
 select * into a from app_private.assignments where room_id=r.id and giver_id=m.id;
 if a.id is null then perform app_private.fail('INVALID_PHASE'); end if;
 if r.game_mode='anonymous-wishlist' then
  if p_guess_text is not null or p_wishlist_item_id is null then perform app_private.fail('VALIDATION_FAILED'); end if;
  select w.member_id into owner from app_private.wishlist_items i join app_private.wishes w on w.id=i.wish_id and w.room_id=i.room_id where i.id=p_wishlist_item_id and i.room_id=r.id and w.status='locked';
  if owner is null or owner=m.id then perform app_private.fail('VALIDATION_FAILED'); end if;
 else
  if p_wishlist_item_id is not null then perform app_private.fail('VALIDATION_FAILED'); end if;
  perform app_private.text_value(p_guess_text,1,200);
 end if;
 select * into g from app_private.guesses where assignment_id=a.id for update;
 if coalesce(g.revision,0) is distinct from p_expected_revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 insert into app_private.guesses(room_id,assignment_id,guess_text,wishlist_item_id,status,revision,submitted_at) values(r.id,a.id,nullif(btrim(p_guess_text),''),p_wishlist_item_id,'submitted',1,now()) on conflict(assignment_id) do update set guess_text=excluded.guess_text,wishlist_item_id=excluded.wishlist_item_id,status='submitted',revision=app_private.guesses.revision+1,submitted_at=now(),updated_at=now() returning * into g;
 update app_private.member_progress set guess_submitted_at=now(),updated_at=now() where member_id=m.id;
 return jsonb_build_object('revision',g.revision,'status',g.status);
end $$;
create function public.mark_assignment_viewed(p_room_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m app_private.room_members; begin
 perform app_private.lock_context(p_room_id); perform public.get_my_assignment(p_room_id); m:=app_private.member(p_room_id);
 update app_private.member_progress set assignment_viewed_at=coalesce(assignment_viewed_at,now()),updated_at=now() where member_id=m.id;
 return jsonb_build_object('viewed',true);
end $$;
create function public.mark_gift_ready(p_room_id uuid,p_ready boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.status not in ('preparing','drawing') or p_ready is null then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.member_progress set gift_ready_at=case when p_ready then coalesce(gift_ready_at,now()) else null end,updated_at=now() where member_id=m.id;
 perform app_private.bump(r.id,m.id,'gift_ready_changed'); return public.get_room_state(r.id);
end $$;
create function public.submit_sender_guess(p_room_id uuid,p_guessed_giver_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if r.game_mode='heaven-hell' or r.status not in ('preparing','revealing') or r.revealed_at is not null or not(r.settings->>'allow_sender_guess')::boolean then perform app_private.fail('INVALID_PHASE'); end if;
 if p_guessed_giver_id=m.id or not exists(select 1 from app_private.room_members where id=p_guessed_giver_id and room_id=r.id and membership_status='active') then perform app_private.fail('VALIDATION_FAILED'); end if;
 insert into app_private.sender_guesses(room_id,receiver_id,guessed_giver_id) values(r.id,m.id,p_guessed_giver_id) on conflict(room_id,receiver_id) do update set guessed_giver_id=excluded.guessed_giver_id,submitted_at=now();
 return jsonb_build_object('submitted',true);
end $$;
do $$ declare f record; begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname=any(array['get_my_wish','save_wish','submit_wish','withdraw_wish','save_drawing','get_my_assignment','get_my_target_clue','get_anonymous_wishlist','submit_guess','mark_assignment_viewed','mark_gift_ready','submit_sender_guess']) loop
  execute format('revoke all on function %s from public,anon',f.signature); execute format('grant execute on function %s to authenticated',f.signature);
 end loop;
end $$;
commit;
