import { auth, db } from "./firebase.js";
import { logout, verificarUsuarioAtivo } from './auth.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get, update, set, push } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// ==================== VARIÁVEIS GLOBAIS ====================
let isAdmin = false;
let todosLotes = {};
let modoRastreioReverso = false;
let rastreioAtualLote = null;

// ==================== FUNÇÕES AUXILIARES ====================
function formatarData(dataStr) {
  if (!dataStr) return "N/A";
  try {
    const data = new Date(dataStr);
    if (isNaN(data.getTime())) return dataStr;
    return data.toLocaleDateString("pt-BR");
  } catch (e) {
    return dataStr;
  }
}

function formatarDataHora(timestamp) {
  if (!timestamp) return "N/A";
  const data = new Date(timestamp);
  return data.toLocaleDateString("pt-BR") + " " + data.toLocaleTimeString("pt-BR");
}

function calcularDiasRestantes(dataValidade) {
  if (!dataValidade) return null;
  const hoje = new Date();
  const validade = new Date(dataValidade);
  const diffTime = validade - hoje;
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

function getStatusValidade(dataValidade) {
  const dias = calcularDiasRestantes(dataValidade);
  if (dias === null) return "sem_data";
  if (dias < 0) return "vencido";
  if (dias <= 7) return "proximo";
  if (dias <= 30) return "faltam_30_dias";
  if (dias <= 60) return "faltam_60_dias";
  if (dias <= 90) return "faltam_90_dias";
  return "valido";
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ==================== CARREGAR LOTES ====================
async function carregarLotes() {
  console.log("🔄 Carregando lotes dos arsenais...");
  
  try {
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    const historicoSnap = await get(ref(db, "historico"));
    const historico = historicoSnap.val() || {};
    
    console.log(`📊 Total de materiais no fluxo: ${Object.keys(materiais).length}`);
    console.log(`📊 Total de materiais com histórico: ${Object.keys(historico).length}`);
    
    const lotesMap = new Map();
    
    for (let id in materiais) {
      const m = materiais[id];
      const status = m.status || "conferencia";
      
      const estaNoArsenal = (status === "arsenal_nao_critico" || status === "arsenal_critico");
      if (!estaNoArsenal) continue;
      
      const numeroLote = m.lote || "SEM_LOTE";
      
      if (!lotesMap.has(numeroLote)) {
        lotesMap.set(numeroLote, {
          numero: numeroLote,
          materiais: [],
          quantidadeTotal: 0,
          status: m.loteBloqueado ? "bloqueado" : "ativo",
          dataValidade: m.dataValidade,
          dataValidadeFormatada: m.dataValidadeFormatada,
          kitNome: m.kitNome,
          dataCriacao: m.dataCriacao || Date.now(),
          tipoArsenal: status === "arsenal_critico" ? "critico" : "nao_critico",
          historicoEventos: []
        });
      }
      
      const loteData = lotesMap.get(numeroLote);
      const qtd = m.quantidade || 1;
      
      loteData.materiais.push({
        id: id,
        descricao: m.descricao,
        quantidade: qtd,
        status: m.status,
        dataValidade: m.dataValidade,
        dataValidadeFormatada: m.dataValidadeFormatada,
        loteBloqueado: m.loteBloqueado || false
      });
      loteData.quantidadeTotal += qtd;
      
      if (historico[id]) {
        for (let hId in historico[id]) {
          const evento = historico[id][hId];
          loteData.historicoEventos.push({
            de: evento.de,
            para: evento.para,
            data: evento.data,
            usuario: evento.usuario,
            timestamp: evento.timestamp || 0,
            materialDesc: m.descricao,
            materialId: id
          });
        }
      }
    }
    
    todosLotes = {};
    for (let [numero, lote] of lotesMap) {
      lote.historicoEventos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      todosLotes[numero] = lote;
      console.log(`📦 Lote ${numero}: ${lote.materiais.length} materiais, ${lote.historicoEventos.length} eventos`);
    }
    
    console.log(`✅ ${Object.keys(todosLotes).length} lotes carregados`);
    aplicarFiltros();
    
  } catch (error) {
    console.error("Erro ao carregar lotes:", error);
    const container = document.getElementById("listaLotes");
    if (container) {
      container.innerHTML = '<div style="text-align: center; padding: 40px; color: #dc3545;">❌ Erro ao carregar lotes</div>';
    }
  }
}

// ==================== APLICAR FILTROS ====================
function aplicarFiltros() {
  const filtroLote = document.getElementById("filtroLote")?.value.toLowerCase().trim() || "";
  const filtroMaterial = document.getElementById("filtroMaterial")?.value.toLowerCase().trim() || "";
  const filtroValidade = document.getElementById("filtroValidade")?.value || "";
  const filtroStatus = document.getElementById("filtroStatus")?.value || "";
  const filtroArsenal = document.getElementById("filtroArsenal")?.value || "";
  
  const lotesArray = [];
  
  for (let numero in todosLotes) {
    const lote = todosLotes[numero];
    
    if (filtroLote && !numero.toLowerCase().includes(filtroLote)) continue;
    if (filtroMaterial) {
      const temMaterial = lote.materiais.some(m => m.descricao.toLowerCase().includes(filtroMaterial));
      if (!temMaterial) continue;
    }
    if (filtroValidade) {
      const statusValidade = getStatusValidade(lote.dataValidade);
      if (filtroValidade !== statusValidade) continue;
    }
    if (filtroStatus && lote.status !== filtroStatus) continue;
    if (filtroArsenal && lote.tipoArsenal !== filtroArsenal) continue;
    
    lotesArray.push(lote);
  }
  
  lotesArray.sort((a, b) => {
    const diasA = calcularDiasRestantes(a.dataValidade) ?? 999;
    const diasB = calcularDiasRestantes(b.dataValidade) ?? 999;
    return diasA - diasB;
  });
  
  renderizarLotes(lotesArray);
}

// ==================== RENDERIZAR LOTES ====================
function renderizarLotes(lotesArray) {
  const container = document.getElementById("listaLotes");
  if (!container) return;
  
  if (lotesArray.length === 0) {
    container.innerHTML = '<div style="text-align: center; padding: 40px; color: #999;">📦 Nenhum lote encontrado</div>';
    return;
  }
  
  let html = '';
  
  for (const lote of lotesArray) {
    const statusValidade = getStatusValidade(lote.dataValidade);
    const diasRestantes = calcularDiasRestantes(lote.dataValidade);
    
    let badgeValidade = '';
    if (statusValidade === "vencido") badgeValidade = '<span class="badge-status badge-vencido">⚠️ VENCIDO</span>';
    else if (statusValidade === "faltam_30_dias") badgeValidade = '<span class="badge-status badge-faltam-30-dias">⏳ Faltam 30 dias</span>';
    else if (statusValidade === "faltam_60_dias") badgeValidade = '<span class="badge-status badge-faltam-60-dias">⏳ Faltam 60 dias</span>';
    else if (statusValidade === "faltam_90_dias") badgeValidade = '<span class="badge-status badge-faltam-90-dias">⏳ Faltam 90 dias</span>';
    else if (statusValidade === "proximo") badgeValidade = `<span class="badge-status badge-proximo">⏰ ${diasRestantes} dias</span>`;
    else if (statusValidade === "valido") badgeValidade = `<span class="badge-status badge-ativo">✅ ${diasRestantes} dias</span>`;
    
    const corBorda = lote.tipoArsenal === "critico" ? "#dc3545" : "#17a2b8";
    const bgColor = lote.tipoArsenal === "critico" ? "#fff5f5" : "#e1f5fe";
    
    const materiaisUnicos = {};
    for (const m of lote.materiais) {
      if (!materiaisUnicos[m.descricao]) {
        materiaisUnicos[m.descricao] = { quantidade: 0, descricao: m.descricao };
      }
      materiaisUnicos[m.descricao].quantidade += m.quantidade;
    }
    
    html += `
      <div class="card-lote ${lote.status === 'bloqueado' ? 'bloqueado' : ''}" style="border-left: 4px solid ${corBorda}; background: ${bgColor}; margin-bottom: 16px; border-radius: 8px; padding: 16px;">
        <div class="lote-header" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; margin-bottom: 12px;">
          <div class="lote-numero">
            🏷️ <strong>Lote: ${escapeHtml(lote.numero)}</strong>
            ${badgeValidade}
            <span class="badge-status ${lote.status === 'bloqueado' ? 'badge-bloqueado' : 'badge-ativo'}" style="margin-left: 8px;">
              ${lote.status === 'bloqueado' ? '🔒 BLOQUEADO' : '✅ ATIVO'}
            </span>
          </div>
        </div>
        
        <div class="lote-info" style="display: flex; flex-wrap: wrap; gap: 16px; margin-bottom: 12px;">
          <div><strong>🔢 Quantidade total:</strong> ${lote.quantidadeTotal} un</div>
          <div><strong>📅 Validade:</strong> ${lote.dataValidadeFormatada || 'N/A'}</div>
          <div><strong>📅 Criação:</strong> ${formatarData(lote.dataCriacao)}</div>
          ${lote.kitNome ? `<div><strong>🎯 Kit:</strong> ${escapeHtml(lote.kitNome)}</div>` : ''}
          <div><strong>🏥 Arsenal:</strong> ${lote.tipoArsenal === "critico" ? "🔴 Crítico" : "📦 Não-Crítico"}</div>
          <div><strong>📜 Eventos:</strong> ${lote.historicoEventos.length}</div>
        </div>
        
        <div class="materiais-lote" style="margin-bottom: 12px;">
          <strong>📋 Materiais:</strong>
          <div class="lista-materiais-lote" style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px;">
            ${Object.values(materiaisUnicos).map(m => `<span style="background: #e9ecef; padding: 4px 10px; border-radius: 16px; font-size: 12px;">📦 ${escapeHtml(m.descricao)} (${m.quantidade})</span>`).join('')}
          </div>
        </div>
        
        <div class="lote-acoes" style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button class="btn-detalhes" onclick="window.verDetalhesLote('${escapeHtml(lote.numero)}')" style="background: #007bff; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;">🔍 Detalhes</button>
          <button class="btn-historico-lote" onclick="window.verHistoricoLote('${escapeHtml(lote.numero)}')" style="background: #6c757d; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;">📜 Histórico (${lote.historicoEventos.length})</button>
          <button class="btn-rastreio" onclick="window.verRastreabilidade('${escapeHtml(lote.numero)}')" style="background: #17a2b8; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;">🔗 Rastreabilidade</button>
          ${lote.status === 'bloqueado' 
            ? `<button class="btn-desbloquear" onclick="window.desbloquearLote('${escapeHtml(lote.numero)}')" style="background: #28a745; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;">🔓 Desbloquear</button>`
            : `<button class="btn-bloquear" onclick="window.bloquearLote('${escapeHtml(lote.numero)}')" style="background: #dc3545; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;">🔒 Bloquear</button>`
          }
        </div>
      </div>
    `;
  }
  
  container.innerHTML = html;
}

// ==================== HISTÓRICO DO LOTE ====================
window.verHistoricoLote = async function(numeroLote) {
  const lote = todosLotes[numeroLote];
  if (!lote) {
    alert("Lote não encontrado!");
    return;
  }
  
  const modal = document.getElementById("modalDetalhesLote");
  const titulo = document.getElementById("modalLoteTitulo");
  const conteudo = document.getElementById("modalLoteConteudo");
  
  titulo.textContent = `📜 Histórico do Lote: ${numeroLote}`;
  
  const etapasOrdem = ["criacao", "conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico", "critico", "esterilizar", "arsenal_nao_critico", "arsenal_critico", "em_uso"];
  
  let html = `<div style="max-height: 500px; overflow-y: auto;">`;
  
  if (lote.historicoEventos.length === 0) {
    html += `
      <div style="text-align: center; padding: 40px;">
        <div style="font-size: 48px; margin-bottom: 16px;">📭</div>
        <div style="font-size: 18px; color: #666;">Nenhum movimento registrado para este lote</div>
      </div>
    `;
  } else {
    const eventosFluxo = lote.historicoEventos.filter(e => e.de && e.para);
    
    if (eventosFluxo.length > 0) {
      html += `
        <div style="margin-bottom: 20px;">
          <div style="background: #007bff; color: white; padding: 8px 12px; border-radius: 6px; margin-bottom: 10px;">
            📋 MOVIMENTAÇÕES NO FLUXO CME (${eventosFluxo.length})
          </div>
      `;
      
      for (const evento of eventosFluxo) {
        const de = evento.de || "?";
        const para = evento.para || "?";
        const indexDe = etapasOrdem.indexOf(de);
        const indexPara = etapasOrdem.indexOf(para);
        const isRetrabalho = indexPara < indexDe && indexDe !== -1 && indexPara !== -1;
        
        html += `
          <div style="border-left: 3px solid ${isRetrabalho ? '#dc3545' : '#28a745'}; margin-bottom: 12px; padding: 10px; background: #f8f9fa; border-radius: 6px;">
            <div><strong>📦 ${escapeHtml(evento.materialDesc || "Material")}</strong></div>
            <div><strong>🔄 Fluxo:</strong> ${de} → ${para}</div>
            <div>📅 ${evento.data || formatarDataHora(evento.timestamp)}</div>
            <div>👤 ${evento.usuario || "Sistema"}</div>
            ${isRetrabalho ? '<div style="color: #dc3545; font-size: 12px; margin-top: 4px;">⚠️ RETRABALHO DETECTADO</div>' : ''}
          </div>
        `;
      }
      html += `</div>`;
    }
  }
  
  html += `</div>`;
  conteudo.innerHTML = html;
  modal.style.display = "flex";
};

// ==================== RASTREABILIDADE COMPLETA ====================
window.verRastreabilidade = async function(numeroLote) {
  rastreioAtualLote = numeroLote;
  modoRastreioReverso = false;
  await exibirRastreabilidade();
};

window.alternarRastreio = async function() {
  modoRastreioReverso = !modoRastreioReverso;
  await exibirRastreabilidade();
};

async function exibirRastreabilidade() {
  const numeroLote = rastreioAtualLote;
  const lote = todosLotes[numeroLote];
  if (!lote) {
    alert("Lote não encontrado!");
    return;
  }
  
  const modal = document.getElementById("modalRastreabilidade");
  const titulo = document.getElementById("modalRastreioTitulo");
  const conteudo = document.getElementById("modalRastreioConteudo");
  const btnAlternar = document.getElementById("btnAlternarRastreio");
  
  titulo.innerHTML = `${modoRastreioReverso ? '🔍 RASTREIO REVERSO (Uso → Origem)' : '🔍 RASTREABILIDADE COMPLETA (Origem → Uso)'} : ${numeroLote}`;
  if (btnAlternar) {
    btnAlternar.textContent = modoRastreioReverso ? '🔄 Rastreio Normal (Origem → Uso)' : '🔄 Rastreio Reverso (Uso → Origem)';
  }
  
  if (modoRastreioReverso) {
    await exibirRastreioReverso(lote, conteudo);
  } else {
    await exibirRastreioNormal(lote, conteudo);
  }
  
  modal.style.display = "flex";
}

// ==================== RASTREIO NORMAL ====================
async function exibirRastreioNormal(lote, conteudo) {
  const etapasOrdem = ["conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico", "critico", "esterilizar", "arsenal_nao_critico", "arsenal_critico", "em_uso"];
  
  const nomesEtapas = {
    "conferencia": "📋 CONFERÊNCIA",
    "lavagem": "🧼 LAVAGEM",
    "desinfeccao": "🧴 DESINFECÇÃO",
    "semi_critico": "🟡 SEMI-CRÍTICO",
    "nao_critico": "🟢 NÃO-CRÍTICO",
    "critico": "🔴 CRÍTICO",
    "esterilizar": "🔥 ESTERILIZAÇÃO",
    "arsenal_nao_critico": "📦 ARSENAL NÃO-CRÍTICO",
    "arsenal_critico": "🏥 ARSENAL CRÍTICO",
    "em_uso": "🔄 EM USO"
  };
  
  const coresEtapas = {
    "conferencia": "#6c757d",
    "lavagem": "#17a2b8",
    "desinfeccao": "#20c997",
    "semi_critico": "#ffc107",
    "nao_critico": "#28a745",
    "critico": "#dc3545",
    "esterilizar": "#fd7e14",
    "arsenal_nao_critico": "#6f42c1",
    "arsenal_critico": "#e83e8c",
    "em_uso": "#9c27b0"
  };
  
  let html = `
    <div style="margin-bottom: 20px; padding: 15px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border-radius: 12px;">
      <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px;">
        <span style="font-size: 24px;">🔗</span>
        <strong style="font-size: 18px;">RASTREABILIDADE COMPLETA</strong>
      </div>
      <div style="font-size: 12px; opacity: 0.9;">
        Trajetória completa do lote desde a entrada até o uso final
      </div>
    </div>
    <div style="max-height: 500px; overflow-y: auto;">
  `;
  
  for (const material of lote.materiais) {
    const eventos = lote.historicoEventos.filter(e => e.materialId === material.id).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    const statusAtual = material.status || "conferencia";
    
    let statusMaterial = "📦 DISPONÍVEL";
    let statusCor = "#28a745";
    
    if (statusAtual === "em_uso") {
      statusMaterial = "🔄 EM USO";
      statusCor = "#9c27b0";
    } else if (material.loteBloqueado) {
      statusMaterial = "🔒 BLOQUEADO";
      statusCor = "#dc3545";
    }
    
    html += `
      <div style="border: 1px solid #ddd; border-radius: 12px; padding: 16px; margin-bottom: 16px; background: white; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; margin-bottom: 12px;">
          <div>
            <strong style="font-size: 16px;">📦 ${escapeHtml(material.descricao)}</strong>
            <span style="display: inline-block; margin-left: 10px; background: ${statusCor}; color: white; padding: 2px 8px; border-radius: 20px; font-size: 11px;">${statusMaterial}</span>
          </div>
          <div style="font-size: 12px; color: #666;">🔢 ${material.quantidade} un</div>
        </div>
        
        <div style="margin-bottom: 12px;">
          <div style="font-weight: bold; margin-bottom: 8px;">📍 TRAJETÓRIA:</div>
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px;">
    `;
    
    let etapasExibidas = [];
    for (const ev of eventos) {
      const etapaNome = nomesEtapas[ev.para] || ev.para;
      const etapaCor = coresEtapas[ev.para] || "#6c757d";
      
      if (!etapasExibidas.includes(ev.para)) {
        etapasExibidas.push(ev.para);
        html += `
          <div style="display: inline-flex; align-items: center;">
            <div style="background: ${etapaCor}; color: white; padding: 4px 10px; border-radius: 6px; font-size: 11px;">${etapaNome}</div>
            <span style="margin: 0 2px; color: #999;">→</span>
          </div>
        `;
      }
    }
    
    if (!etapasExibidas.includes(statusAtual)) {
      const etapaNome = nomesEtapas[statusAtual] || statusAtual;
      const etapaCor = coresEtapas[statusAtual] || "#6c757d";
      html += `
        <div style="display: inline-flex; align-items: center;">
          <div style="background: ${etapaCor}; color: white; padding: 4px 10px; border-radius: 6px; font-size: 11px; box-shadow: 0 0 0 2px #333;">📍 ${etapaNome}</div>
        </div>
      `;
    }
    
    html += `</div></div>`;
    
    if (material.dataValidade) {
      const diasRestantes = calcularDiasRestantes(material.dataValidade);
      const validadeCor = diasRestantes < 0 ? '#dc3545' : (diasRestantes < 7 ? '#ffc107' : '#28a745');
      html += `
        <div style="margin-top: 8px; font-size: 12px;">
          📅 Validade: ${material.dataValidadeFormatada || 'N/A'} 
          <span style="color: ${validadeCor};">(${diasRestantes < 0 ? 'VENCIDO' : `${diasRestantes} dias`})</span>
        </div>
      `;
    }
    
    html += `</div>`;
  }
  
  html += `</div>`;
  conteudo.innerHTML = html;
}

// ==================== RASTREIO REVERSO ====================
async function exibirRastreioReverso(lote, conteudo) {
  let html = `
    <div style="margin-bottom: 20px; padding: 15px; background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); color: white; border-radius: 12px;">
      <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px;">
        <span style="font-size: 24px;">🔙</span>
        <strong style="font-size: 18px;">RASTREIO REVERSO</strong>
      </div>
      <div style="font-size: 12px; opacity: 0.9;">
        Rastreando a origem do material e identificando possíveis problemas
      </div>
    </div>
    <div style="max-height: 500px; overflow-y: auto;">
  `;
  
  for (const material of lote.materiais) {
    const statusAtual = material.status || "conferencia";
    const estaEmUso = (statusAtual === "em_uso");
    const estaNoArsenal = (statusAtual === "arsenal_critico" || statusAtual === "arsenal_nao_critico");
    
    html += `
      <div style="border: 1px solid #ddd; border-radius: 12px; padding: 16px; margin-bottom: 16px; background: white;">
        <div style="margin-bottom: 12px;">
          <strong style="font-size: 16px;">📦 ${escapeHtml(material.descricao)}</strong>
          <span style="display: inline-block; margin-left: 10px; background: ${estaEmUso ? '#9c27b0' : (estaNoArsenal ? '#28a745' : '#6c757d')}; color: white; padding: 2px 8px; border-radius: 20px; font-size: 11px;">
            ${estaEmUso ? '🔄 EM USO' : (estaNoArsenal ? '✅ DISPONÍVEL' : '⚙️ PROCESSANDO')}
          </span>
        </div>
    `;
    
    if (estaEmUso) {
      html += `
        <div style="background: #fff3e0; border-radius: 8px; padding: 12px; margin-bottom: 12px;">
          <strong style="color: #e65100;">⚠️ MATERIAL EM USO CLÍNICO</strong>
          <div style="font-size: 12px; margin-top: 4px;">Ao retornar: Conferência → Lavagem → Desinfecção → Arsenal</div>
        </div>
      `;
    }
    
    let origem = "Sistema";
    if (material.origem === "almoxarifado") origem = "ALMOXARIFADO";
    else if (material.origem === "reserva_em_uso") origem = "RESERVA EM USO";
    else if (material.kitNome) origem = `KIT: ${material.kitNome}`;
    
    html += `
        <div style="background: #e8f5e9; border-radius: 8px; padding: 12px;">
          <div><strong>🏭 ORIGEM:</strong> ${origem}</div>
          <div style="font-size: 11px; color: #999; margin-top: 4px;">📅 ${formatarData(material.dataCriacao) || 'N/A'}</div>
        </div>
      </div>
    `;
  }
  
  html += `</div>`;
  conteudo.innerHTML = html;
}

// ==================== DETALHES DO LOTE ====================
window.verDetalhesLote = async function(numeroLote) {
  const lote = todosLotes[numeroLote];
  if (!lote) return alert("Lote não encontrado!");
  
  const modal = document.getElementById("modalDetalhesLote");
  const titulo = document.getElementById("modalLoteTitulo");
  const conteudo = document.getElementById("modalLoteConteudo");
  
  titulo.textContent = `📦 Detalhes do Lote: ${numeroLote}`;
  const diasRestantes = calcularDiasRestantes(lote.dataValidade);
  
  let html = `
    <div style="margin-bottom: 20px;">
      <table style="width: 100%;">
        <tr><td><strong>🔢 Número:</strong></td><td>${escapeHtml(numeroLote)}</td></tr>
        <tr><td><strong>📊 Status:</strong></td><td>${lote.status === 'bloqueado' ? '🔒 BLOQUEADO' : '✅ ATIVO'}</td></tr>
        <tr><td><strong>📅 Validade:</strong></td><td>${lote.dataValidadeFormatada || 'N/A'}</td></tr>
        <tr><td><strong>⏰ Dias restantes:</strong></td><td>${diasRestantes !== null ? (diasRestantes < 0 ? 'VENCIDO' : `${diasRestantes} dias`) : 'N/A'}</td></tr>
        <tr><td><strong>🔢 Quantidade total:</strong></td><td>${lote.quantidadeTotal} un</td></tr>
        ${lote.kitNome ? `<tr><td><strong>🎯 Kit:</strong></td><td>${escapeHtml(lote.kitNome)}</td></tr>` : ''}
        <tr><td><strong>🏥 Arsenal:</strong></td><td>${lote.tipoArsenal === "critico" ? "🔴 Crítico" : "📦 Não-Crítico"}</td></tr>
      </table>
    </div>
    <h3>📋 Materiais:</h3>
    <table style="width: 100%;">
      <thead><tr style="background: #f0f0f0;"><th>Material</th><th>Qtd</th><th>Status</th></tr></thead>
      <tbody>
        ${lote.materiais.map(m => `<tr><td>📦 ${escapeHtml(m.descricao)}</td><td>${m.quantidade}</td><td>${m.status || 'conferencia'}</td></tr>`).join('')}
      </tbody>
    </table>
  `;
  
  conteudo.innerHTML = html;
  modal.style.display = "flex";
};

// ==================== BLOQUEAR LOTE (VERSÃO COMPLETA) ====================
window.bloquearLote = async function(numeroLote) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem bloquear lotes!");
    return;
  }
  
  const lote = todosLotes[numeroLote];
  if (!lote) {
    alert("Lote não encontrado!");
    return;
  }
  
  const motivo = prompt(
    "🔒 MOTIVO DO BLOQUEIO:\n\n" +
    "1 - Validade vencida\n" +
    "2 - Recolhimento/Recall\n" +
    "3 - Quarentena\n" +
    "4 - Defeito identificado\n" +
    "5 - Aguardando laudo\n" +
    "6 - Outro (especificar)\n\n" +
    "Digite o número do motivo ou descreva:"
  );
  
  if (!motivo) {
    alert("❌ Bloqueio cancelado!");
    return;
  }
  
  const confirmar = confirm(
    `⚠️ ATENÇÃO!\n\n` +
    `Você está prestes a BLOQUEAR o lote ${numeroLote}.\n\n` +
    `📦 Materiais afetados: ${lote.materiais.length} tipo(s)\n` +
    `🔢 Quantidade total: ${lote.quantidadeTotal} unidade(s)\n` +
    `📅 Validade: ${lote.dataValidadeFormatada || 'N/A'}\n\n` +
    `✅ Lotes bloqueados NÃO podem ser utilizados em procedimentos clínicos.\n\n` +
    `Deseja continuar?`
  );
  
  if (!confirmar) return;
  
  try {
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    let atualizados = 0;
    const dataBloqueio = new Date().toLocaleString();
    const usuario = auth.currentUser?.email || "sistema";
    
    for (let id in materiais) {
      if (materiais[id].lote === numeroLote) {
        await update(ref(db, `materiais/${id}`), {
          loteBloqueado: true,
          dataBloqueio: Date.now(),
          dataBloqueioFormatada: dataBloqueio,
          motivoBloqueio: motivo,
          bloqueadoPor: usuario
        });
        
        // Registrar no histórico o bloqueio
        const historicoRef = ref(db, `historico/${id}`);
        const novoEvento = push(historicoRef);
        await set(novoEvento, {
          de: materiais[id].status || "conferencia",
          para: "bloqueado",
          data: dataBloqueio,
          usuario: usuario,
          timestamp: Date.now(),
          observacao: `Lote bloqueado. Motivo: ${motivo}`,
          tipo: "bloqueio"
        });
        
        atualizados++;
      }
    }
    
    alert(`✅ LOTE BLOQUEADO!\n\n📦 ${atualizados} material(is) bloqueado(s)\n🔒 Motivo: ${motivo}\n👤 Usuário: ${usuario}\n📅 Data: ${dataBloqueio}`);
    
    // Recarregar lista
    await carregarLotes();
    
  } catch (error) {
    console.error("Erro ao bloquear lote:", error);
    alert("❌ Erro ao bloquear lote");
  }
};

