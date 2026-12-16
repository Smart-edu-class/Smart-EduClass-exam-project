(() => {
  const cfg = window.EXAM_PORTAL_CONFIG || {};
  const $ = id => document.getElementById(id);
  const note = (msg, good=false) => { $("notice").textContent=msg; $("notice").style.color=good?"#16804a":"#b54747"; };
  let sb=null, currentUser=null;
  const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes("TEMPEL_") && !cfg.SUPABASE_ANON_KEY.includes("TEMPEL_");
  if (configured && window.supabase) sb=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);
  document.querySelectorAll(".tab").forEach(btn=>btn.addEventListener("click",()=>{
    document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===btn));
    $("manager-login").hidden=btn.dataset.tab!=="manager";
    $("student-login").hidden=btn.dataset.tab!=="student"; note("");
  }));
  $("manager-submit").addEventListener("click", async()=>{
    if(!sb) return note("Konfigurasi Supabase belum diisi di config.js.");
    const email=$("manager-email").value.trim(), password=$("manager-password").value;
    if(!email||!password) return note("Isi email dan kata sandi.");
    $("manager-submit").disabled=true;
    const {data,error}=await sb.auth.signInWithPassword({email,password});
    $("manager-submit").disabled=false;
    if(error) return note(error.message);
    const {data:manager,error:roleError}=await sb.from("exam_portal_managers").select("manager_role,display_name").eq("user_id",data.user.id).maybeSingle();
    if(roleError||!manager){await sb.auth.signOut();return note("Akun belum terdaftar sebagai pengelola portal ujian.");}
    currentUser={kind:"manager",name:manager.display_name,role:manager.manager_role};
    showWorkspace();
  });
  $("student-submit").addEventListener("click",async()=>{
    if(!cfg.SUPABASE_URL||cfg.SUPABASE_URL.includes("TEMPEL_")) return note("Konfigurasi Supabase belum diisi di config.js.");
    const participant_number=$("participant-number").value.trim(), token=$("session-token").value.trim();
    if(!participant_number||!token) return note("Isi nomor peserta dan token sesi.");
    note("Memeriksa token sesi...",true);
    try{
      const response=await fetch(cfg.SUPABASE_URL+"/functions/v1/exam-student",{method:"POST",headers:{"Content-Type":"application/json","apikey":cfg.SUPABASE_ANON_KEY},body:JSON.stringify({action:"start",participant_number,token})});
      const result=await response.json();
      if(!response.ok) throw new Error(result.error||"Login peserta gagal.");
      currentUser={kind:"student",name:result.participant_name||participant_number, ticket:result.ticket};
      showWorkspace();
    }catch(e){note(e.message);}
  });
  function showWorkspace(){
    $("login-panel").hidden=true;$("workspace").hidden=false;
    $("welcome").textContent="Halo, "+currentUser.name;
    $("role-name").textContent=currentUser.role==="admin"?"Admin":currentUser.role==="guru"?"Guru":"Peserta ujian";
    $("role-description").textContent=currentUser.kind==="student"?"Akun peserta berhasil diverifikasi.":"Akses pengelola berhasil diverifikasi.";
    $("manager-area").hidden=currentUser.kind!=="manager";$("student-area").hidden=currentUser.kind!=="student";
  }
  $("logout").addEventListener("click",async()=>{if(sb) await sb.auth.signOut();currentUser=null;$("workspace").hidden=true;$("login-panel").hidden=false;note("");});
  if(!configured) note("Isi URL dan anon key Supabase di config.js sebelum pengujian.");
})();