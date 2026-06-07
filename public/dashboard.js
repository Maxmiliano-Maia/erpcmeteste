import { auth, db } from "./firebase.js";
import { logout, verificarUsuarioAtivo } from './auth.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// ==================== PARÂMETROS REAIS PARA CME HOSPITALAR ====================
// Baseado em padrões ANVISA, RDC 15/2012 e boas práticas de CME

// 1. NÍVEIS DE ESTOQUE POR TIPO DE MATERIAL
const niveisEstoque = {
  // MATERIAIS CRÍTICOS (Alta rotatividade - uso diário)
  "Pinça Kelly": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Pinça Dente de Rato": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Pinça Backaus": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Pinça Anatômica": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Tesoura Mayo": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Tesoura Metzenbaum": { minimo: 12, ideal: 25, maximo: 50, pontoPedido: 15 },
  "Bisturi (cabo)": { minimo: 25, ideal: 50, maximo: 100, pontoPedido: 30 },
  "Porta-agulha": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Afastador": { minimo: 10, ideal: 20, maximo: 40, pontoPedido: 12 },
  "Clamp": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Kocher": { minimo: 12, ideal: 25, maximo: 50, pontoPedido: 15 },
  "Allis": { minimo: 12, ideal: 25, maximo: 50, pontoPedido: 15 },
  "Foerster": { minimo: 10, ideal: 20, maximo: 40, pontoPedido: 12 },
  "Dissecção com Dente": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Dissecção sem Dente": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Cabo de Bisturi": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  
  // MATERIAIS SEMI-CRÍTICOS
  "Cânula de Aspiração": { minimo: 30, ideal: 60, maximo: 120, pontoPedido: 40 },
  "Endoscópio": { minimo: 3, ideal: 6, maximo: 12, pontoPedido: 4 },
  "Nebulizador": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Circuito Respiratório": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Sonda": { minimo: 25, ideal: 50, maximo: 100, pontoPedido: 30 },
  
  // MATERIAIS NÃO-CRÍTICOS
  "Cuba Rim": { minimo: 40, ideal: 80, maximo: 160, pontoPedido: 50 },
  "Cuba Pequena": { minimo: 30, ideal: 60, maximo: 120, pontoPedido: 40 },
  "Cuba Redonda": { minimo: 35, ideal: 70, maximo: 140, pontoPedido: 45 },
  "Termômetro": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Manguito": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Estetoscópio": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  
  // MATERIAIS DE CONSUMO
  "Gaze": { minimo: 200, ideal: 400, maximo: 800, pontoPedido: 250 },
  "Compressa": { minimo: 150, ideal: 300, maximo: 600, pontoPedido: 200 },
  "Fio Cirúrgico": { minimo: 100, ideal: 200, maximo: 400, pontoPedido: 150 },
  "Seringa": { minimo: 200, ideal: 400, maximo: 800, pontoPedido: 250 },
  "Agulha": { minimo: 300, ideal: 600, maximo: 1200, pontoPedido: 400 },
  "Lâmina de Bisturi": { minimo: 100, ideal: 200, maximo: 400, pontoPedido: 150 },
  
  "default": { minimo: 10, ideal: 20, maximo: 40, pontoPedido: 15 }
};

// 2. METAS DE DESEMPENHO DO CME
const metasCME = {
  ocupacaoIdealMin: 65,
  ocupacaoIdealMax: 85,
  ocupacaoCriticaMin: 50,
  ocupacaoCriticaMax: 95,
  eficienciaIdeal: 98,
  eficienciaMinima: 95,
  eficienciaCritica: 90,
  tempoMaximoExpurgo: 2,
  tempoMaximoPreparo: 3,
  tempoMaximoEsterilizacao: 4,
  tempoMaximoCicloTotal: 8,
  retrabalhoIdeal: 2,
  retrabalhoMaximo: 5,
  retrabalhoCritico: 10,
  indiceQualidadeIdeal: 99.5,
  indiceQualidadeMinimo: 98
};

// 3. PARÂMETROS DE ALERTA
const alertasCME = {
  alertaVencimentoDias: 15,
  alertaVencimentoCritico: 7,
  alertaProcessoParadoHoras: 2,
  alertaGargaloQuantidade: 10
};

// 4. CONFIGURAÇÃO DOS EQUIPAMENTOS PARA MANUTENÇÃO
const equipamentos = {
  autoclave: {
    nome: "Autoclave 01",
    limitePreventiva: 500,
    limiteCorretiva: 600,
    ciclos: 0,
    ultimaManutencao: null
  },
  seladora: {
    nome: "Seladora",
    limitePreventiva: 300,
    limiteCorretiva: 400,
    ciclos: 0,
    ultimaManutencao: null
  },
  ultrassom: {
    nome: "Ultrassom",
    limitePreventiva: 200,
    limiteCorretiva: 300,
    ciclos: 0,
    ultimaManutencao: null
  },
  bombaVacuo: {
    nome: "Bomba de Vácuo",
    limitePreventiva: 150,
    limiteCorretiva: 200,
    ciclos: 0,
    ultimaManutencao: null
  }
};

