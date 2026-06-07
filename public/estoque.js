import { auth, db } from "./firebase.js";
import { logout, verificarUsuarioAtivo } from './auth.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get, set, update, push, onValue, off, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// ==================== VARIÁVEIS GLOBAIS ====================
let isAdmin = false;
let dadosEstoque = {};
let catalogoCache = {};
let materiaisEmEstoque = new Map();

const setoresClinicos = {
  "AC": "Alojamento Conjunto", "CCC": "Clínica Cirúrgica", "CO": "Centro Obstétrico",
  "AMB": "Ambulatório", "BL": "Banco de Leite", "EF": "Enfermaria", "CC": "Centro Cirúrgico"
};
const coresSetores = {
  "AC": "#4CAF50", "CCC": "#2196F3", "CO": "#FF9800",
  "AMB": "#9C27B0", "BL": "#00BCD4", "EF": "#FF5722", "CC": "#F44336"
};

const statusToLocal = {
  "conferencia": "expurgo", "lavagem": "expurgo", "desinfeccao": "expurgo",
  "semi_critico": "preparo", "nao_critico": "preparo", "critico": "preparo",
  "esterilizar": "organizacao", "armazenar": "organizacao",
  "arsenal_nao_critico": "arsenal_nao_critico", "arsenal_critico": "arsenal_critico", "em_uso": "em_uso"
};

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
function formatarData(timestamp) { return timestamp ? new Date(timestamp).toLocaleDateString('pt-BR') : 'N/A'; }
function formatarDataHora(timestamp) { return timestamp ? new Date(timestamp).toLocaleDateString('pt-BR') + ' ' + new Date(timestamp).toLocaleTimeString('pt-BR') : 'N/A'; }

async function registrarHistoricoEstoque(materialId, materialNome, tipo, quantidade, localizacao, observacao = "", usuario = null) {
  try {
    const historicoEstoqueRef = ref(db, `historico_estoque/${materialId}`);
    const novoEventoRef = push(historicoEstoqueRef);
    const agora = new Date();
    const dataFormatada = agora.toLocaleDateString("pt-BR") + ", " + agora.toLocaleTimeString("pt-BR");
    const usuarioFinal = usuario || auth.currentUser?.email || "sistema";
    await set(novoEventoRef, { tipo, quantidade, localizacao, observacao, data: dataFormatada, timestamp: Date.now(), usuario: usuarioFinal, materialNome, materialId });
    return true;
  } catch (error) { return false; }
}

async function carregarCatalogoCache() {
  if (Object.keys(catalogoCache).length === 0) {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    for (let id in catalogo) if (catalogo[id].nome) {
      catalogoCache[catalogo[id].nome.toLowerCase()] = { id, classificacao: catalogo[id].classificacao, nome: catalogo[id].nome };
      materiaisEmEstoque.set(catalogo[id].nome, id);
    }
  }
  return catalogoCache;
}

async function buscarSetoresMateriais() {
  try {
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    const setoresMap = new Map();
    const materiaisEmUso = [];
    for (let id in materiais) {
      const m = materiais[id];
      if (m.status === "em_uso" && m.setorDestino && m.descricao) {
        const chave = `${m.descricao}|${m.setorDestino}|${id}`;
        const info = { id, nome: m.descricao, setor: m.setorDestino, setorNome: m.setorDestinoNome || setoresClinicos[m.setorDestino], dataEmUso: m.dataEmUso, quantidade: m.quantidade || 1, usuario: m.usuarioEmUso, lote: m.lote };
        setoresMap.set(chave, info);
        materiaisEmUso.push(info);
      }
    }
    return { map: setoresMap, lista: materiaisEmUso };
  } catch (error) { return { map: new Map(), lista: [] }; }
}

async function recalcEstoque() {
  console.log("🔄 RECALCULANDO ESTOQUE...");
  
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  console.log(`📊 Materiais no fluxo: ${Object.keys(materiais).length}`);
  
  await carregarCatalogoCache();
  console.log(`📊 Catálogo em cache: ${Object.keys(catalogoCache).length} itens`);
  
  const fluxoEstoque = {};
  
  for (let id in materiais) {
    const m = materiais[id];
    const nome = m.descricao;
    const qtd = m.quantidade || 1;
    const status = m.status || "conferencia";
    const local = statusToLocal[status] || "almoxarifado";
    
    console.log(`   Processando: ${nome} (${status}) -> ${local} (${qtd})`);
    
    const catInfo = catalogoCache[nome?.toLowerCase()];
    if (!catInfo) {
      console.warn(`⚠️ Material sem catálogo: ${nome}`);
      continue;
    }
    
    const materialId = catInfo.id;
    if (!fluxoEstoque[materialId]) {
      fluxoEstoque[materialId] = {
        nome: catInfo.nome,
        classificacao: catInfo.classificacao,
        quantidadePorLocal: {}
      };
    }
    fluxoEstoque[materialId].quantidadePorLocal[local] = (fluxoEstoque[materialId].quantidadePorLocal[local] || 0) + qtd;
  }
  
  const estoqueAtualSnap = await get(ref(db, "estoque"));
  const estoqueAtual = estoqueAtualSnap.val() || {};
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  const updates = [];
  const todasLocalizacoes = ["almoxarifado","expurgo","preparo","organizacao","arsenal_critico","arsenal_nao_critico","em_uso",
                              "estoque_AC","estoque_CCC","estoque_CO","estoque_AMB","estoque_BL","estoque_EF","estoque_CC"];
  const todosIds = new Set([...Object.keys(estoqueAtual), ...Object.keys(catalogo)]);
  
  for (let materialId of todosIds) {
    const itemCatalogo = catalogo[materialId];
    if (!itemCatalogo) continue;
    
    const quantidadesFluxo = fluxoEstoque[materialId]?.quantidadePorLocal || {};
    const quantidadesAtuais = estoqueAtual[materialId]?.quantidadePorLocal || {};
    
// Começa com as quantidades do fluxo (valores corretos do fluxo)
const quantidadesMescladas = { ...quantidadesFluxo };
// Para cada local que existia no estoque atual, se não estiver no fluxo, mantém o valor se for almoxarifado, senão zera
for (let local in quantidadesAtuais) {
    if (quantidadesMescladas[local] === undefined) {
        if (local === "almoxarifado") {
            // Preserva o almoxarifado do estoque atual (entradas manuais)
            quantidadesMescladas[local] = quantidadesAtuais[local];
        } else {
            quantidadesMescladas[local] = 0;
        }
    }
}
// Garante que todas as localizações conhecidas existam
const todasLocalizacoes = ["almoxarifado","expurgo","preparo","organizacao","arsenal_critico","arsenal_nao_critico","em_uso","estoque_AC","estoque_CCC","estoque_CO","estoque_AMB","estoque_BL","estoque_EF","estoque_CC"];
for (let local of todasLocalizacoes) {
    if (quantidadesMescladas[local] === undefined) quantidadesMescladas[local] = 0;
}
    
    const total = Object.values(quantidadesMescladas).reduce((s,q)=>s+q,0);
    
    updates.push(update(ref(db, `estoque/${materialId}`), {
      quantidadePorLocal: quantidadesMescladas,
      quantidadeTotal: total,
      ultimaAtualizacao: Date.now(),
      nome: itemCatalogo.nome,
      classificacao: itemCatalogo.classificacao || "nao_critico",
      estoqueMinimo: estoqueAtual[materialId]?.estoqueMinimo ?? 10,
      pontoPedido: estoqueAtual[materialId]?.pontoPedido ?? 20
    }));
  }
  
  await Promise.all(updates);
  
  const novoSNAP = await get(ref(db, "estoque"));
  dadosEstoque = novoSNAP.val() || {};
  
  let totalGeral = 0, comEstoque = 0;
  for (let id in dadosEstoque) {
    const q = dadosEstoque[id].quantidadeTotal || 0;
    totalGeral += q;
    if (q > 0) comEstoque++;
  }
  console.log(`✅ Estoque sincronizado: ${comEstoque} materiais com estoque, total ${totalGeral}`);
  return true;
}

