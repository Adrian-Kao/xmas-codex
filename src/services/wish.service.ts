import type { OwnWish } from '../types/game.types';
import { dto, json, rpc } from './api';
export const wishService={
  get:(id:string)=>dto<OwnWish|null>(rpc('get_my_wish',{p_room_id:id})),
  save:(id:string,revision:number,payload:unknown)=>dto<OwnWish>(rpc('save_wish',{p_room_id:id,p_expected_revision:revision,p_payload:json(payload)})),
  submit:(id:string,revision:number)=>dto<OwnWish>(rpc('submit_wish',{p_room_id:id,p_expected_revision:revision})),
  withdraw:(id:string,revision:number)=>dto<OwnWish>(rpc('withdraw_wish',{p_room_id:id,p_expected_revision:revision})),
};