// ==================== FUNÇÕES AUXILIARES ====================
function getNivelEstoque(material) {
  for (let key in niveisEstoque) {
    if (material.includes(key) || key.includes(material)) {
      return niveisEstoque[key];
    }
  }
  return niveisEstoque.default;
}

function classificarNivelEstoque(quantidade, material) {
  const params = getNivelEstoque(material);
  if (quantidade <= params.minimo) return "CRÍTICO";
  if (quantidade < params.ideal) return "BAIXO";
  if (quantidade > params.maximo) return "EXCESSO";
  return "ADEQUADO";
}

function getStatusOcupacao(taxaAtual) {
  if (taxaAtual < metasCME.ocupacaoCriticaMin) return "CRÍTICO (SUBUTILIZADO)";
  if (taxaAtual > metasCME.ocupacaoCriticaMax) return "CRÍTICO (SUPERLOTAÇÃO)";
  if (taxaAtual < metasCME.ocupacaoIdealMin) return "BAIXO";
  if (taxaAtual > metasCME.ocupacaoIdealMax) return "ALTO";
  return "IDEAL";
}

function getStatusEficiencia(eficienciaAtual) {
  if (eficienciaAtual < metasCME.eficienciaCritica) return "CRÍTICO";
  if (eficienciaAtual < metasCME.eficienciaMinima) return "BAIXO";
  if (eficienciaAtual < metasCME.eficienciaIdeal) return "REGULAR";
  return "IDEAL";
}

function getStatusRetrabalho(taxaRetrabalho) {
  if (taxaRetrabalho > metasCME.retrabalhoCritico) return "CRÍTICO";
  if (taxaRetrabalho > metasCME.retrabalhoMaximo) return "ALTO";
  if (taxaRetrabalho > metasCME.retrabalhoIdeal) return "REGULAR";
  return "IDEAL";
}

function getStatusGeral(ocupacao, eficiencia, retrabalho) {
  let pontos = 0;
  let total = 3;
  
  if (ocupacao === "IDEAL") pontos++;
  if (eficiencia === "IDEAL") pontos++;
  if (retrabalho === "IDEAL") pontos++;
  
  if (pontos === total) return { status: "EXCELENTE", cor: "#28a745", mensagem: "CME operando com excelência!" };
  if (pontos >= 2) return { status: "BOM", cor: "#17a2b8", mensagem: "CME operando dentro dos parâmetros." };
  if (pontos >= 1) return { status: "REGULAR", cor: "#ffc107", mensagem: "CME com indicadores abaixo do ideal." };
  return { status: "CRÍTICO", cor: "#dc3545", mensagem: "CME necessita de intervenção imediata!" };
}

function getStatusSistema(totalMateriais, processosParados, materiaisAntigos) {
  if (totalMateriais === 0) {
    return { status: "OCIOSO", mensagem: "⚠️ Sistema ocioso. Aguardando entrada de materiais.", cor: "#ffc107" };
  }
  if (totalMateriais < 10) {
    return { status: "BAIXA DEMANDA", mensagem: "📉 Baixa demanda. Ocupação abaixo do ideal.", cor: "#ffc107" };
  }
  if (totalMateriais > 100) {
    return { status: "ALTA DEMANDA", mensagem: "📈 Alta demanda. Monitorar gargalos.", cor: "#ff9800" };
  }
  if (processosParados > 5) {
    return { status: "CONGESTIONADO", mensagem: "⚠️ Processos congestionados no Expurgo.", cor: "#dc3545" };
  }
  if (materiaisAntigos > 0) {
    return { status: "ATENÇÃO", mensagem: `⚠️ ${materiaisAntigos} material(is) há mais de ${alertasCME.alertaProcessoParadoHoras}h na mesma etapa.`, cor: "#ffc107" };
  }
  return { status: "NORMAL", mensagem: "✅ Operação normal. Fluxo dentro dos parâmetros.", cor: "#28a745" };
}

function calcularDiasRestantes(dataValidade) {
  if (!dataValidade) return null;
  const hoje = new Date();
  const validade = new Date(dataValidade);
  const diffTime = validade - hoje;
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

// Função para contar ciclos reais de esterilização
function contarCiclosEsterilizacao() {
  let ciclos = new Set(); // Usar Set para contar lotes únicos
  
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    // Considerar materiais que passaram pela esterilização
    if (m.status === "esterilizar" || m.status === "arsenal_critico") {
      if (m.lote && m.lote !== "SEM LOTE") {
        ciclos.add(m.lote); // Cada lote conta como um ciclo
      }
    }
  }
  
  return ciclos.size;
}

// ==================== VARIÁVEIS GLOBAIS ====================
let isAdmin = false;
let dadosMateriais = {};
let dadosUsuarios = {};
let dadosHistorico = {};
let timestampsMateriais = {};

