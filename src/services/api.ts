import { requireBackend, scopedClient } from '../lib/supabase';
import type { Database, Json } from '../types/database.types';
const messages: Record<string,string> = {
  AUTH_REQUIRED:'請先登入或以訪客繼續。', AUTH_EXPIRED:'登入已失效，請重新登入原本的帳號。', BACKEND_NOT_CONFIGURED:'尚未設定後端，請依 BACKEND_SETUP.md 啟動本機服務。',
  ROOM_NOT_FOUND_OR_FORBIDDEN:'找不到房間，或目前身分沒有存取權。', INVALID_JOIN_CODE:'邀請碼無效，請確認後重試。', ROOM_UNAVAILABLE:'房間已鎖定、截止或不再開放加入。', ROOM_FULL:'房間人數已滿。', HOST_ONLY:'此操作僅限房主。', INVALID_PHASE:'目前活動階段不能進行此操作。', DEADLINE_PASSED:'提交截止時間已過，請聯絡房主。', VALIDATION_FAILED:'資料不完整或格式不正確，請確認欄位與活動規則。', WISHES_INCOMPLETE:'還有人尚未提交完整願望。', DRAWS_INCOMPLETE:'還有人尚未抽取禮物。', REVISION_CONFLICT:'另一個分頁或裝置已更新資料。請重新載入後再編輯，尚未同步的內容仍保留在此頁。', MEDIA_NOT_READY:'圖片尚未完成驗證，請重新提交或稍後再試。', MEDIA_INVALID:'圖片無法驗證、超過大小限制或畫作空白。請選擇有效的 PNG、JPEG、WebP。', MEDIA_PROCESSING:'圖片正在處理，請稍後重新整理。', RATE_LIMITED:'操作過於頻繁，請稍後再試。', INTERNAL_ERROR:'暫時無法完成操作，請稍後重試。', NETWORK_ERROR:'無法連線，已儲存的進度仍保留在伺服器。',
};
export class BackendError extends Error {
  constructor(public code: string, public retryable = false) { super(messages[code] || messages.INTERNAL_ERROR); this.name = 'BackendError'; }
}
export function normalizeError(error: unknown): BackendError {
  if (error instanceof BackendError) return error;
  const e = error as { message?: string; code?: string; status?: number };
  if (e?.message && messages[e.message]) return new BackendError(e.message, ['MEDIA_PROCESSING','MEDIA_NOT_READY','INTERNAL_ERROR'].includes(e.message));
  if (e?.status === 429) return new BackendError('RATE_LIMITED',true);
  if (e?.status === 401) return new BackendError('AUTH_EXPIRED');
  if (e?.code?.startsWith('PGRST30') || e?.code?.includes('refresh_token')) return new BackendError('AUTH_EXPIRED');
  if (e?.code === '42501') return new BackendError('ROOM_NOT_FOUND_OR_FORBIDDEN');
  if (e?.code?.startsWith('22') || e?.code?.startsWith('23')) return new BackendError('VALIDATION_FAILED');
  return new BackendError(e instanceof TypeError ? 'NETWORK_ERROR' : 'INTERNAL_ERROR', true);
}
type Functions = Database['public']['Functions'];
export async function rpc<N extends keyof Functions>(name:N,args:Functions[N]['Args'],expectedUserId?:string):Promise<Json> {
  try {
    const client = requireBackend();
    const { data, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw new BackendError('AUTH_EXPIRED');
    if (!data.session) throw new BackendError('AUTH_REQUIRED');
    if (expectedUserId && data.session.user.id !== expectedUserId) throw new BackendError('AUTH_EXPIRED');
    // Freeze the verified session token for this request; an account switch cannot retarget a queued save.
    const response = await scopedClient(data.session.access_token).rpc(name,args as never);
    if (response.error) throw normalizeError(response.error);
    const result = response.data as Json;
    if (result && typeof result === 'object' && !Array.isArray(result) && result.error) {
      const e = result.error as {code?:string;retryable?:boolean}; throw new BackendError(e.code || 'INTERNAL_ERROR',e.retryable);
    }
    return result;
  } catch(error) { throw normalizeError(error); }
}
export async function dto<T>(request:Promise<Json>):Promise<T> { return await request as unknown as T; }
export function json(value:unknown):Json { return value as Json; }
