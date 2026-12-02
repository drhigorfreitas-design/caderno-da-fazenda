// Atualiza cotacoes.json daqui do computador (mesma lógica de scripts/atualizar_cotacoes.py),
// para quando o robô do GitHub não consegue ler o Notícias Agrícolas. Uso: node scripts/cotacoes_manual.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SAIDA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "cotacoes.json");
const BASE = "https://www.noticiasagricolas.com.br/cotacoes/";
const F = {
  boi: "boi-gordo/boi-gordo-b3-prego-regular", milho: "milho/milho-b3-prego-regular",
  desmama: "boi-gordo/macho-nelore-desmama-8-meses", bezerro: "boi-gordo/macho-nelore-bezerro-12-meses",
  garrote: "boi-gordo/macho-nelore-garrote-18-meses", magro: "boi-gordo/macho-nelore-boi-magro",
  f_desmama: "boi-gordo/femea-nelore-desmama-8-meses", f_bezerra: "boi-gordo/bezerra-nelore-femea-12-meses",
  f_novilha: "boi-gordo/femea-nelore-novilha-18-meses", f_vaca: "boi-gordo/femea-nelore-vaca-boiadeira",
};
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const ABREV = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const baixar = async (u) => { const r = await fetch(BASE + u, { headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "pt-BR" } }); if (!r.ok) throw new Error("HTTP " + r.status + " " + u); return r.text(); };
const txt = (s) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const tabelas = (html) => [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((t) => [...t[0].matchAll(/<tr[\s\S]*?<\/tr>/g)].map((r) => [...r[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => txt(c[1]))).filter((r) => r.length));
const num = (s) => { s = (s || "").replace(/[^\d,.\-]/g, ""); if (!s || "-.,".includes(s)) return null; return parseFloat(s.replace(/\./g, "").replace(",", ".")); };
const dataBr = (s) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ""); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const dataPag = (html) => { const t = txt(html); const m = /[Ff]echamento[^0-9]{0,20}(\d{2}\/\d{2}\/\d{4})/.exec(t) || /(\d{2}\/\d{2}\/\d{4})/.exec(t); return m ? dataBr(m[1]) : null; };
const agora = new Date(Date.now() - 3 * 3600e3); // horário de Brasília
const hoje = [agora.getUTCFullYear(), agora.getUTCMonth() + 1];
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1];
const rot = (a, m) => `${ABREV[m - 1]}/${String(a).slice(2)}`;

