import type { RoomHistory } from '../types/game.types';
import { dto,rpc } from './api';
export const revealService={
  begin:(id:string,confirm:boolean)=>rpc('begin_exchange',{p_room_id:id,p_confirm_incomplete:confirm}),
  reveal:(id:string,confirm:boolean)=>dto<RoomHistory>(rpc('reveal_results',{p_room_id:id,p_confirm_early:confirm})),
  history:(id:string)=>dto<RoomHistory>(rpc('get_room_history',{p_room_id:id})),
  exchanged:(id:string)=>rpc('mark_exchanged',{p_room_id:id}),
  viewed:(id:string)=>rpc('mark_reveal_viewed',{p_room_id:id}),
  confirm:(id:string,assignment:string,correct:boolean)=>rpc('confirm_guess_accuracy',{p_room_id:id,p_assignment_id:assignment,p_is_correct:correct}),
};