// ==================== LOGOUT ====================
document.getElementById("logout").addEventListener("click", async () => {
  try {
    await logout();
    window.location.href = "login.html";
  } catch (error) {
    console.error("Erro ao fazer logout:", error);
    alert("Erro ao sair. Tente novamente.");
  }
});

// ==================== MENU DROPDOWN ====================
const usuarioMenu = document.getElementById("usuarioMenu");
const dropdown = document.getElementById("dropdownMenu");

usuarioMenu.addEventListener("click", (e) => {
  e.stopPropagation();
  dropdown.style.display = dropdown.style.display === "block" ? "none" : "block";
});

document.addEventListener("click", () => {
  dropdown.style.display = "none";
});

// ==================== CARREGAR DADOS ====================
window.carregarDados = async function() {
  console.log("🔄 Carregando dados do dashboard...");
  
  try {
    const materiaisSnap = await get(ref(db, "materiais"));
    dadosMateriais = materiaisSnap.val() || {};
    
    const usuariosSnap = await get(ref(db, "usuarios"));
    dadosUsuarios = usuariosSnap.val() || {};
    
    const historicoSnap = await get(ref(db, "historico"));
    dadosHistorico = historicoSnap.val() || {};
    
    // Registrar timestamps dos materiais para calcular tempo parado
    for (let id in dadosMateriais) {
      if (!timestampsMateriais[id]) {
        timestampsMateriais[id] = Date.now();
      }
    }
    
    console.log("✅ Dados carregados. Total de materiais:", Object.keys(dadosMateriais).length);
    
    atualizarAlertasRealtime();
    atualizarLotesVencimento();
    atualizarProcessosAndamento();
    atualizarResumoEstoque();
    atualizarIndicadores();
    atualizarAlertasManutencao();
    
  } catch (error) {
    console.error("Erro ao carregar dados:", error);
  }
};

// ==================== 1. ALERTAS CRÍTICOS EM TEMPO REAL (AGRUPADO POR DESCRIÇÃO) ====================
function atualizarAlertasRealtime() {
  const alertasDiv = document.getElementById("alertasRealtime");
  const alertas = [];
  const hoje = new Date();
  
  let totalMateriais = 0;
  let processosParados = 0;
  let materiaisAntigos = 0;
  
  // Agrupar materiais nos arsenais por DESCRIÇÃO
  const materiaisAgrupados = {};
  
  for (let id in dadosMateriais) {
    totalMateriais++;
    const m = dadosMateriais[id];
    const status = m.status || "conferencia";
    const qtd = m.quantidade || 1;
    
    const isNoArsenal = (status === "arsenal_nao_critico" || status === "arsenal_critico" || status === "arsenal");
    
    if (isNoArsenal) {
      const nome = m.descricao;
      if (!materiaisAgrupados[nome]) {
        materiaisAgrupados[nome] = {
          quantidadeTotal: 0,
          lotes: [],
          status: status,
          descricao: nome
        };
      }
      materiaisAgrupados[nome].quantidadeTotal += qtd;
      materiaisAgrupados[nome].lotes.push(m.lote);
    }
    
    // Verificar materiais parados
    const tempoParado = (Date.now() - (timestampsMateriais[id] || Date.now())) / (1000 * 60 * 60);
    if ((status === "conferencia" || status === "lavagem") && tempoParado > alertasCME.alertaProcessoParadoHoras) {
      materiaisAntigos++;
      alertas.push(`⚠️ MATERIAL PARADO: ${m.descricao} - ${Math.round(tempoParado)}h em ${status}`);
    }
    
    if (status === "conferencia" || status === "lavagem") {
      processosParados += qtd;
    }
  }
  
  // Status geral do sistema
  const statusSistema = getStatusSistema(totalMateriais, processosParados, materiaisAntigos);
  
  // Verificar alertas de estoque usando materiais AGRUPADOS
  for (let nome in materiaisAgrupados) {
    const grupo = materiaisAgrupados[nome];
    const qtdTotal = grupo.quantidadeTotal;
    const nivel = classificarNivelEstoque(qtdTotal, nome);
    const params = getNivelEstoque(nome);
    
    if (nivel === "CRÍTICO") {
      alertas.push(`🔴 ESTOQUE CRÍTICO: ${nome} - ${qtdTotal} unidade(s) (mínimo: ${params.minimo}) - ${grupo.lotes.length} lote(s)`);
    } else if (nivel === "BAIXO") {
      alertas.push(`🟠 ESTOQUE BAIXO: ${nome} - ${qtdTotal} unidade(s) (ideal: ${params.ideal}) - ${grupo.lotes.length} lote(s)`);
    } else if (nivel === "EXCESSO") {
      alertas.push(`📦 ESTOQUE EXCESSIVO: ${nome} - ${qtdTotal} unidade(s) (máximo: ${params.maximo}) - ${grupo.lotes.length} lote(s)`);
    }
  }
  
  // Verificar lotes vencidos
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    if (m.dataValidade) {
      const diasRestantes = calcularDiasRestantes(m.dataValidade);
      if (diasRestantes !== null && diasRestantes < 0) {
        alertas.push(`🔴 LOTE VENCIDO: ${m.descricao} (Lote: ${m.lote || "N/A"}) - Venceu em ${m.dataValidadeFormatada}`);
      }
      else if (diasRestantes !== null && diasRestantes <= alertasCME.alertaVencimentoCritico && diasRestantes >= 0) {
        alertas.push(`🔴 LOTE VENCE EM BREVE: ${m.descricao} (Lote: ${m.lote || "N/A"}) - ${diasRestantes} dias`);
      }
      else if (diasRestantes !== null && diasRestantes <= alertasCME.alertaVencimentoDias && diasRestantes >= 0) {
        alertas.push(`🟠 LOTE PRÓXIMO AO VENCIMENTO: ${m.descricao} (Lote: ${m.lote || "N/A"}) - ${diasRestantes} dias`);
      }
    }
  }
  
  let materiaisCriticosParados = 0;
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    if (m.status === "critico") {
      materiaisCriticosParados += (m.quantidade || 1);
    }
  }
  if (materiaisCriticosParados > 0) {
    alertas.push(`⚠️ ${materiaisCriticosParados} unidade(s) críticas aguardando esterilização!`);
  }
  
  // Exibir alertas
  if (alertas.length === 0 && statusSistema.status === "NORMAL") {
    alertasDiv.innerHTML = `
      <div class="alert-item">
        <span class="alert-icon">✅</span>
        <span class="alert-message"><strong>SISTEMA OPERACIONAL:</strong> Todos os indicadores dentro da normalidade.</span>
      </div>
    `;
    alertasDiv.className = "alerts-container";
  } else {
    alertasDiv.innerHTML = `
      <div class="alert-item">
        <span class="alert-icon">${statusSistema.status === "NORMAL" ? "✅" : (statusSistema.status === "OCIOSO" ? "ℹ️" : "⚠️")}</span>
        <span class="alert-message"><strong>${statusSistema.status}:</strong> ${statusSistema.mensagem}</span>
      </div>
      ${alertas.slice(0, 10).map(alerta => `
        <div class="alert-item">
          <span class="alert-icon">📌</span>
          <span class="alert-message">${alerta}</span>
        </div>
      `).join('')}
    `;
    alertasDiv.className = "alerts-container alert-critical";
  }
  
  console.log(`📊 Dashboard - Total: ${totalMateriais}, Alertas: ${alertas.length}, Status: ${statusSistema.status}`);
}