let pendingUpdate = false;
function agendarAtualizacao() {
  if (pendingUpdate) return;
  pendingUpdate = true;
  setTimeout(async () => { await recalcEstoque(); aplicarFiltros(); pendingUpdate = false; }, 100);
}
function iniciarListenerFluxo() { onValue(ref(db, "materiais"), () => { agendarAtualizacao(); }); }

async function forcarAtualizacao() {
  await recalcEstoque();
  const novoSNAP = await get(ref(db, "estoque"));
  dadosEstoque = novoSNAP.val() || {};
  aplicarFiltros();
  const filtroAtual = document.getElementById("filtroSetorKit")?.value || "";
  await renderizarKitsProntos(filtroAtual);
}

async function renderizarEstoque(estoqueArray) {
  const container = document.getElementById("listaEstoque");
  if (!container) return;
  const { lista: materiaisEmUso } = await buscarSetoresMateriais();
  const materiaisPorNome = new Map();
  for (const mat of materiaisEmUso) {
    if (!materiaisPorNome.has(mat.nome)) materiaisPorNome.set(mat.nome, []);
    materiaisPorNome.get(mat.nome).push(mat);
  }
  if (estoqueArray.length === 0) { container.innerHTML = '<div style="text-align:center; padding:60px;">📦 Nenhum material encontrado.</div>'; return; }
  const nomesLocal = {
    almoxarifado: "🏠 Almoxarifado Central", expurgo: "🧼 Expurgo", preparo: "⚕️ Preparo",
    organizacao: "📦 Organização", arsenal_critico: "🔴 Arsenal Crítico", arsenal_nao_critico: "📦 Arsenal Não-Crítico",
    em_uso: "🔄 EM USO", estoque_AC: "🏥 Estoque AC", estoque_CCC: "🏥 Estoque CCC", estoque_CO: "🏥 Estoque CO",
    estoque_AMB: "🏥 Estoque AMB", estoque_BL: "🏥 Estoque BL", estoque_EF: "🏥 Estoque EF", estoque_CC: "🏥 Estoque CC"
  };
  let html = '';
  for (const item of estoqueArray) {
    const quantidades = item.quantidadePorLocal || {};
    const total = item.quantidadeTotal || 0;
    const isVazio = total === 0;
    const materiaisEmUsoDesteNome = materiaisPorNome.get(item.nome) || [];
    const temEmUso = materiaisEmUsoDesteNome.length > 0;
    const localizacoesList = [];
    for (let local in quantidades) {
      const qtd = quantidades[local];
      if (qtd > 0) {
        let localHtml = `${nomesLocal[local] || local}: <strong>${qtd}</strong>`;
        if (local === "em_uso" && temEmUso) {
          const setoresHtml = materiaisEmUsoDesteNome.map(m => `<span style="display:inline-flex;align-items:center;gap:4px;background:${coresSetores[m.setor] || '#9c27b0'}20;color:${coresSetores[m.setor] || '#9c27b0'};padding:2px 8px;border-radius:12px;margin:2px;font-size:11px;">🏥 ${m.setor} - ${m.setorNome} (${m.quantidade} un)</span>`).join('');
          localHtml += `<div style="margin-top:5px;">${setoresHtml}</div>`;
        }
        localizacoesList.push(localHtml);
      }
    }
    if (isVazio) localizacoesList.push('<span style="color:#6c757d;">📭 Nenhuma unidade</span>');
    let emUsoHtml = '';
    if (temEmUso && materiaisEmUsoDesteNome.length > 0) {
      emUsoHtml = `<div style="background:#f3e5f5;border-left:4px solid #9c27b0;padding:10px;margin:10px 0;border-radius:8px;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;"><span>📤</span><strong>EM USO CLÍNICO (${materiaisEmUsoDesteNome.length} local(is))</strong></div>
        ${materiaisEmUsoDesteNome.map(m => `<div style="background:${coresSetores[m.setor] || '#9c27b0'}10;border-left:3px solid ${coresSetores[m.setor] || '#9c27b0'};padding:8px;margin:8px 0;border-radius:6px;font-size:12px;">
          <div><strong>🏥 ${m.setor} - ${m.setorNome}</strong></div>
          <div>🔢 ${m.quantidade} un | 🎫 ${escapeHtml(m.lote || "N/A")}</div>
          <div>👤 ${escapeHtml(m.usuario || "N/A")} | 🕐 ${formatarDataHora(m.dataEmUso)}</div>
          <button class="btn-ver-setor-detalhe" onclick="verDetalhesMaterialEmUso('${m.id}')" style="margin-top:6px;background:${coresSetores[m.setor] || '#9c27b0'};color:white;border:none;padding:4px 8px;border-radius:4px;">🔍 Ver</button>
        </div>`).join('')}
      </div>`;
    }
    let cardClass = isVazio ? 'estoque-vazio' : (item.statusEstoque === 'critico' ? 'estoque-critico' : (item.statusEstoque === 'baixo' ? 'estoque-baixo' : ''));
    html += `
      <div class="card-estoque ${cardClass}" data-id="${item.id}">
        <div class="estoque-nome">📦 ${escapeHtml(item.nome)} <span class="badge-classificacao">${item.classificacao === "critico" ? "🔴 Crítico" : (item.classificacao === "semi_critico" ? "🟡 Semicrítico" : "🟢 Não crítico")}</span></div>
        <div class="estoque-quantidade">📊 Total: ${total} unidade(s)</div>
        <div class="localizacoes">${localizacoesList.join(' | ')}</div>
        ${emUsoHtml}
        <div class="acoes-estoque">
          <button class="btn-entrada" onclick="abrirModalEntrada('${item.id}', '${escapeHtml(item.nome)}')">📥 Entrada</button>
          <button class="btn-saida" onclick="abrirModalSaida('${item.id}', '${escapeHtml(item.nome)}')" ${isVazio ? 'disabled' : ''}>📤 Saída</button>
          <button class="btn-transferir" onclick="abrirModalTransferir('${item.id}', '${escapeHtml(item.nome)}')">🔄 Transferir</button>
          <button class="btn-historico-estoque" onclick="verHistoricoEstoque('${item.id}', '${escapeHtml(item.nome)}')">📜 Histórico</button>
          <button class="btn-ajustar" onclick="ajustarParametros('${item.id}', '${escapeHtml(item.nome)}')">⚙️ Ajustar</button>
        </div>
      </div>
    `;
  }
  container.innerHTML = html;
}