// ==================== DESBLOQUEAR LOTE ====================
window.desbloquearLote = async function(numeroLote) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem desbloquear lotes!");
    return;
  }
  
  const lote = todosLotes[numeroLote];
  if (!lote) {
    alert("Lote não encontrado!");
    return;
  }
  
  const confirmar = confirm(
    `⚠️ ATENÇÃO!\n\n` +
    `Você está prestes a DESBLOQUEAR o lote ${numeroLote}.\n\n` +
    `📦 Materiais afetados: ${lote.materiais.length} tipo(s)\n` +
    `🔢 Quantidade total: ${lote.quantidadeTotal} unidade(s)\n\n` +
    `✅ Após desbloqueado, o lote poderá ser utilizado novamente.\n\n` +
    `Deseja continuar?`
  );
  
  if (!confirmar) return;
  
  try {
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    let atualizados = 0;
    const dataDesbloqueio = new Date().toLocaleString();
    const usuario = auth.currentUser?.email || "sistema";
    
    for (let id in materiais) {
      if (materiais[id].lote === numeroLote) {
        // 🔧 CORREÇÃO: parêntese fechado corretamente
        await update(ref(db, `materiais/${id}`), {
          loteBloqueado: false,
          dataDesbloqueio: Date.now(),
          dataDesbloqueioFormatada: dataDesbloqueio,
          desbloqueadoPor: usuario
        });
        
        // Registrar no histórico o desbloqueio
        const historicoRef = ref(db, `historico/${id}`);
        const novoEvento = push(historicoRef);
        await set(novoEvento, {
          de: "bloqueado",
          para: materiais[id].status || "conferencia",
          data: dataDesbloqueio,
          usuario: usuario,
          timestamp: Date.now(),
          observacao: "Lote desbloqueado",
          tipo: "desbloqueio"
        });
        
        atualizados++;
      }
    }
    
    alert(`✅ LOTE DESBLOQUEADO!\n\n📦 ${atualizados} material(is) desbloqueado(s)`);
    
    // Recarregar lista
    await carregarLotes();
    
  } catch (error) {
    console.error("Erro ao desbloquear lote:", error);
    alert("❌ Erro ao desbloquear lote");
  }
};

