import type { Database } from '../types/database.types';
import type { RoomEntry, RoomList, RoomState } from '../types/room.types';
import { dto, rpc } from './api';
export type CreateRoomInput = Database['public']['Functions']['create_room']['Args'];
export const roomService = {
  create:(input:CreateRoomInput)=>dto<RoomEntry>(rpc('create_room',input)),
  join:(code:string,nickname:string)=>dto<RoomEntry>(rpc('join_room',{p_join_code:code.trim().toUpperCase(),p_nickname:nickname})),
  get:(id:string)=>dto<RoomState>(rpc('get_room_state',{p_room_id:id})),
  list:(filter:'active'|'history'|'all'='all',cursor?:string)=>dto<RoomList>(rpc('get_my_rooms',{p_filter:filter,p_limit:20,...(cursor?{p_cursor:cursor}:{})})),
  ready:(id:string,ready:boolean)=>rpc('set_member_ready',{p_room_id:id,p_ready:ready}),
  leave:(id:string)=>rpc('leave_room',{p_room_id:id}),
  remove:(id:string,member:string)=>rpc('remove_member',{p_room_id:id,p_member_id:member}),
  lock:(id:string,confirm:boolean)=>rpc('lock_room',{p_room_id:id,p_confirm_under_capacity:confirm}),
  generate:(id:string)=>rpc('generate_assignments',{p_room_id:id}),
  prepare:(id:string)=>rpc('start_preparing',{p_room_id:id}),
  cancel:(id:string)=>rpc('cancel_room',{p_room_id:id,p_confirm:true}),
  archive:(id:string)=>rpc('archive_room',{p_room_id:id}),
  extend:(id:string,deadline:string)=>rpc('extend_wish_deadline',{p_room_id:id,p_new_deadline:deadline}),
  update:(input:Database['public']['Functions']['update_room_settings']['Args'])=>rpc('update_room_settings',input),
};
