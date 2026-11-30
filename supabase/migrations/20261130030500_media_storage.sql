begin;
alter table app_private.media_uploads add column deleted_at timestamptz;
alter table app_private.media_uploads add column validation_token uuid;
create function app_private.media_editable(p_room app_private.rooms,p_member uuid,p_purpose text,p_resource uuid,p_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare w app_private.wishes; d app_private.drawings; begin
 if p_purpose='drawing' then
  perform app_private.editable(p_room);
  select * into d from app_private.drawings where id=p_resource and room_id=p_room.id for update;
  select * into w from app_private.wishes where id=d.wish_id and room_id=p_room.id and member_id=p_member for update;
  if w.id is null or p_room.game_mode<>'draw-wishlist' then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
  if w.status<>'draft' then perform app_private.fail('INVALID_PHASE'); end if;
  if d.revision is distinct from p_revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 elsif p_purpose='wishlist-image' then
  perform app_private.editable(p_room);
  select x.* into w from app_private.wishes x join app_private.wishlist_items i on i.wish_id=x.id and i.room_id=x.room_id where i.id=p_resource and i.room_id=p_room.id and x.member_id=p_member for update of x;
  if w.id is null or p_room.game_mode<>'anonymous-wishlist' then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
  if w.status<>'draft' then perform app_private.fail('INVALID_PHASE'); end if;
  if w.revision is distinct from p_revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 elsif p_purpose='gift-image' then
  if p_room.status<>'drawing' or p_room.game_mode<>'heaven-hell' or exists(select 1 from app_private.draw_results where room_id=p_room.id and member_id=p_member and drawn_at is not null) then perform app_private.fail('INVALID_PHASE'); end if;
  if not exists(select 1 from app_private.gifts where room_id=p_room.id and id=p_resource and owner_id=p_member) then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 else perform app_private.fail('VALIDATION_FAILED'); end if;
end $$;
create function app_private.asset_referenced(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.media_uploads u where u.id=p_id and (
 (u.purpose='drawing' and exists(select 1 from app_private.drawings where room_id=u.room_id and id=u.resource_id and image_path=u.object_key)) or
 (u.purpose='wishlist-image' and exists(select 1 from app_private.wishlist_items where room_id=u.room_id and id=u.resource_id and image_path=u.object_key)) or
 (u.purpose='gift-image' and exists(select 1 from app_private.gifts where room_id=u.room_id and id=u.resource_id and image_path=u.object_key))))
$$;
create function app_private.can_upload(p_bucket text,p_key text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare u app_private.media_uploads; r app_private.rooms; m app_private.room_members; begin
 select * into u from app_private.media_uploads where bucket=p_bucket and object_key=p_key and status='pending' and expires_at>now();
 if u.id is null then return false; end if;
 select * into m from app_private.room_members where room_id=u.room_id and id=u.member_id and user_id=auth.uid() and membership_status='active';
 if m.id is null then return false; end if;
 select * into r from app_private.rooms where id=u.room_id;
 if u.purpose='drawing' then return r.status='collecting' and (r.wish_deadline is null or r.wish_deadline>=now()) and exists(select 1 from app_private.drawings d join app_private.wishes w on w.id=d.wish_id and w.room_id=d.room_id where d.id=u.resource_id and d.room_id=r.id and w.member_id=m.id and w.status='draft' and d.revision=u.source_revision);
 elsif u.purpose='wishlist-image' then return r.status='collecting' and (r.wish_deadline is null or r.wish_deadline>=now()) and exists(select 1 from app_private.wishlist_items i join app_private.wishes w on w.id=i.wish_id and w.room_id=i.room_id where i.id=u.resource_id and i.room_id=r.id and w.member_id=m.id and w.status='draft' and w.revision=u.source_revision);
 else return r.status='drawing' and exists(select 1 from app_private.gifts where room_id=r.id and id=u.resource_id and owner_id=m.id) and not exists(select 1 from app_private.draw_results where room_id=r.id and member_id=m.id and drawn_at is not null); end if;
end $$;
create function app_private.can_read_asset(p_id uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
declare u app_private.media_uploads; r app_private.rooms; m app_private.room_members; owner_user uuid; w app_private.wishes; begin
 select * into u from app_private.media_uploads where id=p_id and deleted_at is null;
 if u.id is null or auth.uid() is null then return false; end if;
 select * into m from app_private.room_members where room_id=u.room_id and user_id=auth.uid() and membership_status='active';
 if m.id is null then return false; end if;
 if u.status='pending' then return u.member_id=m.id and u.expires_at>now(); end if;
 if u.status<>'committed' or not app_private.asset_referenced(u.id) then return false; end if;
 if u.member_id=m.id then return true; end if;
 select * into r from app_private.rooms where id=u.room_id;
 if r.revealed_at is not null then return true; end if;
 if r.status not in ('assigned','preparing','revealing') then return false; end if;
 if u.purpose='gift-image' then return false; end if;
 if u.purpose='drawing' then select x.* into w from app_private.wishes x join app_private.drawings d on d.wish_id=x.id and d.room_id=x.room_id where d.id=u.resource_id and d.room_id=r.id;
 else select x.* into w from app_private.wishes x join app_private.wishlist_items i on i.wish_id=x.id and i.room_id=x.room_id where i.id=u.resource_id and i.room_id=r.id; end if;
 if w.status<>'locked' or w.id is null then return false; end if;
 if u.purpose='wishlist-image' then return r.game_mode='anonymous-wishlist'; end if;
 return exists(select 1 from app_private.assignments where room_id=r.id and giver_id=m.id and receiver_id=w.member_id);
end $$;
create function app_private.can_download(p_bucket text,p_key text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select app_private.can_read_asset(id) from app_private.media_uploads where bucket=p_bucket and object_key=p_key),false)
$$;
create function public.reserve_media_upload(p_room_id uuid,p_purpose text,p_resource_id uuid,p_source_revision integer default null,p_mime_type text default 'image/png') returns jsonb language plpgsql security definer set search_path='' as $$
declare r app_private.rooms; m app_private.room_members; u app_private.media_uploads; revision integer; b text; ext text; key text; id uuid:=gen_random_uuid(); begin
 r:=app_private.lock_context(p_room_id); m:=app_private.member(r.id);
 if p_mime_type not in ('image/png','image/jpeg','image/webp') or p_mime_type is null or (p_purpose='drawing' and p_mime_type<>'image/png') then perform app_private.fail('MEDIA_INVALID'); end if;
 if p_purpose='drawing' then select d.revision into revision from app_private.drawings d join app_private.wishes w on w.id=d.wish_id and w.room_id=d.room_id where d.id=p_resource_id and d.room_id=r.id and w.member_id=m.id;
 elsif p_purpose='wishlist-image' then select w.revision into revision from app_private.wishlist_items i join app_private.wishes w on w.id=i.wish_id and w.room_id=i.room_id where i.id=p_resource_id and i.room_id=r.id and w.member_id=m.id;
 elsif p_purpose='gift-image' then revision:=null;
 else perform app_private.fail('VALIDATION_FAILED'); end if;
 if p_source_revision is not null and p_source_revision is distinct from revision then perform app_private.fail('REVISION_CONFLICT'); end if;
 perform app_private.media_editable(r,m.id,p_purpose,p_resource_id,revision);
 if (select count(*) from app_private.media_uploads x join app_private.room_members q on q.id=x.member_id where q.user_id=auth.uid() and x.status='pending' and x.expires_at>now())>=5 or (select count(*) from app_private.media_uploads x join app_private.room_members q on q.id=x.member_id where q.user_id=auth.uid() and x.created_at>now()-interval '1 hour')>=30 then perform app_private.fail('RATE_LIMITED'); end if;
 b:=case p_purpose when 'drawing' then 'drawings' when 'wishlist-image' then 'wishlist-images' else 'gift-images' end;
 ext:=case p_mime_type when 'image/png' then '.png' when 'image/jpeg' then '.jpg' else '.webp' end;
 key:=r.id::text||'/'||case when p_purpose='drawing' then p_resource_id::text||'/' else '' end||id::text||ext;
 insert into app_private.media_uploads(id,room_id,member_id,purpose,resource_id,source_revision,bucket,object_key,mime_type) values(id,r.id,m.id,p_purpose,p_resource_id,revision,b,key,p_mime_type) returning * into u;
 return jsonb_build_object('upload_id',u.id,'bucket',u.bucket,'object_key',u.object_key,'expires_at',u.expires_at,'source_revision',u.source_revision,'mime_type',u.mime_type);
end $$;
create function public.get_my_upload(p_upload_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u app_private.media_uploads; begin
 select x.* into u from app_private.media_uploads x join app_private.room_members m on m.id=x.member_id and m.room_id=x.room_id where x.id=p_upload_id and m.user_id=app_private.require_uid() and m.membership_status='active';
 if u.id is null then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 return jsonb_build_object('upload_id',u.id,'room_id',u.room_id,'resource_id',u.resource_id,'purpose',u.purpose,'bucket',u.bucket,'object_key',u.object_key,'mime_type',u.mime_type,'source_revision',u.source_revision,'status',u.status,'expires_at',u.expires_at);
end $$;
create function app_private.commit_media(p_actor uuid,p_upload uuid,p_expected integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare u app_private.media_uploads; r app_private.rooms; m app_private.room_members; d app_private.drawings; w app_private.wishes; begin
 select * into u from app_private.media_uploads where id=p_upload;
 if u.id is null then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 select * into r from app_private.rooms where id=u.room_id for update;
 select * into m from app_private.room_members where room_id=r.id and id=u.member_id and user_id=p_actor and membership_status='active';
 if m.id is null then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 select * into u from app_private.media_uploads where id=p_upload;
 if u.source_revision is distinct from p_expected then perform app_private.fail('REVISION_CONFLICT'); end if;
 if u.status='committed' then return jsonb_build_object('asset_id',u.id,'resource_id',u.resource_id,'committed',true,'wish',case when u.purpose='drawing' then (select app_private.wish_payload(wish_id) from app_private.drawings where id=u.resource_id) else null end); end if;
 if u.status<>'pending' or u.expires_at<now() or u.verified_at is null or not exists(select 1 from storage.objects where bucket_id=u.bucket and name=u.object_key) then perform app_private.fail('MEDIA_NOT_READY'); end if;
 perform app_private.media_editable(r,m.id,u.purpose,u.resource_id,u.source_revision);
 if u.purpose='drawing' then
  select * into d from app_private.drawings where id=u.resource_id and room_id=r.id for update;
  select * into w from app_private.wishes where id=d.wish_id and room_id=r.id for update;
  perform app_private.validate_strokes(d.strokes,true);
  if nullif(btrim(w.answer),'') is null or u.width<>800 or u.height<>500 then perform app_private.fail('VALIDATION_FAILED'); end if;
  update app_private.drawings set image_path=u.object_key,submitted_at=now(),revision=revision+1,updated_at=now() where id=d.id;
  update app_private.wishes set status='submitted',submitted_at=now(),revision=revision+1,updated_at=now() where id=w.id;
  update app_private.member_progress set wish_submitted_at=now(),updated_at=now() where member_id=m.id;
 elsif u.purpose='wishlist-image' then update app_private.wishlist_items set image_path=u.object_key,updated_at=now() where room_id=r.id and id=u.resource_id;
 else update app_private.gifts set image_path=u.object_key where room_id=r.id and id=u.resource_id; end if;
 select * into u from app_private.media_uploads where id=p_upload for update;
 update app_private.media_uploads set status='committed',committed_at=now() where id=u.id;
 if u.purpose='drawing' then perform app_private.bump(r.id,m.id,'wish_submitted'); end if;
 return jsonb_build_object('asset_id',u.id,'resource_id',u.resource_id,'committed',true,'wish',case when u.purpose='drawing' then app_private.wish_payload(w.id) else null end);
end $$;
create function public.backend_begin_media_commit(p_actor_id uuid,p_upload_id uuid,p_expected_revision integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare u app_private.media_uploads; r app_private.rooms; token uuid:=gen_random_uuid(); begin
 select * into u from app_private.media_uploads where id=p_upload_id;
 if u.id is null then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 select * into r from app_private.rooms where id=u.room_id for update;
 select * into u from app_private.media_uploads where id=p_upload_id;
 if not exists(select 1 from app_private.room_members where room_id=r.id and id=u.member_id and user_id=p_actor_id and membership_status='active') then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 if u.status='committed' then return jsonb_build_object('committed',true,'result',app_private.commit_media(p_actor_id,u.id,p_expected_revision)); end if;
 if u.status<>'pending' or u.expires_at<now() or not exists(select 1 from storage.objects where bucket_id=u.bucket and name=u.object_key) then perform app_private.fail('MEDIA_NOT_READY'); end if;
 if u.validation_token is not null then perform app_private.fail('MEDIA_PROCESSING'); end if;
 perform app_private.media_editable(r,u.member_id,u.purpose,u.resource_id,p_expected_revision);
 update app_private.media_uploads set validation_token=token where id=u.id;
 return jsonb_build_object('committed',false,'claim_token',token);
end $$;
create function public.backend_commit_media(p_actor_id uuid,p_upload_id uuid,p_expected_revision integer,p_claim_token uuid,p_mime_type text,p_byte_size bigint,p_width integer,p_height integer,p_sha256 text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u app_private.media_uploads; r app_private.rooms; begin
 select * into u from app_private.media_uploads where id=p_upload_id;
 if u.id is null then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 select * into r from app_private.rooms where id=u.room_id for update;
 if not exists(select 1 from app_private.room_members where room_id=r.id and id=u.member_id and user_id=p_actor_id and membership_status='active') then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 if u.status='committed' then return app_private.commit_media(p_actor_id,u.id,p_expected_revision); end if;
 if u.validation_token is null or u.validation_token is distinct from p_claim_token then perform app_private.fail('MEDIA_NOT_READY'); end if;
 if p_mime_type is distinct from u.mime_type or p_byte_size is null or p_byte_size not between 1 and (case u.purpose when 'drawing' then 2097152 else 5242880 end) or p_width is null or p_height is null or p_width not between 1 and 4096 or p_height not between 1 and 4096 or p_width::bigint*p_height>8388608 or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then perform app_private.fail('MEDIA_INVALID'); end if;
 perform app_private.media_editable(r,u.member_id,u.purpose,u.resource_id,p_expected_revision);
 update app_private.media_uploads set verified_at=now(),mime_type=p_mime_type,byte_size=p_byte_size,width=p_width,height=p_height,sha256=p_sha256 where id=u.id;
 return app_private.commit_media(p_actor_id,u.id,p_expected_revision);
end $$;
create function public.commit_media_upload(p_upload_id uuid,p_expected_revision integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin perform public.get_my_upload(p_upload_id); return app_private.commit_media(app_private.require_uid(),p_upload_id,p_expected_revision); end $$;
create function public.finalize_drawing(p_room_id uuid,p_drawing_id uuid,p_expected_revision integer,p_upload_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform app_private.member(p_room_id);
 if not exists(select 1 from app_private.media_uploads where id=p_upload_id and room_id=p_room_id and resource_id=p_drawing_id and purpose='drawing') then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 return app_private.commit_media(app_private.require_uid(),p_upload_id,p_expected_revision);
end $$;
create function public.get_media_access(p_room_id uuid,p_asset_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u app_private.media_uploads; begin
 perform app_private.member(p_room_id);
 if not exists(select 1 from app_private.media_uploads where id=p_asset_id and room_id=p_room_id) or not app_private.can_read_asset(p_asset_id) then perform app_private.fail('ROOM_NOT_FOUND_OR_FORBIDDEN'); end if;
 select * into u from app_private.media_uploads where id=p_asset_id;
 return jsonb_build_object('asset_id',u.id,'bucket',u.bucket,'object_key',u.object_key,'mime_type',u.mime_type);
end $$;
create function public.abandon_media_upload(p_upload_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u app_private.media_uploads; begin
 perform public.get_my_upload(p_upload_id); select * into u from app_private.media_uploads where id=p_upload_id;
 perform app_private.lock_context(u.room_id);
 if u.status='committed' then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.media_uploads set status='abandoned' where id=u.id and status='pending';
 return jsonb_build_object('abandoned',true);
end $$;
create function public.backend_cleanup_media(p_limit integer default 100,p_dry_run boolean default true) returns jsonb language plpgsql security definer set search_path='' as $$
declare u app_private.media_uploads; current_u app_private.media_uploads; result jsonb:='[]'; begin
 if p_limit is null or p_limit not between 1 and 100 then perform app_private.fail('VALIDATION_FAILED'); end if;
 for u in select * from app_private.media_uploads where deleted_at is null and ((status='pending' and expires_at<now()) or status='abandoned' or (status='committed' and committed_at<now()-interval '24 hours' and not app_private.asset_referenced(id))) order by created_at limit p_limit loop
  perform 1 from app_private.rooms where id=u.room_id for update;
  select * into current_u from app_private.media_uploads where id=u.id for update;
  if app_private.asset_referenced(u.id) or current_u.deleted_at is not null or (current_u.status='pending' and current_u.expires_at>=now()) then continue; end if;
  if not p_dry_run then update app_private.media_uploads set status='abandoned' where id=u.id; end if;
  result:=result||jsonb_build_array(jsonb_build_object('asset_id',u.id,'bucket',u.bucket,'object_key',u.object_key));
 end loop; return result;
end $$;
create function public.backend_finish_cleanup(p_asset_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare u app_private.media_uploads; begin
 select * into u from app_private.media_uploads where id=p_asset_id;
 if u.id is null then return; end if;
 perform 1 from app_private.rooms where id=u.room_id for update;
 if app_private.asset_referenced(u.id) or u.status<>'abandoned' then perform app_private.fail('INVALID_PHASE'); end if;
 update app_private.media_uploads set deleted_at=now() where id=u.id;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('drawings','drawings',false,2097152,array['image/png']),
 ('wishlist-images','wishlist-images',false,5242880,array['image/png','image/jpeg','image/webp']),
 ('gift-images','gift-images',false,5242880,array['image/png','image/jpeg','image/webp']);
grant execute on function app_private.can_upload(text,text),app_private.can_download(text,text) to authenticated;
create policy reserved_immutable_upload on storage.objects for insert to authenticated with check(bucket_id in ('drawings','wishlist-images','gift-images') and app_private.can_upload(bucket_id,name));
create policy authorized_download_only on storage.objects for select to authenticated using(bucket_id in ('drawings','wishlist-images','gift-images') and storage.allow_only_operation('object.get_authenticated') and app_private.can_download(bucket_id,name));
-- No authenticated UPDATE/DELETE/list/sign policy: uploads are immutable and metadata stays private.
alter table public.room_sync replica identity full;
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='room_sync') then alter publication supabase_realtime add table public.room_sync; end if;
end $$;
do $$ declare f record; begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname=any(array['reserve_media_upload','get_my_upload','commit_media_upload','finalize_drawing','get_media_access','abandon_media_upload']) loop
  execute format('revoke all on function %s from public,anon',f.signature); execute format('grant execute on function %s to authenticated',f.signature);
 end loop;
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname=any(array['backend_begin_media_commit','backend_commit_media','backend_cleanup_media','backend_finish_cleanup']) loop
  execute format('revoke all on function %s from public,anon,authenticated',f.signature); execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;
commit;