// ==================== FUNÇÕES MODAL ====================
function fecharModalDetalhes() {
  document.getElementById("modalDetalhesLote").style.display = "none";
}

function fecharModalRastreabilidade() {
  document.getElementById("modalRastreabilidade").style.display = "none";
}

// ==================== EVENTOS ====================
function configurarEventos() {
  document.getElementById("logout")?.addEventListener("click", async () => {
    await logout();
    window.location.href = "login.html";
  });
  
  document.getElementById("btnRefreshLotes")?.addEventListener("click", carregarLotes);
  document.getElementById("btnAplicarFiltros")?.addEventListener("click", aplicarFiltros);
  document.getElementById("btnLimparFiltrosLotes")?.addEventListener("click", () => {
    ["filtroLote", "filtroMaterial", "filtroValidade", "filtroStatus", "filtroArsenal"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    aplicarFiltros();
  });
  
  document.getElementById("btnAlternarRastreio")?.addEventListener("click", window.alternarRastreio);
  
  window.onclick = (event) => {
    const modalDetalhes = document.getElementById("modalDetalhesLote");
    const modalRastreio = document.getElementById("modalRastreabilidade");
    if (event.target === modalDetalhes) fecharModalDetalhes();
    if (event.target === modalRastreio) fecharModalRastreabilidade();
  };
  
  const usuarioMenu = document.getElementById("usuarioMenu");
  const dropdown = document.getElementById("dropdownMenu");
  
  if (usuarioMenu && dropdown) {
    usuarioMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      dropdown.classList.toggle("show");
    });
    document.addEventListener("click", () => dropdown.classList.remove("show"));
  }
}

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
  if (nomeSpan) nomeSpan.textContent = dados?.nome || user.email;
  isAdmin = dados?.permissao === "admin";
  
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "inline-block";
    btnUsuarios.addEventListener("click", () => window.location.href = "usuarios.html");
  }
  
  await carregarLotes();
  setInterval(() => carregarLotes(), 30000);
});

configurarEventos();

window.fecharModalDetalhes = fecharModalDetalhes;
window.fecharModalRastreabilidade = fecharModalRastreabilidade;