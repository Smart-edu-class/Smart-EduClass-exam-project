(() => {
"use strict";
const cfg=window.EXAM_PORTAL_CONFIG||{},$=id=>document.getElementById(id);
const configured=cfg.SUPABASE_URL&&cfg.SUPABASE_ANON_KEY&&!String(cfg.SUPABASE_URL).includes("TEMPEL_")&&!String(cfg.SUPABASE_ANON_KEY).includes("TEMPEL_");
const sb=configured&&window.supabase?window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY):null;
let actor=null,page="overview",ticket=null;
const note=(s,ok=false)=>{ $("notice").textContent=s;$("notice").style.color=ok?"#16804a":"#b54747"; };
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const menus={admin:[["overview","Ringkasan"],["questions","Bank Soal"],["exams","Manajemen Ujian"],["participants","Peserta"],["sessions","Sesi & Token"],["results","Hasil Ujian"]],guru:[["overview","Ringkasan"],["questions","Bank Soal"],["exams","Ujian Saya"],["sessions","Sesi & Token"],["results","Hasil Ujian"]]};
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));$("manager-login").hidden=b.dataset.tab!=="manager";$("student-login").hidden=b.dataset.tab!=="student";note("");}));
$("manager-submit").addEventListener("click",loginManager);
$("student-submit").addEventListener("click",loginStudent);
$("logout").addEventListener("click",logout);
async function loginManager(){
 if(!sb)return note("Konfigurasi Supabase belum benar.");
 const email=$("manager-email").value.trim(),password=$("manager-password").value;
 if(!email||!password)return note("Isi email dan kata sandi.");
 $("manager-submit").disabled=true;
 try{
  const {data,error}=await sb.auth.signInWithPassword({email,password});if(error)throw error;
  const {data:m,error:e}=await sb.from("exam_portal_managers").select("manager_role,display_name").eq("user_id",data.user.id).maybeSingle();
  if(e||!m||!["admin","guru"].includes(m.manager_role)){await sb.auth.signOut();throw new Error("Akun belum terdaftar sebagai Admin/Guru pengelola portal.");}
  actor={kind:"manager",role:m.manager_role,name:m.display_name||email};showWorkspace();await render();
 }catch(e){note(e.message||"Gagal masuk.");}finally{$("manager-submit").disabled=false;}
}
async function loginStudent(){
 if(!configured)return note("Konfigurasi Supabase belum benar.");
 const participant_number=$("participant-number").value.trim(),token=$("session-token").value.trim();
 if(!participant_number||!token)return note("Isi nomor peserta dan token sesi.");
 $("student-submit").disabled=true;
 try{
  const r=await fetch(cfg.SUPABASE_URL+"/functions/v1/exam-student",{method:"POST",headers:{"Content-Type":"application/json","apikey":cfg.SUPABASE_ANON_KEY},body:JSON.stringify({action:"start",participant_number,token})});
  const d=await r.json();if(!r.ok)throw new Error(d.error||"Gagal memverifikasi peserta.");
  actor={kind:"student",name:d.participant_name||participant_number};ticket=d.ticket;showWorkspace();
  $("manager-area").hidden=true;$("student-area").hidden=false;
  $("exam-content").innerHTML='<div class="notice-box"><b>Identitas peserta terverifikasi.</b><p>Server ujian saat ini baru menyediakan verifikasi dan pembuatan percobaan. Fungsi memuat soal, menyimpan jawaban, dan mengumpulkan ujian belum tersedia di Edge Function, jadi ujian belum dapat dimulai.</p></div>';
 }catch(e){note(e.message);}finally{$("student-submit").disabled=false;}
}
function showWorkspace(){
 $("login-panel").hidden=true;$("workspace").hidden=false;$("welcome").textContent="Halo, "+actor.name;
 $("role-name").textContent=actor.kind==="student"?"Peserta ujian":actor.role==="admin"?"Admin":"Guru";
 $("role-description").textContent=actor.kind==="student"?"Portal peserta ujian.":"Kelola bank soal dan pelaksanaan ujian.";
 $("manager-area").hidden=actor.kind!=="manager";$("student-area").hidden=actor.kind!=="student";
}
async function logout(){if(sb)await sb.auth.signOut();actor=null;ticket=null;$("workspace").hidden=true;$("login-panel").hidden=false;note("");}
function shell(title,sub,body,action=""){return '<div class="workspace-head"><div><p class="eyebrow">PENGELOLAAN UJIAN</p><h2>'+title+'</h2><p class="muted">'+sub+'</p></div></div>'+action+body;}
function nav(){return '<div class="portal-nav">'+menus[actor.role].map(([id,label])=>'<button class="outline nav-btn '+(page===id?'selected':'')+'" data-page="'+id+'">'+label+'</button>').join("")+'</div>';}
async function rows(table,select="*"){const sortColumn=table==="exam_portal_attempts"?"started_at":"created_at";const {data,error}=await sb.from(table).select(select).order(sortColumn,{ascending:false});if(error)throw error;return data||[];}
function table(headers,items,render){return '<div class="table-wrap"><table class="data-table"><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+(items.length?items.map(render).join(""):'<tr><td colspan="'+headers.length+'" class="empty-row">Belum ada data.</td></tr>')+'</tbody></table></div>';}
async function render(){
 const area=$("manager-area");area.innerHTML=nav()+'<div id="manager-page"></div>';
 area.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",async()=>{page=b.dataset.page;await render();}));
 const host=$("manager-page");
 try{
  if(page==="overview"){
   const [q,e,p,s,a]=await Promise.all([rows("exam_portal_questions","id"),rows("exam_portal_exams","id"),rows("exam_portal_participants","id"),rows("exam_portal_sessions","id"),rows("exam_portal_attempts","id")]);
   host.innerHTML=shell("Ringkasan","Pantau data portal ujian.",'<div class="role-card"><b>'+q.length+'</b> soal · <b>'+e.length+'</b> ujian · <b>'+p.length+'</b> peserta · <b>'+s.length+'</b> sesi · <b>'+a.length+'</b> percobaan</div>');
  }else if(page==="questions"){
   const d=await rows("exam_portal_questions");
   host.innerHTML=shell("Bank Soal","Tambah dan kelola soal yang dibuat oleh akunmu.",'<button class="primary" id="add-question">＋ Tambah soal</button>'+table(["Soal","Jenis","Poin","Aksi"],d,x=>'<tr><td>'+esc(x.question_text)+'</td><td>'+esc(x.question_type)+'</td><td>'+esc(x.points)+'</td><td><button class="outline" data-remove="'+x.id+'" data-table="exam_portal_questions">Hapus</button></td></tr>'));
   $("add-question").onclick=addQuestion;
  }else if(page==="exams"){
   const d=await rows("exam_portal_exams");
   const links=await sb.from("exam_portal_exam_questions").select("exam_id,question_id");
   if(links.error)throw links.error;
   const counts={};(links.data||[]).forEach(x=>counts[x.exam_id]=(counts[x.exam_id]||0)+1);
   host.innerHTML=shell("Manajemen Ujian","Buat ujian, lalu pilih soal dari Bank Soal.",'<button class="primary" id="add-exam">＋ Buat ujian</button>'+table(["Judul","Mapel","Durasi","Status","Jumlah soal","Aksi"],d,x=>'<tr><td>'+esc(x.title)+'</td><td>'+esc(x.subject)+'</td><td>'+esc(x.duration_minutes)+' menit</td><td>'+esc(x.status)+'</td><td>'+ (counts[x.id]||0)+'</td><td><button class="outline" data-assign-exam="'+x.id+'">Pilih soal</button> <button class="outline" data-remove="'+x.id+'" data-table="exam_portal_exams">Hapus</button></td></tr>'));
   $("add-exam").onclick=addExam;
   host.querySelectorAll("[data-assign-exam]").forEach(b=>b.onclick=()=>assignQuestions(b.dataset.assignExam,d.find(x=>x.id===b.dataset.assignExam)));
  }else if(page==="participants"){
   const d=await rows("exam_portal_participants");
   host.innerHTML=shell("Peserta","Daftarkan nomor peserta dan nama siswa.",'<button class="primary" id="add-participant">＋ Tambah peserta</button>'+table(["Nomor","Nama","Kelas","Aktif"],d,x=>'<tr><td>'+esc(x.participant_number)+'</td><td>'+esc(x.full_name)+'</td><td>'+esc(x.class_label)+'</td><td>'+ (x.is_active?"Ya":"Tidak")+'</td></tr>'));
   $("add-participant").onclick=addParticipant;
  }else if(page==="sessions"){
   const d=await rows("exam_portal_sessions");
   const exams=await rows("exam_portal_exams","id,title");
   host.innerHTML=shell("Sesi & Token","Buat token akses untuk jadwal ujian.",'<button class="primary" id="add-session">＋ Buat sesi</button>'+table(["Nama sesi","ID ujian","Mulai","Selesai","Aktif"],d,x=>'<tr><td>'+esc(x.session_name)+'</td><td>'+esc(x.exam_id)+'</td><td>'+esc(x.starts_at)+'</td><td>'+esc(x.ends_at)+'</td><td>'+(x.is_active?"Ya":"Tidak")+'</td></tr>'));
   $("add-session").onclick=()=>addSession(exams);
  }else if(page==="results"){
   const d=await rows("exam_portal_attempts");
   host.innerHTML=shell("Hasil Ujian","Pantau percobaan dan nilai peserta.",table(["Peserta ID","Percobaan","Status","Objektif","Esai","Total"],d,x=>'<tr><td>'+esc(x.participant_id)+'</td><td>'+esc(x.id)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.objective_score)+'</td><td>'+esc(x.essay_score)+'</td><td>'+esc(x.total_score)+'</td></tr>'));
  }
  host.querySelectorAll("[data-remove]").forEach(b=>b.onclick=async()=>{if(!confirm("Hapus data ini?"))return;const {error}=await sb.from(b.dataset.table).delete().eq("id",b.dataset.remove);if(error)alert(error.message);else render();});
 }catch(e){host.innerHTML='<div class="notice-box">Gagal memuat data: '+esc(e.message)+'</div>';}
}
async function addQuestion(){
 const type=prompt("Jenis soal: multiple_choice atau essay","multiple_choice");
 if(!type)return;
 if(!["multiple_choice","essay"].includes(type)){
  return alert("Jenis soal tidak valid.");
 }
 const question_text=prompt("Tulis pertanyaan:");
 if(!question_text)return;
 let options=[],answer_key=null;
 if(type==="multiple_choice"){
  const a=prompt("Pilihan A:");
  if(!a)return alert("Pilihan A wajib diisi.");
  const b=prompt("Pilihan B:");
  if(!b)return alert("Pilihan B wajib diisi.");
  const c=prompt("Pilihan C:");
  if(!c)return alert("Pilihan C wajib diisi.");
  const d=prompt("Pilihan D:");
  if(!d)return alert("Pilihan D wajib diisi.");
  options=[a,b,c,d];
  answer_key=(prompt("Kunci jawaban (A/B/C/D):","A")||"A").toUpperCase();
  if(!["A","B","C","D"].includes(answer_key)){
   return alert("Kunci jawaban harus A, B, C, atau D.");
  }
 }
 const points=Number(prompt("Poin soal","1")||1);
 if(!Number.isFinite(points)||points<=0){
  return alert("Poin harus lebih dari 0.");
 }
 const {data:userData,error:userError}=await sb.auth.getUser();
 if(userError||!userData.user)return alert("Sesi login berakhir. Silakan login kembali.");
 const {error}=await sb.from("exam_portal_questions").insert({
  owner_user_id:userData.user.id,
  question_type:type,
  question_text,
  options,
  answer_key,
  points
 });
 if(error)alert(error.message);
 else{
  alert("Soal berhasil disimpan!");
  await render();
 }
}
async function addExam(){
 const title=prompt("Judul ujian:");if(!title)return;const subject=prompt("Mata pelajaran:")||"Umum",duration_minutes=Number(prompt("Durasi (menit):","60")||60);
 const description=prompt("Deskripsi (opsional):")||"";
 const {error}=await sb.from("exam_portal_exams").insert({owner_user_id:(await sb.auth.getUser()).data.user.id,title,subject,duration_minutes,description,status:"draft",show_result:false});
 if(error)alert(error.message);else render();
}
async function assignQuestions(examId,exam){
 const {data:questions,error}=await sb.from("exam_portal_questions").select("id,question_text,question_type,points").order("created_at",{ascending:true});
 if(error)return alert("Gagal memuat Bank Soal: "+error.message);
 if(!questions||!questions.length)return alert("Bank Soal masih kosong. Buat soal terlebih dahulu.");
 const {data:linked,error:linkError}=await sb.from("exam_portal_exam_questions").select("question_id,question_order").eq("exam_id",examId);
 if(linkError)return alert("Gagal memuat soal yang sudah dipilih: "+linkError.message);
 const existing=new Set((linked||[]).map(x=>x.question_id));
 const choices=questions.map((q,i)=>(i+1)+". "+q.question_text+" ["+q.question_type+", "+q.points+" poin]"+(existing.has(q.id)?" — SUDAH DIPILIH":"")).join("\\n");
 const raw=prompt("Ujian: "+(exam?.title||"")+
  "\\nMasukkan nomor soal dipisahkan koma. Contoh: 1,3,4. Soal yang sudah dipilih akan dilewati.\\n\\n"+choices);
 if(!raw)return;
 const numbers=[...new Set(raw.split(",").map(x=>Number(x.trim())).filter(Number.isInteger))];
 if(!numbers.length||numbers.some(n=>n<1||n>questions.length))return alert("Nomor soal tidak valid. Coba lagi.");
 const selected=numbers.map(n=>questions[n-1]).filter(q=>!existing.has(q.id));
 if(!selected.length)return alert("Semua soal yang dipilih sudah ada di ujian ini.");
 const nextOrder=Math.max(0,...(linked||[]).map(x=>Number(x.question_order)||0));
 const payload=selected.map((q,i)=>({exam_id:examId,question_id:q.id,question_order:nextOrder+i+1}));
 const {error:insertError}=await sb.from("exam_portal_exam_questions").insert(payload);
 if(insertError)return alert("Gagal menambahkan soal: "+insertError.message);
 alert("Berhasil menambahkan "+selected.length+" soal ke ujian.");
 await render();
}
async function addParticipant(){
 const participant_number=prompt("Nomor peserta:");if(!participant_number)return;const full_name=prompt("Nama lengkap:");if(!full_name)return;const class_label=prompt("Kelas:")||"";
 const {error}=await sb.from("exam_portal_participants").insert({participant_number,full_name,class_label,is_active:true});
 if(error)alert(error.message);else render();
}
async function addSession(exams){
 if(!exams.length)return alert("Buat ujian terlebih dahulu.");
 const choices=exams.map((x,i)=>(i+1)+". "+x.title).join("\n"),n=Number(prompt("Pilih nomor ujian:\n"+choices,"1"))-1;if(!exams[n])return;
 const session_name=prompt("Nama sesi:","Sesi 1");if(!session_name)return;
 const starts_at=prompt("Mulai (ISO, contoh 2026-12-16T08:00:00+07:00):");if(!starts_at)return;
 const ends_at=prompt("Selesai (ISO):");if(!ends_at)return;
 const token=Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
 const token_hash=[...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");
 const {error}=await sb.from("exam_portal_sessions").insert({exam_id:exams[n].id,session_name,starts_at,ends_at,token_hash,is_active:true});
 if(error)alert(error.message);else{alert("Token sesi (catat sekarang, hanya ditampilkan sekali):\n"+token);render();}
}
if(!configured)note("Isi URL dan anon key Supabase di config.js sebelum pengujian.");
})();