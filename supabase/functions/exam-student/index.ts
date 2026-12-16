// Secure student exam endpoint. Answer keys stay on the server.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://smart-edu-class.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status=200) =>
  new Response(JSON.stringify(body), {status, headers:{...cors,"Content-Type":"application/json"}});
const sha256 = async (s:string) => {
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");
};
const b64 = (bytes:Uint8Array) => btoa(String.fromCharCode(...bytes));
async function sign(payload:string,secret:string) {
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return b64(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(payload))));
}
async function verifyTicket(ticket:string,secret:string) {
  const parts=ticket.split(".");
  if(parts.length!==2) throw new Error("Tiket ujian tidak valid. Silakan login kembali.");
  const [payload,signature]=parts;
  const expected=await sign(payload,secret);
  if(signature.length!==expected.length) throw new Error("Tiket ujian tidak valid.");
  let diff=0;for(let i=0;i<signature.length;i++)diff|=signature.charCodeAt(i)^expected.charCodeAt(i);
  if(diff!==0) throw new Error("Tiket ujian tidak valid.");
  let claims:any;
  try{claims=JSON.parse(atob(payload));}catch{throw new Error("Tiket ujian rusak.");}
  if(!claims.participant_id||!claims.session_id||Date.now()>claims.exp) throw new Error("Tiket ujian kedaluwarsa.");
  return claims;
}
function deadlineOf(startedAt:string,duration:number,sessionEnd:string) {
  return Math.min(new Date(startedAt).getTime()+duration*60000,new Date(sessionEnd).getTime());
}