async function futuros(u) {
  const html = await baixar(u); const out = [];
  for (const t of tabelas(html)) {
    for (const r of t) { const m = new RegExp("^\\s*(" + MESES.join("|") + ")\\s*/\\s*(\\d{4})\\s*$", "i").exec(r[0]);
      if (m && r.length >= 2) { const p = num(r[1]); if (p) out.push([+m[2], MESES.indexOf(m[1].toLowerCase()) + 1, p, num(r[2]) || 0]); } }
    if (out.length) break;
  }
  return [out.sort(cmp), dataPag(html) || agora.toISOString().slice(0, 10)];
}
// boi e milho: direto da B3 (mesma lógica do .py): ajuste do pregão anterior
async function futurosB3(cod, ant) {
  const r = await fetch("https://cotacao.b3.com.br/mds/api/v1/DerivativeQuotation/" + cod, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error("HTTP " + r.status + " B3 " + cod); const j = await r.json();
  const d = new Date(j.Msg.dtTm.slice(0, 10) + "T12:00:00Z"); // depois das 18h a B3 já mostra o ajuste do dia
  if (!(+j.Msg.dtTm.slice(11, 13) >= 18 && ![0, 6].includes(d.getUTCDay()))) do d.setUTCDate(d.getUTCDate() - 1); while ([0, 6].includes(d.getUTCDay()));
  const data = d.toISOString().slice(0, 10), velho = Object.fromEntries((ant?.v || []).map((x) => [x[0], x])), vd = ant?.data; const out = [];
  for (const s of j.Scty || []) { if (s.mkt?.cd !== "FUT") continue; const p = s.SctyQtn?.prvsDayAdjstmntPric, venc = s.asset?.AsstSummry?.mtrtyCode || "";
    if (!p || venc.length < 7) continue; const a = +venc.slice(0, 4), m = +venc.slice(5, 7), rr = rot(a, m);
    const v = velho[rr] && vd && vd < data && velho[rr][1] ? Math.round((p / velho[rr][1] - 1) * 10000) / 100 : velho[rr] && vd === data ? velho[rr][2] : 0;
    out.push([a, m, +p, v]); }
  return [out.sort(cmp), data];
}
async function boi() {
  const [c, data] = await futurosB3("BGI", atual.boi); let spot = (c.find((x) => cmp(x, hoje) === 0) || [])[2] ?? null;
  const prox = c.filter((x) => cmp(x, hoje) > 0).slice(0, 4);
  if (prox.length < 4 || !prox.every((x) => x[2] > 200 && x[2] < 800)) throw new Error("boi: contratos insuficientes");
  if (spot == null) spot = prox[0][2];
  return { data, spot, v: prox.map((x) => [rot(x[0], x[1]), x[2], x[3]]), fonte: "B3" };
}
async function milho() {
  const [c, data] = await futurosB3("CCM", atual.milho); const prox = c.filter((x) => cmp(x, hoje) >= 0).slice(0, 4);
  if (prox.length < 4 || !prox.every((x) => x[2] > 20 && x[2] < 200)) throw new Error("milho: contratos insuficientes");
  return { data, v: prox.map((x) => [rot(x[0], x[1]), x[2], x[3]]), fonte: "B3" };
}
async function reposicao(ch) {
  const html = await baixar(F[ch]);
  for (const t of tabelas(html)) for (const r of t) { const i = r.map((c) => c.trim()).indexOf("MT");
    if (i >= 0) { const cab = r.length > i + 1 ? num(r[i + 1]) : null, d = dataBr(r[0]) || dataPag(html); if (cab && cab > 1500 && cab < 12000 && d) return [cab, d]; } }
  throw new Error("reposição " + ch + ": linha de MT não encontrada");
}
const REPO = [["desmama", "Desmama", "8 meses", 195, 6.5], ["bezerro", "Bezerro", "12 meses", 240, 8], ["garrote", "Garrote", "18 meses", 300, 10], ["magro", "Boi magro", "", 375, 12.5]];
const REPO_F = [["f_desmama", "Desmama", "8 meses", 180, 6], ["f_bezerra", "Bezerra", "12 meses", 210, 7], ["f_novilha", "Novilha", "18 meses", 270, 9], ["f_vaca", "Vaca boiadeira", "", 330, 11]];

const atual = JSON.parse(fs.readFileSync(SAIDA, "utf8")); const erros = [];
for (const [k, fn] of [["boi", boi], ["milho", milho]]) { try { atual[k] = await fn(); } catch (e) { erros.push(k + ": " + e.message); } }
for (const [k, lista] of [["reposicao", REPO], ["reposicao_femea", REPO_F]]) {
  const antigo = Object.fromEntries((atual[k]?.v || []).map((x) => [x[0], x])); const linhas = [];
  for (const [ch, nome, idade, kg, arr] of lista) { try { const [cab, d] = await reposicao(ch); linhas.push([nome, idade, kg, arr, cab, d]); } catch (e) { erros.push(e.message); if (antigo[nome]) linhas.push(antigo[nome]); } }
  if (linhas.length === 4) atual[k] = { uf: "MT", v: linhas };
}
try {
  const spot = +atual.boi.spot, mi = +atual.milho.v[0][1], rep = atual.reposicao.v, desm = rep.find((x) => x[0] === "Desmama"), magro = rep.find((x) => x[0] === "Boi magro");
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const hist = atual.trocas || {}; hist[agora.toISOString().slice(0, 10)] = [r3(spot / mi), r3(18 * spot / desm[4]), r3(18 * spot / magro[4]), Math.round((desm[4] / desm[3] / spot - 1) * 10000) / 100];
  atual.trocas = Object.fromEntries(Object.entries(hist).sort().slice(-400));
} catch (e) { erros.push("trocas: " + e.message); }
atual.atualizado = new Date().toISOString().replace(/\.\d+Z$/, "Z");
if (erros.length) atual.erros = { em: atual.atualizado, lista: erros }; else delete atual.erros;
fs.writeFileSync(SAIDA, JSON.stringify(atual, null, 1));
console.log(erros.length ? "ERROS: " + erros.join(" | ") : "ok");
console.log("boi", JSON.stringify(atual.boi)); console.log("milho", JSON.stringify(atual.milho));
console.log("reposicao", JSON.stringify(atual.reposicao.v)); console.log("femea", JSON.stringify(atual.reposicao_femea.v));
