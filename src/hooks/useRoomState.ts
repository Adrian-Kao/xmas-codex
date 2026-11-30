import { useEffect,useRef,useState } from 'react';
import { requireBackend } from '../lib/supabase';
import { roomService } from '../services/room.service';
import { normalizeError,type BackendError } from '../services/api';
import type { RoomState } from '../types/room.types';
export function useRoomState(roomId:string){
  const [state,setState]=useState<RoomState|null>(null),[error,setError]=useState<BackendError|null>(null),[live,setLive]=useState(false);
  const loader=useRef<()=>Promise<void>>(async()=>{});
  useEffect(()=>{
    const client=requireBackend();let active=true,inFlight=false,again=false;let timer:ReturnType<typeof setTimeout>|undefined;
    const load=async()=>{
      if(inFlight){again=true;return;}inFlight=true;
      try{const next=await roomService.get(roomId);if(active){setState(next);setError(null);}}
      catch(e){if(active)setError(normalizeError(e));}
      finally{inFlight=false;if(active&&again){again=false;void load();}}
    };
    loader.current=load;void load();
    const refresh=()=>{if(!document.hidden){clearTimeout(timer);timer=setTimeout(()=>void load(),120);}};
    const channel=client.channel(`room:${roomId}:sync`).on('postgres_changes',{event:'UPDATE',schema:'public',table:'room_sync',filter:`room_id=eq.${roomId}`},refresh);
    void client.auth.getSession().then(async({data})=>{if(!active)return;await client.realtime.setAuth(data.session?.access_token);if(active)channel.subscribe(status=>{if(active)setLive(status==='SUBSCRIBED');if(status==='SUBSCRIBED')refresh();});}).catch(()=>{if(active)setLive(false);});
    const poll=setInterval(refresh,6000);window.addEventListener('focus',refresh);window.addEventListener('online',refresh);document.addEventListener('visibilitychange',refresh);
    return()=>{active=false;clearTimeout(timer);clearInterval(poll);window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);document.removeEventListener('visibilitychange',refresh);void client.removeChannel(channel);};
  },[roomId]);
  return{state,error,live,refresh:()=>loader.current()};
}