async function renderizarKitsProntos(filtroSetor = "", filtroValidade = null) {
  const container = document.getElementById("listaKitsProntos");
  if (!container) return;
  const snap = await get(ref(db, "kits_estoque"));
  const kits = snap.val() || {};
  if (Object.keys(kits).length === 0) {
    container.innerHTML = '<div style="text-align:center; padding:20px;">📭 Nenhum kit pronto disponível.</div>';
    return;
  }
  const localMap = {
    almoxarifado: "Almoxarifado Central",
    AC: "AC - Alojamento Conjunto", CCC: "CCC - Clínica Cirúrgica", CO: "CO - Centro Obstétrico",
    AMB: "AMB - Ambulatório", BL: "BL - Banco de Leite", EF: "EF - Enfermaria", CC: "CC - Centro Cirúrgico"
  };
  
  // Obter filtro de validade do elemento select, se não for passado como argumento
  if (filtroValidade === null) {
    const selectValidade = document.getElementById("filtroValidadeKit");
    if (selectValidade) filtroValidade = selectValidade.value;
    else filtroValidade = "todos";
  }
  
  let html = '';
  for (const [kitId, locais] of Object.entries(kits)) {
    let nomeKit = kitId;
    const kitSnap = await get(ref(db, `kits/${kitId}`));
    if (kitSnap.exists()) nomeKit = kitSnap.val().nome || kitId;
    for (const [local, data] of Object.entries(locais)) {
      if (filtroSetor && local !== filtroSetor) continue;
      const quantidade = data.quantidade || 0;
      if (quantidade === 0) continue;
      
      // Calcular validade do kit
      const dataValidade = data.dataValidade ? new Date(data.dataValidade) : null;
      const hoje = new Date();
      let validadeHtml = '';
      let cardClass = '';
      let diffDias = null;
      if (dataValidade) {
        diffDias = Math.ceil((dataValidade - hoje) / (1000 * 60 * 60 * 24));
        if (diffDias <= 0) {
          cardClass = 'validade-vencido';
          validadeHtml = `<span style="color: #dc3545;">❌ VENCIDO</span>`;
        } else if (diffDias <= 7) {
          cardClass = 'validade-proximo';
          validadeHtml = `<span style="color: #ffc107;">⚠️ Vence em ${diffDias} dias</span>`;
        } else {
          validadeHtml = `<span>📅 Vence em ${diffDias} dias (${data.dataValidadeFormatada || dataValidade.toLocaleDateString('pt-BR')})</span>`;
        }
      } else {
        validadeHtml = `<span>📅 Sem validade</span>`;
      }
      
      // Aplicar filtro de validade
      if (filtroValidade === "vencidos" && (!dataValidade || diffDias > 0)) continue;
      if (filtroValidade === "proximos" && (!dataValidade || diffDias <= 0 || diffDias > 7)) continue;
      if (filtroValidade === "ok" && (!dataValidade || diffDias <= 7)) continue;
      
      // Dentro do for, após validadeHtml e cardClass
const materiais = data.materiais || [];
const materiaisResumo = materiais.map(m => `${m.nome} x${m.quantidade}`).join('\n');
const nomeLocal = localMap[local] || local;
const dataMontagem = data.dataMontagem ? new Date(data.dataMontagem).toLocaleDateString('pt-BR') + ' ' + new Date(data.dataMontagem).toLocaleTimeString('pt-BR') : 'N/A';

html += `
  <div class="card-kit-pronto ${cardClass}" data-kit="${kitId}" data-local="${local}">
    <div class="kit-header">
      <span class="kit-nome">🎯 ${escapeHtml(nomeKit)}</span>
      <span class="kit-local">📍 ${nomeLocal}</span>
    </div>
    <div class="kit-quantidade">📊 ${quantidade} unidade(s)</div>
    <div class="kit-validade">${validadeHtml}</div>
    <div class="kit-info" style="font-size: 11px; margin: 8px 0; padding: 6px; background: #f8f9fa; border-radius: 6px;">
      <div><strong>📅 Montagem:</strong> ${dataMontagem}</div>
      <div><strong>👤 Montado por:</strong> ${escapeHtml(data.montadoPor || '?')}</div>
      <div><strong>✅ Conferido por:</strong> ${escapeHtml(data.conferidoPor || '?')}</div>
      <div><strong>📄 Pedido:</strong> ${escapeHtml(data.numeroPedido || 'N/A')}</div>
      <div><strong>👨‍⚕️ Solicitante:</strong> ${escapeHtml(data.solicitante || '?')}</div>
      <div><strong>🏥 Setor:</strong> ${escapeHtml(data.setorSolicitante || '?')}</div>
      ${data.procedimento ? `<div><strong>🔪 Procedimento:</strong> ${escapeHtml(data.procedimento)}</div>` : ''}
    </div>
    <div class="acoes-kit">
      <button class="btn-detalhes-kit" onclick='verMateriaisKit(${JSON.stringify(materiaisResumo)})'>Ver materiais</button>
      <button class="btn-usar-kit" onclick="usarKitPronto('${kitId}', '${local}')">📤 Usar 1 kit</button>
      <button class="btn-transferir-kit" onclick="transferirKitPronto('${kitId}', '${local}', ${quantidade})">🔄 Transferir</button>
      ${data.montagemId ? `<button class="btn-rastrear-kit" onclick="verDetalhesMontagem('${data.montagemId}')">🔍 Rastrear</button>` : ''}
    </div>
  </div>
`;
        
    }
  }
  if (html === '') {
    container.innerHTML = '<div style="text-align:center; padding:20px;">📭 Nenhum kit encontrado para os filtros selecionados.</div>';
  } else {
    container.innerHTML = html;
  }
}

