import { useEffect,useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { backendConfigured,supabase } from '../lib/supabase';
export function useAuth(){
  const [auth,setAuth]=useState<{session:Session|null;ready:boolean}>({session:null,ready:!backendConfigured});
  useEffect(()=>{
    if(!supabase)return;let active=true;
    const {data}=supabase.auth.onAuthStateChange((_event,session)=>{if(active)setAuth({session,ready:true});});
    return()=>{active=false;data.subscription.unsubscribe();};
  },[]);
  return auth;
}