// ==================== 2. LOTES PRÓXIMOS AO VENCIMENTO ====================
function atualizarLotesVencimento() {
  const container = document.getElementById("lotesVencimento");
  const lotes = [];
  
  let totalMateriais = Object.keys(dadosMateriais).length;
  
  if (totalMateriais === 0) {
    container.innerHTML = '<li>📦 Nenhum material cadastrado no sistema</li>';
    return;
  }
  
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    
    if (m.lote && m.lote !== "SEM LOTE" && m.dataValidade) {
      const diasRestantes = calcularDiasRestantes(m.dataValidade);
      
      if (diasRestantes !== null && diasRestantes <= 30 && diasRestantes >= 0) {
        lotes.push({
          lote: m.lote,
          material: m.descricao,
          dias: diasRestantes,
          dataValidade: m.dataValidadeFormatada,
          status: m.status
        });
      }
    }
  }
  
  lotes.sort((a, b) => a.dias - b.dias);
  
  if (lotes.length === 0) {
    container.innerHTML = '<li>✅ Nenhum lote próximo do vencimento</li>';
  } else {
    container.innerHTML = lotes.slice(0, 10).map(lote => {
      let badgeClass = "badge-warning";
      if (lote.dias <= alertasCME.alertaVencimentoCritico) badgeClass = "badge-critical";
      
      return `
        <li>
          <span class="item-name">📦 ${lote.material}</span>
          <span class="item-value">
            <span class="${badgeClass}">${lote.dias} dias</span>
            <small style="display:block; font-size:10px;">Lote: ${lote.lote}</small>
          </span>
        </li>
      `;
    }).join('');
  }
}

