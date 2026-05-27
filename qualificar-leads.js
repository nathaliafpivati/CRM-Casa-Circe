#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// qualificar-leads.js — Casa Circe CRM
// Qualificação em lote via Claude Code (sem chave de API — usa sua sessão ativa)
// ─────────────────────────────────────────────────────────────────────────────
//
// PASSO 1 — Exporte os leads do CRM:
//   Abra o CRM no Chrome. Aperte F12, clique na aba "Console".
//   Cole o comando abaixo e aperte Enter:
//     copy(localStorage.getItem("casacirce-leads"))
//   Abra o Bloco de Notas, cole (Ctrl+V) e salve como:
//     leads-exportados.json   (nesta mesma pasta casa-circe-crm)
//
// PASSO 2 — Rode o script no terminal:
//   node qualificar-leads.js
//
//   O terminal vai mostrar o progresso lead por lead.
//   Se precisar parar, feche o terminal — pode rodar de novo e ele retoma
//   de onde parou (o progresso fica salvo em qualificacao-checkpoint.json).
//
// PASSO 3 — Importe os resultados de volta no CRM:
//   Quando terminar, o script gera "leads-qualificados.json" nesta pasta.
//   Abra o CRM no Chrome, aperte F12 → Console, e cole:
//     fetch('/leads-qualificados.json')
//   Não funcionar? Use o método manual:
//     1. Abra "leads-qualificados.json" no Bloco de Notas
//     2. Selecione tudo (Ctrl+A) e copie (Ctrl+C)
//     3. No console do CRM, cole e aperte Enter:
//          localStorage.setItem("casacirce-leads", '<cole aqui>'); location.reload();
//
// ─────────────────────────────────────────────────────────────────────────────

"use strict";
const fs          = require("fs");
const path        = require("path");
const { spawnSync } = require("child_process");

// ─── CAMINHOS ────────────────────────────────────────────────────────────────
const BASE         = path.dirname(require.main ? require.main.filename : __filename);
const INPUT_FILE   = path.join(BASE, "leads-exportados.json");
const OUTPUT_FILE  = path.join(BASE, "leads-qualificados.json");
const CHECKPOINT   = path.join(BASE, "qualificacao-checkpoint.json");

// ─── CÁLCULO DE SCORE (idêntico ao App.jsx) ───────────────────────────────
function calcScore(lead) {
  let s = 0;
  const roles = ["CEO","Founder","CMO","COO","Sócio","Diretor","VP"];
  if (roles.some(r => (lead.cargo || "").toLowerCase().includes(r.toLowerCase()))) s += 3;
  if (["R$ 5M–20M", "R$ 20M–100M"].includes(lead.faturamento)) s += 2;
  if (lead.setor && lead.setor !== "Outro") s += 2;
  if (lead.segmento && lead.segmento !== "Indefinido") s += 2;
  if (lead.conexao === "Ambas") s += 1;
  return s;
}

// ─── TENSÕES PADRÃO POR SEGMENTO ─────────────────────────────────────────
const TENSIONS = {
  "D2C em platô":  "Entre a mídia paga que escalou e a saturação que mata o próximo ciclo de crescimento.",
  "Em transição":  "Entre a velocidade que trouxe até aqui e a estrutura que o próximo estágio exige.",
  "Serviços":      "Entre a entrega excelente que fideliza e a comunicação que não comunica o valor real.",
  "Familiar":      "Entre a identidade que construiu e a profissionalização que o mercado exige.",
  "Indefinido":    "",
};

// ─── CHAMA O CLAUDE CODE CLI ──────────────────────────────────────────────
function chamarClaude(prompt) {
  const result = spawnSync("claude", ["-p", prompt, "--output-format", "text"], {
    encoding: "utf-8",
    timeout: 90_000,   // 90 segundos por lead
    shell: true,       // necessário no Windows
  });

  if (result.error) {
    throw new Error(
      "Não foi possível chamar o Claude Code. Certifique-se de que está logado " +
      "e que o comando 'claude' funciona no terminal. Erro: " + result.error.message
    );
  }

  if (result.status !== 0) {
    const detalhe = (result.stderr || "").slice(0, 200) || "status " + result.status;
    throw new Error("Claude retornou erro: " + detalhe);
  }

  return (result.stdout || "").trim();
}

