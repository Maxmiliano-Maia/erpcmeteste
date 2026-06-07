import { db } from "./firebase.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

export async function gerarRelatorioLotes() {
  const snap = await get(ref(db, "materiais"));
  const materiais = snap.val() || {};
  
  const hoje = new Date();
  const lotesVencendo = [];
  const lotesVencidos = [];
  const estoqueAtual = [];
  
  for (let id in materiais) {
    const m = materiais[id];
    if (m.status === "arsenal" && m.lote && m.lote !== "SEM LOTE") {
      const dataValidade = m.dataValidade ? new Date(m.dataValidade) : null;
      const diasRestantes = dataValidade ? Math.ceil((dataValidade - hoje) / (1000 * 60 * 60 * 24)) : null;
      
      const item = {
        id: id,
        lote: m.lote,
        descricao: m.descricao,
        quantidade: m.quantidade || 1,
        dataValidade: m.dataValidadeFormatada || "Não informada",
        diasRestantes: diasRestantes,
        kit: m.kitNome || null
      };
      
      if (diasRestantes !== null && diasRestantes <= 7 && diasRestantes > 0) {
        lotesVencendo.push(item);
      } else if (diasRestantes !== null && diasRestantes <= 0) {
        lotesVencidos.push(item);
      } else {
        estoqueAtual.push(item);
      }
    }
  }
  
  return {
    lotesVencendo,
    lotesVencidos,
    estoqueAtual,
    totalItens: estoqueAtual.length + lotesVencendo.length + lotesVencidos.length,
    dataGeracao: new Date().toLocaleString("pt-BR")
  };
}

export function exibirRelatorio(relatorio) {
  let texto = "═══════════════════════════════════\n";
  texto += "     RELATÓRIO DE LOTES - CME\n";
  texto += "═══════════════════════════════════\n\n";
  texto += `📅 Gerado em: ${relatorio.dataGeracao}\n`;
  texto += `📦 Total de lotes: ${relatorio.totalItens}\n\n`;
  
  if (relatorio.lotesVencidos.length > 0) {
    texto += "🔴 LOTES VENCIDOS (USO PROIBIDO!):\n";
    texto += "───────────────────────────────────\n";
    for (const lote of relatorio.lotesVencidos) {
      texto += `⚠️ ${lote.descricao} | Lote: ${lote.lote} | Qtd: ${lote.quantidade}\n`;
    }
    texto += "\n";
  }
  
  if (relatorio.lotesVencendo.length > 0) {
    texto += "🟠 LOTES PRÓXIMOS AO VENCIMENTO (≤ 7 dias):\n";
    texto += "────────────────────────────────────────────\n";
    for (const lote of relatorio.lotesVencendo) {
      texto += `📦 ${lote.descricao} | Lote: ${lote.lote} | ${lote.diasRestantes} dias | Qtd: ${lote.quantidade}\n`;
    }
    texto += "\n";
  }
  
  texto += "🟢 ESTOQUE ATUAL (VÁLIDO):\n";
  texto += "──────────────────────────\n";
  for (const lote of relatorio.estoqueAtual) {
    texto += `✅ ${lote.descricao} | Lote: ${lote.lote} | Vence: ${lote.dataValidade} | Qtd: ${lote.quantidade}\n`;
  }
  
  alert(texto);
}