Deno.serve(async req => {
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  try {
    const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("EXAM_PORTAL_SERVICE_ROLE_KEY"),secret=Deno.env.get("EXAM_PORTAL_TICKET_SECRET");
    if(!url||!key||!secret||secret.length<32) return json({error:"Server secrets belum dikonfigurasi."},500);
    const db=createClient(url,key);
    const body=await req.json();
    if(body.action==="start") {
      const participantNumber=String(body.participant_number||"").trim(),token=String(body.token||"").trim();
      if(!participantNumber||!token) return json({error:"Nomor peserta dan token wajib diisi."},400);
      const tokenHash=await sha256(token);
      const {data:participant,error:pErr}=await db.from("exam_portal_participants")
        .select("id,participant_number,full_name,class_label,is_active")
        .eq("participant_number",participantNumber).maybeSingle();
      if(pErr) {
        console.error("participant_lookup_failed", {message:pErr.message, code:pErr.code, details:pErr.details, hint:pErr.hint});
        return json({error:"Terjadi gangguan saat memeriksa data peserta. Periksa log pengelola."},500);
      }
      if(!participant||!participant.is_active) {
        console.warn("participant_not_found_or_inactive", {found:!!participant, active:participant?.is_active===true});
        return json({error:"Data peserta tidak ditemukan atau tidak aktif."},401);
      }
      const now=new Date().toISOString();
      const {data:session,error:sErr}=await db.from("exam_portal_sessions")
        .select("id,exam_id,session_name,token_hash,starts_at,ends_at,is_active")
        .eq("token_hash",tokenHash).eq("is_active",true).lte("starts_at",now).gte("ends_at",now).maybeSingle();
      if(sErr) {
        console.error("session_lookup_failed", {message:sErr.message, code:sErr.code, details:sErr.details, hint:sErr.hint});
        return json({error:"Terjadi gangguan saat memeriksa sesi. Periksa log pengelola."},500);
      }
      if(!session) {
        console.warn("session_not_found_or_inactive", {found:false});
        return json({error:"Token salah atau sesi belum/tidak sedang aktif."},401);
      }
      const {data:exam,error:eErr}=await db.from("exam_portal_exams")
        .select("id,title,description,subject,duration_minutes,status")
        .eq("id",session.exam_id).eq("status","published").single();
      if(eErr||!exam) return json({error:"Ujian belum diterbitkan atau tidak tersedia."},400);
      const payload=btoa(JSON.stringify({stage:"pre",participant_id:participant.id,session_id:session.id,exp:Date.now()+30*60*1000}));
      return json({ok:true,participant:{full_name:participant.full_name,participant_number:participant.participant_number,class_label:participant.class_label},exam,session:{session_name:session.session_name,starts_at:session.starts_at,ends_at:session.ends_at},pre_ticket:payload+"."+await sign(payload,secret)});
    }

    if(body.action==="begin") {
      const pre=await verifyTicket(String(body.pre_ticket||""),secret);
      if(pre.stage!=="pre") return json({error:"Tiket instruksi tidak valid."},401);
      const now=new Date().toISOString();
      const {data:session,error:sessionErr}=await db.from("exam_portal_sessions").select("id,exam_id,ends_at,is_active").eq("id",pre.session_id).eq("is_active",true).lte("starts_at",now).gte("ends_at",now).single();
      if(sessionErr||!session) return json({error:"Sesi ujian sudah berakhir atau tidak aktif."},400);
      const {data:exam,error:examErr}=await db.from("exam_portal_exams").select("id,status").eq("id",session.exam_id).eq("status","published").single();
      if(examErr||!exam) return json({error:"Ujian belum diterbitkan."},400);
      const {data:attempt,error:aErr}=await db.rpc("exam_portal_create_attempt",{p_session_id:session.id,p_participant_id:pre.participant_id});
      if(aErr) return json({error:aErr.message},400);
      const payload=btoa(JSON.stringify({participant_id:pre.participant_id,session_id:pre.session_id,attempt_id:attempt,exp:Date.now()+4*60*60*1000}));
      return json({ok:true,attempt_id:attempt,ticket:payload+"."+await sign(payload,secret)});
    }
    const claims=await verifyTicket(String(body.ticket||""),secret);
    if(!claims.attempt_id) return json({error:"Tiket pengerjaan tidak valid."},401);
    const {data:attempt,error:aErr}=await db.from("exam_portal_attempts").select("id,session_id,participant_id,started_at,submitted_at,status,objective_score,essay_score,total_score")
      .eq("id",claims.attempt_id).eq("session_id",claims.session_id).eq("participant_id",claims.participant_id).single();
    if(aErr) { console.error("attempt_lookup_failed", {message:aErr.message, code:aErr.code, details:aErr.details, hint:aErr.hint, attempt_id:claims.attempt_id, session_id:claims.session_id}); return json({error:"Gagal memeriksa percobaan ujian. Periksa log pengelola."},500); }
    if(!attempt) { console.warn("attempt_not_found", {attempt_id:claims.attempt_id, session_id:claims.session_id}); return json({error:"Percobaan ujian tidak ditemukan."},401); }
    const {data:session,error:sErr}=await db.from("exam_portal_sessions").select("id,exam_id,ends_at,is_active").eq("id",attempt.session_id).single();
    if(sErr||!session) return json({error:"Sesi ujian tidak ditemukan."},400);
    const {data:exam,error:eErr}=await db.from("exam_portal_exams").select("id,title,description,subject,duration_minutes,show_result").eq("id",session.exam_id).single();
    if(eErr||!exam) return json({error:"Data ujian tidak ditemukan."},400);
    const deadline=deadlineOf(attempt.started_at,Number(exam.duration_minutes),session.ends_at);
    const finish=async()=>{
      if(attempt.status==="submitted") return {objective_score:attempt.objective_score,essay_score:attempt.essay_score,total_score:attempt.total_score};
      const {data:questions,error:qErr}=await db.from("exam_portal_exam_questions").select("question_id").eq("exam_id",exam.id);
      if(qErr) throw qErr;
      const ids=(questions||[]).map((x:any)=>x.question_id);
      const {data:keys,error:kErr}=ids.length?await db.from("exam_portal_questions").select("id,question_type,answer_key,points").in("id",ids):{data:[],error:null};
      if(kErr) throw kErr;
      const {data:answers,error:ansErr}=await db.from("exam_portal_answers").select("question_id,answer_text").eq("attempt_id",attempt.id);
      if(ansErr) throw ansErr;
      const answerMap=new Map((answers||[]).map((x:any)=>[x.question_id,String(x.answer_text||"").trim().toUpperCase()]));
      let objective=0;
      for(const q of keys||[]) {
        if(q.question_type!=="multiple_choice") continue;
        const answer=answerMap.get(q.id);
        const correct=answer!==undefined && answer===String(q.answer_key||"").trim().toUpperCase();
        const awarded=correct?(Number(q.points)||0):0;
        if(correct) objective+=awarded;
        if(answer!==undefined) {
          const {error:gradeErr}=await db.from("exam_portal_answers").update({is_correct:correct,awarded_points:awarded})
            .eq("attempt_id",attempt.id).eq("question_id",q.id);
          if(gradeErr) throw gradeErr;
        }
      }
      const {error:uErr}=await db.from("exam_portal_attempts").update({status:"submitted",submitted_at:new Date().toISOString(),objective_score:objective,essay_score:0,total_score:objective}).eq("id",attempt.id).eq("status","in_progress");
      if(uErr) throw uErr;
      return {objective_score:objective,essay_score:0,total_score:objective};
    };

    if(body.action==="load") {
      if(attempt.status==="submitted") return json({ok:true,submitted:true,exam,deadline,score: {objective_score:attempt.objective_score,essay_score:attempt.essay_score,total_score:attempt.total_score}});
      if(Date.now()>=deadline){const score=await finish();return json({ok:true,submitted:true,auto_submitted:true,exam,deadline,score});}
      const {data:links,error:lErr}=await db.from("exam_portal_exam_questions").select("question_id,question_order").eq("exam_id",exam.id).order("question_order",{ascending:true});
      if(lErr) throw lErr;
      const ids=(links||[]).map((x:any)=>x.question_id);
      const {data:questions,error:qErr}=ids.length?await db.from("exam_portal_questions").select("id,question_type,question_text,image_url,options,points").in("id",ids):{data:[],error:null};
      if(qErr) throw qErr;
      const qMap=new Map((questions||[]).map((q:any)=>[q.id,q]));
      const ordered=(links||[]).map((x:any)=>qMap.get(x.question_id)).filter(Boolean);
      const {data:answers,error:ansErr}=await db.from("exam_portal_answers").select("question_id,answer_text,is_marked_for_review").eq("attempt_id",attempt.id);
      if(ansErr) throw ansErr;
      return json({ok:true,submitted:false,exam,deadline,questions:ordered,answers:answers||[]});
    }

    if(body.action==="save") {
      if(attempt.status!=="in_progress") return json({error:"Ujian sudah dikumpulkan."},409);
      if(Date.now()>=deadline){const score=await finish();return json({ok:true,submitted:true,auto_submitted:true,score});}
      const questionId=String(body.question_id||""),answerText=String(body.answer_text??"").slice(0,20000),marked=body.is_marked_for_review===true;
      const {data:link,error:linkErr}=await db.from("exam_portal_exam_questions").select("question_id").eq("exam_id",exam.id).eq("question_id",questionId).maybeSingle();
      if(linkErr||!link) return json({error:"Soal tidak termasuk dalam ujian ini."},400);
      const {data:question,error:qErr}=await db.from("exam_portal_questions").select("question_type,options").eq("id",questionId).single();
      if(qErr||!question) return json({error:"Soal tidak ditemukan."},400);
      if(question.question_type==="multiple_choice"&&answerText!==""&&!["A","B","C","D"].includes(answerText.toUpperCase())) return json({error:"Pilihan jawaban tidak valid."},400);
      const row={answer_text:answerText,is_marked_for_review:marked,saved_at:new Date().toISOString()};
      const {data:old,error:oldErr}=await db.from("exam_portal_answers").select("id").eq("attempt_id",attempt.id).eq("question_id",questionId).maybeSingle();
      if(oldErr) throw oldErr;
      const write=old?await db.from("exam_portal_answers").update(row).eq("id",old.id):await db.from("exam_portal_answers").insert({attempt_id:attempt.id,question_id:questionId,...row});
      if(write.error) throw write.error;
      return json({ok:true,saved_at:row.saved_at});
    }

    if(body.action==="submit") {
      const score=await finish();
      return json({ok:true,submitted:true,score});
    }
    return json({error:"Aksi tidak dikenal."},400);
  } catch(e) {
    console.error("exam_student_unhandled_error", JSON.stringify(e, e && typeof e === "object" ? Object.getOwnPropertyNames(e) : undefined));
    return json({error:e instanceof Error?e.message:"Terjadi kesalahan server."},500);
  }
});
