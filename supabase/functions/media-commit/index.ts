import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { Image } from 'npm:imagescript@4.0.1';

// Gateway verification is disabled only because this function validates modern JWTs through Auth itself.
const origins = (Deno.env.get('APP_ORIGINS') || 'http://127.0.0.1:5173,http://127.0.0.1:4173,http://localhost:5173').split(',');
const url = Deno.env.get('SUPABASE_URL')!;
const publicKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY')!;
const adminKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const safeCodes = new Set(['AUTH_REQUIRED','AUTH_EXPIRED','ROOM_NOT_FOUND_OR_FORBIDDEN','INVALID_PHASE','DEADLINE_PASSED','REVISION_CONFLICT','MEDIA_NOT_READY','MEDIA_PROCESSING','MEDIA_INVALID','RATE_LIMITED','VALIDATION_FAILED']);

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  const headers = { 'Access-Control-Allow-Origin': origin && origins.includes(origin) ? origin : origins[0], 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin', 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' };
  const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (origin && !origins.includes(origin)) return response({ error: { code: 'ROOM_NOT_FOUND_OR_FORBIDDEN', retryable: false } }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return response({ error: { code: 'VALIDATION_FAILED', retryable: false } }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return response({ error: { code: 'AUTH_REQUIRED', retryable: false } }, 401);
  const client = createClient(url, publicKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const admin = createClient(url, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let uploadId: string | undefined;
  let claimed = false;
  try {
    const { data: identity, error: identityError } = await client.auth.getUser(authorization.slice(7));
    if (identityError || !identity.user) throw new Error('AUTH_EXPIRED');
    const text = await request.text();
    if (text.length > 4096) throw new Error('VALIDATION_FAILED');
    const body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Object.keys(body).some(k => !['upload_id','expected_revision'].includes(k)) || typeof body.upload_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.upload_id)) throw new Error('VALIDATION_FAILED');
    uploadId = body.upload_id;
    const { data: upload, error: uploadError } = await client.rpc('get_my_upload', { p_upload_id: uploadId });
    if (uploadError) throw new Error(uploadError.message);
    const expected = body.expected_revision === undefined ? upload.source_revision : body.expected_revision;
    if (expected !== null && (!Number.isInteger(expected) || expected < 0)) throw new Error('VALIDATION_FAILED');
    const { data: claim, error: claimError } = await admin.rpc('backend_begin_media_commit', { p_actor_id: identity.user.id, p_upload_id: uploadId, p_expected_revision: expected });
    if (claimError) throw new Error(claimError.message);
    if (claim.committed) return response(claim.result);
    claimed = true;
    const { data: file, error: fileError } = await admin.storage.from(upload.bucket).download(upload.object_key);
    if (fileError || !file) throw new Error('MEDIA_NOT_READY');
    const limit = upload.purpose === 'drawing' ? 2097152 : 5242880;
    if (file.size === 0 || file.size > limit) throw new Error('MEDIA_INVALID');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const png = bytes.length > 24 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
    const jpeg = bytes.length > 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const webp = bytes.length > 16 && new TextDecoder().decode(bytes.subarray(0,4)) === 'RIFF' && new TextDecoder().decode(bytes.subarray(8,12)) === 'WEBP';
    const mime = png ? 'image/png' : jpeg ? 'image/jpeg' : webp ? 'image/webp' : null;
    if (mime !== upload.mime_type) throw new Error('MEDIA_INVALID');
    let image: Image;
    try { image = await Image.decode(bytes, { maxPixels: 4194304 }); } catch { throw new Error('MEDIA_INVALID'); }
    if (image.width > 4096 || image.height > 4096) throw new Error('MEDIA_INVALID');
    if (upload.purpose === 'drawing') {
      if (image.width !== 800 || image.height !== 500 || mime !== 'image/png') throw new Error('MEDIA_INVALID');
      let ink = false;
      for (let i = 0; i < image.bitmap.length; i += 4) if (image.bitmap[i+3] > 0 && (image.bitmap[i] < 250 || image.bitmap[i+1] < 250 || image.bitmap[i+2] < 250)) { ink = true; break; }
      if (!ink) throw new Error('MEDIA_INVALID');
    }
    // A fresh pixel-only image strips EXIF, author, comments, filenames and embedded metadata.
    const clean = new Image(image.width, image.height); clean.bitmap = image.bitmap;
    const normalized = mime === 'image/png' ? await clean.encodePNG() : mime === 'image/jpeg' ? await clean.encodeJPEG({ quality: 90 }) : await clean.encodeWebP({ quality: 90, effort: 0, threads: 1 });
    if (normalized.byteLength > limit || Date.now() > Date.parse(upload.expires_at) - 5000) throw new Error('MEDIA_INVALID');
    const { error: storeError } = await admin.storage.from(upload.bucket).update(upload.object_key, normalized, { contentType: mime!, cacheControl: '0' });
    if (storeError) throw new Error('MEDIA_NOT_READY');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', normalized));
    const sha256 = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
    const { data: result, error: commitError } = await admin.rpc('backend_commit_media', { p_actor_id: identity.user.id, p_upload_id: uploadId, p_expected_revision: expected, p_claim_token: claim.claim_token, p_mime_type: mime, p_byte_size: normalized.byteLength, p_width: clean.width, p_height: clean.height, p_sha256: sha256 });
    if (commitError) throw new Error(commitError.message);
    return response(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const code = safeCodes.has(message) ? message : 'INTERNAL_ERROR';
    if (claimed && uploadId) await client.rpc('abandon_media_upload', { p_upload_id: uploadId });
    const status = code.startsWith('AUTH_') ? 401 : code === 'ROOM_NOT_FOUND_OR_FORBIDDEN' ? 403 : ['REVISION_CONFLICT','MEDIA_PROCESSING'].includes(code) ? 409 : code === 'INTERNAL_ERROR' ? 500 : 400;
    return response({ error: { code, retryable: ['MEDIA_PROCESSING','INTERNAL_ERROR'].includes(code) } }, status);
  }
});
