// Weekly awards are private. Never put the roster in Pages, the service worker,
// a saved lineup snapshot, or a URL. Reuse the app's configured private access.
const WeeklyAwards = (() => {
  let panel, controller, lastAttempt;
  function close() {
    controller?.abort();
    panel?.remove();
    panel = controller = null;
    DOM.downloadButton.hidden = false;
  }

  const centralDay = () => new Intl.DateTimeFormat("sv-SE", {
    timeZone:"America/Chicago", year:"numeric", month:"2-digit", day:"2-digit"
  }).format(new Date());

  function draw(host, sections) {
    const station = el("select", "pill-input pill-select");
    station.setAttribute("aria-label", "Station");
    const names = [...new Set(sections.map(s => s.station))].sort();
    names.forEach(name => station.add(new Option(name, name)));
    if (names.includes("OTTUMWA")) station.value = "OTTUMWA";
    const search = el("input", "pill-input");
    search.type = "search";
    search.placeholder = "Name or turn";
    search.setAttribute("aria-label", search.placeholder);
    const bar = el("div");
    bar.style.cssText = "display:flex;gap:8px;margin:12px 0";
    const buttons = ["Current","Next"].map(label => {
      const b = el("button", "btn", label);
      b.style.cssText = "flex:1;min-height:44px";
      bar.append(b);
      return b;
    });
    const list = el("div");
    let next = false;
    function update() {
      const today = Date.parse(centralDay()+"T00:00:00Z");
      const groups = [[],[]];
      for (const section of sections) {
        if (section.station !== station.value) continue;
        const days = (Date.parse(section.week+"T00:00:00Z") - today) / 86400000;
        if (days > -7 && days <= 7) groups[Number(days > 0)].push(section);
      }
      buttons.forEach((button,i) => {
        const weeks = [...new Set(groups[i].map(s => s.week))];
        button.className = "btn " + (i === Number(next) ? "btn-primary" : "btn-secondary");
        button.setAttribute("aria-pressed", String(i === Number(next)));
        button.textContent = (i ? "Next" : "Current") +
          (weeks.length===1 ? " · "+weeks[0].slice(5).replace("-", "/") : "");
      });
      const selected = groups[Number(next)];
      list.replaceChildren();
      if (!selected.length) {
        list.append(el("p", null, (next ? "Next" : "Current") +
          " week's bulletin hasn't been captured for "+station.value+"."));
        return;
      }
      const q = search.value.trim().toUpperCase();
      const rows = [];
      // Preserve the printed order, including vacation and temporary marks.
      for (const s of selected) {
        for (const [job,name,note] of s.rows) {
          if (![job,name,note].join(" ").toUpperCase().includes(q)) continue;
          rows.push([note ? note+" ("+job+")" : job, name, s.craft]);
        }
      }
      list.append(el("div","table-title",station.value+" · "+rows.length+" awards · Bulletin order"));
      if (rows.length) list.append(buildTable(["Turn","Employee","Craft"],rows));
      else list.append(el("p",null,"No matching awards."));
      for (const craft of ["CNDR","ENGR"]) {
        const s = selected.find(r => r.craft===craft);
        list.append(el("p","tile-sub",craft+" · "+(s ? "Week of "+s.week+
          (s.revised ? " revised" : "")+" · Captured "+localTime(s.captured) : "Not captured")));
      }
    }
    station.onchange = () => {search.value="";update();};
    buttons.forEach((b,i) => b.onclick = () => {next=!!i;update();});
    search.oninput = update;
    host.replaceChildren(el("div","field-label","STATION"),station,bar,search,list);
    update();
  }

  async function render(force=false) {
    if (!force && panel?.isConnected && Date.now()-lastAttempt<300000) return;
    close();
    DOM.downloadButton.hidden = true;
    const host = panel = el("div",null,"Loading weekly awards…");
    showTable(host);
    lastAttempt = Date.now();
    function unavailable(message) {
      const retry = el("button","btn btn-secondary","Retry");
      retry.onclick = () => render(true);
      host.replaceChildren(el("p",null,message),retry);
    }
    const request = controller = new AbortController();
    const timer = setTimeout(() => request.abort(),15000);
    try {
      const token = (localStorage.getItem("railcore_rsa_token")||"").trim();
      const repo = (localStorage.getItem("railcore_rsa_repo")||"railcoredev/railcore-approve").trim();
      if (!token || repo !== "railcoredev/railcore-approve") {
        unavailable("Bids requires the same private access as Pay. Check your app setup.");
        return;
      }
      const resp = await fetch("https://api.github.com/repos/railcoredev/railcore-approve/contents/personal/weekly_bids.json",{
        cache:"no-store",signal:request.signal,redirect:"error",
        headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github.raw+json"}
      });
      if (!resp.ok) throw Error("Not available");
      const data = await resp.json();
      if (panel!==host || currentSection!=="bids") return;
      if(data.format!==1 || !data.sections?.length) throw Error("Missing awards");
      draw(host,data.sections);
    } catch {
      if (panel===host) unavailable("Could not load the private bulletin. Check your connection and private access.");
    } finally {
      clearTimeout(timer);
    }
  }
  return {render,close};
})();


