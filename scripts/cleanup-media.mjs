import { createClient } from '@supabase/supabase-js';
import { localConfig } from './backend-local.mjs';
// Local only. The server first claims unreferenced objects under the room lock.
export async function cleanupMedia(config,{dryRun=true,limit=100}={}){
 if(!['127.0.0.1','localhost'].includes(new URL(config.url).hostname))throw new Error('Local maintenance only');
 const client=createClient(config.url,config.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const{data,error}=await client.rpc('backend_cleanup_media',{p_dry_run:dryRun,p_limit:limit});if(error)throw error;
 let removed=0;for(const entry of data){if(dryRun)continue;const{error:removeError}=await client.storage.from(entry.bucket).remove([entry.object_key]);if(removeError)throw removeError;const{error:finishError}=await client.rpc('backend_finish_cleanup',{p_asset_id:entry.asset_id});if(finishError)throw finishError;removed++;}
 return{dryRun,eligible:data.length,removed};
}
if(process.argv[1]?.endsWith('cleanup-media.mjs'))console.log(JSON.stringify(await cleanupMedia(localConfig(),{dryRun:!process.argv.includes('--apply')})));