// ─── QUALIFICA UM LEAD ────────────────────────────────────────────────────
function qualificarLead(lead) {
  const prompt =
    "Você é analista estratégico da Casa Circe — consultoria de estratégia de marca " +
    "e marketing digital focada em PMEs D2C com faturamento entre R$5M e R$100M. " +
    "Responda SOMENTE com JSON válido, sem markdown, sem texto antes ou depois.\n\n" +
    "Analise este lead do LinkedIn:\n" +
    "Nome: " + lead.nome + "\n" +
    "Cargo: " + lead.cargo + "\n" +
    "Empresa: " + lead.empresa + "\n" +
    "Setor informado: " + lead.setor + "\n\n" +
    'Retorne exatamente neste formato:\n' +
    '{"segmento":"D2C em platô" ou "Em transição" ou "Serviços" ou "Familiar" ou "Indefinido",' +
    '"setor":"Beleza" ou "SaaS" ou "D2C" ou "Serviços" ou "Saúde" ou "Tecnologia" ou "Varejo" ou "Outro",' +
    '"faturamento":"< R$ 5M" ou "R$ 5M–20M" ou "R$ 20M–100M" ou "> R$ 100M",' +
    '"tensao":"hipótese específica em 1 frase descrevendo a tensão central deste perfil",' +
    '"fitRationale":"justificativa em 2 linhas sobre o fit com a Casa Circe"}';

  const texto = chamarClaude(prompt);

  // Remover possível markdown residual (```json ... ```)
  const limpo = texto
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  // Extrair o primeiro objeto JSON encontrado no texto
  const match = limpo.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Resposta não contém JSON válido: " + texto.slice(0, 100));

  return JSON.parse(match[0]);
}

// ─── SALVA SAÍDA E MOSTRA INSTRUÇÕES ─────────────────────────────────────
function gerarSaida(todos, checkpoint) {
  const resultado = todos.map(lead => {
    if (!checkpoint[lead.id]) return lead;

    const q = checkpoint[lead.id];
    const atualizado = {
      ...lead,
      segmento:    q.segmento    || lead.segmento,
      setor:       q.setor       || lead.setor,
      faturamento: q.faturamento || lead.faturamento,
      tensao:      q.tensao      || TENSIONS[q.segmento] || lead.tensao || "",
      estagio:     q.estagio,
    };
    atualizado.score = calcScore(atualizado);
    return atualizado;
  });

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(resultado), "utf-8");

  const qualificados = resultado.filter(l => l.estagio >= 2 && checkpoint[l.id]).length;

  console.log("\n─────────────────────────────────────────");
  console.log("✓ Arquivo salvo: leads-qualificados.json");
  console.log("  " + qualificados + " leads qualificados no total.");
  console.log("\nCOMO IMPORTAR DE VOLTA NO CRM:");
  console.log("─────────────────────────────────────────");
  console.log("  1. Abra o CRM no Chrome (localhost:5173)");
  console.log("  2. Aperte F12 → aba Console");
  console.log("  3. Selecione todo o conteúdo de leads-qualificados.json");
  console.log("     (abra no Bloco de Notas → Ctrl+A → Ctrl+C)");
  console.log("  4. No console, digite:");
  console.log("       localStorage.setItem(\"casacirce-leads\", `");
  console.log("     Cole o conteúdo copiado, feche com ` + `); location.reload()`");
  console.log("\n  Dica: copie e cole o bloco inteiro de uma vez:\n");
  console.log("    localStorage.setItem(\"casacirce-leads\", JSON.stringify(<conteúdo do arquivo>)); location.reload();\n");
}

