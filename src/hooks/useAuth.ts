import { useSyncExternalStore } from 'react';
import { getIdentity, subscribeIdentity } from '../lib/server';
/** 目前瀏覽器保存的玩家身分；沒有身分時為 null。 */
export function useAuth(){
  const identity=useSyncExternalStore(subscribeIdentity,getIdentity,()=>null);
  return {identity,ready:true};
}