window.transferirKitPronto = async function(kitId, origem, quantidadeAtual) {
  if (!isAdmin) { alert("❌ Apenas administradores podem transferir kits."); return; }
  const qtdDisponivel = parseInt(quantidadeAtual);
  if (isNaN(qtdDisponivel) || qtdDisponivel <= 0) { alert("❌ Nenhuma unidade disponível."); return; }
  const localMap = {
    almoxarifado: "Almoxarifado Central",
    AC: "AC - Alojamento Conjunto", CCC: "CCC - Clínica Cirúrgica", CO: "CO - Centro Obstétrico",
    AMB: "AMB - Ambulatório", BL: "BL - Banco de Leite", EF: "EF - Enfermaria", CC: "CC - Centro Cirúrgico"
  };
  const destinos = Object.entries(localMap).filter(([key]) => key !== origem).map(([key, nome]) => `${key} - ${nome}`).join('\n');
  const destinoPrompt = prompt(`🔄 TRANSFERIR KIT\nKit: ${kitId}\nOrigem: ${localMap[origem]}\nDisponível: ${qtdDisponivel}\n\nDigite o código do destino:\n${destinos}`);
  if (!destinoPrompt) return;
  const destinoKey = destinoPrompt.trim();
  if (!localMap[destinoKey]) { alert("Destino inválido."); return; }
  if (destinoKey === origem) { alert("Destino não pode ser o mesmo da origem."); return; }
  const qtd = parseInt(prompt("Quantidade a transferir:", "1"));
  if (!qtd || qtd <= 0 || qtd > qtdDisponivel) { alert(`Quantidade inválida. Disponível: ${qtdDisponivel}`); return; }
  const refOrigem = ref(db, `kits_estoque/${kitId}/${origem}`);
  const refDestino = ref(db, `kits_estoque/${kitId}/${destinoKey}`);
  const snapOrigem = await get(refOrigem);
  const dataOrigem = snapOrigem.val() || {};
  const qtdOrigem = dataOrigem.quantidade || 0;
  if (qtdOrigem < qtd) { alert("Erro de consistência."); return; }
  const snapDestino = await get(refDestino);
  const dataDestino = snapDestino.val() || {};
  const qtdDestino = dataDestino.quantidade || 0;
    // Atualiza a origem (apenas reduz quantidade)
  await set(refOrigem, { ...dataOrigem, quantidade: qtdOrigem - qtd, ultimaAtualizacao: Date.now() });

  // Prepara os metadados da origem (tudo menos a quantidade)
  const metadados = { ...dataOrigem };
  delete metadados.quantidade;  // remove a quantidade, pois será somada separadamente

  // Atualiza o destino, preservando metadados da origem e mesclando com dados existentes
  await set(refDestino, {
    ...metadados,               // copia montadoPor, conferidoPor, dataMontagem, dataValidade, etc.
    ...dataDestino,             // mantém o que já existia no destino (ex: data de quando chegou)
    quantidade: qtdDestino + qtd,
    ultimaTransferencia: Date.now(),
    transferidoDe: origem,
    transferidoEm: Date.now(),
    ultimaAtualizacao: Date.now()
  });
  await registrarHistoricoEstoque(kitId, `Kit ${kitId}`, "transferencia", qtd, `${origem} → ${destinoKey}`, "Transferência entre estoques");
  alert(`✅ Transferidos ${qtd} kit(s) de ${localMap[origem]} para ${localMap[destinoKey]}.`);
  const filtroAtual = document.getElementById("filtroSetorKit")?.value || "";
  renderizarKitsProntos(filtroAtual);
};

window.abrirModalEntrada = async function(id, nome) {
  console.log("=== abrirModalEntrada chamada ===");
  console.log("ID recebido:", id);
  console.log("Nome recebido:", nome);
  console.log("isAdmin:", isAdmin);

  if (!isAdmin) { 
    alert("❌ Apenas administradores podem adicionar entrada no estoque!");
    return; 
  }
  
  const qtd = parseInt(prompt(`📥 ENTRADA\nMaterial: ${nome}\nQuantidade:`, "1"));
  if (!qtd || qtd <= 0) return;
  
  const observacao = prompt("Observação:", "Compra/Reposição");
  
  try {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    console.log("Catálogo carregado:", Object.keys(catalogo).length);
    
    let catalogoId = null;
    for (let catId in catalogo) {
      if (catalogo[catId].nome === nome) {
        catalogoId = catId;
        break;
      }
    }
    
    if (!catalogoId) {
      alert(`❌ Material "${nome}" não encontrado no catálogo!\n\nVerifique se o nome está exatamente igual ao cadastrado.`);
      return;
    }
    
    console.log("catalogoId encontrado:", catalogoId);
    
    const estoqueRef = ref(db, `estoque/${catalogoId}`);
    let estoque = (await get(estoqueRef)).val();
    
    if (!estoque) {
      console.log("Criando estrutura de estoque para", nome);
      estoque = {
        nome: nome,
        classificacao: catalogo[catalogoId]?.classificacao || "nao_critico",
        quantidadeTotal: 0,
        quantidadePorLocal: {
          almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
          arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0,
          estoque_AC: 0, estoque_CCC: 0, estoque_CO: 0,
          estoque_AMB: 0, estoque_BL: 0, estoque_EF: 0, estoque_CC: 0
        },
        estoqueMinimo: 10,
        pontoPedido: 20,
        ultimaAtualizacao: Date.now(),
        dataCriacao: Date.now()
      };
      await set(estoqueRef, estoque);
    }
    
    const qtdPorLocal = estoque.quantidadePorLocal || {};
    qtdPorLocal.almoxarifado = (qtdPorLocal.almoxarifado || 0) + qtd;
    const novoTotal = (estoque.quantidadeTotal || 0) + qtd;
    
    await update(estoqueRef, {
      quantidadePorLocal: qtdPorLocal,
      quantidadeTotal: novoTotal,
      ultimaAtualizacao: Date.now()
    });
    
    await registrarHistoricoEstoque(catalogoId, nome, "entrada", qtd, "almoxarifado", observacao);
    
    alert(`✅ +${qtd} ${nome} adicionado ao ALMOXARIFADO!\n📊 Novo total: ${novoTotal}`);
    
    // Forçar atualização da interface
    await forcarAtualizacao();
    
  } catch (error) {
    console.error("Erro ao processar entrada:", error);
    alert(`❌ Erro ao processar entrada: ${error.message}`);
  }
};

