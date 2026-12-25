// SoCal Bite News — data layer. Feed + captain apply + post all go straight to Supabase (RLS + the
// RPCs in migration 020 enforce the rules). Media uploads go to R2 via a short-lived link from the server.
import * as ImageManipulator from 'expo-image-manipulator';
import * as FS from 'expo-file-system/legacy';
import { supabase } from '../supabase';
import { API_URL } from '../config';

export type CaptainStatus = 'pending' | 'approved' | 'banned';
export type Captain = {
  id: string; user_id: string; boat_name: string; captain_name: string | null;
  home_port: string | null; logo_path: string | null; status: CaptainStatus;
  /** Dec 21: edits by an approved captain wait here until an admin OKs them (the live listing doesn't change). */
  pending_changes?: { boat_name?: string; captain_name?: string | null; home_port?: string | null; logo_path?: string } | null;
  pending_at?: string | null;
  /** Why the last change was declined (shown to the captain until they submit again). */
  change_note?: string | null;
};
export type BitePost = {
  id: string; caption: string; photo_paths: string[]; audio_path: string | null;
  created_at: string; captain_id?: string | null;
  captains: { boat_name: string; captain_name: string | null; logo_path: string | null } | null;
};

/** My own captain profile (or null if I've never applied). RLS lets me read my own row. */
export async function myCaptain(): Promise<Captain | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) return null;
  const { data, error } = await supabase.from('captains').select('*').eq('user_id', uid).maybeSingle();
  if (error) throw error;
  return (data as Captain) ?? null;
}

/** Apply as a captain, or update my boat profile. First time → pending. Approved captains' edits wait for admin OK. */
export async function applyCaptain(boat: string, captain: string, port: string, logoUrl: string | null): Promise<Captain> {
  const { data, error } = await supabase.rpc('captain_apply', { boat, capt: captain || null, port: port || null, logo: logoUrl });
  if (error) throw error;
  return data as Captain;
}

/** Withdraw a profile change that's still waiting for approval. */
export async function cancelCaptainChange(): Promise<Captain> {
  const { data, error } = await supabase.rpc('captain_cancel_change');
  if (error) throw error;
  return data as Captain;
}

/** The feed: newest first. RLS returns only visible, non-expired posts from approved captains. */
export async function feed(before?: string): Promise<BitePost[]> {
  let q = supabase
    .from('bite_posts')
    .select('id, caption, photo_paths, audio_path, created_at, captain_id, captains(boat_name, captain_name, logo_path)')
    .order('created_at', { ascending: false })
    .limit(30);
  if (before) q = q.lt('created_at', before);
  const { data, error } = await q;
  if (error) throw error;
  return (data as any[] as BitePost[]) ?? [];
}

/** How many reports I've posted today. The server also enforces the cap; this is for the UI counter. */
export async function postsLeftToday(captainId: string): Promise<number> {
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  const { count, error } = await supabase
    .from('bite_posts')
    .select('id', { count: 'exact', head: true })
    .eq('captain_id', captainId)
    .gte('created_at', since.toISOString());
  if (error) return 3;
  return Math.max(0, 3 - (count ?? 0));
}

/** Create a report. Photos + an optional voice clip are already uploaded (their public URLs). */
export async function createPost(caption: string, photoUrls: string[], audioUrl: string | null = null, audioSecs: number | null = null): Promise<void> {
  const { error } = await supabase.rpc('bite_post_create', { cap: caption || '', photos: photoUrls, audio: audioUrl, secs: audioSecs });
  if (error) throw error;
}

/** Shrink + strip EXIF, same as catch photos. Returns a local file uri. */
async function compress(uri: string): Promise<string> {
  const out = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 1600 } }], { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG });
  return out.uri;
}

async function presign(kind: 'logo' | 'photo' | 'audio', contentType: string): Promise<{ upload_url: string; public_url: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token || '';
  const r = await fetch(`${API_URL}/bite/upload-url`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, content_type: contentType }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.upload_url) throw new Error(d.detail || 'Could not start the upload.');
  return d;
}

/** Upload one photo (or a logo) to R2 and return its public URL. */
export async function uploadImage(uri: string, kind: 'logo' | 'photo'): Promise<string> {
  const fileUri = await compress(uri);
  const d = await presign(kind, 'image/jpeg');
  const put = await FS.uploadAsync(d.upload_url, fileUri, {
    httpMethod: 'PUT', uploadType: FS.FileSystemUploadType.BINARY_CONTENT, headers: { 'Content-Type': 'image/jpeg' },
  });
  if (put.status < 200 || put.status >= 300) throw new Error('Upload failed (' + put.status + ').');
  return d.public_url;
}

/** Upload a recorded voice clip (m4a) to R2 and return its public URL. */
export async function uploadAudio(uri: string): Promise<string> {
  const d = await presign('audio', 'audio/m4a');
  const put = await FS.uploadAsync(d.upload_url, uri, {
    httpMethod: 'PUT', uploadType: FS.FileSystemUploadType.BINARY_CONTENT, headers: { 'Content-Type': 'audio/m4a' },
  });
  if (put.status < 200 || put.status >= 300) throw new Error('Audio upload failed (' + put.status + ').');
  return d.public_url;
}