// ==================== 3. PROCESSOS EM ANDAMENTO ====================
function atualizarProcessosAndamento() {
  const container = document.getElementById("processosAndamento");
  
  let totalMateriais = Object.keys(dadosMateriais).length;
  
  if (totalMateriais === 0) {
    container.innerHTML = '<li>✅ Nenhum processo em andamento - Sistema vazio</li>';
    return;
  }
  
  const processos = {
    conferencia: 0, lavagem: 0, desinfeccao: 0,
    semi_critico: 0, nao_critico: 0, critico: 0,
    esterilizar: 0
  };
  
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    const status = m.status || "conferencia";
    const qtd = m.quantidade || 1;
    
    if (processos[status] !== undefined) {
      processos[status] += qtd;
    }
  }
  
  const nomes = {
    conferencia: "📋 Conferência",
    lavagem: "🧼 Lavagem",
    desinfeccao: "🧴 Desinfecção",
    semi_critico: "🟡 Semi-crítico",
    nao_critico: "🟢 Não-crítico",
    critico: "🔴 Crítico",
    esterilizar: "🔥 Esterilização"
  };
  
  let html = '';
  let temProcesso = false;
  
  for (let [status, qtd] of Object.entries(processos)) {
    if (qtd > 0) {
      temProcesso = true;
      let alerta = "";
      if (status === "conferencia" || status === "lavagem") {
        if (qtd > alertasCME.alertaGargaloQuantidade) {
          alerta = " ⚠️ GARGALO!";
        }
      }
      html += `<li><span class="item-name">${nomes[status]}${alerta}</span><span class="item-value">${qtd} unidade(s)</span></li>`;
    }
  }
  
  if (!temProcesso) {
    container.innerHTML = '<li>✅ Nenhum processo em andamento</li>';
  } else {
    container.innerHTML = html;
  }
}

// ==================== 4. RESUMO DE ESTOQUE ====================
function atualizarResumoEstoque() {
  const total = Object.keys(dadosMateriais).length;
  document.getElementById("totalMateriais").textContent = total;
  
  // Agrupar materiais nos arsenais por descrição
  const materiaisAgrupados = {};
  
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    const status = m.status || "conferencia";
    const qtd = m.quantidade || 1;
    
    const isNoArsenal = (status === "arsenal_nao_critico" || status === "arsenal_critico" || status === "arsenal");
    
    if (isNoArsenal) {
      const nome = m.descricao;
      if (!materiaisAgrupados[nome]) {
        materiaisAgrupados[nome] = {
          quantidadeTotal: 0,
          lotes: [],
          status: status
        };
      }
      materiaisAgrupados[nome].quantidadeTotal += qtd;
      materiaisAgrupados[nome].lotes.push(m.lote);
    }
  }
  
  let porStatus = {
    conferencia: 0, lavagem: 0, desinfeccao: 0,
    semi_critico: 0, nao_critico: 0, critico: 0,
    esterilizar: 0, arsenal_nao_critico: 0, arsenal_critico: 0
  };
  
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    const status = m.status || "conferencia";
    const qtd = m.quantidade || 1;
    
    if (porStatus[status] !== undefined) {
      porStatus[status] += qtd;
    }
  }
  
  if (total === 0) {
    document.getElementById("detalhesEstoque").innerHTML = `
      <div>🏥 Nenhum material cadastrado</div>
      <div>➕ Utilize o formulário para adicionar materiais ou kits</div>
    `;
  } else {
    let listaMateriais = '';
    const materiaisOrdenados = Object.entries(materiaisAgrupados)
      .sort((a, b) => b[1].quantidadeTotal - a[1].quantidadeTotal)
      .slice(0, 5);
    
    if (materiaisOrdenados.length > 0) {
      listaMateriais = '<div style="margin-top: 10px; padding-top: 8px; border-top: 1px solid #eee;"><strong>📋 Principais itens:</strong></div>';
      materiaisOrdenados.forEach(([nome, grupo]) => {
        listaMateriais += `<div style="font-size: 11px; margin-top: 4px;">📦 ${nome}: ${grupo.quantidadeTotal} un (${grupo.lotes.length} lotes)</div>`;
      });
    }
    
    document.getElementById("detalhesEstoque").innerHTML = `
      <div>🏥 Arsenal (Semi/Ñ-Crítico): <strong>${porStatus.arsenal_nao_critico}</strong> itens</div>
      <div>🔴 Arsenal (Críticos): <strong>${porStatus.arsenal_critico}</strong> itens</div>
      <div>🧼 Expurgo: <strong>${porStatus.conferencia + porStatus.lavagem + porStatus.desinfeccao}</strong> itens</div>
      <div>⚕️ Preparo: <strong>${porStatus.semi_critico + porStatus.nao_critico + porStatus.critico}</strong> itens</div>
      <div>🔥 Esterilização: <strong>${porStatus.esterilizar}</strong> itens</div>
      ${listaMateriais}
    `;
  }
}