window.abrirModalSaida = async function(id, nome) {
  if (!isAdmin) { alert("❌ Apenas administradores."); return; }
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  let catalogoId = null;
  for (let catId in catalogo) if (catalogo[catId].nome === nome) { catalogoId = catId; break; }
  if (!catalogoId) { alert("Material não encontrado!"); return; }
  const estoqueRef = ref(db, `estoque/${catalogoId}`);
  const estoque = (await get(estoqueRef)).val();
  if (!estoque) { alert("Estoque vazio"); return; }
  const totalAtual = estoque.quantidadeTotal || 0;
  if (totalAtual === 0) { alert("Estoque vazio!"); return; }
  const qtd = parseInt(prompt(`📤 SAÍDA\nMaterial: ${nome}\nDisponível: ${totalAtual}\nQuantidade:`, "1"));
  if (!qtd || qtd <= 0 || qtd > totalAtual) { alert("Quantidade inválida"); return; }
  const destino = prompt("Destino da saída:", "Uso interno");
  const observacao = prompt("Observação:", "");
  const qtdPorLocal = estoque.quantidadePorLocal || {};
  let qtdRestante = qtd;
  if (qtdPorLocal.almoxarifado >= qtdRestante) { qtdPorLocal.almoxarifado -= qtdRestante; qtdRestante = 0; }
  else {
    qtdRestante -= qtdPorLocal.almoxarifado; qtdPorLocal.almoxarifado = 0;
    const locais = ["expurgo","preparo","organizacao","arsenal_nao_critico","arsenal_critico","em_uso",
                    "estoque_AC","estoque_CCC","estoque_CO","estoque_AMB","estoque_BL","estoque_EF","estoque_CC"];
    for (const local of locais) {
      if (qtdRestante <= 0) break;
      if ((qtdPorLocal[local] || 0) >= qtdRestante) { qtdPorLocal[local] -= qtdRestante; qtdRestante = 0; }
      else { qtdRestante -= (qtdPorLocal[local] || 0); qtdPorLocal[local] = 0; }
    }
  }
  const novoTotal = Object.values(qtdPorLocal).reduce((s,q)=>s+q,0);
  await update(estoqueRef, { quantidadePorLocal: qtdPorLocal, quantidadeTotal: novoTotal, ultimaAtualizacao: Date.now() });
  await registrarHistoricoEstoque(catalogoId, nome, "saida", qtd, destino, observacao);
  alert(`✅ -${qtd} ${nome}`);
  await forcarAtualizacao();
};

window.abrirModalTransferir = async function(materialId, materialNome) {
  if (!isAdmin) { alert("❌ Apenas administradores."); return; }
  const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
  const estoque = estoqueSnap.val();
  if (!estoque) { alert("Estoque não encontrado."); return; }
  const localizacoesEstoque = {
    almoxarifado: "Almoxarifado Central",
    estoque_AC: "Estoque AC", estoque_CCC: "Estoque CCC", estoque_CO: "Estoque CO",
    estoque_AMB: "Estoque AMB", estoque_BL: "Estoque BL", estoque_EF: "Estoque EF", estoque_CC: "Estoque CC"
  };
  let opcoesOrigem = [];
  for (const [chave, nome] of Object.entries(localizacoesEstoque)) {
    const qtd = estoque.quantidadePorLocal?.[chave] || 0;
    if (qtd > 0) opcoesOrigem.push(`${chave}|${nome} (${qtd} un)`);
  }
  if (opcoesOrigem.length === 0) { alert("Não há unidades em estoques setoriais."); return; }
  const escolhaOrigem = prompt(`🔄 TRANSFERIR\nMaterial: ${materialNome}\nOrigem:\n${opcoesOrigem.map((o,i)=>`${i+1} - ${o.split('|')[1]}`).join('\n')}`);
  if (!escolhaOrigem) return;
  const idxOrigem = parseInt(escolhaOrigem)-1;
  if (isNaN(idxOrigem) || idxOrigem<0 || idxOrigem>=opcoesOrigem.length) { alert("Inválido"); return; }
  const origemKey = opcoesOrigem[idxOrigem].split('|')[0];
  const qtdDisponivel = estoque.quantidadePorLocal?.[origemKey] || 0;
  const qtd = parseInt(prompt(`Quantidade (disponível: ${qtdDisponivel}):`, "1"));
  if (!qtd || qtd<=0 || qtd>qtdDisponivel) { alert("Inválido"); return; }
  let opcoesDestino = [];
  for (const [chave, nome] of Object.entries(localizacoesEstoque)) {
    if (chave !== origemKey) opcoesDestino.push(`${chave}|${nome}`);
  }
  const escolhaDestino = prompt(`Destino:\n${opcoesDestino.map((o,i)=>`${i+1} - ${o.split('|')[1]}`).join('\n')}`);
  if (!escolhaDestino) return;
  const idxDestino = parseInt(escolhaDestino)-1;
  if (isNaN(idxDestino) || idxDestino<0 || idxDestino>=opcoesDestino.length) { alert("Inválido"); return; }
  const destinoKey = opcoesDestino[idxDestino].split('|')[0];
  const sucesso = await transferirEstoque(materialId, origemKey, destinoKey, qtd);
  if (sucesso) {
    await registrarHistoricoEstoque(materialId, materialNome, "transferencia", qtd, `${origemKey} → ${destinoKey}`, "Transferência manual");
    alert(`✅ Transferido ${qtd} unidade(s).`);
    await forcarAtualizacao();
  } else alert("Erro na transferência.");
};

