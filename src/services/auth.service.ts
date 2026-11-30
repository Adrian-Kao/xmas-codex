import type { Session } from '@supabase/supabase-js';
import { requireBackend } from '../lib/supabase';
import { BackendError, normalizeError, rpc } from './api';
let pendingGuest:Promise<Session>|null = null;
export const authService = {
  async session() { const {data,error}=await requireBackend().auth.getSession();if(error)throw normalizeError(error);return data.session; },
  async ensureGuest(nickname:string) {
    const existing=await this.session();if(existing){await rpc('ensure_profile',{p_display_name:nickname});return existing;}
    if(!pendingGuest)pendingGuest=(async()=>{const{data,error}=await requireBackend().auth.signInAnonymously();if(error||!data.session)throw normalizeError(error);return data.session;})();
    try {const session=await pendingGuest;await rpc('ensure_profile',{p_display_name:nickname});return session;}finally{pendingGuest=null;}
  },
  async sendEmail(email:string) {
    const client=requireBackend(), session=await this.session();
    if(session?.user.is_anonymous){const{error}=await client.auth.updateUser({email});if(error)throw normalizeError(error);return 'email_change' as const;}
    if(session?.user.email && session.user.email!==email)throw new BackendError('VALIDATION_FAILED');
    const{error}=await client.auth.signInWithOtp({email,options:{emailRedirectTo:`${location.origin}/auth/callback`}});if(error)throw normalizeError(error);return 'email' as const;
  },
  async verifyEmail(email:string,token:string,type:'email'|'email_change') {
    const before=await this.session();const{data,error}=await requireBackend().auth.verifyOtp({email,token,type});
    if(error||!data.session)throw new BackendError('AUTH_EXPIRED');
    if(type==='email_change' && before && data.user?.id!==before.user.id)throw new BackendError('AUTH_EXPIRED');
    await rpc('ensure_profile',{p_display_name:data.user?.user_metadata.display_name || '聖誕玩家'});return data.session;
  },
  async signOut(){const{error}=await requireBackend().auth.signOut();if(error)throw normalizeError(error);},
};
