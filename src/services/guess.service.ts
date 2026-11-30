import { rpc } from './api';
export const guessService={
  submitText:(id:string,revision:number,text:string)=>rpc('submit_guess',{p_room_id:id,p_expected_revision:revision,p_guess_text:text}),
  submitItem:(id:string,revision:number,item:string)=>rpc('submit_guess',{p_room_id:id,p_expected_revision:revision,p_wishlist_item_id:item}),
  sender:(id:string,member:string)=>rpc('submit_sender_guess',{p_room_id:id,p_guessed_giver_id:member}),
};