async function transferirEstoque(materialId, origem, destino, quantidade) {
  try {
    const estoqueRef = ref(db, `estoque/${materialId}`);
    const snap = await get(estoqueRef);
    const estoque = snap.val();
    if (!estoque) return false;
    const qtdPorLocal = estoque.quantidadePorLocal || {};
    if ((qtdPorLocal[origem] || 0) < quantidade) return false;
    const nova = { ...qtdPorLocal };
    nova[origem] = (nova[origem] || 0) - quantidade;
    nova[destino] = (nova[destino] || 0) + quantidade;
    const novoTotal = Object.values(nova).reduce((s,q)=>s+q,0);
    await update(estoqueRef, { quantidadePorLocal: nova, quantidadeTotal: novoTotal, ultimaAtualizacao: Date.now() });
    return true;
  } catch (error) { return false; }
}

window.verDetalhesMaterialEmUso = async function(materialId) {
  const snap = await get(ref(db, `materiais/${materialId}`));
  const material = snap.val();
  if (!material) { alert("Material não encontrado"); return; }
  alert(`📤 Material em Uso\n\n📦 ${material.descricao}\n🔢 ${material.quantidade || 1} un\n🎫 ${material.lote || "N/A"}\n🏥 ${material.setorDestino} - ${material.setorDestinoNome}\n👤 ${material.usuarioEmUso || "N/A"}\n🕐 ${formatarDataHora(material.dataEmUso)}`);
};

window.verHistoricoEstoque = async function(materialIdCatalogo, materialNome) {
  const modal = document.getElementById("modalHistoricoEstoque");
  const titulo = document.getElementById("modalHistoricoEstoqueTitulo");
  const conteudo = document.getElementById("modalHistoricoEstoqueConteudo");
  if (!modal) { alert("Modal não encontrado"); return; }
  titulo.textContent = `📜 Histórico - ${materialNome}`;
  modal.style.display = "flex";
  conteudo.innerHTML = "Carregando...";
  try {
    const historicoSnap = await get(ref(db, `historico_estoque/${materialIdCatalogo}`));
    const eventos = [];
    if (historicoSnap.exists()) {
      for (let evId in historicoSnap.val()) {
        const ev = historicoSnap.val()[evId];
        eventos.push({ tipo: ev.tipo, quantidade: ev.quantidade, localizacao: ev.localizacao, data: ev.data, usuario: ev.usuario, timestamp: ev.timestamp });
      }
    }
    eventos.sort((a,b)=>(a.timestamp||0)-(b.timestamp||0));
    if (eventos.length===0) conteudo.innerHTML = '<div style="text-align:center;padding:40px;">Nenhum movimento registrado</div>';
    else {
      let html = '<div style="max-height:400px;overflow-y:auto;">';
      for (const ev of eventos) {
        html += `<div style="border-left:3px solid #17a2b8;padding:10px;margin-bottom:10px;background:#e3f2fd;">
          <strong>${ev.tipo?.toUpperCase()}</strong><br>
          Quantidade: ${ev.quantidade}<br>
          Localização: ${ev.localizacao}<br>
          Data: ${ev.data}<br>
          Usuário: ${ev.usuario}
        </div>`;
      }
      html += '</div>';
      conteudo.innerHTML = html;
    }
  } catch (error) { conteudo.innerHTML = `<div style="color:red;">Erro: ${error.message}</div>`; }
};
window.fecharModalHistoricoEstoque = () => { document.getElementById("modalHistoricoEstoque").style.display = "none"; };

window.ajustarParametros = async (id, nome) => {
  if (!isAdmin) { alert("❌ Apenas administradores"); return; }
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  let catalogoId = null;
  for (let catId in catalogo) if (catalogo[catId].nome === nome) { catalogoId = catId; break; }
  if (!catalogoId) { alert("Material não encontrado no catálogo"); return; }
  const estoqueRef = ref(db, `estoque/${catalogoId}`);
  const estoque = (await get(estoqueRef)).val();
  if (!estoque) { alert("Estoque não encontrado"); return; }
  const opcao = prompt(`⚙️ Ajustar ${nome}\n1 - Estoque mínimo (atual: ${estoque.estoqueMinimo || 10})\n2 - Ponto de pedido (atual: ${estoque.pontoPedido || 20})`);
  if (opcao === "1") {
    const novo = parseInt(prompt("Novo estoque mínimo:", estoque.estoqueMinimo || 10));
    if (!isNaN(novo)) { await update(estoqueRef, { estoqueMinimo: novo }); alert(`✅ Estoque mínimo = ${novo}`); }
  } else if (opcao === "2") {
    const novo = parseInt(prompt("Novo ponto de pedido:", estoque.pontoPedido || 20));
    if (!isNaN(novo)) { await update(estoqueRef, { pontoPedido: novo }); alert(`✅ Ponto de pedido = ${novo}`); }
  } else alert("Opção inválida");
};

let timeoutFiltro = null;
async function aplicarFiltros() {
  if (timeoutFiltro) clearTimeout(timeoutFiltro);
  timeoutFiltro = setTimeout(async () => {
    const filtroNome = document.getElementById("filtroEstoque")?.value.toLowerCase().trim() || "";
    const filtroLocalizacao = document.getElementById("filtroLocalizacao")?.value || "";
    const filtroStatus = document.getElementById("filtroStatusEstoque")?.value || "";
    const filtroQuantidade = document.getElementById("filtroQuantidade")?.value || "todos";
    const filtroSetor = document.getElementById("filtroSetor")?.value || "";
    const estoqueArray = [];
    const { map: setoresMap } = await buscarSetoresMateriais();
    for (let id in dadosEstoque) {
      const item = dadosEstoque[id];
      const total = item.quantidadeTotal || 0;
      let statusItem = "normal";
      if (total === 0) statusItem = "vazio";
      else if (total <= (item.estoqueMinimo || 10)) statusItem = "critico";
      else if (total <= (item.pontoPedido || 20)) statusItem = "baixo";
      const nome = item.nome || "";
      if (filtroNome && !nome.toLowerCase().includes(filtroNome)) continue;
      if (filtroStatus && statusItem !== filtroStatus) continue;
      if (filtroQuantidade === "com_estoque" && total === 0) continue;
      if (filtroQuantidade === "sem_estoque" && total > 0) continue;
      if (filtroQuantidade === "critico" && (total > (item.estoqueMinimo || 10) || total === 0)) continue;
      if (filtroQuantidade === "baixo" && (total > (item.pontoPedido || 20) || total === 0)) continue;
      if (filtroSetor) {
        const setorInfo = setoresMap.get(nome);
        if (!setorInfo || setorInfo.setor !== filtroSetor) continue;
      }
      if (filtroLocalizacao && filtroLocalizacao !== "") {
        const qtdLocal = item.quantidadePorLocal?.[filtroLocalizacao] || 0;
        if (total === 0 && filtroQuantidade !== "sem_estoque") continue;
        if (qtdLocal === 0 && total > 0) continue;
      }
      estoqueArray.push({ id, ...item, statusEstoque: statusItem });
    }
    estoqueArray.sort((a,b) => (a.nome || '').localeCompare(b.nome || ''));
    await renderizarEstoque(estoqueArray);
  }, 300);
}

