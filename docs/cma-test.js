// Shared, one-shot CMA test transport. Never reads or posts production codes.
(() => {
  "use strict";
  const input = document.getElementById("rsaCode");
  const normal = document.getElementById("rsaSend");
  const result = document.getElementById("rsaResult");
  if (!input || !normal || !result || document.getElementById("cmaTest")) return;
  const root = document.createElement("div");
  root.style.cssText = "margin-top:8px;color:#c4a7ff";
  const toggle = document.createElement("button");
  const submit = document.createElement("button");
  for (const button of [toggle, submit]) {
    button.type = "button";
    button.style.cssText = "min-height:44px;margin:8px 0;padding:8px 16px;border:1px solid #62507d;border-radius:10px;background:#181124;color:#c4a7ff;font:inherit";
  }
  toggle.id = "cmaTest";
  toggle.textContent = "Check CMA test";
  submit.id = "cmaSubmit";
  submit.textContent = "Send to CMA test";
  submit.style.cssText += ";background:#c4a7ff;color:#181124;font-weight:700";
  submit.hidden = true;
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  root.append(toggle, status, submit);
  result.after(root);

  const api = "https://api.github.com/repos/railcoredev/railcore-approve/contents/cma-test/";
  const headers = () => {
    const repo = (localStorage.getItem("railcore_rsa_repo") || "railcoredev/railcore-approve").trim();
    const token = (localStorage.getItem("railcore_rsa_token") || "").trim();
    if (!token || repo !== "railcoredev/railcore-approve") throw Error();
    return {Authorization:"Bearer " + token, "Content-Type":"application/json"};
  };
  let active = false, prompt = null, timer;
  const originalType = input.type;
  const block = event => {
    if (active) { event.preventDefault(); event.stopImmediatePropagation(); }
  };
  normal.addEventListener("click", block, true);
  input.addEventListener("keydown", event => { if (event.key === "Enter") block(event); }, true);
  function stop(message) {
    clearTimeout(timer);
    prompt = null;
    input.value = "";
    input.disabled = submit.disabled = true;
    status.textContent = message;
  }
  let attempted = "";
  async function current() {
      const response = await fetch(api + "current.json", {
        headers: headers(), cache:"no-store", redirect:"error", signal:AbortSignal.timeout(10000)
      });
      if (!response.ok) throw Error();
      const info = JSON.parse(atob((await response.json()).content));
      const bytes = Uint8Array.from(atob(info.spki), c => c.charCodeAt(0));
      const id = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
                            b => b.toString(16).padStart(2,"0")).join("");
      const key = await crypto.subtle.importKey("spki",bytes,
        {name:"RSA-OAEP",hash:"SHA-256"},false,["encrypt"]);
      const expires = info.expires * 1000;
      const left = expires - Date.now();
      if (!Number.isSafeInteger(expires) || left < 5000 || left > 245000 || key.algorithm.modulusLength !== 2048) throw Error();
      return {key,id,expires};
  }
  async function deliver(target,payload) {
    if (!target || attempted === target.id) throw Error();
    attempted = target.id;
    const enc = new TextEncoder();
    try {
      if ((await current()).id !== target.id) throw Error();
      const box = await crypto.subtle.encrypt({name:"RSA-OAEP",label:enc.encode(target.id)},target.key,payload);
      if (Date.now() >= target.expires) throw Error();
      const response = await fetch(api + target.id + ".enc", {
        method:"PUT",headers:headers(),redirect:"error",signal:AbortSignal.timeout(12000),
        body:JSON.stringify({message:"Encrypted CMA test reply",
          content:btoa(String.fromCharCode(...new Uint8Array(box)))})
      });
      if (response.status !== 201) throw Error();
    } finally { payload.fill(0); }
  }
  window.cmaApproval = Object.freeze({current, deliver,
    used: id => id === attempted, manual: () => active});
  toggle.onclick = async () => {
    stop("");
    result.textContent = "";
    active = !active;
    window.rsaBar?.render();
    normal.disabled = normal.hidden = active;
    submit.hidden = !active;
    input.type = active ? "password" : originalType;
    toggle.textContent = active ? "Back to production" : "Check CMA test";
    if (!active) { input.disabled = false; return; }
    toggle.disabled = true;
    status.textContent = "Checking isolated CMA test…";
    try {
      const target = await current();
      const {id,expires} = target;
      const left = expires-Date.now();
      if (attempted === id) throw Error();
      prompt = target;
      status.textContent = "EXPERIMENTAL · Isolated CMA test " + id.slice(0,10).toUpperCase() +
        ". Match this ID before entering a fresh code above.";
      input.disabled = submit.disabled = false;
      timer = setTimeout(() => stop("Test expired. No automatic retry."),left);
    } catch (_) {
      stop("No verified CMA test waiting. Return to production to exit.");
    } finally { toggle.disabled = false; }
  };
  submit.onclick = async () => {
    const target = prompt;
    if (!target || submit.disabled) return;
    if (!/^[0-9]{6,8}$/.test(input.value.trim())) {
      input.value = "";
      status.textContent = "Test " + target.id.slice(0,10).toUpperCase() + ": enter 6–8 digits.";
      return;
    }
    const enc = new TextEncoder();
    const payload = enc.encode(JSON.stringify({at:Math.floor(Date.now()/1000),code:input.value.trim()}));
    stop("Sending only to the isolated test…");
    toggle.disabled = true;
    try {
      await deliver(target,payload);
      status.textContent = "Encrypted reply sent to CMA test. Login not yet confirmed.";
    } catch (_) {
      stop("Test delivery unconfirmed. Do not resend. Production was not used.");
    } finally {
      payload.fill(0);
      toggle.disabled = false;
    }
  };
})();