// ==================== 5. INDICADORES DO CME ====================
// ==================== 5. INDICADORES DO CME (CORRIGIDO) ====================
function atualizarIndicadores() {
  let totalItens = 0;
  let itensNoArsenal = 0;
  let itensEsterilizados = 0;  // AGORA: apenas materiais no Arsenal Crítico
  let retrabalhos = 0;
  let totalEventos = 0;
  
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    const qtd = m.quantidade || 1;
    const status = m.status || "conferencia";
    
    totalItens += qtd;
    
    // Materiais nos arsenais (prontos para uso)
    if (status === "arsenal_nao_critico" || status === "arsenal_critico") {
      itensNoArsenal += qtd;
    }
    
    // ✅ CORREÇÃO: Materiais ESTERILIZADOS são apenas os que estão no ARSENAL CRÍTICO
    if (status === "arsenal_critico") {
      itensEsterilizados += qtd;
    }
  }
  
  // Calcular retrabalho (materiais que voltaram de etapa)
  for (let id in dadosHistorico) {
    const eventos = Object.values(dadosHistorico[id]);
    const etapasOrdem = ["conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico", "critico", "esterilizar", "arsenal_nao_critico", "arsenal_critico"];
    
    for (let i = 1; i < eventos.length; i++) {
      totalEventos++;
      const indexAnterior = etapasOrdem.indexOf(eventos[i-1]?.para);
      const indexAtual = etapasOrdem.indexOf(eventos[i]?.de);
      if (indexAtual < indexAnterior) {
        retrabalhos++;
      }
    }
  }
  
  // Taxa de Ocupação (materiais nos arsenais / total)
  const taxaOcupacao = totalItens > 0 ? Math.round((itensNoArsenal / totalItens) * 100) : 0;
  const statusOcupacao = getStatusOcupacao(taxaOcupacao);
  
  // ✅ CORREÇÃO: Total de materiais CRÍTICOS (que precisam ou precisaram de esterilização)
  let totalCriticos = 0;
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    const status = m.status || "conferencia";
    const qtd = m.quantidade || 1;
    
    // Materiais que são ou foram críticos
    if (status === "critico" || status === "esterilizar" || status === "arsenal_critico") {
      totalCriticos += qtd;
    }
  }
  
  // ✅ CORREÇÃO: Eficiência = (esterilizados / total críticos) × 100
  const eficiencia = totalCriticos > 0 ? Math.round((itensEsterilizados / totalCriticos) * 100) : 0;
  const statusEficiencia = getStatusEficiencia(eficiencia);
  
  // Taxa de Retrabalho
  const taxaRetrabalho = totalEventos > 0 ? Math.round((retrabalhos / totalEventos) * 100) : 0;
  const statusRetrabalho = getStatusRetrabalho(taxaRetrabalho);
  const statusGeral = getStatusGeral(statusOcupacao, statusEficiencia, statusRetrabalho);
  
  // Atualizar elementos na tela
  document.getElementById("taxaOcupacao").innerHTML = `${taxaOcupacao}% <span style="font-size:11px; color:${statusOcupacao === "IDEAL" ? "#28a745" : (statusOcupacao === "BAIXO" || statusOcupacao === "ALTO" ? "#ffc107" : "#dc3545")}">(${statusOcupacao})</span>`;
  document.getElementById("progressOcupacao").style.width = `${Math.min(taxaOcupacao, 100)}%`;
  
  document.getElementById("eficiencia").innerHTML = `${eficiencia}% <span style="font-size:11px; color:${statusEficiencia === "IDEAL" ? "#28a745" : (statusEficiencia === "REGULAR" ? "#ffc107" : "#dc3545")}">(${statusEficiencia})</span>`;
  document.getElementById("progressEficiencia").style.width = `${Math.min(eficiencia, 100)}%`;
  
  // ✅ CORREÇÃO: Mostrar apenas materiais ESTERILIZADOS (Arsenal Crítico)
  document.getElementById("esterilizadosMes").textContent = itensEsterilizados;
  
  const retrabalhoElement = document.getElementById("taxaRetrabalho");
  if (retrabalhoElement) {
    retrabalhoElement.innerHTML = `${taxaRetrabalho}% <span style="font-size:11px; color:${statusRetrabalho === "IDEAL" ? "#28a745" : (statusRetrabalho === "REGULAR" ? "#ffc107" : "#dc3545")}">(${statusRetrabalho})</span>`;
    const progressRetrabalho = document.getElementById("progressRetrabalho");
    if (progressRetrabalho) progressRetrabalho.style.width = `${Math.min(taxaRetrabalho, 100)}%`;
  }
  
  const statusGeralElement = document.getElementById("statusGeral");
  if (statusGeralElement) {
    statusGeralElement.innerHTML = `<span style="color:${statusGeral.cor}">${statusGeral.status}</span>`;
    statusGeralElement.title = statusGeral.mensagem;
  }
  
  console.log(`📊 Indicadores - Ocupação: ${taxaOcupacao}% (${statusOcupacao}), Eficiência: ${eficiencia}% (${statusEficiencia}), Esterilizados: ${itensEsterilizados}, Retrabalho: ${taxaRetrabalho}% (${statusRetrabalho})`);
}

