import { requireBackend } from '../lib/supabase';
import type { UploadReservation, MediaCommit } from '../types/game.types';
import { BackendError,dto,normalizeError,rpc } from './api';
export const mediaService={
  reserve:(room:string,purpose:'drawing'|'wishlist-image'|'gift-image',resource:string,revision:number|null,mime='image/png')=>dto<UploadReservation>(rpc('reserve_media_upload',{p_room_id:room,p_purpose:purpose,p_resource_id:resource,...(revision!==null?{p_source_revision:revision}:{}),p_mime_type:mime})),
  async upload(reservation:UploadReservation,file:Blob){const{error}=await requireBackend().storage.from(reservation.bucket).upload(reservation.object_key,file,{upsert:false,contentType:reservation.mime_type,cacheControl:'0'});if(error)throw normalizeError(error);},
  async commit(reservation:UploadReservation):Promise<MediaCommit>{
    const{data,error}=await requireBackend().functions.invoke('media-commit',{body:{upload_id:reservation.upload_id,expected_revision:reservation.source_revision}});
    if(error){
      if('context' in error && error.context instanceof Response){const body=await error.context.json().catch(()=>null);if(body?.error?.code)throw new BackendError(body.error.code,body.error.retryable);}
      throw normalizeError(error);
    }
    if(data?.error)throw new BackendError(data.error.code,data.error.retryable);return data as MediaCommit;
  },
  abandon:(id:string)=>rpc('abandon_media_upload',{p_upload_id:id}),
  async download(room:string,asset:string){
    const access=await dto<{bucket:string;object_key:string}>(rpc('get_media_access',{p_room_id:room,p_asset_id:asset}));
    const{data,error}=await requireBackend().storage.from(access.bucket).download(access.object_key);if(error||!data)throw normalizeError(error);return data;
  },
  async uploadPhoto(room:string,purpose:'wishlist-image'|'gift-image',resource:string,revision:number|null,file:File){
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>20*1024*1024)throw new BackendError('MEDIA_INVALID');
    let bitmap:ImageBitmap;try{bitmap=await createImageBitmap(file);}catch{throw new BackendError('MEDIA_INVALID');}
    const scale=Math.min(1,2048/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new BackendError('MEDIA_INVALID')),file.type,.88));
    const reservation=await this.reserve(room,purpose,resource,revision,blob.type);
    try{await this.upload(reservation,blob);return await this.commit(reservation);}catch(error){if(!(error instanceof BackendError&&error.code==='MEDIA_PROCESSING'))await this.abandon(reservation.upload_id).catch(()=>{});throw error;}
  },
};