function configurarEventos() {
  document.getElementById("logout")?.addEventListener("click", async () => { await logout(); window.location.href = "login.html"; });
  document.getElementById("btnRefreshEstoque")?.addEventListener("click", forcarAtualizacao);
  document.getElementById("filtroEstoque")?.addEventListener("input", aplicarFiltros);
  document.getElementById("filtroLocalizacao")?.addEventListener("change", aplicarFiltros);
  document.getElementById("filtroStatusEstoque")?.addEventListener("change", aplicarFiltros);
  document.getElementById("filtroQuantidade")?.addEventListener("change", aplicarFiltros);
  document.getElementById("filtroSetor")?.addEventListener("change", aplicarFiltros);
  document.getElementById("btnLimparFiltrosEstoque")?.addEventListener("click", () => {
    document.getElementById("filtroEstoque").value = "";
    document.getElementById("filtroLocalizacao").value = "";
    document.getElementById("filtroStatusEstoque").value = "";
    document.getElementById("filtroQuantidade").value = "todos";
    document.getElementById("filtroSetor").value = "";
    aplicarFiltros();
  });
  const usuarioMenu = document.getElementById("usuarioMenu");
  const dropdown = document.getElementById("dropdownMenu");
  if (usuarioMenu && dropdown) {
    usuarioMenu.addEventListener("click", (e) => { e.stopPropagation(); dropdown.classList.toggle("show"); });
    document.addEventListener("click", () => dropdown.classList.remove("show"));
  }
  const filtroSetorKit = document.getElementById("filtroSetorKit");
  const btnRefreshKits = document.getElementById("btnRefreshKitsProntos");
  if (filtroSetorKit) filtroSetorKit.addEventListener("change", () => renderizarKitsProntos(filtroSetorKit.value));
  if (btnRefreshKits) btnRefreshKits.addEventListener("click", () => renderizarKitsProntos(filtroSetorKit?.value || ""));
}

onAuthStateChanged(auth, async (user) => {
  if (!user) { window.location.href = "login.html"; return; }
  const isActive = await verificarUsuarioAtivo(user);
  if (!isActive) { window.location.href = "login.html"; return; }
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  document.getElementById("nomeUsuario").textContent = dados?.nome || user.email;
  isAdmin = dados?.permissao === "admin";
  const btnUsuarios = document.getElementById("btnUsuarios");
    if (isAdmin && btnUsuarios) {
      btnUsuarios.style.display = "inline-block";
    }
    if (btnUsuarios) {
      btnUsuarios.addEventListener("click", () => window.location.href = "usuarios.html");
    }
  await carregarCatalogoCache();
  await recalcEstoque();
  iniciarListenerFluxo();
  aplicarFiltros();
  const filtroInicial = document.getElementById("filtroSetorKit")?.value || "";
  await renderizarKitsProntos(filtroInicial);
});
configurarEventos();
export { transferirEstoque };

