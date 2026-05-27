import { useState, useRef, useEffect } from "react";

const HUBSPOT_TOKEN = import.meta.env.VITE_HUBSPOT_TOKEN;
const ANTHROPIC_KEY = import.meta.env.VITE_ANTHROPIC_KEY;

// ─── DESIGN TOKENS ───────────────────────────────────────────────────────────
const C = {
  bg: "#F4EFE7", surface: "#EDE6DC", surfaceAlt: "#E5DDD3",
  border: "#D0C7C3", borderHover: "#B8AEA8",
  accent: "#893283", accentDim: "#9A52A8", accentBg: "#EAE0F5",
  text: "#3F1B5C", textDim: "#6B4585", textMuted: "#9B7AB5",
  green: "#2E7D50", greenBg: "#D6F0E0",
  red: "#B03A3A", redBg: "#F5DADA",
  amber: "#9A6B1A", amberBg: "#F5EAD0",
  blue: "#2B6CB0", blueBg: "#D6E8F5",
};

const FONTS = `@import url('https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600&display=swap');`;

const STAGES = [
  { id: 0, label: "Importado",        hs: "appointmentscheduled", color: C.textMuted },
  { id: 1, label: "Triagem",          hs: "qualifiedtobuy",       color: C.blue },
  { id: 2, label: "Tensão Mapeada",   hs: "presentationscheduled",color: C.amber },
  { id: 3, label: "Abordagem",        hs: "decisionmakerboughtin",color: C.accent },
  { id: 4, label: "Conversa Ativa",   hs: "contractsent",         color: C.green },
  { id: 5, label: "Reunião",          hs: "closedwon",            color: "#9B7FD4" },
  { id: 6, label: "Proposta/Nurturing",hs:"closedlost",           color: C.accentDim },
];

const SEGMENTS  = ["D2C em platô","Em transição","Serviços","Familiar","Indefinido"];
const CARGOS_BAIXO_FIT = ["assistente","estagiário","estagiaria","analista jr","coordenador jr","auxiliar","estudante"];
const SECTORS   = ["Beleza","SaaS","D2C","Serviços","Saúde","Tecnologia","Varejo","Outro"];
const REVENUE   = ["< R$ 5M","R$ 5M–20M","R$ 20M–100M","> R$ 100M"];
const TENSIONS  = {
  "D2C em platô":  "Entre a mídia paga que escalou e a saturação que mata o próximo ciclo de crescimento.",
  "Em transição":  "Entre a velocidade que trouxe até aqui e a estrutura que o próximo estágio exige.",
  "Serviços":      "Entre a entrega excelente que fideliza e a comunicação que não comunica o valor real.",
  "Familiar":      "Entre a identidade que construiu e a profissionalização que o mercado exige.",
  "Indefinido":    "",
};

// ─── SCORE ───────────────────────────────────────────────────────────────────
function calcScore(lead) {
  let s = 0;
  const roles = ["CEO","Founder","CMO","COO","Sócio","Diretor","VP"];
  if (roles.some(r => (lead.cargo||"").toLowerCase().includes(r.toLowerCase()))) s += 3;
  if (["R$ 5M–20M","R$ 20M–100M"].includes(lead.faturamento)) s += 2;
  if (lead.setor && lead.setor !== "Outro") s += 2;
  if (lead.segmento && lead.segmento !== "Indefinido") s += 2;
  if (lead.conexao === "Ambas") s += 1;
  return s;
}

// ─── HUBSPOT API ─────────────────────────────────────────────────────────────
const HS = "https://api.hubapi.com";
const hsHeaders = {
  "Content-Type": "application/json",
  "Authorization": `Bearer ${HUBSPOT_TOKEN}`,
};

async function hsCreateContact(lead) {
  const r = await fetch(`${HS}/crm/v3/objects/contacts`, {
    method: "POST", headers: hsHeaders,
    body: JSON.stringify({
      properties: {
        firstname: lead.nome.split(" ")[0] || lead.nome,
        lastname:  lead.nome.split(" ").slice(1).join(" ") || "",
        company:   lead.empresa,
        jobtitle:  lead.cargo,
        hs_lead_status: "NEW",
        lifecyclestage: "lead",
        description: `Segmento: ${lead.segmento} | Setor: ${lead.setor} | Faturamento: ${lead.faturamento} | Score: ${lead.score}/10 | Tensão: ${lead.tensao || "—"} | Responsável: ${lead.conexao}`,
      },
    }),
  });
  return r.json();
}

async function hsCreateDeal(lead, contactId) {
  const stage = STAGES.find(s => s.id === lead.estagio);
  const r = await fetch(`${HS}/crm/v3/objects/deals`, {
    method: "POST", headers: hsHeaders,
    body: JSON.stringify({
      properties: {
        dealname:   `${lead.nome} | ${lead.empresa}`,
        dealstage:  stage?.hs || "appointmentscheduled",
        pipeline:   "default",
        description: `Score fit: ${lead.score}/10 | ${lead.segmento} | ${lead.tensao || ""}`,
        closedate:  lead.proximaAcao ? new Date(lead.proximaAcao).getTime() : undefined,
      },
    }),
  });
  return r.json();
}

async function hsAssociate(contactId, dealId) {
  await fetch(`${HS}/crm/v4/objects/contacts/${contactId}/associations/deals/${dealId}`, {
    method: "PUT", headers: hsHeaders,
    body: JSON.stringify([{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 5 }]),
  });
}

async function hsAddNote(contactId, text) {
  const note = await fetch(`${HS}/crm/v3/objects/notes`, {
    method: "POST", headers: hsHeaders,
    body: JSON.stringify({
      properties: {
        hs_note_body: text,
        hs_timestamp: Date.now().toString(),
      },
    }),
  });
  const nd = await note.json();
  if (nd.id) {
    await fetch(`${HS}/crm/v4/objects/notes/${nd.id}/associations/contacts/${contactId}`, {
      method: "PUT", headers: hsHeaders,
      body: JSON.stringify([{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }]),
    });
  }
  return nd;
}