// ─── MAIN ─────────────────────────────────────────────────────────────────
function main() {
  console.log("\n◎ Casa Circe — Qualificação de Leads em Lote");
  console.log("==============================================");

  // 1. Verificar arquivo de entrada
  if (!fs.existsSync(INPUT_FILE)) {
    console.error("\n❌ Arquivo de entrada não encontrado.");
    console.error("   Esperado em: " + INPUT_FILE);
    console.error("\nPASSO 1 — Como exportar os leads:");
    console.error("  1. Abra o CRM no Chrome");
    console.error("  2. Aperte F12 → aba Console");
    console.error('  3. Cole: copy(localStorage.getItem("casacirce-leads"))');
    console.error("  4. Abra o Bloco de Notas, cole (Ctrl+V)");
    console.error('  5. Salve como "leads-exportados.json" nesta pasta\n');
    process.exit(1);
  }

  // 2. Ler leads
  let todos;
  try {
    const conteudo = fs.readFileSync(INPUT_FILE, "utf-8");
    todos = JSON.parse(conteudo);
  } catch (e) {
    console.error("\n❌ Erro ao ler leads-exportados.json: " + e.message);
    console.error("   Verifique se o arquivo é um JSON válido.\n");
    process.exit(1);
  }

  if (!Array.isArray(todos) || todos.length === 0) {
    console.error("\n❌ O arquivo não contém leads (deve ser um array JSON).\n");
    process.exit(1);
  }

  // 3. Carregar checkpoint (retomada)
  let checkpoint = {};
  if (fs.existsSync(CHECKPOINT)) {
    try {
      checkpoint = JSON.parse(fs.readFileSync(CHECKPOINT, "utf-8"));
      const jaFeitos = Object.keys(checkpoint).length;
      if (jaFeitos > 0) {
        console.log("\n  Retomando de onde parou: " + jaFeitos + " leads já qualificados.");
      }
    } catch {
      console.log("  (checkpoint corrompido, começando do zero)");
      checkpoint = {};
    }
  }

  // 4. Montar fila
  const totalEstagio0  = todos.filter(l => l.estagio === 0).length;
  const jaQualificados = todos.filter(l => l.estagio === 0 && checkpoint[l.id]).length;
  const fila           = todos.filter(l => l.estagio === 0 && !checkpoint[l.id]);

  console.log("\n  Total de leads:            " + todos.length);
  console.log("  No estágio Importado (0):  " + totalEstagio0);
  console.log("  Já qualificados:           " + jaQualificados);
  console.log("  Faltam qualificar:         " + fila.length);
  console.log("─────────────────────────────────────────");

  if (fila.length === 0) {
    console.log("\n✓ Todos os leads já foram qualificados.");
    gerarSaida(todos, checkpoint);
    return;
  }

  // 5. Processar fila
  let erros = 0;
  const inicio = Date.now();

  for (let i = 0; i < fila.length; i++) {
    const lead          = fila[i];
    const numAtual      = jaQualificados + i + 1;
    const pct           = Math.round((numAtual / totalEstagio0) * 100).toString().padStart(3);
    const nome          = (lead.nome || "—").slice(0, 30).padEnd(30);
    const cargo         = (lead.cargo || "—").slice(0, 20);
    const empresa       = (lead.empresa || "—").slice(0, 20);

    process.stdout.write(
      "[" + numAtual + "/" + totalEstagio0 + "] " + pct + "% · " +
      nome + " — " + cargo + " @ " + empresa + "\n         → "
    );

    try {
      const parsed = qualificarLead(lead);

      checkpoint[lead.id] = {
        segmento:     parsed.segmento     || lead.segmento,
        setor:        parsed.setor        || lead.setor,
        faturamento:  parsed.faturamento  || lead.faturamento,
        tensao:       parsed.tensao       || TENSIONS[parsed.segmento] || "",
        fitRationale: parsed.fitRationale || "",
        estagio:      Math.max(lead.estagio, 2),
      };

      // Salvar checkpoint após cada lead (para retomada)
      fs.writeFileSync(CHECKPOINT, JSON.stringify(checkpoint), "utf-8");

      const seg = (parsed.segmento || "?").slice(0, 18);
      const fat = (parsed.faturamento || "?");
      process.stdout.write("✓  " + seg + " · " + fat + "\n");

    } catch (e) {
      erros++;
      process.stdout.write("✗  Erro: " + (e.message || "").slice(0, 70) + "\n");
    }

    // Estimativa de tempo restante (a cada 10 leads)
    if ((i + 1) % 10 === 0 && i > 0) {
      const decorrido   = (Date.now() - inicio) / 1000;
      const porLead     = decorrido / (i + 1);
      const restantes   = fila.length - (i + 1);
      const estimativa  = Math.round(porLead * restantes / 60);
      console.log("         ↳ ~" + estimativa + " min restantes");
    }
  }

  // 6. Resumo
  console.log("\n─────────────────────────────────────────");
  console.log("Concluído: " + (fila.length - erros) + " qualificados · " + erros + " erros");
  if (erros > 0) {
    console.log("  Leads com erro ficaram sem qualificação.");
    console.log("  Rode o script de novo para tentar novamente.");
  }

  gerarSaida(todos, checkpoint);
}

main();