// ==================== 6. ALERTAS DE MANUTENÇÃO (VERSÃO REALISTA) ====================
function atualizarAlertasManutencao() {
  const container = document.getElementById("alertasManutencao");
  
  let totalMateriais = Object.keys(dadosMateriais).length;
  
  if (totalMateriais === 0) {
    container.innerHTML = '<li>✅ Sistema aguardando materiais - Equipamentos em espera</li>';
    return;
  }
  
  // Calcular ciclos reais de esterilização
  const ciclosTotais = contarCiclosEsterilizacao();
  
  // Calcular ciclos por equipamento (simulação baseada no total)
  const ciclosAutoclave = ciclosTotais;
  const ciclosSeladora = Math.floor(ciclosTotais * 0.8);
  const ciclosUltrassom = Math.floor(ciclosTotais * 0.6);
  const ciclosBomba = ciclosTotais;
  
  const alertas = [];
  
  // Verificar Autoclave
  if (ciclosAutoclave >= equipamentos.autoclave.limiteCorretiva) {
    alertas.push(`🔴 AUTOCLAVE 01 - MANUTENÇÃO CORRETIVA URGENTE! ${ciclosAutoclave} ciclos (limite: ${equipamentos.autoclave.limiteCorretiva})`);
  } else if (ciclosAutoclave >= equipamentos.autoclave.limitePreventiva) {
    alertas.push(`🟠 Autoclave 01 - Manutenção preventiva necessária (${ciclosAutoclave}/${equipamentos.autoclave.limitePreventiva} ciclos)`);
  } else {
    alertas.push(`✅ Autoclave 01 - Operando normalmente (${ciclosAutoclave}/${equipamentos.autoclave.limitePreventiva} ciclos)`);
  }
  
  // Verificar Seladora
  if (ciclosSeladora >= equipamentos.seladora.limiteCorretiva) {
    alertas.push(`🔴 SELADORA - Manutenção corretiva urgente! ${ciclosSeladora} ciclos`);
  } else if (ciclosSeladora >= equipamentos.seladora.limitePreventiva) {
    alertas.push(`🟠 Seladora - Calibração necessária (${ciclosSeladora}/${equipamentos.seladora.limitePreventiva} ciclos)`);
  } else {
    alertas.push(`✅ Seladora - Operando normalmente (${ciclosSeladora}/${equipamentos.seladora.limitePreventiva} ciclos)`);
  }
  
  // Verificar Ultrassom
  if (ciclosUltrassom >= equipamentos.ultrassom.limiteCorretiva) {
    alertas.push(`🔴 ULTRASSOM - Manutenção corretiva urgente! ${ciclosUltrassom} ciclos`);
  } else if (ciclosUltrassom >= equipamentos.ultrassom.limitePreventiva) {
    alertas.push(`🟠 Ultrassom - Troca de água e verificação (${ciclosUltrassom}/${equipamentos.ultrassom.limitePreventiva} ciclos)`);
  } else {
    alertas.push(`✅ Ultrassom - Operando normalmente (${ciclosUltrassom}/${equipamentos.ultrassom.limitePreventiva} ciclos)`);
  }
  
  // Verificar Bomba de Vácuo
  if (ciclosBomba >= equipamentos.bombaVacuo.limiteCorretiva) {
    alertas.push(`🔴 BOMBA DE VÁCUO - Manutenção corretiva urgente! ${ciclosBomba} ciclos`);
  } else if (ciclosBomba >= equipamentos.bombaVacuo.limitePreventiva) {
    alertas.push(`🟠 Bomba de vácuo - Verificação de desempenho (${ciclosBomba}/${equipamentos.bombaVacuo.limitePreventiva} ciclos)`);
  } else {
    alertas.push(`✅ Bomba de vácuo - Operando normalmente (${ciclosBomba}/${equipamentos.bombaVacuo.limitePreventiva} ciclos)`);
  }
  
  // Informação adicional de ciclos
  const infoCiclos = document.createElement("div");
  infoCiclos.style.fontSize = "11px";
  infoCiclos.style.color = "#6c757d";
  infoCiclos.style.marginTop = "8px";
  infoCiclos.style.paddingTop = "8px";
  infoCiclos.style.borderTop = "1px solid #eee";
  infoCiclos.innerHTML = `📊 Total de ciclos de esterilização: ${ciclosTotais}`;
  
  container.innerHTML = alertas.map(alerta => `<li>${alerta}</li>`).join('');
  container.appendChild(infoCiclos);
  
  console.log(`🔧 Manutenção - Ciclos totais: ${ciclosTotais}, Alertas: ${alertas.filter(a => a.includes("🔴") || a.includes("🟠")).length}`);
}

