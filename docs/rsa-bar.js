// Single RailCore approval pop-up: only the displayed destination receives a send.
(() => {
  "use strict";
  const lab = window.cmaApproval;
  if (!lab || window.rsaBar) return;
  const box = document.createElement("section");
  box.id = "rsaFloat";
  box.setAttribute("aria-label", "RSA approval");
  box.style.cssText = "position:fixed;box-sizing:border-box;z-index:9999;padding:12px;" +
    "background:#10151f;color:#f2f4ff;border:2px solid;border-radius:14px;" +
    "box-shadow:0 6px 24px rgba(0,0,0,.6);overflow:auto;overscroll-behavior:contain";
  box.innerHTML = `
    <style>
      #rsaFloat .rsaRow{display:flex;gap:8px;align-items:center}
      #rsaFloat [hidden]{display:none!important}
      #rsaFloat button,#rsaFloat input{min-height:44px;border-radius:10px;font:inherit;
        padding:8px 12px;box-sizing:border-box;background:#0a0e16;color:#f2f4ff;border:1px solid #62507d}
      #rsaFloat button{font-weight:700;cursor:pointer}
      #rsaFloat button:disabled,#rsaFloat input:disabled{opacity:.55}
      #rsaFloat [data-drag]{flex:1;min-width:0;touch-action:none;cursor:grab;user-select:none;
        padding:8px 0;line-height:1.25;font-weight:700}
      #rsaFloat [data-choices]{margin-bottom:8px}
      #rsaFloat [data-choices] button{flex:1}
      #rsaFloat input{flex:1;width:100%;min-width:0;font-size:16px}
      #rsaFloat [role=status]{margin-top:8px;color:#c8bed9;font-size:.875rem;overflow-wrap:anywhere}
      #rsaFloat [data-submit]{margin-top:8px;flex-wrap:wrap}
      #rsaFloat [data-submit] input{flex-basis:112px}
      #rsaFloat [data-submit] button{flex:auto}
    </style>
    <div class="rsaRow">
      <div data-drag title="Drag to move the RSA bar">⠿ <span></span></div>
      <button type="button" data-dock>Dock</button>
    </div>
    <div class="rsaRow" data-choices hidden>
      <button type="button" data-prod>Production</button>
      <button type="button" data-lab>CMA test</button>
    </div>
    <div class="rsaRow" data-submit>
      <input type="password" aria-label="RSA code" inputmode="numeric" maxlength="8"
        autocomplete="one-time-code" placeholder="6–8 digits" disabled>
      <button type="button" disabled>Send</button>
    </div>
    <div role="status"></div>`;
  const el = selector => box.querySelector(selector);
  const grip = el("[data-drag]"), field = el("input"), send = el("[data-submit] button");
  const status = el("[role=status]"), choices = el("[data-choices]");
  const vv = window.visualViewport;
  let position = null, drag = null;
  const clamp = (x, low, high) => Math.max(low, Math.min(high,x));
  function place() {
    if (!box.isConnected) return;
    const w = vv?.width || innerWidth, h = vv?.height || innerHeight;
    const x = vv?.offsetLeft || 0, y = vv?.offsetTop || 0;
    box.style.width = Math.min(420,w-16) + "px";
    box.style.maxHeight = (h-24) + "px";
    const right = w-box.offsetWidth-8, bottom = h-box.offsetHeight-16;
    box.style.left = x+clamp(position?.x ?? (right+8)/2,8,right)+"px";
    box.style.top = y+clamp(position?.y ?? bottom,8,bottom)+"px";
  }
  grip.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    const r=box.getBoundingClientRect();
    grip.setPointerCapture(e.pointerId);
    drag={id:e.pointerId, x:e.clientX-r.left, y:e.clientY-r.top};
  };
  grip.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    position={x:e.clientX-drag.x-(vv?.offsetLeft||0),y:e.clientY-drag.y-(vv?.offsetTop||0)};
    place();
  };
  grip.onlostpointercapture = () => { drag=null; };
  el("[data-dock]").onclick = () => { position=null; place(); };
  window.addEventListener("resize",place);
  vv?.addEventListener("resize",place);
  vv?.addEventListener("scroll",place);
  new ResizeObserver(place).observe(box);
  let prod = null, test = null, chosen = "", shown = "", busy = false, polling = false;
  let confirmChange = false;
  let lastSend = "", feedback = "";
  function routes() {
    const now = Date.now();
    const p = prod && prod.until > now ? prod : null;
    const t = test && test.expires > now && test.until > now ? test : null;
    return {p,t, target: (p && t) || confirmChange ? [p,t].find(a=>a && a.id===chosen) : p || t};
  }
  function render() {
    if (lab.manual()) { field.value=""; box.remove(); return; }
    if (busy) return;
    let {p,t,target} = routes();
    if (!p && !t) {
      confirmChange = false;
      field.value = chosen = shown = "";
      box.remove();
      return;
    }
    // Losing a recipient must never turn the next Enter into a send to another one.
    if (shown && !shown.startsWith("choose:") && shown !== p?.id && shown !== t?.id) {
      confirmChange = true;
      chosen = "";
      target = null;
    }
    if (!confirmChange && (!p || !t)) chosen = "";
    const id = target?.id || "choose:" + (p?.id || "") + ":" + (t?.id || "");
    const change = shown !== id;
    if (change) field.value = "";
    shown = id;
    const isLab = target && target===t;
    const accent = !target ? "#f2f4ff" : isLab ? "#c4a7ff" : "#ff6600";
    const used = target && (id===lastSend || (isLab && lab.used(id)));
    const label = t && t.id.slice(0,10).toUpperCase();
    choices.hidden = !(p && t) && !!target;
    for (const [selector,option] of [["[data-prod]",p],["[data-lab]",t]]) {
      const btn = el(selector);
      btn.hidden = !option;
      btn.setAttribute("aria-pressed",String(!!target && target===option));
      btn.style.borderColor = target && target===option ? accent : "#62507d";
    }
    box.style.borderColor = grip.style.color = send.style.backgroundColor = accent;
    send.style.color = "#10151f";
    el("[data-drag] span").textContent = !target ? "RSA · Choose login" :
      isLab ? "RSA · CMA test · " + label : "RSA · Production";
    send.textContent = !target ? "Send" : isLab ? "Send to CMA test" : "Send to production";
    field.disabled = send.disabled = !target || !!used;
    if (change || used) status.textContent = used ? (lastSend===id ? feedback : "Already attempted. Wait for a new request.") :
      !target ? (p && t ? "Two logins waiting. CMA test " + label :
        "Login changed. Confirm " + (p ? "production." : "CMA test " + label)) : isLab ?
      "Experimental · Isolated Boards + Train Lineup. Check the ID first." : "Production extractor is waiting.";
    if (!box.isConnected) document.body.appendChild(box);
    place();
  }
  el("[data-prod]").onclick = () => { chosen=routes().p?.id || ""; render(); };
  el("[data-lab]").onclick = () => { chosen=routes().t?.id || ""; render(); };
  send.onclick = async () => {
    const {target,t} = routes();
    if (busy || send.disabled || !target || target.id!==shown || lab.manual()) return render();
    if (!/^[0-9]{6,8}$/.test(field.value.trim())) {
      status.textContent="Enter a fresh 6–8 digit code.";
      return;
    }
    const id=target.id, toTest=target===t;
    let code = field.value.trim();
    field.value="";
    busy = field.disabled = send.disabled = true;
    lastSend = id;
    status.textContent="Sending…";
    try {
      if (toTest) {
        const bytes = new TextEncoder().encode(JSON.stringify({at:Math.floor(Date.now()/1000),code}));
        code=null;
        await lab.deliver(target,bytes);
        feedback="Encrypted reply sent to CMA test. Awaiting login.";
      } else {
        feedback=await sendRsaCode(code);
        // Legacy production status can remain unchanged after a rejected code.
        // Allow a new manual entry; never retain or resend the original.
        lastSend="";
      }
    } catch (_) {
      feedback="Delivery unconfirmed. No automatic retry.";
    } finally {
      code=null;
      busy=false;
      status.textContent=feedback;
      render();
    }
  };
  field.onkeydown = event => {
    if (event.key==="Enter" && !event.repeat) { event.preventDefault(); send.click(); }
  };
  function production(state) {
    prod = ["rsa_wait","code_rejected"].includes(state?.stage)
      ? {id:"prod:"+state.at,until:Date.now()+30000} : null;
    render();
  }
  async function refresh() {
    if (polling || document.hidden) return;
    polling=true;
    try {
      const request=await lab.current();
      test={...request,until:Date.now()+30000};
    } catch (_) { test=null; }
    finally { polling=false; render(); }
  }
  window.rsaBar=Object.freeze({production,render,refresh});
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden) field.value="";
    else { render(); void refresh(); }
  });
  setInterval(refresh,12000);
  setInterval(render,1000);
  void refresh();
})();
