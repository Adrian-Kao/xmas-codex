import type { OwnWish, StrokeDocument } from '../types/game.types';
import { BackendError,dto,json,rpc } from './api';
import { mediaService } from './media.service';
export interface DrawingSave {drawing_id:string;revision:number;wish:OwnWish & {mode:'draw-wishlist'}}
export const drawingService={
  save:(room:string,revision:number,answer:string,strokes:StrokeDocument,userId:string)=>dto<DrawingSave>(rpc('save_drawing',{p_room_id:room,p_expected_revision:revision,p_answer:answer,p_strokes:json(strokes)},userId)),
  async submit(room:string,drawing:string,revision:number,png:Blob){const upload=await mediaService.reserve(room,'drawing',drawing,revision);try{await mediaService.upload(upload,png);return await mediaService.commit(upload);}catch(error){if(!(error instanceof BackendError&&error.code==='MEDIA_PROCESSING'))await mediaService.abandon(upload.upload_id).catch(()=>{});throw error;}},
};