export function gerarCSV(relatorio) {
  let csv = "Tipo,Descrição,Lote,Quantidade,Data Validade,Dias Restantes,Kit\n";
  
  for (const lote of relatorio.lotesVencidos) {
    csv += `VENCIDO,${lote.descricao},${lote.lote},${lote.quantidade},${lote.dataValidade},${lote.diasRestantes},${lote.kit || ""}\n`;
  }
  
  for (const lote of relatorio.lotesVencendo) {
    csv += `PRÓXIMO VENCER,${lote.descricao},${lote.lote},${lote.quantidade},${lote.dataValidade},${lote.diasRestantes},${lote.kit || ""}\n`;
  }
  
  for (const lote of relatorio.estoqueAtual) {
    csv += `VÁLIDO,${lote.descricao},${lote.lote},${lote.quantidade},${lote.dataValidade},${lote.diasRestantes},${lote.kit || ""}\n`;
  }
  
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.setAttribute("download", `relatorio_lotes_${new Date().toISOString().slice(0, 19)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ========== NOVAS FUNÇÕES PARA RELATÓRIOS AVANÇADOS ==========

export async function obterMovimentacoes(filtro = {}) {
  const { dataInicio, dataFim, materialId, usuario, tipo } = filtro;
  const snap = await get(ref(db, "historico"));
  const historico = snap.val() || {};
  const movimentos = [];

  for (let mid in historico) {
    if (materialId && mid !== materialId) continue;
    for (let eid in historico[mid]) {
      const ev = historico[mid][eid];
      const ts = ev.timestamp;
      if (dataInicio && ts < new Date(dataInicio).getTime()) continue;
      if (dataFim && ts > new Date(dataFim).getTime()) continue;
      if (usuario && ev.usuario !== usuario) continue;
      if (tipo && ev.tipo !== tipo) continue;
      movimentos.push({ materialId: mid, eventoId: eid, ...ev });
    }
  }
  return movimentos.sort((a,b) => b.timestamp - a.timestamp);
}

export async function relatorioConsumo(dias = 30, setor = null) {
  const dataLimite = Date.now() - (dias * 24 * 60 * 60 * 1000);
  const snap = await get(ref(db, "historico"));
  const historico = snap.val() || {};
  const consumo = {};

  for (let mid in historico) {
    for (let eid in historico[mid]) {
      const ev = historico[mid][eid];
      if (ev.tipo === "uso_clinico" && ev.timestamp >= dataLimite) {
        if (setor && ev.setor !== setor) continue;
        const desc = ev.materialDesc || "Desconhecido";
        const qtd = ev.quantidade || 1;
        consumo[desc] = (consumo[desc] || 0) + qtd;
      }
    }
  }
  return Object.entries(consumo).map(([material, qtd]) => ({ material, qtd }));
}

export async function produtividadeOperadores(dias = 30) {
  const dataLimite = Date.now() - (dias * 24 * 60 * 60 * 1000);
  const snap = await get(ref(db, "historico"));
  const historico = snap.val() || {};
  const prod = {};

  for (let mid in historico) {
    for (let eid in historico[mid]) {
      const ev = historico[mid][eid];
      if (ev.timestamp >= dataLimite && ev.usuario) {
        prod[ev.usuario] = (prod[ev.usuario] || 0) + 1;
      }
    }
  }
  return Object.entries(prod).map(([usuario, total]) => ({ usuario, total }));
}

export async function taxaNaoConformidade(dias = 30) {
  const movs = await obterMovimentacoes({ dataInicio: new Date(Date.now() - dias*24*60*60*1000).toISOString().slice(0,10) });
  const etapasOrdem = ["conferencia","lavagem","desinfeccao","semi_critico","nao_critico","critico","esterilizar","arsenal_nao_critico","arsenal_critico"];
  let retrabalhos = 0;
  // Agrupar por materialId para ordenar eventos
  const porMaterial = {};
  for (const m of movs) {
    if (!porMaterial[m.materialId]) porMaterial[m.materialId] = [];
    porMaterial[m.materialId].push(m);
  }
  for (const materialId in porMaterial) {
    const eventos = porMaterial[materialId].sort((a,b) => a.timestamp - b.timestamp);
    for (let i = 1; i < eventos.length; i++) {
      const idxAnt = etapasOrdem.indexOf(eventos[i-1].para);
      const idxAtual = etapasOrdem.indexOf(eventos[i].de);
      if (idxAtual < idxAnt) retrabalhos++;
    }
  }
  const total = movs.length;
  return { retrabalhos, totalEventos: total, taxa: total ? (retrabalhos / total) * 100 : 0 };
}

export async function tempoMedioProcessamento() {
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  const historicoSnap = await get(ref(db, "historico"));
  const historico = historicoSnap.val() || {};
  let tempos = [];

  for (let id in materiais) {
    const m = materiais[id];
    if (m.status === "arsenal_critico" && m.dataCriacao) {
      const eventos = Object.values(historico[id] || {}).sort((a,b) => a.timestamp - b.timestamp);
      const inicio = eventos.find(ev => ev.de === "conferencia" && ev.para === "lavagem")?.timestamp;
      const fim = eventos.find(ev => ev.para === "arsenal_critico")?.timestamp;
      if (inicio && fim) {
        const horas = (fim - inicio) / (1000 * 60 * 60);
        tempos.push(horas);
      }
    }
  }
  const media = tempos.length ? tempos.reduce((a,b) => a+b, 0) / tempos.length : 0;
  return { mediaHoras: media.toFixed(1), amostra: tempos.length };
}

export function exportarCSV(dados, nomeArquivo = "relatorio.csv") {
  if (!dados || !dados.length) return alert("Sem dados para exportar");
  const headers = Object.keys(dados[0]);
  const csvRows = [headers.join(",")];
  for (const row of dados) {
    const values = headers.map(h => `"${(row[h] || "").toString().replace(/"/g, '""')}"`);
    csvRows.push(values.join(","));
  }
  const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}