// ==================== 7. RELATÓRIO ====================
function gerarRelatorio() {
  let relatorio = "═══════════════════════════════════\n";
  relatorio += "     RELATÓRIO GERENCIAL CME\n";
  relatorio += "═══════════════════════════════════\n\n";
  relatorio += `📅 Data: ${new Date().toLocaleString()}\n`;
  relatorio += `📦 Total de materiais: ${Object.keys(dadosMateriais).length}\n\n`;
  
  let porStatus = {};
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    porStatus[m.status] = (porStatus[m.status] || 0) + (m.quantidade || 1);
  }
  
  relatorio += "--- DISTRIBUIÇÃO POR STATUS ---\n";
  const nomesStatus = {
    conferencia: "Conferência", lavagem: "Lavagem", desinfeccao: "Desinfecção",
    semi_critico: "Semi-crítico", nao_critico: "Não-crítico", critico: "Crítico",
    esterilizar: "Esterilização", arsenal_nao_critico: "Arsenal (Semi/Ñ-Crítico)",
    arsenal_critico: "Arsenal (Críticos)"
  };
  
  for (let [status, qtd] of Object.entries(porStatus)) {
    const nome = nomesStatus[status] || status;
    relatorio += `${nome}: ${qtd}\n`;
  }
  
  // Adicionar informações de manutenção
  const ciclosTotais = contarCiclosEsterilizacao();
  relatorio += "\n--- MANUTENÇÃO DE EQUIPAMENTOS ---\n";
  relatorio += `Total de ciclos de esterilização: ${ciclosTotais}\n`;
  relatorio += `Próxima manutenção preventiva: ${500 - ciclosTotais} ciclos restantes\n`;
  
  alert(relatorio);
}

// ==================== FUNÇÃO DE DEBUG ====================
window.debugDashboard = function() {
  console.log("===== DEBUG DASHBOARD =====");
  console.log("Total de materiais:", Object.keys(dadosMateriais).length);
  
  let porStatus = {};
  for (let id in dadosMateriais) {
    const status = dadosMateriais[id].status || "conferencia";
    porStatus[status] = (porStatus[status] || 0) + 1;
  }
  console.log("Distribuição por status:", porStatus);
  
  const ciclos = contarCiclosEsterilizacao();
  console.log("Ciclos de esterilização:", ciclos);
  
  alert(`Total: ${Object.keys(dadosMateriais).length} materiais\nCiclos: ${ciclos}\nStatus: ${JSON.stringify(porStatus, null, 2)}`);
};

window.verificarMaterial = function(nome) {
  console.log(`🔍 Buscando material: ${nome}`);
  let encontrados = [];
  let totalQuantidade = 0;
  
  for (let id in dadosMateriais) {
    const m = dadosMateriais[id];
    if (m.descricao && m.descricao.toLowerCase().includes(nome.toLowerCase())) {
      encontrados.push({
        id: id,
        descricao: m.descricao,
        status: m.status,
        quantidade: m.quantidade || 1,
        lote: m.lote,
        validade: m.dataValidadeFormatada
      });
      totalQuantidade += (m.quantidade || 1);
    }
  }
  
  if (encontrados.length === 0) {
    console.log(`❌ Nenhum material encontrado com o nome "${nome}"`);
    alert(`Nenhum material encontrado com o nome "${nome}"`);
  } else {
    console.table(encontrados);
    let mensagem = `🔍 MATERIAL: ${nome}\n`;
    mensagem += `📊 Total de unidades: ${totalQuantidade}\n`;
    mensagem += `📦 ${encontrados.length} registro(s) encontrado(s):\n\n`;
    encontrados.forEach(m => {
      mensagem += `📌 ${m.descricao}\n`;
      mensagem += `   Status: ${m.status}\n`;
      mensagem += `   Qtd: ${m.quantidade}\n`;
      mensagem += `   Lote: ${m.lote}\n`;
      mensagem += `   Validade: ${m.validade || "N/A"}\n\n`;
    });
    alert(mensagem);
  }
  
  return encontrados;
};

// ==================== EVENTOS ====================
document.getElementById("btnRefresh").addEventListener("click", () => {
  window.carregarDados();
});

document.getElementById("btnRelatorio").addEventListener("click", () => {
  gerarRelatorio();
});

// ==================== AUTH STATE ====================
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "login.html";
    return;
  }
  
  const isActive = await verificarUsuarioAtivo(user);
  if (!isActive) {
    window.location.href = "login.html";
    return;
  }
  
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  
  const nomeSpan = document.getElementById("nomeUsuario");
  nomeSpan.textContent = dados?.nome || user.email;
  isAdmin = dados?.permissao === "admin";
  
  if (isAdmin) {
    document.getElementById("btnUsuarios").style.display = "inline-block";
  }
  
  await window.carregarDados();
  
  setInterval(() => {
    window.carregarDados();
  }, 30000);
});

async function atualizarIndicadorNC() {
  const ncSnap = await get(ref(db, "nao_conformidades"));
  const ncs = ncSnap.val() || {};
  const total = Object.keys(ncs).length;
  const abertas = Object.values(ncs).filter(nc => nc.status !== "fechada").length;
  const taxa = total ? (abertas / total * 100).toFixed(1) : 0;
  document.getElementById("taxaNC").innerHTML = `${taxa}% <span style="font-size:12px;">(${abertas}/${total})</span>`;
}

document.getElementById("btnUsuarios")?.addEventListener("click", () => {
  window.location.href = "usuarios.html";
});