async function hsUpdateDeal(dealId, lead) {
  const stage = STAGES.find(s => s.id === lead.estagio);
  await fetch(`${HS}/crm/v3/objects/deals/${dealId}`, {
    method: "PATCH", headers: hsHeaders,
    body: JSON.stringify({
      properties: {
        dealstage: stage?.hs || "appointmentscheduled",
        description: `Score fit: ${lead.score}/10 | ${lead.segmento} | ${lead.tensao || ""}`,
      },
    }),
  });
}

// ─── CLAUDE API ──────────────────────────────────────────────────────────────
async function callClaude(messages, system) {
  const body = { model: "claude-haiku-4-5", max_tokens: 1000, system, messages };
  console.log('Enviando para API:', JSON.stringify(body).slice(0, 200));
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_KEY,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify(body)
  });
  const data = await r.json();
  console.log('Resposta API:', JSON.stringify(data).slice(0, 300));
  return data.content?.find(b => b.type === "text")?.text || "";
}

// ─── CSV PARSER ──────────────────────────────────────────────────────────────
function parseLinkedInCSV(text) {
  const lines = text.trim().split("\n").slice(3);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map(h => h.replace(/"/g,"").trim().toLowerCase());
  return lines.slice(1).map((line, i) => {
    const vals = line.match(/(".*?"|[^,]+)(?=,|$)/g) || [];
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (vals[idx]||"").replace(/"/g,"").trim(); });
    const lead = {
      id: `lead_${Date.now()}_${i}`,
      nome: obj["first name"] ? `${obj["first name"]} ${obj["last name"]||""}`.trim() : obj["name"]||obj["nome"]||"—",
      empresa: obj["company"]||obj["empresa"]||obj["company name"]||"—",
      cargo: obj["position"]||obj["title"]||obj["cargo"]||"—",
      setor: "Outro", faturamento: "Indefinido", conexao: "Marina",
      segmento: "Indefinido", tensao: "", estagio: 0, score: 0,
      proximaAcao: "", canal: "LinkedIn", historico: [],
      url: obj["profile url"]||obj["url"]||"",
      hsContactId: null, hsDealId: null,
    };
    lead.score = calcScore(lead);
    return lead;
  }).filter(l => l.nome !== "—");
}

// ─── STYLES ──────────────────────────────────────────────────────────────────
const css = `
${FONTS}
*{box-sizing:border-box;margin:0;padding:0;}
.crm{font-family:'Geist',sans-serif;background:${C.bg};color:${C.text};min-height:100vh;font-size:13px;line-height:1.5;}
.df{font-family:'Geist',sans-serif;}
.mono{font-family:'Geist',sans-serif;}
.hdr{border-bottom:1px solid ${C.border};padding:18px 28px;display:flex;align-items:center;justify-content:space-between;background:${C.surface};position:sticky;top:0;z-index:100;}
.hdr-brand{display:flex;align-items:center;gap:12px;}
.hdr-title{font-family:'Geist',sans-serif;font-size:22px;font-weight:500;color:${C.accent};letter-spacing:.05em;}
.hdr-sub{font-size:11px;color:${C.textMuted};letter-spacing:.08em;text-transform:uppercase;}
.hdr-stats{display:flex;gap:20px;}
.stat{text-align:right;}
.stat-n{font-family:'Geist',sans-serif;font-size:18px;color:${C.accent};}
.stat-l{font-size:10px;color:${C.textMuted};text-transform:uppercase;letter-spacing:.06em;}
.layout{display:grid;grid-template-columns:240px 1fr 360px;height:calc(100vh - 61px);overflow:hidden;}
.sb{border-right:1px solid ${C.border};background:${C.surface};overflow-y:auto;display:flex;flex-direction:column;}
.sb-sec{padding:14px;border-bottom:1px solid ${C.border};}
.sb-lbl{font-size:10px;text-transform:uppercase;letter-spacing:.1em;color:${C.textMuted};margin-bottom:8px;}
.si{display:flex;align-items:center;justify-content:space-between;padding:5px 7px;border-radius:4px;cursor:pointer;transition:background .15s;margin-bottom:2px;}
.si:hover{background:${C.surfaceAlt};}
.si.active{background:${C.accentBg};}
.sdot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}
.sname{flex:1;margin-left:8px;font-size:12px;color:${C.textDim};}
.scnt{font-family:'Geist',sans-serif;font-size:11px;color:${C.textMuted};background:${C.surfaceAlt};padding:1px 6px;border-radius:10px;}
.main{overflow-y:auto;background:${C.bg};}
.toolbar{padding:12px 18px;border-bottom:1px solid ${C.border};display:flex;align-items:center;gap:8px;background:${C.surface};position:sticky;top:0;z-index:10;}
.btn{display:inline-flex;align-items:center;gap:5px;padding:6px 13px;border-radius:4px;font-size:12px;font-family:'Geist',sans-serif;cursor:pointer;transition:all .15s;border:1px solid transparent;font-weight:500;}
.btn-p{background:#C9705C;color:#F4EFE7;border-color:#C9705C;}
.btn-p:hover{background:#D4866F;}
.btn-s{background:transparent;color:${C.textDim};border-color:${C.border};}
.btn-s:hover{border-color:${C.borderHover};color:${C.text};}
.btn-g{background:transparent;color:${C.textMuted};border-color:transparent;padding:6px 9px;}
.btn-g:hover{color:${C.text};background:${C.surfaceAlt};}
.btn:disabled{opacity:.4;cursor:not-allowed;}
.si-input{flex:1;background:${C.surfaceAlt};border:1px solid ${C.border};border-radius:4px;padding:6px 11px;color:${C.text};font-size:12px;font-family:'Geist',sans-serif;outline:none;}
.si-input:focus{border-color:${C.accent};}
.si-input::placeholder{color:${C.textMuted};}
table{width:100%;border-collapse:collapse;}
th{text-align:left;padding:9px 14px;font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:${C.textMuted};border-bottom:1px solid ${C.border};position:sticky;top:0;background:${C.surface};z-index:5;}
td{padding:9px 14px;border-bottom:1px solid ${C.border}22;vertical-align:middle;}
.lr{cursor:pointer;transition:background .1s;}
.lr:hover td{background:${C.surface};}
.lr.sel td{background:${C.accentBg};}
.ln{font-weight:500;color:${C.text};font-size:13px;}
.lc{font-size:11px;color:${C.textMuted};margin-top:1px;}
.badge{display:inline-block;padding:2px 7px;border-radius:3px;font-size:10px;font-weight:500;text-transform:uppercase;letter-spacing:.05em;}
.sbar{display:flex;align-items:center;gap:5px;}
.strk{width:44px;height:3px;background:${C.border};border-radius:2px;overflow:hidden;}
.sfil{height:100%;border-radius:2px;transition:width .3s;}
.dp{border-left:1px solid ${C.border};background:${C.surface};overflow-y:auto;display:flex;flex-direction:column;}
.de{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;color:${C.textMuted};gap:8px;padding:24px;text-align:center;}
.dh{padding:18px;border-bottom:1px solid ${C.border};}
.dname{font-family:'Geist',sans-serif;font-size:19px;font-weight:500;color:${C.text};margin-bottom:2px;}
.dmeta{font-size:11px;color:${C.textMuted};}
.db{flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:14px;}
.fg{display:flex;flex-direction:column;gap:3px;}
.fl{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:${C.textMuted};}
.fv{font-size:12px;color:${C.textDim};line-height:1.5;}
.fsel{background:${C.surfaceAlt};border:1px solid ${C.border};border-radius:4px;padding:5px 9px;color:${C.text};font-size:12px;font-family:'Geist',sans-serif;outline:none;width:100%;cursor:pointer;}
.fsel:focus{border-color:${C.accent};}
.fta{background:${C.surfaceAlt};border:1px solid ${C.border};border-radius:4px;padding:7px 9px;color:${C.text};font-size:12px;font-family:'Geist',sans-serif;outline:none;width:100%;resize:vertical;min-height:72px;line-height:1.5;}
.fta:focus{border-color:${C.accent};}
.aio{background:${C.accentBg};border:1px solid ${C.accentDim}44;border-radius:5px;padding:11px;font-size:12px;color:${C.textDim};line-height:1.6;white-space:pre-wrap;}
.aiol{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:${C.accentDim};margin-bottom:5px;display:flex;align-items:center;gap:5px;}
.sp{width:11px;height:11px;border:1.5px solid ${C.accentDim};border-top-color:${C.accent};border-radius:50%;animation:spin .8s linear infinite;display:inline-block;}
@keyframes spin{to{transform:rotate(360deg)}}
.hi{padding:7px 9px;border-left:2px solid ${C.border};background:${C.surfaceAlt};border-radius:0 4px 4px 0;margin-bottom:5px;}
.hd{font-family:'Geist',sans-serif;font-size:10px;color:${C.textMuted};}
.ht{font-size:12px;color:${C.textDim};margin-top:1px;}
.uz{border:1px dashed ${C.border};border-radius:5px;padding:20px;text-align:center;cursor:pointer;transition:all .2s;color:${C.textMuted};}
.uz:hover{border-color:${C.accent};color:${C.text};background:${C.accentBg};}
.tabs{display:flex;border-bottom:1px solid ${C.border};padding:0 18px;background:${C.surface};}
.tab{padding:9px 12px;font-size:12px;cursor:pointer;color:${C.textMuted};border-bottom:2px solid transparent;transition:all .15s;margin-bottom:-1px;}
.tab:hover{color:${C.text};}
.tab.active{color:${C.accent};border-bottom-color:${C.accent};}
.pstages{display:flex;align-items:center;overflow-x:auto;padding:3px 0;}
.pn{width:22px;height:22px;border-radius:50%;border:1.5px solid ${C.border};display:flex;align-items:center;justify-content:center;font-size:10px;font-family:'Geist',sans-serif;color:${C.textMuted};background:${C.bg};transition:all .2s;cursor:pointer;flex-shrink:0;}
.pn.done{background:${C.accentBg};border-color:${C.accent};color:${C.accent};}
.pn.cur{background:${C.accent};border-color:${C.accent};color:${C.bg};}
.pl{width:18px;height:1px;background:${C.border};flex-shrink:0;}
.pl.done{background:${C.accentDim};}
.hs-badge{display:flex;align-items:center;gap:6px;padding:5px 9px;background:${C.surfaceAlt};border-radius:4px;font-size:11px;color:${C.textMuted};}
.pulse{width:6px;height:6px;border-radius:50%;background:${C.green};animation:pulse 2s infinite;}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}
.empty{padding:40px 16px;text-align:center;color:${C.textMuted};}
.di{background:${C.surfaceAlt};border:1px solid ${C.border};border-radius:4px;padding:5px 9px;color:${C.text};font-size:12px;font-family:'Geist',sans-serif;outline:none;width:100%;}
.di:focus{border-color:${C.accent};}
.div{height:1px;background:${C.border};margin:2px 0;}
.tag{font-family:'Geist',sans-serif;font-size:10px;padding:2px 6px;border-radius:3px;border:1px solid ${C.border};color:${C.textMuted};}
.hs-synced{font-size:10px;color:${C.green};display:flex;align-items:center;gap:4px;}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
.toast{position:fixed;bottom:20px;right:20px;background:${C.surface};border:1px solid ${C.border};border-radius:6px;padding:12px 16px;font-size:12px;color:${C.textDim};z-index:1000;max-width:300px;box-shadow:0 4px 20px #00000060;}
.toast.ok{border-color:${C.green}44;color:${C.green};}
.toast.err{border-color:${C.red}44;color:${C.red};}
.moverlay{position:fixed;inset:0;background:#1a0a2e99;display:flex;align-items:center;justify-content:center;z-index:500;}
.modal{background:${C.surface};border:1px solid ${C.border};border-radius:10px;padding:32px 28px;width:320px;text-align:center;display:flex;flex-direction:column;gap:16px;box-shadow:0 8px 40px #00000055;}
.modal-icon{font-size:26px;opacity:.7;}
.modal-title{font-size:16px;font-weight:600;color:${C.text};}
.modal-sub{font-size:12px;color:${C.textMuted};line-height:1.6;}
.modal-btns{display:flex;gap:10px;justify-content:center;margin-top:4px;}
.modal-btn{flex:1;padding:10px 0;border-radius:6px;font-size:13px;font-family:'Geist',sans-serif;font-weight:500;cursor:pointer;border:1px solid ${C.border};background:${C.surfaceAlt};color:${C.textDim};transition:all .15s;}
.modal-btn:hover{background:${C.accentBg};border-color:${C.accent};color:${C.accent};}
`;

// ─── MAIN ────────────────────────────────────────────────────────────────────
export default function CasaCirceCRM() {
  const [leads, setLeads]         = useState(() => {
    try {
      const saved = localStorage.getItem("casacirce-leads");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  const [selected, setSelected]   = useState(null);
  const [filterStage, setFilter]  = useState(null);
  const [search, setSearch]       = useState("");
  const [tab, setTab]             = useState("perfil");
  const [aiOut, setAiOut]         = useState({});
  const [aiLoad, setAiLoad]       = useState({});
  const [hsLoad, setHsLoad]       = useState(false);
  const [toast, setToast]         = useState(null);
  const [bulkProgress, setBulkProgress] = useState(null);
  const [filterScore, setFilterScore]   = useState("all");
  const [csvPending, setCsvPending]     = useState(null);
  const fileRef = useRef();
  const bulkCancelRef = useRef(false);

  // Migração única: seta conexao="Nathalia" em todos os leads já salvos
  useEffect(() => {
    if (localStorage.getItem("casacirce-migrated-conexao-v1")) return;
    setLeads(prev => {
      if (prev.length === 0) return prev;
      const migrated = prev.map(l => ({ ...l, conexao: "Nathalia" }));
      localStorage.setItem("casacirce-leads", JSON.stringify(migrated));
      localStorage.setItem("casacirce-migrated-conexao-v1", "1");
      return migrated;
    });
  }, []);

  const lead = leads.find(l => l.id === selected);

  const showToast = (msg, type = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  function updateLead(id, patch) {
    setLeads(prev => {
      const updatedLeads = prev.map(l => {
        if (l.id !== id) return l;
        const u = { ...l, ...patch };
        u.score = calcScore(u);
        return u;
      });
      localStorage.setItem("casacirce-leads", JSON.stringify(updatedLeads));
      console.log("salvando:", updatedLeads.length);
      return updatedLeads;
    });
  }

  const filtered = leads.filter(l => {
    if (filterStage !== null && l.estagio !== filterStage) return false;
    if (filterScore === "high" && !(l.score >= 8)) return false;
    if (filterScore === "mid"  && !(l.score >= 5 && l.score <= 7)) return false;
    if (filterScore === "low"  && !(l.score >= 1 && l.score <= 4)) return false;
    if (filterScore === "none" && l.score !== 0) return false;
    if (search) {
      const q = search.toLowerCase();
      return l.nome.toLowerCase().includes(q) || l.empresa.toLowerCase().includes(q) || l.cargo.toLowerCase().includes(q);
    }
    return true;
  });

  const stageCounts = STAGES.map(s => ({ ...s, count: leads.filter(l => l.estagio === s.id).length }));
  const scoreColor  = s => s >= 8 ? C.green : s >= 5 ? C.amber : C.red;

  // Bulk qualification
  const qualifyAll = async () => {
    const queue = leads.filter(l => l.estagio === 0);
    if (queue.length === 0) return showToast("Nenhum lead no estágio Importado.", "err");
    bulkCancelRef.current = false;
    setBulkProgress({ current: 0, total: queue.length });
    for (let i = 0; i < queue.length; i++) {
      if (bulkCancelRef.current) break;
      setBulkProgress({ current: i + 1, total: queue.length });
      const l = queue[i];
      try {
        const text = await callClaude([{ role: "user", content:
          `Analise este lead do LinkedIn para a Casa Circe (consultoria estratégia de marca + marketing digital, clientes D2C R$5M-100M).\n\nNome: ${l.nome}\nCargo: ${l.cargo}\nEmpresa: ${l.empresa}\nSetor informado: ${l.setor}\n\nRetorne SOMENTE JSON válido:\n{"segmento":"D2C em platô"|"Em transição"|"Serviços"|"Familiar"|"Indefinido","setor":"Beleza"|"SaaS"|"D2C"|"Serviços"|"Saúde"|"Tecnologia"|"Varejo"|"Outro","faturamento":"< R$ 5M"|"R$ 5M–20M"|"R$ 20M–100M"|"> R$ 100M","tensao":"hipótese específica 1 frase","fitRationale":"justificativa 2 linhas"}`
        }], "Analista estratégico Casa Circe. SOMENTE JSON válido, sem markdown.");
        const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
        updateLead(l.id, {
          segmento: parsed.segmento || l.segmento,
          setor:    parsed.setor    || l.setor,
          faturamento: parsed.faturamento || l.faturamento,
          tensao:   parsed.tensao   || TENSIONS[parsed.segmento] || "",
          estagio:  Math.max(l.estagio, 2),
        });
      } catch (e) { console.error(`[qualifyAll] erro no lead ${l.nome}:`, e?.message || e); }
    }
    setBulkProgress(null);
    if (!bulkCancelRef.current) showToast("Qualificação concluída.");
    else showToast("Qualificação interrompida.", "err");
  };

  // Filtrar por cargo
  const filterByCargo = () => {
    const paraRemover = leads.filter(l =>
      CARGOS_BAIXO_FIT.some(termo => l.cargo.toLowerCase().includes(termo.toLowerCase()))
    );
    if (paraRemover.length === 0) return showToast("Nenhum lead com cargo de baixo fit encontrado.");
    const preview = paraRemover.slice(0, 5).map(l => `• ${l.nome} — ${l.cargo}`).join("\n");
    const extra = paraRemover.length > 5 ? `\n...e mais ${paraRemover.length - 5}` : "";
    const confirmado = window.confirm(
      `${paraRemover.length} lead${paraRemover.length > 1 ? "s" : ""} será${paraRemover.length > 1 ? "ão" : ""} removido${paraRemover.length > 1 ? "s" : ""}:\n\n${preview}${extra}\n\nConfirmar exclusão?`
    );
    if (!confirmado) return;
    const idsRemover = new Set(paraRemover.map(l => l.id));
    if (selected && idsRemover.has(selected)) setSelected(null);
    setLeads(prev => {
      const next = prev.filter(l => !idsRemover.has(l.id));
      localStorage.setItem("casacirce-leads", JSON.stringify(next));
      console.log("salvando:", next.length);
      return next;
    });
    showToast(`${paraRemover.length} lead${paraRemover.length > 1 ? "s" : ""} removido${paraRemover.length > 1 ? "s" : ""}.`);
  };

  // CSV
  const handleCSV = e => {
    const file = e.target.files[0]; if (!file) return;
    e.target.value = "";
    const r = new FileReader();
    r.onload = ev => {
      const parsed = parseLinkedInCSV(ev.target.result);
      if (parsed.length === 0) return showToast("Nenhum lead encontrado no CSV.", "err");
      setCsvPending(parsed);
    };
    r.readAsText(file);
  };

  const confirmCSV = (responsavel) => {
    const comResponsavel = csvPending.map(l => ({ ...l, conexao: responsavel }));
    setLeads(prev => {
      const next = [...prev, ...comResponsavel];
      try { localStorage.setItem("casacirce-leads", JSON.stringify(next)); }
      catch {}
      return next;
    });
    showToast(`${comResponsavel.length} leads importados para ${responsavel}`);
    setCsvPending(null);
  };

  // HubSpot sync
  const syncHS = async (l) => {
    setHsLoad(true);
    try {
      let contactId = l.hsContactId;
      let dealId    = l.hsDealId;

      if (!contactId) {
        const cd = await hsCreateContact(l);
        if (cd.id) {
          contactId = cd.id;
          const dd = await hsCreateDeal(l, contactId);
          if (dd.id) {
            dealId = dd.id;
            await hsAssociate(contactId, dealId);
          }
          await hsAddNote(contactId,
            `Lead criado via Casa Circe CRM\n\nSegmento: ${l.segmento}\nTensão: ${l.tensao || "—"}\nScore: ${l.score}/10\nResponsável: ${l.conexao}`
          );
          updateLead(l.id, { hsContactId: contactId, hsDealId: dealId,
            historico: [...(l.historico||[]), { data: new Date().toLocaleDateString("pt-BR"), texto: "Criado no HubSpot" }]
          });
          showToast("Contato e deal criados no HubSpot ✓");
        } else {
          throw new Error(cd.message || "Erro ao criar contato");
        }
      } else {
        await hsUpdateDeal(dealId, l);
        await hsAddNote(contactId, `Atualização via CRM: estágio ${STAGES.find(s=>s.id===l.estagio)?.label} | Score ${l.score}/10`);
        updateLead(l.id, {
          historico: [...(l.historico||[]), { data: new Date().toLocaleDateString("pt-BR"), texto: "Atualizado no HubSpot" }]
        });
        showToast("Deal atualizado no HubSpot ✓");
      }
    } catch (err) {
      showToast("Erro: " + (err.message || "verifique o token"), "err");
    }
    setHsLoad(false);
  };

  // AI: qualificar
  const aiQualify = async (l) => {
    setAiLoad(p => ({...p, qualify: true}));
    try {
      const text = await callClaude([{ role: "user", content:
        `Analise este lead do LinkedIn para a Casa Circe (consultoria estratégia de marca + marketing digital, clientes D2C R$5M-100M).\n\nNome: ${l.nome}\nCargo: ${l.cargo}\nEmpresa: ${l.empresa}\nSetor informado: ${l.setor}\n\nRetorne SOMENTE JSON válido:\n{"segmento":"D2C em platô"|"Em transição"|"Serviços"|"Familiar"|"Indefinido","setor":"Beleza"|"SaaS"|"D2C"|"Serviços"|"Saúde"|"Tecnologia"|"Varejo"|"Outro","faturamento":"< R$ 5M"|"R$ 5M–20M"|"R$ 20M–100M"|"> R$ 100M","tensao":"hipótese específica 1 frase","fitRationale":"justificativa 2 linhas"}`
      }],
      "Analista estratégico Casa Circe. SOMENTE JSON válido, sem markdown.");
      const parsed = JSON.parse(text.replace(/```json|```/g,"").trim());
      updateLead(l.id, {
        segmento: parsed.segmento || l.segmento,
        setor:    parsed.setor    || l.setor,
        faturamento: parsed.faturamento || l.faturamento,
        tensao:   parsed.tensao   || TENSIONS[parsed.segmento] || "",
        estagio:  Math.max(l.estagio, 2),
      });
      setAiOut(p => ({...p, qualify: parsed.fitRationale}));
    } catch (e) { console.error('[aiQualify] erro:', e?.message, e); setAiOut(p => ({...p, qualify: "Erro: " + (e?.message || "desconhecido")})); }
    setAiLoad(p => ({...p, qualify: false}));
  };

  // AI: abordagem
  const aiApproach = async (l) => {
    setAiLoad(p => ({...p, approach: true}));
    try {
      const text = await callClaude([{ role: "user", content:
        `Gere mensagem de abordagem LinkedIn para:\nNome: ${l.nome}\nCargo: ${l.cargo}\nEmpresa: ${l.empresa}\nSegmento: ${l.segmento}\nTensão: ${l.tensao}\nQuem aborda: ${l.conexao === "Nathalia" ? "Nathalia Pivati" : "Marina Maia Ribeiro"}`
      }],
      `Você é ${l.conexao === "Nathalia" ? "Nathalia Pivati" : "Marina Maia Ribeiro"} da Casa Circe (consultoria estratégia de marca + marketing digital).
REGRAS: Direto, sem bajulação, sem "parabéns pelo conteúdo". Referência específica ao perfil/empresa. Sem pitch, sem proposta, sem preço. Tensão implícita, nunca diagnóstico dado. Máx 5 linhas. Objetivo: gerar resposta.`);
      setAiOut(p => ({...p, approach: text}));
      updateLead(l.id, { estagio: Math.max(l.estagio, 3) });
    } catch { setAiOut(p => ({...p, approach: "Erro ao gerar abordagem."})); }
    setAiLoad(p => ({...p, approach: false}));
  };

  // AI: briefing reunião
  const aiBriefing = async (l) => {
    setAiLoad(p => ({...p, briefing: true}));
    try {
      const text = await callClaude([{ role: "user", content:
        `Briefing de primeira reunião para:\n${l.nome} | ${l.cargo} | ${l.empresa}\nSegmento: ${l.segmento} | Setor: ${l.setor}\nTensão: ${l.tensao}\n\nInclua: hipótese de espiral (Verdade/Tensão/Promessa preliminar), 4 perguntas extratoras, referências de mercado do setor, encaminhamento para Diagnóstico Estratégico (R$4k-6k, 3-4 semanas).`
      }],
      "Você é a inteligência estratégica da Casa Circe. Tom estratégico, sem jargão de agência, sem linguagem motivacional.");
      setAiOut(p => ({...p, briefing: text}));
    } catch { setAiOut(p => ({...p, briefing: "Erro ao gerar briefing."})); }
    setAiLoad(p => ({...p, briefing: false}));
  };

  const addTestLead = () => {
    const t = {
      id: `test_${Date.now()}`, nome: "Ana Beatriz Costa", empresa: "Lumina Skincare",
      cargo: "CEO & Founder", setor: "Beleza", faturamento: "R$ 20M–100M",
      conexao: "Marina", segmento: "D2C em platô",
      tensao: "Entre a mídia paga que escalou e a saturação que mata o próximo ciclo.",
      estagio: 2, proximaAcao: "", canal: "LinkedIn", historico: [],
      url: "", hsContactId: null, hsDealId: null,
    };
    t.score = calcScore(t);
    setLeads(prev => {
      const next = [...prev, t];
      try { localStorage.setItem("casacirce-leads", JSON.stringify(next)); }
      catch {}
      return next;
    });
  };

  const today = new Date().toISOString().split("T")[0];
  const dueToday = leads.filter(l => l.proximaAcao && l.proximaAcao <= today);

  return (
    <>
      <style>{css}</style>
      <div className="crm">

        {/* HEADER */}
        <header className="hdr">
          <div className="hdr-brand">
            <img src="/logo.png" alt="Casa Circe" style={{height:36}} />
            <span className="hdr-sub">CRM · HubSpot</span>
          </div>
          <div className="hdr-stats">
            {[
              [leads.length, "Total"],
              [leads.filter(l=>l.estagio>=4).length, "Ativos"],
              [leads.filter(l=>l.score>=8).length, "Alta prior."],
              [leads.filter(l=>l.hsContactId).length, "No HubSpot"],
            ].map(([n,l]) => (
              <div key={l} className="stat">
                <div className="stat-n">{n}</div>
                <div className="stat-l">{l}</div>
              </div>
            ))}
          </div>
        </header>

        <div className="layout">
          {/* SIDEBAR */}
          <aside className="sb">
            <div className="sb-sec">
              <div className="sb-lbl">Funil</div>
              <div className={`si${filterStage===null?" active":""}`} onClick={()=>setFilter(null)}>
                <span className="sdot" style={{background:C.accent}}/>
                <span className="sname">Todos</span>
                <span className="scnt">{leads.length}</span>
              </div>
              {stageCounts.map(s => (
                <div key={s.id} className={`si${filterStage===s.id?" active":""}`} onClick={()=>setFilter(filterStage===s.id?null:s.id)}>
                  <span className="sdot" style={{background:s.color}}/>
                  <span className="sname">{s.label}</span>
                  <span className="scnt">{s.count}</span>
                </div>
              ))}
            </div>

            {dueToday.length > 0 && (
              <div className="sb-sec">
                <div className="sb-lbl" style={{color:C.red}}>Ação hoje</div>
                {dueToday.map(l => (
                  <div key={l.id} className="si" onClick={()=>{setSelected(l.id);setTab("perfil");}}>
                    <span className="sdot" style={{background:C.red}}/>
                    <span className="sname" style={{fontSize:11}}>{l.nome}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="sb-sec" style={{flex:1}}>
              <div className="sb-lbl">Importar</div>
              <input type="file" accept=".csv" ref={fileRef} onChange={handleCSV} style={{display:"none"}}/>
              <div className="uz" onClick={()=>fileRef.current.click()}>
                <div style={{fontSize:18,marginBottom:4}}>↑</div>
                <div style={{fontSize:12}}>CSV LinkedIn</div>
                <div style={{fontSize:10,marginTop:3,color:C.textMuted}}>Clique para selecionar</div>
              </div>
              <button className="btn btn-g" style={{width:"100%",marginTop:7,justifyContent:"center",fontSize:11}} onClick={addTestLead}>
                + Lead de teste
              </button>
            </div>
          </aside>

          {/* MAIN TABLE */}
          <main className="main">
            <div className="toolbar">
              <input className="si-input" placeholder="Buscar nome, empresa, cargo..." value={search} onChange={e=>setSearch(e.target.value)}/>
              <select className="fsel" value={filterScore} onChange={e=>setFilterScore(e.target.value)} style={{minWidth:168,width:"auto",flexShrink:0}}>
                <option value="all">Todos os scores</option>
                <option value="high">Alta prioridade (8-10)</option>
                <option value="mid">Média prioridade (5-7)</option>
                <option value="low">Baixa prioridade (1-4)</option>
                <option value="none">Sem score (0)</option>
              </select>
              {bulkProgress ? (
                <>
                  <span className="sp"/>
                  <span style={{fontSize:12,color:C.textDim,whiteSpace:"nowrap"}}>
                    Qualificando {bulkProgress.current}/{bulkProgress.total}
                  </span>
                  <button className="btn btn-s" onClick={()=>{ bulkCancelRef.current = true; }}>Parar</button>
                </>
              ) : (
                <>
                  {leads.filter(l => l.estagio === 0).length > 0 && (
                    <button className="btn btn-s" onClick={qualifyAll} style={{whiteSpace:"nowrap"}}>
                      ◎ Qualificar todos ({leads.filter(l => l.estagio === 0).length})
                    </button>
                  )}
                  {leads.length > 0 && (
                    <button className="btn btn-s" onClick={filterByCargo} style={{whiteSpace:"nowrap",color:C.red,borderColor:C.red+"66"}}>
                      ✕ Filtrar por cargo
                    </button>
                  )}
                </>
              )}
            </div>
            {filtered.length === 0 ? (
              <div className="empty">
                <div style={{fontSize:28,marginBottom:10,opacity:.3}}>◎</div>
                <div style={{fontSize:13,color:C.textDim,marginBottom:5}}>Nenhum lead</div>
                <div style={{fontSize:11}}>Importe um CSV do LinkedIn para começar</div>
              </div>
            ) : (
              <table>
                <thead><tr>
                  <th>Lead</th><th>Segmento</th><th>Estágio</th><th>Score</th><th>Próx. ação</th><th>HS</th>
                </tr></thead>
                <tbody>
                  {filtered.map(l => {
                    const stage = STAGES.find(s=>s.id===l.estagio);
                    return (
                      <tr key={l.id} className={`lr${selected===l.id?" sel":""}`} onClick={()=>{setSelected(l.id);setTab("perfil");setAiOut({});}}>
                        <td><div className="ln">{l.nome}</div><div className="lc">{l.cargo} · {l.empresa}</div></td>
                        <td><span className="tag">{l.segmento}</span></td>
                        <td><span className="badge" style={{background:(stage?.color||C.textMuted)+"22",color:stage?.color||C.textMuted}}>{stage?.label}</span></td>
                        <td>
                          <div className="sbar">
                            <div className="strk"><div className="sfil" style={{width:`${(l.score/10)*100}%`,background:scoreColor(l.score)}}/></div>
                            <span className="mono" style={{fontSize:11,color:scoreColor(l.score)}}>{l.score}</span>
                          </div>
                        </td>
                        <td><span className="mono" style={{fontSize:11,color:l.proximaAcao?C.textDim:C.textMuted}}>{l.proximaAcao||"—"}</span></td>
                        <td>{l.hsContactId ? <span className="hs-synced"><span className="pulse"/>{l.hsContactId.slice(0,6)}</span> : <span style={{color:C.textMuted,fontSize:10}}>—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </main>

          {/* DETAIL */}
          <aside className="dp">
            {!lead ? (
              <div className="de">
                <div style={{fontSize:28,opacity:.3}}>◎</div>
                <div style={{fontSize:13,color:C.textDim}}>Selecione um lead</div>
              </div>
            ) : (
              <>
                <div className="dh">
                  <div className="dname">{lead.nome}</div>
                  <div className="dmeta">{lead.cargo} · {lead.empresa}</div>
                  {lead.hsContactId && (
                    <div className="hs-synced" style={{marginTop:5}}>
                      <span className="pulse"/> HubSpot #{lead.hsContactId}
                    </div>
                  )}
                  <div style={{marginTop:10}}>
                    <div className="pstages">
                      {STAGES.map((s,i) => (
                        <div key={s.id} style={{display:"flex",alignItems:"center",flexShrink:0}}>
                          <div className={`pn${lead.estagio>s.id?" done":lead.estagio===s.id?" cur":""}`} title={s.label} onClick={()=>updateLead(lead.id,{estagio:s.id})}>{s.id}</div>
                          {i<STAGES.length-1 && <div className={`pl${lead.estagio>s.id?" done":""}`}/>}
                        </div>
                      ))}
                    </div>
                    <div style={{fontSize:10,color:C.textMuted,marginTop:3}}>Clique no número para mover</div>
                  </div>
                </div>

                <div className="tabs">
                  {["perfil","agente","histórico"].map(t => (
                    <div key={t} className={`tab${tab===t?" active":""}`} onClick={()=>setTab(t)}>
                      {t.charAt(0).toUpperCase()+t.slice(1)}
                    </div>
                  ))}
                </div>

                <div className="db">
                  {tab === "perfil" && (<>
                    <div className="g2">
                      <div className="fg">
                        <div className="fl">Segmento</div>
                        <select className="fsel" value={lead.segmento} onChange={e=>updateLead(lead.id,{segmento:e.target.value,tensao:TENSIONS[e.target.value]||lead.tensao})}>
                          {SEGMENTS.map(s=><option key={s}>{s}</option>)}
                        </select>
                      </div>
                      <div className="fg">
                        <div className="fl">Setor</div>
                        <select className="fsel" value={lead.setor} onChange={e=>updateLead(lead.id,{setor:e.target.value})}>
                          {SECTORS.map(s=><option key={s}>{s}</option>)}
                        </select>
                      </div>
                      <div className="fg">
                        <div className="fl">Faturamento</div>
                        <select className="fsel" value={lead.faturamento} onChange={e=>updateLead(lead.id,{faturamento:e.target.value})}>
                          <option>Indefinido</option>
                          {REVENUE.map(r=><option key={r}>{r}</option>)}
                        </select>
                      </div>
                      <div className="fg">
                        <div className="fl">Responsável</div>
                        <select className="fsel" value={lead.conexao} onChange={e=>updateLead(lead.id,{conexao:e.target.value})}>
                          {["Marina","Nathalia","Ambas"].map(c=><option key={c}>{c}</option>)}
                        </select>
                      </div>
                    </div>
                    <div className="fg">
                      <div className="fl">Tensão Mapeada</div>
                      <textarea className="fta" value={lead.tensao} rows={3} onChange={e=>updateLead(lead.id,{tensao:e.target.value})} placeholder="Entre X e Y..."/>
                    </div>
                    <div className="fg">
                      <div className="fl">Próxima Ação</div>
                      <input type="date" className="di" value={lead.proximaAcao} onChange={e=>updateLead(lead.id,{proximaAcao:e.target.value})}/>
                    </div>
                    <div className="fg">
                      <div className="fl">Score de Fit</div>
                      <div style={{display:"flex",alignItems:"center",gap:8,marginTop:2}}>
                        <div style={{flex:1,height:4,background:C.border,borderRadius:2,overflow:"hidden"}}>
                          <div style={{height:"100%",width:`${(lead.score/10)*100}%`,background:scoreColor(lead.score),borderRadius:2,transition:"width .3s"}}/>
                        </div>
                        <span className="mono" style={{fontSize:14,color:scoreColor(lead.score),minWidth:20}}>{lead.score}</span>
                      </div>
                      <div style={{fontSize:10,color:C.textMuted,marginTop:2}}>
                        {lead.score>=8?"Alta prioridade — abordar esta semana":lead.score>=5?"Média — próxima semana":"Nurturing passivo"}
                      </div>
                    </div>
                    <button className="btn btn-p" style={{width:"100%",justifyContent:"center"}} onClick={()=>syncHS(lead)} disabled={hsLoad}>
                      {hsLoad ? <span className="sp"/> : "↑"}
                      {lead.hsContactId ? "Atualizar no HubSpot" : "Criar no HubSpot"}
                    </button>
                  </>)}

                  {tab === "agente" && (<>
                    <div style={{fontSize:11,color:C.textMuted,lineHeight:1.6}}>
                      Cada ação usa o método da Casa Circe e avança o lead no funil automaticamente.
                    </div>
                    <div className="fg">
                      <div className="fl">1 · Qualificar e Mapear Tensão</div>
                      <div style={{fontSize:11,color:C.textMuted,marginBottom:7}}>Identifica segmento, tensão e score de fit pelo perfil.</div>
                      <button className="btn btn-s" onClick={()=>aiQualify(lead)} disabled={aiLoad.qualify} style={{width:"100%",justifyContent:"center"}}>
                        {aiLoad.qualify?<span className="sp"/>:"◎"} {aiLoad.qualify?"Analisando...":"Qualificar lead"}
                      </button>
                      {aiOut.qualify && <div style={{marginTop:7}}><div className="aiol"><span>◈</span>Análise</div><div className="aio">{aiOut.qualify}</div></div>}
                    </div>
                    <div className="div"/>
                    <div className="fg">
                      <div className="fl">2 · Gerar Abordagem LinkedIn</div>
                      <div style={{fontSize:11,color:C.textMuted,marginBottom:7}}>Mensagem personalizada baseada na tensão. Sem pitch.</div>
                      <button className="btn btn-s" onClick={()=>aiApproach(lead)} disabled={aiLoad.approach||!lead.tensao} style={{width:"100%",justifyContent:"center"}}>
                        {aiLoad.approach?<span className="sp"/>:"✦"} {aiLoad.approach?"Gerando...":"Gerar abordagem"}
                      </button>
                      {!lead.tensao&&<div style={{fontSize:10,color:C.red,marginTop:3}}>Mapeie a tensão antes.</div>}
                      {aiOut.approach && <div style={{marginTop:7}}><div className="aiol"><span>◈</span>Abordagem</div><div className="aio">{aiOut.approach}</div></div>}
                    </div>
                    <div className="div"/>
                    <div className="fg">
                      <div className="fl">3 · Briefing de Reunião</div>
                      <div style={{fontSize:11,color:C.textMuted,marginBottom:7}}>Espiral preliminar, perguntas extratoras, encaminhamento para Diagnóstico.</div>
                      <button className="btn btn-s" onClick={()=>aiBriefing(lead)} disabled={aiLoad.briefing||lead.estagio<4} style={{width:"100%",justifyContent:"center"}}>
                        {aiLoad.briefing?<span className="sp"/>:"⬡"} {aiLoad.briefing?"Preparando...":"Gerar briefing"}
                      </button>
                      {lead.estagio<4&&<div style={{fontSize:10,color:C.textMuted,marginTop:3}}>Disponível a partir de "Conversa Ativa".</div>}
                      {aiOut.briefing && <div style={{marginTop:7}}><div className="aiol"><span>◈</span>Briefing</div><div className="aio">{aiOut.briefing}</div></div>}
                    </div>
                  </>)}

                  {tab === "histórico" && (<>
                    <div className="fg">
                      <div className="fl">Registrar interação</div>
                      <textarea className="fta" placeholder="Descreva..." id="hist-in" rows={3}/>
                      <button className="btn btn-s" style={{marginTop:5,alignSelf:"flex-start"}} onClick={()=>{
                        const v=document.getElementById("hist-in").value.trim();
                        if(!v)return;
                        updateLead(lead.id,{historico:[...(lead.historico||[]),{data:new Date().toLocaleDateString("pt-BR"),texto:v}]});
                        document.getElementById("hist-in").value="";
                      }}>+ Registrar</button>
                    </div>
                    <div className="div"/>
                    {(!lead.historico||!lead.historico.length) ? (
                      <div style={{fontSize:12,color:C.textMuted,textAlign:"center",padding:"12px 0"}}>Nenhuma interação registrada.</div>
                    ) : [...(lead.historico||[])].reverse().map((h,i) => (
                      <div key={i} className="hi">
                        <div className="hd">{h.data}</div>
                        <div className="ht">{h.texto}</div>
                      </div>
                    ))}
                  </>)}
                </div>
              </>
            )}
          </aside>
        </div>

        {csvPending && (
          <div className="moverlay">
            <div className="modal">
              <div className="modal-icon">◎</div>
              <div className="modal-title">Quem é a responsável por estes leads?</div>
              <div className="modal-sub">
                {csvPending.length} lead{csvPending.length !== 1 ? "s" : ""} importado{csvPending.length !== 1 ? "s" : ""}.<br/>
                Escolha o nome que vai aparecer no campo "Responsável" de todos eles.
              </div>
              <div className="modal-btns">
                <button className="modal-btn" onClick={() => confirmCSV("Marina")}>Marina</button>
                <button className="modal-btn" onClick={() => confirmCSV("Nathalia")}>Nathalia</button>
              </div>
              <button className="btn btn-g" style={{fontSize:11,justifyContent:"center"}} onClick={() => setCsvPending(null)}>Cancelar importação</button>
            </div>
          </div>
        )}

        {toast && <div className={`toast ${toast.type}`}>{toast.msg}</div>}
      </div>
    </>
  );
}
