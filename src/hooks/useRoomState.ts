import { useEffect,useRef,useState } from 'react';
import { roomConnection,subscribeRoom } from '../lib/server';
import { roomService } from '../services/room.service';
import { BackendError,normalizeError } from '../services/api';
import type { RoomState } from '../types/room.types';
/** 活動狀態：連上 Colyseus 房間後，伺服器有變動就主動推送；斷線時定期重連與重新讀取。 */
export function useRoomState(roomId:string){
  const [state,setState]=useState<RoomState|null>(null),[error,setError]=useState<BackendError|null>(null),[live,setLive]=useState(false);
  const loader=useRef<()=>Promise<void>>(async()=>{});
  useEffect(()=>{
    let active=true;
    const load=async()=>{try{const next=await roomService.get(roomId);if(active){setState(next);setError(null);}}catch(e){if(active)setError(normalizeError(e));}};
    loader.current=load;
    const unsubscribe=subscribeRoom(roomId,result=>{
      if(!active)return;
      if(result.error)setError(new BackendError(result.error.code));
      else{setState(result.data as RoomState);setError(null);}
    },value=>{if(active)setLive(value);});
    // 每建立一條新連線就重新讀取一次，補上斷線期間錯過的變動。
    let current:unknown=null;
    const connect=()=>{roomConnection(roomId).then(room=>{if(active&&room!==current){current=room;setLive(true);void load();}}).catch(e=>{if(active){setLive(false);setError(normalizeError(e));}});};
    connect();
    const retry=setInterval(()=>{if(!document.hidden)connect();},8000);
    const wake=()=>{if(!document.hidden)connect();};
    window.addEventListener('online',wake);document.addEventListener('visibilitychange',wake);
    return()=>{active=false;unsubscribe();clearInterval(retry);window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake);};
  },[roomId]);
  return{state,error,live,refresh:()=>loader.current()};
}