// ==================== MODAL PARA SELECIONAR SETOR (dentro de estoque.js) ====================
function mostrarModalSetorClinico(materialInfo, callback) {
  // Criar modal se não existir
  let modal = document.getElementById("modalSetorClinicoEstoque");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "modalSetorClinicoEstoque";
    modal.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(0,0,0,0.5);
      display: flex;
      justify-content: center;
      align-items: center;
      z-index: 10000;
    `;
    document.body.appendChild(modal);
  }
  
  // Setores clínicos (mesmo do main.js)
  const setoresClinicos = {
    "AC": "Alojamento Conjunto",
    "CCC": "Clínica Cirúrgica",
    "CO": "Centro Obstétrico",
    "AMB": "Ambulatório",
    "BL": "Banco de Leite",
    "EF": "Enfermaria",
    "CC": "Centro Cirúrgico"
  };
  
  const coresSetores = {
    "AC": "#4CAF50", "CCC": "#2196F3", "CO": "#FF9800",
    "AMB": "#9C27B0", "BL": "#00BCD4", "EF": "#FF5722", "CC": "#F44336"
  };
  
  modal.innerHTML = `
    <div style="background: white; border-radius: 12px; padding: 24px; max-width: 500px; width: 90%; box-shadow: 0 4px 20px rgba(0,0,0,0.3);">
      <h3 style="margin: 0 0 15px 0; color: #9c27b0; border-bottom: 2px solid #9c27b0; padding-bottom: 10px;">
        📤 Selecionar Destino do Kit
      </h3>
      <div style="margin-bottom: 20px;">
        <div style="background: #f5f5f5; padding: 12px; border-radius: 8px; margin-bottom: 15px;">
          <div><strong>🎯 Kit:</strong> ${escapeHtml(materialInfo.kitNome || materialInfo.kitId)}</div>
          <div><strong>🔢 Quantidade:</strong> ${materialInfo.quantidade} unidade(s)</div>
          <div><strong>📍 Localização atual:</strong> ${materialInfo.localizacao}</div>
        </div>
        <label style="font-weight: bold; display: block; margin-bottom: 8px;">🏥 Selecione o setor de destino:</label>
        <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px;">
          ${Object.entries(setoresClinicos).map(([sigla, nome]) => `
            <button 
              class="btn-setor-${sigla.toLowerCase()}"
              data-setor="${sigla}"
              style="
                padding: 12px;
                border: 2px solid ${coresSetores[sigla]};
                background: white;
                border-radius: 8px;
                cursor: pointer;
                font-weight: bold;
                transition: all 0.3s;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 5px;
              "
              onmouseover="this.style.background='${coresSetores[sigla]}20'"
              onmouseout="this.style.background='white'"
            >
              <span style="font-size: 24px;">${getIconeSetor(sigla)}</span>
              <span style="font-size: 14px; color: #333;">${sigla}</span>
              <span style="font-size: 11px; color: #666;">${nome}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px;">
        <button id="btnCancelarSetorEstoque" style="padding: 10px 20px; background: #6c757d; color: white; border: none; border-radius: 6px; cursor: pointer;">
          Cancelar
        </button>
      </div>
    </div>
  `;
  
  modal.style.display = "flex";
  
  // Adicionar eventos aos botões
  Object.keys(setoresClinicos).forEach(sigla => {
    const btn = modal.querySelector(`.btn-setor-${sigla.toLowerCase()}`);
    if (btn) {
      btn.onclick = () => {
        modal.style.display = "none";
        callback(sigla, setoresClinicos[sigla]);
      };
    }
  });
  
  document.getElementById("btnCancelarSetorEstoque").onclick = () => {
    modal.style.display = "none";
    callback(null, null);
  };
}

function getIconeSetor(sigla) {
  const icones = {
    "AC": "👶", "CCC": "🏥", "CO": "🤰",
    "AMB": "🚑", "BL": "🍼", "EF": "🛏️", "CC": "🔪"
  };
  return icones[sigla] || "🏥";
}

// ==================== FUNÇÃO MODIFICADA: USAR KIT ====================
window.usarKitPronto = async function(kitId, localizacao) {
  // Verificar permissão (apenas admin)
  if (!isAdmin) {
    alert("❌ Apenas administradores podem consumir kits.");
    return;
  }
  
  // Obter dados do kit no estoque
  const kitEstoqueRef = ref(db, `kits_estoque/${kitId}/${localizacao}`);
  const snap = await get(kitEstoqueRef);
  const dataAtual = snap.val();
  if (!dataAtual || !dataAtual.quantidade || dataAtual.quantidade <= 0) {
    alert("❌ Este kit não está disponível no estoque.");
    return;
  }
  
  const quantidadeDisponivel = dataAtual.quantidade;
  const materiaisDoKit = dataAtual.materiais || []; // Array de {nome, quantidade}
  
  if (materiaisDoKit.length === 0) {
    alert("❌ Composição do kit não encontrada. Não é possível usar.");
    return;
  }
  
  // Perguntar quantidade (já que pode ser >1)
  const qtd = parseInt(prompt(`📤 USAR KIT\nKit: ${kitId}\nLocal: ${localizacao}\nDisponível: ${quantidadeDisponivel}\nQuantidade a usar:`, "1"));
  if (!qtd || qtd <= 0 || qtd > quantidadeDisponivel) {
    alert("❌ Quantidade inválida.");
    return;
  }
  
  // Perguntar setor de destino (modal)
  const kitInfo = {
    kitId: kitId,
    kitNome: dataAtual.kitNome || kitId,
    quantidade: qtd,
    localizacao: localizacao
  };
  
  mostrarModalSetorClinico(kitInfo, async (setorSigla, setorNome) => {
    if (!setorSigla) {
      alert("❌ Operação cancelada.");
      return;
    }
    
    try {
      // Buscar o nome real do kit (pode estar em tipos_kits)
      let kitNome = kitId;
      const tipoKitSnap = await get(ref(db, `tipos_kits/${kitId}`));
      if (tipoKitSnap.exists()) kitNome = tipoKitSnap.val().nome;
      
      // Para cada material na composição do kit, criar um registro no nó "materiais" com status "em_uso"
      let totalMateriaisCriados = 0;
      for (const mat of materiaisDoKit) {
        const qtdMaterial = mat.quantidade * qtd; // multiplicar pela quantidade de kits
        // Buscar classificação do material no catálogo (opcional)
        let classificacao = "nao_critico";
        const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
        const catalogo = catalogoSnap.val() || {};
        let materialId = null;
        for (let id in catalogo) {
          if (catalogo[id].nome === mat.nome) {
            classificacao = catalogo[id].classificacao || "nao_critico";
            materialId = id;
            break;
          }
        }
        
        // Criar material no fluxo principal
        const novoMaterialRef = push(ref(db, "materiais"));
        await set(novoMaterialRef, {
          lote: `KITUSO_${Date.now()}`,
          descricao: mat.nome,
          status: "em_uso",
          quantidade: qtdMaterial,
          dataCriacao: Date.now(),
          origem: "kit_consumido",
          kitId: kitId,
          kitNome: kitNome,
          setorDestino: setorSigla,
          setorDestinoNome: setorNome,
          dataEmUso: Date.now(),
          usuarioEmUso: auth.currentUser?.email || "sistema",
          classificacao: classificacao,
          loteBloqueado: false
        });
        totalMateriaisCriados += qtdMaterial;
      }
      
      // Remover do estoque de kits
      const novaQuantidade = quantidadeDisponivel - qtd;
      if (novaQuantidade === 0) {
        await remove(kitEstoqueRef);
      } else {
        await update(kitEstoqueRef, {
          quantidade: novaQuantidade,
          ultimaAtualizacao: Date.now()
        });
      }
      
      // Registrar log de uso (se disponível)
      if (typeof registrarHistoricoEstoque === 'function') {
        await registrarHistoricoEstoque(kitId, `Kit ${kitNome}`, "uso", qtd, localizacao, `Uso de kit para setor ${setorSigla} - ${setorNome}`);
      }
      
      alert(`✅ ${qtd} kit(s) utilizado(s) com sucesso!\n📦 ${totalMateriaisCriados} materiais enviados para EM USO no setor ${setorSigla} - ${setorNome}.`);
      
      // Recarregar a lista de kits prontos
      const filtroAtual = document.getElementById("filtroSetorKit")?.value || "";
      renderizarKitsProntos(filtroAtual);
      
    } catch (error) {
      console.error("Erro ao usar kit:", error);
      alert("❌ Erro ao processar o uso do kit. Verifique o console.");
    }
  });
};

window.verMateriaisKit = function(materiais) {
  alert("Materiais do kit:\n\n" + materiais);
};

export { registrarHistoricoEstoque };