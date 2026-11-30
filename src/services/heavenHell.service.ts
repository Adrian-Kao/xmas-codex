import type { DrawResults, GiftLabel } from '../types/game.types';
import { dto,rpc } from './api';
export const heavenHellService={
  labels:(id:string)=>dto<{gifts:GiftLabel[]}>(rpc('get_my_gift_labels',{p_room_id:id})),
  result:(id:string)=>dto<DrawResults|null>(rpc('get_my_draw_results',{p_room_id:id})),
  draw:(id:string)=>dto<DrawResults>(rpc('draw_heaven_hell',{p_room_id:id})),
  status:(id:string)=>dto<{drawn_count:number;my_drawn:boolean}>(rpc('get_draw_status',{p_room_id:id})),
  update:(id:string,type:string,description:string)=>rpc('update_my_gift',{p_room_id:id,p_gift_type:type,p_description:description}),
};