// Convert a Central ticket clock without relying on the phone's timezone.
// A repeated/missing DST hour is not reliable enough for this estimate.
function hotelClock(day, hm) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !/^(?:[01]\d|2[0-3])[0-5]\d$/.test(hm)) return NaN;
  const key=day+" "+hm.slice(0,2)+":"+hm.slice(2);
  const clock=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Chicago",year:"numeric",
    month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const valid=[5,6].map(h=>Date.parse(key.replace(" ","T")+"Z")+h*3600000)
    .filter(ms=>Number.isFinite(ms)&&clock.format(ms)===key);
  return valid.length===1?valid[0]:NaN;
}

function hotelRest(me, rows, now=Date.now()) {
  const bp=me.board_position;
  if (me.home_terminal!=="OT" || me.bookoff || me.eligibility_conflict ||
      !/^SW POOLS IN KC\s+POSITION$/i.test(bp?.board||"")) return;
  const observed=Date.parse(bp.captured_at);
  if (!(observed<=now && now-observed<20*60000)) return;
  const [latest,prior]=me.tickets||[];
  if (!latest || latest.superseded_by) return;
  const on=hotelClock(latest.date,latest.on_duty);
  const called=on>now;
  if (!Number.isFinite(on) || (!called && me.called)) return;
  const away=called?prior:latest;
  if (away?.dep!=="04664" || away.arr!=="04690" || away.pool!=="SW" ||
      away.superseded_by || !["EN","AE"].includes(away.craft) || !away.off_duty) return;
  if (called && (latest.dep!==away.arr || latest.arr!=="04664" || latest.pool!=="SW")) return;
  const began=hotelClock(away.date,away.on_duty);
  if (!Number.isFinite(began)) return;
  const offDay=away.off_duty<away.on_duty?
    new Date(Date.parse(away.date+"T12:00Z")+86400000).toISOString().slice(0,10):away.date;
  const off=hotelClock(offDay,away.off_duty);
  if (!(began<=off && off<=observed)) return;

  // Normal Ottumwa–KC layover only. A future call is not yet on duty.
  const start=off+16*3600000;
  if (called && on<=start) return;
  const minutes=Math.floor((now-start)/60000);
  const note=minutes<0 ? "Held away starts at "+localTime(new Date(start).toISOString()) :
    Math.floor(minutes/60)+"h "+String(minutes%60).padStart(2,"0")+"m held away so far";
  let rest=rows.find(r=>r[0]==="REST");
  if (!rest && called && rows[0]?.[1]==="CALLED") {
    rest=["REST","At hotel"];
    rows.push(rest);
  }
  if (rest) rest[1]+=" ("+note+" · est.)";
}
