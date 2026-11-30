import { lazy,Suspense,useSyncExternalStore } from 'react';
import { App } from './App';
const BackendApp=lazy(()=>import('./pages/BackendApp'));
const subscribe=(listener:()=>void)=>{window.addEventListener('popstate',listener);return()=>window.removeEventListener('popstate',listener);};
export function Root(){
  const path=useSyncExternalStore(subscribe,()=>location.pathname+location.search+location.hash,()=>'/');
  return location.pathname==='/'?<App/>:<Suspense fallback={<div role="status" style={{padding:40}}>正在載入活動…</div>}><BackendApp path={path}/></Suspense>;
}
