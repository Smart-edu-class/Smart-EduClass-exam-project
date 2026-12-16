// Starter endpoint. Student identity is verified using participant number + session token.
// Store only a SHA-256 token hash in exam_portal_sessions.token_hash.
// Never expose SUPABASE_SERVICE_ROLE_KEY to the browser.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*", // Restrict to the final GitHub Pages domain before production.
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status=200) =>
  new Response(JSON.stringify(body), {status, headers:{...cors,"Content-Type":"application/json"}});
const sha256 = async (s:string) => {
  const data = new TextEncoder().encode(s);
  const hash = await crypto.subtle.digest("SHA-256",data);
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");
};

Deno.serve(async req => {
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  try {
    const url=Deno.env.get("SUPABASE_URL")!;
    const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const secret=Deno.env.get("EXAM_PORTAL_TICKET_SECRET");
    if(!url||!key||!secret||secret.length<32) return json({error:"Server secrets belum dikonfigurasi."},500);
    const db=createClient(url,key);
    const body=await req.json();
    if(body.action!=="start") return json({error:"Aksi belum tersedia pada starter ini."},400);
    const participantNumber=String(body.participant_number||"").trim();
    const token=String(body.token||"").trim();
    if(!participantNumber||!token) return json({error:"Nomor peserta dan token wajib diisi."},400);

    const tokenHash=await sha256(token);
    const {data:participant,error:pErr}=await db.from("exam_portal_participants")
      .select("id,participant_number,full_name,is_active")
      .eq("participant_number",participantNumber).maybeSingle();
    if(pErr||!participant||participant.is_active===false) return json({error:"Data peserta tidak ditemukan atau tidak aktif."},401);

    const now=new Date().toISOString();
    const {data:session,error:sErr}=await db.from("exam_portal_sessions")
      .select("id,exam_id,token_hash,starts_at,ends_at,is_active")
      .eq("token_hash",tokenHash).eq("is_active",true)
      .lte("starts_at",now).gte("ends_at",now).maybeSingle();
    if(sErr||!session) return json({error:"Token salah atau sesi belum/tidak sedang aktif."},401);

    const {data:attempt,error:aErr}=await db.rpc("exam_portal_create_attempt",{
      p_session_id:session.id,p_participant_id:participant.id
    });
    if(aErr) return json({error:"Tidak dapat membuat percobaan ujian.",detail:aErr.message},400);

    const payload=btoa(JSON.stringify({participant_id:participant.id,session_id:session.id,attempt_id:attempt,exp:Date.now()+4*60*60*1000}));
    const enc=new TextEncoder();
    const cryptoKey=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const sig=await crypto.subtle.sign("HMAC",cryptoKey,enc.encode(payload));
    const signature=btoa(String.fromCharCode(...new Uint8Array(sig)));
    return json({ok:true,participant_name:participant.full_name,attempt_id:attempt,ticket:payload+"."+signature});
  } catch(e) {
    return json({error:e instanceof Error?e.message:"Terjadi kesalahan server."},500);
  }
});
