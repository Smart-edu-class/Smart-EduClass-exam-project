(() => {
"use strict";
const cfg=window.EXAM_PORTAL_CONFIG||{},$=id=>document.getElementById(id);
const configured=cfg.SUPABASE_URL&&cfg.SUPABASE_ANON_KEY&&!String(cfg.SUPABASE_URL).includes("TEMPEL_")&&!String(cfg.SUPABASE_ANON_KEY).includes("TEMPEL_");
const sb=configured&&window.supabase?window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY):null;
let actor=null,page="overview",ticket=null,preTicket=null,examState=null,examTimer=null,submitting=false,pendingSaves=new Set();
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
 const participant_number=$("participant-number").value.trim(),tokenValue=$("session-token").value.trim();
 if(!participant_number||!tokenValue)return note("Isi nomor peserta dan token sesi.");
 $("student-submit").disabled=true;
 try{
  const r=await fetch(cfg.SUPABASE_URL+"/functions/v1/exam-student",{method:"POST",headers:{"Content-Type":"application/json","apikey":cfg.SUPABASE_ANON_KEY},body:JSON.stringify({action:"start",participant_number,token:tokenValue})});
  const d=await r.json();if(!r.ok)throw new Error(d.error||"Gagal memverifikasi peserta.");
  actor={kind:"student",name:d.participant?.full_name||participant_number};preTicket=d.pre_ticket;ticket=null;examState={participant:d.participant,exam:d.exam,session:d.session};
  showWorkspace();$("manager-area").hidden=true;$("student-area").hidden=false;renderInstructions();
 }catch(e){note(e.message);}finally{$("student-submit").disabled=false;}
}
async function studentRequest(action,extra={}){
 const auth=action==="begin"?{pre_ticket:preTicket}:{ticket,...extra};
 const r=await fetch(cfg.SUPABASE_URL+"/functions/v1/exam-student",{method:"POST",headers:{"Content-Type":"application/json","apikey":cfg.SUPABASE_ANON_KEY},body:JSON.stringify({action,...auth,...(action==="begin"?extra:{})})});
 const d=await r.json();if(!r.ok)throw new Error(d.error||"Permintaan ujian gagal.");return d;
}
function renderInstructions(){
 const p=examState.participant,e=examState.exam,s=examState.session;
 $("exam-content").innerHTML='<div class="notice-box"><h2>Instruksi Ujian</h2><p>Periksa identitas sebelum memulai. Jika ada yang tidak sesuai, jangan lanjutkan dan hubungi pengelola.</p><div class="role-card"><b>Identitas Peserta</b><p><strong>Nama:</strong> '+esc(p.full_name)+'</p><p><strong>Nomor peserta:</strong> '+esc(p.participant_number)+'</p><p><strong>Kelas:</strong> '+esc(p.class_label||"-")+'</p></div><div class="role-card"><b>Informasi Ujian</b><p><strong>Ujian:</strong> '+esc(e.title)+'</p><p><strong>Mata pelajaran:</strong> '+esc(e.subject||"-")+'</p><p><strong>Sesi:</strong> '+esc(s.session_name||"-")+'</p><p><strong>Durasi:</strong> '+esc(e.duration_minutes)+' menit</p></div><h3>Tata tertib</h3><ol><li>Pastikan koneksi internet stabil.</li><li>Waktu mulai dihitung setelah tombol Mulai Ujian ditekan.</li><li>Jawaban disimpan saat dipilih atau diketik.</li><li>Jika waktu habis, jawaban yang tersimpan akan dikumpulkan otomatis.</li><li>Jangan menutup halaman selama ujian berlangsung.</li></ol><button class="primary" id="begin-exam">MULAI UJIAN</button></div>';
 $("begin-exam").onclick=beginExam;
}
async function beginExam(){
 const b=$("begin-exam");b.disabled=true;b.textContent="Menyiapkan ujian...";
 try{
  const started=await studentRequest("begin");ticket=started.ticket;
  const d=await studentRequest("load");if(d.submitted){showSubmitted(d);return;}
  examState.exam=d.exam;examState.questions=d.questions||[];examState.deadline=Number(d.deadline);examState.answers={};
  (d.answers||[]).forEach(a=>examState.answers[a.question_id]={answer_text:a.answer_text||"",is_marked_for_review:!!a.is_marked_for_review});
  examState.index=0;examState.saving=false;renderExam();startExamTimer();
 }catch(e){b.disabled=false;b.textContent="MULAI UJIAN";alert(e.message);}
}
function startExamTimer(){
 if(examTimer)clearInterval(examTimer);
 const tick=()=>{
  const left=Math.max(0,Math.ceil((examState.deadline-Date.now())/1000));
  const h=String(Math.floor(left/3600)).padStart(2,"0"),m=String(Math.floor(left%3600/60)).padStart(2,"0"),s=String(left%60).padStart(2,"0");
  const el=$("exam-countdown");if(el)el.textContent=h+":"+m+":"+s;
  if(left<=0){clearInterval(examTimer);examTimer=null;finishExam(true);}
 };
 tick();examTimer=setInterval(tick,1000);
}
function renderExam(){
 const qs=examState.questions||[],i=examState.index,q=qs[i];
 if(!qs.length){$("exam-content").innerHTML='<div class="notice-box">Belum ada soal yang ditambahkan ke ujian ini. Hubungi pengelola.</div>';return;}
 const saved=examState.answers[q.id]||{answer_text:"",is_marked_for_review:false};
 const nav=qs.map((item,n)=>{const a=examState.answers[item.id],done=!!(a&&a.answer_text);return '<button class="outline '+(n===i?'selected':'')+'" data-q="'+n+'" style="min-width:42px;margin:3px">'+(n+1)+(a?.is_marked_for_review?' ⚑':'')+(done?' •':'')+'</button>';}).join("");
 let answer="";
 if(q.question_type==="multiple_choice"){
  const opts=Array.isArray(q.options)?q.options:[];
  answer='<div class="answer-options">'+opts.slice(0,4).map((v,n)=>'<label class="role-card" style="display:block;margin:8px 0"><input type="radio" name="student-answer" value="'+String.fromCharCode(65+n)+'" '+(saved.answer_text===String.fromCharCode(65+n)?'checked':'')+'> <b>'+String.fromCharCode(65+n)+'.</b> '+esc(v)+'</label>').join("")+'</div>';
 }else{
  answer='<label>Jawaban kamu</label><textarea id="essay-answer" rows="6" placeholder="Ketik jawaban di sini...">'+esc(saved.answer_text)+'</textarea>';
 }
 $("exam-content").innerHTML='<div class="role-card" style="display:flex;justify-content:space-between;align-items:center"><b>'+esc(examState.exam.title)+'</b><div><small>SISA WAKTU</small><h2 id="exam-countdown">--:--:--</h2></div></div><div class="role-card"><b>Navigasi Soal</b><div style="margin-top:10px">'+nav+'</div></div><div class="role-card"><p>Soal '+(i+1)+' dari '+qs.length+' · '+esc(q.points)+' poin</p><h3>'+esc(q.question_text)+'</h3>'+(q.image_url?'<img src="'+esc(q.image_url)+'" alt="Gambar soal" style="max-width:100%;border-radius:12px">':'')+answer+'<p id="save-status" class="muted">Jawaban tersimpan otomatis saat diubah.</p><button class="outline" id="mark-review">'+(saved.is_marked_for_review?'Batalkan tanda ragu':'Tandai ragu-ragu')+'</button></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="outline" id="prev-question" '+(i===0?'disabled':'')+'>Sebelumnya</button><button class="primary" id="next-question" '+(i===qs.length-1?'disabled':'')+'>Selanjutnya</button><button class="outline" id="submit-exam">Selesai Ujian</button></div>';
 $("exam-content").querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>{examState.index=Number(b.dataset.q);renderExam();});
 $("prev-question").onclick=()=>{examState.index--;renderExam();};$("next-question").onclick=()=>{examState.index++;renderExam();};
 $("mark-review").onclick=async()=>{const current=examState.answers[q.id]||{answer_text:""};current.is_marked_for_review=!current.is_marked_for_review;examState.answers[q.id]=current;await saveStudentAnswer(q.id,current.answer_text,current.is_marked_for_review);renderExam();};
 $("submit-exam").onclick=()=>finishExam(false);
 $("exam-content").querySelectorAll('input[name="student-answer"]').forEach(el=>el.onchange=()=>{const current=examState.answers[q.id]||{};current.answer_text=el.value;examState.answers[q.id]=current;saveStudentAnswer(q.id,current.answer_text,!!current.is_marked_for_review);});
 const essay=$("essay-answer");if(essay)essay.oninput=()=>{const current=examState.answers[q.id]||{};current.answer_text=essay.value;examState.answers[q.id]=current;saveStudentAnswer(q.id,current.answer_text,!!current.is_marked_for_review);};
}
async function saveStudentAnswer(questionId,answerText,marked){
 const status=$("save-status");if(status)status.textContent="Menyimpan jawaban...";
 const task=(async()=>{
  try{
   await studentRequest("save",{question_id:questionId,answer_text:answerText,is_marked_for_review:marked});
   if(status)status.textContent="Jawaban tersimpan.";
  }catch(e){
   if(status)status.textContent="Gagal menyimpan: "+e.message;
   if(/waktu|dikumpulkan|submit/i.test(e.message))finishExam(true);
   throw e;
  }
 })();
 pendingSaves.add(task);
 try{await task;}catch(e){}finally{pendingSaves.delete(task);}
}
async function finishExam(auto){
 if(submitting||!ticket)return;submitting=true;
 if(examTimer){clearInterval(examTimer);examTimer=null;}
 const btn=$("submit-exam");if(btn){btn.disabled=true;btn.textContent="Mengumpulkan...";}
 try{if(pendingSaves.size)await Promise.allSettled([...pendingSaves]);const d=await studentRequest("submit");showSubmitted(d,auto||d.auto_submitted);}
 catch(e){submitting=false;alert("Gagal mengumpulkan: "+e.message);if(Date.now()<examState.deadline)startExamTimer();}
}
function showSubmitted(data,auto=false){
 if(examTimer){clearInterval(examTimer);examTimer=null;}
 const msg=auto?"Waktu ujian telah habis. Jawaban yang tersimpan sudah dikumpulkan otomatis.":"Jawaban ujian berhasil dikumpulkan.";
 $("exam-content").innerHTML='<div class="notice-box"><h2>Ujian Selesai</h2><p>'+msg+'</p><p>Terima kasih, '+esc(examState.participant?.full_name||actor.name)+'.</p><b>Status: Terkumpul</b></div>';
 submitting=true;
}
function showWorkspace(){
 $("login-panel").hidden=true;$("workspace").hidden=false;$("welcome").textContent="Halo, "+actor.name;
 $("role-name").textContent=actor.kind==="student"?"Peserta ujian":actor.role==="admin"?"Admin":"Guru";
 $("role-description").textContent=actor.kind==="student"?"Portal peserta ujian.":"Kelola bank soal dan pelaksanaan ujian.";
 $("manager-area").hidden=actor.kind!=="manager";$("student-area").hidden=actor.kind!=="student";
}
async function logout(){if(examTimer)clearInterval(examTimer);examTimer=null;if(sb)await sb.auth.signOut();actor=null;ticket=null;preTicket=null;examState=null;submitting=false;$("workspace").hidden=true;$("login-panel").hidden=false;note("");}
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
   host.innerHTML=shell("Manajemen Ujian","Tambahkan soal, lalu terbitkan agar peserta dapat masuk.",'<button class="primary" id="add-exam">＋ Buat ujian</button>'+table(["Judul","Mapel","Durasi","Status","Jumlah soal","Aksi"],d,x=>'<tr><td>'+esc(x.title)+'</td><td>'+esc(x.subject)+'</td><td>'+esc(x.duration_minutes)+' menit</td><td>'+(x.status==="published"?'<span class="status-pill">TERBIT</span>':'DRAFT')+'</td><td>'+(counts[x.id]||0)+'</td><td><button class="outline" data-assign-exam="'+x.id+'">Pilih soal</button> '+(x.status==="draft"?'<button class="primary" data-publish-exam="'+x.id+'">Terbitkan</button>':'')+' <button class="outline" data-remove="'+x.id+'" data-table="exam_portal_exams">Hapus</button></td></tr>'));
   $("add-exam").onclick=addExam;
   host.querySelectorAll("[data-assign-exam]").forEach(b=>b.onclick=()=>assignQuestions(b.dataset.assignExam,d.find(x=>x.id===b.dataset.assignExam)));
   host.querySelectorAll("[data-publish-exam]").forEach(b=>b.onclick=()=>publishExam(b.dataset.publishExam,counts[b.dataset.publishExam]||0));
  }else if(page==="participants"){
   const d=await rows("exam_portal_participants");
   host.innerHTML=shell("Peserta","Daftarkan nomor peserta dan nama siswa.",'<button class="primary" id="add-participant">＋ Tambah peserta</button>'+table(["Nomor","Nama","Kelas","Aktif"],d,x=>'<tr><td>'+esc(x.participant_number)+'</td><td>'+esc(x.full_name)+'</td><td>'+esc(x.class_label)+'</td><td>'+ (x.is_active?"Ya":"Tidak")+'</td></tr>'));
   $("add-participant").onclick=addParticipant;
  }else if(page==="sessions"){
   const d=await rows("exam_portal_sessions");
   const exams=await rows("exam_portal_exams","id,title,status");
   const published=exams.filter(x=>x.status==="published");
   const examNames=Object.fromEntries(exams.map(x=>[x.id,x.title]));
   host.innerHTML=shell("Sesi & Token","Buat token untuk ujian yang sudah diterbitkan. Waktu awal otomatis dibuat aktif selama 2 jam.",'<button class="primary" id="add-session">＋ Buat sesi</button>'+table(["Nama sesi","Ujian","Mulai","Selesai","Aktif"],d,x=>'<tr><td>'+esc(x.session_name)+'</td><td>'+esc(examNames[x.exam_id]||"Ujian")+'</td><td>'+esc(new Date(x.starts_at).toLocaleString("id-ID"))+'</td><td>'+esc(new Date(x.ends_at).toLocaleString("id-ID"))+'</td><td>'+(x.is_active?"Ya":"Tidak")+'</td></tr>'));
   $("add-session").onclick=()=>addSession(published);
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
 const title=prompt("Judul ujian:");if(!title)return;const subject=prompt("Mata pelajaran:")||"Umum",duration_minutes=Number(prompt("Durasi (menit):","10")||10);
 if(!Number.isInteger(duration_minutes)||duration_minutes<1||duration_minutes>600)return alert("Durasi harus 1 sampai 600 menit.");
 const description=prompt("Deskripsi (opsional):")||"";
 const {data:userData,error:userError}=await sb.auth.getUser();if(userError||!userData.user)return alert("Sesi login berakhir. Login kembali.");
 const {error}=await sb.from("exam_portal_exams").insert({owner_user_id:userData.user.id,title,subject,duration_minutes,description,status:"draft",show_result:false});
 if(error)alert(error.message);else await render();
}
async function publishExam(examId,questionCount){
 if(questionCount<1)return alert("Tambahkan minimal satu soal sebelum menerbitkan ujian.");
 if(!confirm("Terbitkan ujian ini? Peserta dengan token sesi aktif dapat mulai mengerjakan."))return;
 const {error}=await sb.from("exam_portal_exams").update({status:"published"}).eq("id",examId).eq("status","draft");
 if(error)alert("Gagal menerbitkan ujian: "+error.message);else{alert("Ujian berhasil diterbitkan.");await render();}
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
 if(!exams.length)return alert("Belum ada ujian berstatus TERBIT. Terbitkan ujian terlebih dahulu.");
 const choices=exams.map((x,i)=>(i+1)+". "+x.title).join("\n"),n=Number(prompt("Pilih ujian yang sudah diterbitkan:\n"+choices,"1"))-1;if(!exams[n])return;
 const session_name=prompt("Nama sesi:","Sesi Uji Coba");if(!session_name)return;
 const now=Date.now(),defaultStart=new Date(now-5*60*1000).toISOString(),defaultEnd=new Date(now+2*60*60*1000).toISOString();
 const starts_at=prompt("Waktu mulai (ISO 8601). Default: langsung aktif",defaultStart);if(!starts_at)return;
 const ends_at=prompt("Waktu selesai (ISO 8601). Default: 2 jam dari sekarang",defaultEnd);if(!ends_at)return;
 const startMs=Date.parse(starts_at),endMs=Date.parse(ends_at);
 if(!Number.isFinite(startMs)||!Number.isFinite(endMs)||endMs<=startMs)return alert("Waktu sesi tidak valid. Pastikan waktu selesai setelah waktu mulai.");
 let token="";while(token.length<6){for(const b of crypto.getRandomValues(new Uint8Array(12))){if(b<250){token+=String(b%10);if(token.length===6)break;}}}
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
 const token_hash=[...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");
 const {error}=await sb.from("exam_portal_sessions").insert({exam_id:exams[n].id,session_name,starts_at:new Date(startMs).toISOString(),ends_at:new Date(endMs).toISOString(),token_hash,is_active:true});
 if(error)alert("Gagal membuat sesi: "+error.message);else{alert("Sesi berhasil dibuat. CATAT TOKEN INI, karena hanya ditampilkan sekali:\\n\\n"+token);await render();}
}
if(!configured)note("Isi URL dan anon key Supabase di config.js sebelum pengujian.");
})();