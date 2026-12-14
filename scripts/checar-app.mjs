// Checagem antes de publicar: abre o app (index.html) num navegador escondido, com um banco FALSO
// (scripts/teste/fake_sb.js) cheio de dados de exemplo, passa por todas as abas em cada parte da fazenda
// e falha se alguma aba ficar em branco ou der erro de JavaScript.
// Uso: node scripts/checar-app.mjs        (roda sozinho antes do git push, pelo .git/hooks/pre-push)
// Precisa do Edge ou do Chrome instalado. Não usa nada da internet além do que o próprio app carrega.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const NAVS = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];
const nav = NAVS.find((p) => fs.existsSync(p));
if (!nav) { console.error("checar-app: não achei Edge nem Chrome; checagem pulada."); process.exit(0); }

// página de teste: o index.html com o Supabase trocado pelo banco falso
let html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
const cdn = /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"><\/script>/;
if (!cdn.test(html)) { console.error("checar-app: não achei o <script> do Supabase no index.html"); process.exit(1); }
html = html.replace(cdn, '<script src="fake_sb.js"></script>');
const arquivos = { "/": ["text/html; charset=utf-8", html], "/fake_sb.js": ["text/javascript", fs.readFileSync(path.join(RAIZ, "scripts/teste/fake_sb.js"))] };
for (const f of ["cotacoes.json", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"])
  if (fs.existsSync(path.join(RAIZ, f))) arquivos["/" + f] = [f.endsWith(".json") ? "application/json" : f.endsWith(".png") ? "image/png" : "application/manifest+json", fs.readFileSync(path.join(RAIZ, f))];
const srv = http.createServer((q, r) => { const a = arquivos[q.url.split("?")[0]]; if (!a) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "Content-Type": a[0] }); r.end(a[1]); });
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${srv.address().port}/`;

// navegador escondido com porta de depuração (protocolo do Chrome, sem bibliotecas)
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "checar-app-"));
const porta = 9300 + Math.floor(Math.random() * 500);
const br = spawn(nav, ["--headless=new", `--remote-debugging-port=${porta}`, `--user-data-dir=${perfil}`, "--no-first-run", "--disable-gpu", "--window-size=1200,900", "about:blank"], { stdio: "ignore" });
const fim = (cod) => { try { br.kill(); } catch {} srv.close(); setTimeout(() => { try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {} process.exit(cod); }, 800); };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let alvo;
for (let i = 0; i < 60 && !alvo; i++) { await espera(250); try { alvo = (await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json()).find((t) => t.type === "page"); } catch {} }
if (!alvo) { console.error("checar-app: o navegador não abriu"); fim(1); }

const ws = new WebSocket(alvo.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let n = 0; const pend = new Map(), erros = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") { const d = m.params.exceptionDetails; erros.push(`${d.exception?.description || d.text}`.split("\n").slice(0, 3).join(" | ")); }
};
const cdp = (method, params = {}) => new Promise((ok) => { const id = ++n; pend.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
const roda = async (fn, arg) => { const r = await cdp("Runtime.evaluate", { expression: `(${fn})(${JSON.stringify(arg ?? null)})`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) erros.push("teste: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };

await cdp("Runtime.enable");
await cdp("Page.enable");
await cdp("Page.navigate", { url });
await espera(2500);

// dados de exemplo (gravados no banco falso antes de entrar): 2 retiros + Sede + 2 arrendamentos, custos, cocho, pesagens, estação...
const relatorio = await roda(async () => {
  const w = (ms) => new Promise((r) => setTimeout(r, ms)), T = window.__T, agora = new Date().toISOString();
  const hoje = new Date().toISOString().slice(0, 10), mes = hoje.slice(0, 7);
  const ant = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); })();
  // um mês a mais de fechamento: no início do mês o cocho de 10 dias atrás cai no mês anterior, que precisa estar dentro do período
  const ant2 = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 2); return d.toISOString().slice(0, 7); })();
  const add = (t, id, d) => (T[t] = T[t] || []).push({ id, owner: "u1", created_at: agora, dados: d });
  T.config = [{ owner: "u1", created_at: agora, dados: { nome: "Fazenda Teste", kgArroba: 30, safraMes: 7, area: 400, valorTerra: 35000, divida: 100000, jurosAno: 5000,
    retiros: [{ id: "sh", nome: "Retiro A", donos: [], area: 70, areaFase: {} }, { id: "sf", nome: "Retiro B", donos: [], area: 70, areaFase: {} }, { id: "rc", nome: "Retiro C", donos: [], area: 10, areaFase: {} },
      { id: "a1", nome: "Parceiro 1", arr: true, precoCab: 45, dia: 5, donos: [], area: 0, areaFase: {} }, { id: "a2", nome: "Parceiro 2", arr: true, precoCab: 160, dia: 5, donos: [], area: 0, areaFase: {} }],
    sede: { nome: "Sede", area: 260, areaFase: {} },
    pesagens: [{ id: "p1", lote: "garrotes", data: ant + "-01", peso: 250, cab: 50 }, { id: "p2", lote: "garrotes", data: hoje, peso: 280, cab: 50 },
      { id: "p3", lote: "recria a", retiro: "sh", data: ant + "-02", peso: 280, cab: 40 }, { id: "p4", lote: "recria a", retiro: "sh", data: hoje, peso: 300, cab: 40 }],
    lembretes: [], alertas: [], contas: [], notas: { [mes]: "anotação de teste" } } }];
  for (const [id, ret, cats] of [["", "", { matrizes: { cab: 100, peso: 450 }, bezerros: { cab: 60, peso: 120 }, m13_24: { cab: 50, peso: 300 }, po_vaca_cria: { cab: 20, peso: 480 }, leite_vaca: { cab: 15, peso: 400 }, leite_bezerro: { cab: 7, peso: 120 } }],
    ["sh_", "sh", { m13_24: { cab: 40, peso: 290 } }],
    ["rc_", "rc", {}], ["sf_", "sf", { m25_36: { cab: 30, peso: 480 } }], ["a1_", "a1", { m13_24: { cab: 98, peso: 280 } }], ["a2_", "a2", { matrizes: { cab: 32, peso: 450 } }]])
    for (const m of [ant2, ant, mes]) if (!(ret === "sf" && m === ant2) && !(ret === "rc" && m !== ant2)) add("fechamentos", id + m, { mes: m, cats, ...(ret ? { retiro: ret } : {}) }); // Retiro B sem o 1º mês: fechamento incompleto
  add("movimentos", "m1", { tipo: "nascimento", data: hoje, categoria: "bezerros", cab: 5, pesoMedio: 30 });
  add("movimentos", "m2", { tipo: "venda", data: hoje, categoria: "m25_36", cab: 10, pesoMedio: 550, modo: "carcaca", rend: 55, precoArroba: 300, valor: 30250, retiro: "sf" });
  add("movimentos", "m3", { tipo: "transfParte", data: ant + "-10", categoria: "m13_24", cab: 20, pesoMedio: 270, retiro: "", paraRet: "a1" });
  add("movimentos", "m4", { tipo: "morte", data: hoje, categoria: "bezerros", cab: 1 });
  add("desembolsos", "d1", { data: hoje, valor: 5000, item: "peao", grupo: "mao", centro: "geral", tipo: "custeio" });
  add("desembolsos", "d2", { data: hoje, valor: 2000, item: "combustivel", grupo: "maquinas", centro: "engorda", tipo: "custeio", retiro: "sh" });
  add("desembolsos", "d3", { data: hoje, valor: 4500, item: "arrendamento", grupo: "arrendamento", centro: "recria", tipo: "custeio", retiro: "a1" });
  add("desembolsos", "d4", { data: hoje, valor: 30000, item: "outros", grupo: "outros", centro: "geral", tipo: "investimento" });
  add("insumos", "ddg", { nome: "DDG", tipo: "ingrediente", unidade: "tonelada", kgUn: 1000, grupo: "nutricao", precoKg: 1.5 });
  add("insumos", "nuc", { nome: "Núcleo mineral", tipo: "ingrediente", unidade: "saco", kgUn: 30, grupo: "nutricao", precoKg: 3 });
  add("insumos", "mix", { nome: "Proteico recria", tipo: "proteico", unidade: "kg", kgUn: 1, grupo: "nutricao", formulacaoId: "proteico-ddg", metaTipo: "pv", metaMin: 0.3, metaMax: 0.5 });
  add("insumos", "vac", { nome: "Vacina aftosa", unidade: "dose", minimo: 10, grupo: "sanidade" });
  add("formulacoes", "proteico-ddg", { nome: "Proteico-energético recria (DDG + núcleo)", tipo: "proteico", ingredientes: [{ nome: "DDG", pct: 95, preco: 0 }, { nome: "Núcleo mineral", pct: 5, preco: 0 }] });
  add("formulacoes", "tip-milho", { nome: "TIP milho DDG", tipo: "tip", ingredientes: [{ nome: "Milho", pct: 77, preco: 1.2 }, { nome: "DDG", pct: 20, preco: 0 }, { nome: "Núcleo mineral", pct: 3, preco: 0 }] });
  add("estoque_movs", "e1", { tipo: "entrada", insumoId: "ddg", data: ant + "-05", qtd: 30, valor: 45000 });
  add("estoque_movs", "e2", { tipo: "entrada", insumoId: "nuc", data: ant + "-05", qtd: 10, valor: 900 });
  add("estoque_movs", "f1", { tipo: "saida", fornecimento: true, insumoId: "mix", data: hoje, qtd: 500, dias: 7, fase: "recria", lote: "garrotes", cab: 50, peso: 280 });
  add("estoque_movs", "f2", { tipo: "saida", fornecimento: true, continuo: true, kgDia: 350, kgUnC: 1, qtd: 0, dias: 0, insumoId: "mix", data: ant + "-15", fase: "recria", lote: "Garrotes", cab: 50, peso: 280 });
  add("estacoes", "es1", { nome: "Estação teste", dataDG: ant + "-01", cats: { pluriparas: { expostas: 100, prenhes: 84 } }, femeas18: 125, areaCria: 100, iatfExpostas: 100, iatfPrenhes: 50, doses: 100, nascidosVivos: 80, desmMachos: 40, desmFemeas: 38, pesoDesmMachos: 200, pesoDesmFemeas: 185, pesoVacas: 420 });
  add("engorda", "l1", { nome: "Lote teste", sistema: "semi", cab: 28, dataEntrada: ant + "-01", pesoEntrada: 450, aquisicao: 6000, nutricaoDia: 8, operacionalDia: 2, dataSaida: hoje, pesoSaida: 560, carcaca: 300, precoVenda: 300 });
  add("engorda", "l2", { nome: "garrotes", sistema: "semi", cab: 50, dataEntrada: ant + "-01", pesoEntrada: 250, aquisicao: 3000, formulacaoId: "proteico-ddg", consumoPV: 0.7, maoMes: 1500, operacionalDia: 0.5, somaPasto: true });
  add("adaptacoes", "ad1", { nome: "Garrotes", tipo: "proteico", fase: "recria", inicio: hoje, cab: 50, peso: 280 });

  const f = document.querySelector("#authForm"); f.email.value = "teste@teste.test"; f.senha.value = "segredo1"; f.requestSubmit(); await w(3500);
  const out = { vazias: [], vistas: 0 };
  const abas = () => [...new Set([...document.querySelectorAll("[data-tab]")].map((b) => b.dataset.tab).filter(Boolean))];
  const partes = ["", "sede", "sh", "a1", "a2"];
  for (const p of partes) {
    if (p === "a1" || p === "a2") document.querySelector("[data-arrtoggle]")?.click(), await w(200);
    const b = document.querySelector(`#retbar [data-ret="${p}"], [data-ret="${p}"]`); b?.click(); await w(400);
    for (const a of abas()) {
      document.querySelector(`[data-tab="${a}"]`)?.click(); await w(350);
      const v = document.querySelector("#v-" + a); out.vistas++;
      if (!v || v.innerHTML.trim().length < 80) out.vazias.push(`${a} (parte "${p || "fazenda toda"}")`);
      for (const e of [...(v?.querySelectorAll("[data-entry]") || [])].map((x) => x.dataset.entry)) { document.querySelector(`#v-${a} [data-entry="${e}"]`)?.click(); await w(150); }
    }
  }
  // diária: troca o mês; fechamento: troca o mês e usa o "+ somar"
  document.querySelector('[data-ret=""]')?.click(); await w(300);
  document.querySelector('[data-tab="custos"]')?.click(); await w(400);
  const s = document.querySelector("#diaMes"); if (s) { s.value = s.options[0].value; s.dispatchEvent(new Event("change", { bubbles: true })); await w(400); } else out.vazias.push("quadro da diária não apareceu");
  // lotação: "hoje" (último fechamento) e "média" (período); resultado/ha com a linha terra × Selic
  document.querySelector('[data-tab="painel"]')?.click(); await w(400);
  const ini = document.querySelector("#v-painel")?.textContent || "";
  if (!/Lotação hoje/.test(ini)) out.vazias.push("Painel: não escreveu 'Lotação hoje'");
  if (!/Lotação média/.test(ini) || !/terra × Selic R\$/.test(ini)) out.vazias.push("Painel: faltou 'Lotação média' ou a linha terra × Selic");
  if (!/Carne por hectare ao ano/.test(ini) || !/Pirâmide da pecuária brasileira/.test(ini) || !/Sua fazenda/.test(ini)) out.vazias.push("Painel: faltou carne/ha ou a pirâmide da ABIEC com a fazenda");
  if (!/Fazenda × agricultura no MT/.test(ini) || !/Soja \+ milho safrinha/.test(ini) || !/(Faltam R\$|já rende R\$)/.test(ini)) out.vazias.push("Painel: faltou o quadro Fazenda × soja com a fazenda");
  out.soja = (ini.match(/Fazenda × agricultura no MT[\s\S]{0,700}/) || [""])[0].replace(/\s+/g, " ");
  // frase dos sócios: no topo da tela Início, e só nela
  document.querySelector('[data-tab="inicio"]')?.click(); await w(400);
  { const lema = document.querySelector("#bandLema"); if (!lema || lema.hidden || !/Sonhos precisam ter estratégia, planejamento, processos e time/.test(lema.textContent)) out.vazias.push("Início: a frase do topo não apareceu"); }
  document.querySelector('[data-tab="painel"]')?.click(); await w(300);
  if (!document.querySelector("#bandLema")?.hidden) out.vazias.push("Painel: a frase do topo apareceu fora do Início");
  // fechamento incompleto: o mês sem uma parte fica marcado (com o nome dela) e fora das contas de período
  { document.querySelector('[data-tab="rebanho"]')?.click(); await w(400);
    if (!/falta Retiro B/.test(document.querySelector("#v-rebanho")?.textContent || "")) out.vazias.push("Rebanho: a lista de fechamentos não mostrou 'falta Retiro B'");
    if (/falta Retiro C|sem Retiro C|Retiro C e /.test(document.querySelector("#v-rebanho")?.textContent || "")) out.vazias.push("Rebanho: cobrou fechamento do Retiro C, que está zerado (fechamento com 0 cabeças)");
    document.querySelector('[data-tab="painel"]')?.click(); await w(300); document.querySelector('#v-painel [data-per="12m"]')?.click(); await w(400);
    const pn = document.querySelector("#v-painel")?.textContent || "";
    if (!/Fechamento incompleto: [^ ]+ sem Retiro B/.test(pn)) out.vazias.push("Painel: faltou o aviso de fechamento incompleto do Retiro B");
    if (!/estoque inicial em/.test(pn)) out.vazias.push("Painel: o mês incompleto derrubou o período inteiro"); }
  // custo fixo só com custeio: o investimento de R$ 30.000 aparece em linha própria e não entra no fixo (custeio do teste ≤ R$ 11.500)
  { const num = (nome) => { const l = [...document.querySelectorAll("#v-painel *")].filter((e) => e.textContent.trim().startsWith(nome) && /\/cab\/mês/.test(e.textContent)).pop();
      const m = (l?.textContent || "").match(/R\$\s*([\d.]+,\d\d)\/cab\/mês/); return m ? +m[1].replace(/\./g, "").replace(",", ".") : NaN; };
    const fx = num("Custo fixo"), iv = num("Investimento"); out.fixo = [fx, iv];
    if (!(iv > 0) || !(fx > 0) || fx / iv > 0.4) out.vazias.push("Painel: o investimento entrou no custo fixo ou sumiu (fixo " + fx + ", investimento " + iv + ")"); }
  // metas do livro: GMD, 4% da terra, dívida e juros no Painel; reprodução na aba Cria (100/125 = 80%; 15.030 kg ÷ 100 ha = 150; 4/84 = 4,8%)
  { const pn = document.querySelector("#v-painel")?.textContent || "";
    for (const t of ["meta acima de 0,453", "= R$ 1.400/ha", "Dívida sobre o valor do rebanho", "Juros sobre o desembolso"]) if (!pn.replace(/\u00a0/g, " ").includes(t)) out.vazias.push("Painel: faltou '" + t + "'");
    out.livro = (pn.match(/GMD global.{0,90}|Resultado sobre o valor da terra.{0,130}|Dívida sobre o valor.{0,150}|Juros sobre o des.{0,150}/g) || []);
    document.querySelector('[data-tab="cria"]')?.click(); await w(400);
    const ci = [...document.querySelectorAll("#v-cria .ind")], v = (n) => ci.find((e) => e.querySelector(".t")?.textContent === n)?.querySelector(".v"); out.cria = {};
    for (const [n, val, cls] of [["Aproveitamento de fêmeas", "80%", "neg"], ["Kg desmamados por hectare", "150 kg/ha", "pos"], ["Fertilidade na IATF", "50", "neg"], ["Doses por prenhez", "2,00", "neg"], ["Perda pré-parto", "4,8", "neg"]]) {
      const el = v(n); out.cria[n] = el && el.textContent + " " + el.className; if (!el || !el.textContent.startsWith(val) || !el.classList.contains(cls)) out.vazias.push("Cria: " + n + " saiu '" + (el ? el.textContent + " " + el.className : "nada") + "', esperado " + val); }
    document.querySelector('[data-tab="relatorios"]')?.click(); await w(400);
    for (const [f, g] of [["cria", "0,367"], ["engorda", "0,668"], ["total", "0,453"]]) { document.querySelector('#v-relatorios [data-relfase="' + f + '"]')?.click(); await w(300);
      if (!(document.querySelector("#v-relatorios")?.textContent || "").includes("livro ≥ " + g)) out.vazias.push("Metas (" + f + "): faltou GMD " + g); } }
  // engorda: lote com formulação mostra a diária calculada e a simulação; o formulário tem os campos novos
  document.querySelector('[data-tab="engorda"]')?.click(); await w(400);
  const card = [...document.querySelectorAll("#v-engorda article.card")].find((c) => c.querySelector("h3")?.textContent === "garrotes");
  if (!card || !/Diária: R/.test(card.textContent) || !/Simular o consumo/.test(card.textContent)) out.vazias.push("diária calculada do lote de engorda não apareceu");
  if (!card || !/dieta da Suplementação: 350 kg\/dia/.test(card.textContent) || !/7,00 kg\/cab\/dia/.test(card.textContent)) out.vazias.push("diária do lote não seguiu a dieta da Suplementação (350 kg ÷ 50 = 7 kg)");
  document.querySelector('#v-engorda [data-open="lote"][data-edit="l2"]')?.click(); await w(400);
  const fm = document.querySelector('form [name="consumoPV"]'); if (!fm || fm.value !== "0.7") out.vazias.push("formulário do lote sem o consumo em % do PV");
  // Suplementação → Lançar fornecimento: lote logo abaixo da parte, formulações na lista, quantidade em kg com a batida
  document.querySelector('[data-ret="sede"]')?.click(); await w(300);
  document.querySelector('[data-tab="suplementacao"]')?.click(); await w(400);
  document.querySelector('#v-suplementacao [data-entry="fornecimento"]')?.click(); await w(300);
  const ff = document.querySelector('#v-suplementacao form[data-kind="fornecimento"]');
  if (!ff) out.vazias.push("formulário de fornecimento não abriu");
  else {
    const nomes = [...ff.querySelectorAll("[name]")].map((x) => x.name).filter((x) => x !== "retiro");
    if (nomes[0] !== "lote") out.vazias.push("fornecimento: o lote não é o 1º campo depois da parte (" + nomes.slice(0, 3) + ")");
    if (![...ff.insumoId.options].some((o) => o.value === "form:tip-milho")) out.vazias.push("fornecimento: formulação sem produto não aparece na lista");
    ff.lote.value = "garrotes"; ff.lote.dispatchEvent(new Event("change", { bubbles: true })); await w(100);
    if (ff.insumoId.value !== "mix" || ff.cab.value !== "50") out.vazias.push("fornecimento: escolher o lote não repetiu o último trato");
    if (ff.dias) out.vazias.push("fornecimento: ainda tem o campo de dias");
    // dieta do lote: 140 kg/dia há 10 dias, depois muda para 180 kg/dia há 4 dias → a primeira fecha com 6 dias, a segunda segue até hoje
    const dAtras = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
    ff.lote.value = "Engorda teste"; ff.lote.dispatchEvent(new Event("change", { bubbles: true }));
    ff.insumoId.value = "form:tip-milho"; ff.kgDia.value = "1000"; ff.cab.value = "18"; ff.peso.value = "480"; ff.dispatchEvent(new Event("input", { bubbles: true })); await w(100);
    const cx = document.querySelector("#calc")?.textContent || "";
    if (!/Batida de 1\.000 kg por dia/.test(cx) || !/770/.test(cx)) out.vazias.push("fornecimento: batida não apareceu (" + cx.slice(0, 120) + ")");
    ff.kgDia.value = "140"; ff.data.value = dAtras(10);
    const n0 = T.insumos.length; ff.requestSubmit(); await w(800);
    const novo = T.insumos.slice(n0).find((x) => x.dados.formulacaoId === "tip-milho");
    if (!novo) out.vazias.push("fornecimento: não gravou a formulação como produto");
    const f2 = document.querySelector('#v-suplementacao form[data-kind="fornecimento"]');
    if (!f2) out.vazias.push("fornecimento: formulário sumiu depois de salvar");
    else {
      f2.lote.value = "Engorda teste"; f2.lote.dispatchEvent(new Event("change", { bubbles: true })); await w(100);
      if (!/140 kg por dia/.test(document.querySelector("#dietaInfo")?.textContent || "")) out.vazias.push("fornecimento: não mostrou a dieta atual do lote");
      f2.kgDia.value = "180"; f2.data.value = dAtras(4); f2.requestSubmit(); await w(800);
      const D = T.estoque_movs.filter((x) => x.dados.continuo && x.dados.lote === "Engorda teste").map((x) => x.dados).sort((a, b) => (a.data < b.data ? -1 : 1));
      if (D.length !== 2 || D[0].fim !== dAtras(4) || D[0].dias !== 6 || D[0].qtd !== 840 || D[1].fim || D[1].kgDia !== 180) out.vazias.push("fornecimento: mudar a dieta não fechou a anterior certo " + JSON.stringify(D.map((x) => [x.data, x.fim, x.dias, x.qtd, x.kgDia])));
      const li = [...document.querySelectorAll("#v-suplementacao .item")].find((x) => /Dieta 180 kg\/dia/.test(x.textContent));
      if (!li || !/hoje \(segue\)/.test(li.textContent) || !/× 5 dias/.test(li.textContent) || !/900 kg/.test(li.textContent)) out.vazias.push("fornecimento: dieta aberta não contou até hoje " + (li?.textContent || "").slice(0, 160));
      if (!document.querySelector("#v-suplementacao [data-dieta]")) out.vazias.push("fornecimento: cartão do lote sem o botão Mudar a dieta");
    }
  }
  // Ajustes e estação: os campos novos gravam (em branco fica em branco, não vira zero) e os antigos continuam
  { document.querySelector('[data-ret=""]')?.click(); await w(300);
    const aba = abas().find((x) => { document.querySelector('[data-tab="' + x + '"]')?.click(); return document.querySelector("#v-" + x + " #cfg"); }); await w(300);
    const c = document.querySelector("#cfg");
    if (!c || !c.divida || c.divida.value !== "100000") out.vazias.push("Ajustes: campo da dívida não apareceu preenchido (" + aba + ")");
    else { c.divida.value = "250000"; c.jurosAno.value = ""; c.requestSubmit(); await w(900); const d = T.config[0].dados;
      if (d.divida !== 250000 || d.jurosAno !== "" || d.valorTerra !== 35000 || d.area !== 400) out.vazias.push("Ajustes: não gravou certo " + JSON.stringify([d.divida, d.jurosAno, d.valorTerra, d.area])); }
    document.querySelector('[data-tab="cria"]')?.click(); await w(400);
    document.querySelector('#v-cria [data-open="estacao"][data-edit="es1"]')?.click(); await w(400);
    const e = document.querySelector('form[data-kind="estacao"]');
    if (!e || e.femeas18?.value !== "125") out.vazias.push("Estação: formulário sem as fêmeas acima de 18 meses");
    else { e.femeas18.value = "110"; e.areaCria.value = "80"; e.requestSubmit(); await w(900); const d = T.estacoes[0].dados;
      if (d.femeas18 !== 110 || d.areaCria !== 80 || d.nascidosVivos !== 80) out.vazias.push("Estação: não gravou certo " + JSON.stringify(d)); } }
  return out;
});

await espera(500);
const ruins = [...(relatorio?.vazias || []).map((x) => "aba em branco: " + x), ...[...new Set(erros)].map((x) => "erro: " + x)];
if (!relatorio) ruins.push("o teste não terminou");
if (ruins.length) {
  console.error(`\n✗ checar-app: ${ruins.length} problema(s) — NÃO publique assim:\n  - ` + ruins.slice(0, 15).join("\n  - "));
  fim(1);
} else {
  if (process.env.MOSTRA_SOJA) console.log(relatorio.soja, relatorio.fixo, relatorio.livro, relatorio.cria);
  console.log(`✓ checar-app: ${relatorio.vistas} telas abertas (todas as abas em 5 partes da fazenda), nenhum erro.`);
  fim(0);
}
