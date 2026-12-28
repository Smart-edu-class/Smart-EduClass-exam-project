import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://smart-edu-class.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
  if(req.method!=="POST")return reply({error:"Metode tidak diizinkan."},405);
  try{
    const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("EXAM_PORTAL_SERVICE_ROLE_KEY");
    if(!url||!key)return reply({error:"Layanan hasil belum dikonfigurasi."},500);
    const body=await req.json();
    const number=String(body.participant_number||"").trim();
    if(number.length<3||number.length>80)return reply({error:"Masukkan nomor peserta yang valid."},400);
    const db=createClient(url,key);
    const {data:p,error:pe}=await db.from("exam_portal_participants")
      .select("id,participant_number,full_name,class_label,room_label,is_active")
      .eq("participant_number",number).eq("is_active",true).maybeSingle();
    if(pe)throw pe;
    if(!p)return reply({error:"Hasil belum ditemukan. Periksa kembali nomor peserta."},404);
    const {data:attempts,error:ae}=await db.from("exam_portal_attempts")
      .select("id,session_id,status,total_score,outcome,result_note,submitted_at")
      .eq("participant_id",p.id).eq("status","submitted").not("outcome","is",null);
    if(ae)throw ae;
    const sessionIds=[...new Set((attempts||[]).map(a=>a.session_id))];
    if(!sessionIds.length)return reply({error:"Hasil peserta belum diterbitkan oleh pengelola."},404);
    const {data:sessions,error:se}=await db.from("exam_portal_sessions").select("id,exam_id").in("id",sessionIds);
    if(se)throw se;
    const examIds=[...new Set((sessions||[]).map(s=>s.exam_id))];
    const {data:exams,error:ee}=await db.from("exam_portal_exams").select("id,title,subject,show_result").in("id",examIds).eq("show_result",true);
    if(ee)throw ee;
    const examMap=new Map((exams||[]).map(e=>[e.id,e]));
    const sessionMap=new Map((sessions||[]).map(s=>[s.id,s]));
    const results=(attempts||[]).map(a=>({attempt:a,exam:examMap.get(sessionMap.get(a.session_id)?.exam_id)}))
      .filter(x=>x.exam).map(({attempt,exam})=>({exam_title:exam.title,subject:exam.subject,score:attempt.total_score,outcome:attempt.outcome,note:attempt.result_note,submitted_at:attempt.submitted_at}));
    if(!results.length)return reply({error:"Hasil peserta belum diterbitkan oleh pengelola."},404);
    return reply({ok:true,participant:{participant_number:p.participant_number,full_name:p.full_name,class_label:p.class_label,room_label:p.room_label},results});
  }catch(e){
    console.error("public_result_lookup_failed",e);
    return reply({error:"Terjadi gangguan. Silakan coba kembali."},500);
  }
});
