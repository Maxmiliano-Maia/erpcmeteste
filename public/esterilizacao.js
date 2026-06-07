// ==================== esterilizacao.js ====================
// Módulo de Processos de Esterilização - CME

import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get, set, update, push, onValue, off, query, orderByChild, limitToLast } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// ==================== VARIÁVEIS GLOBAIS ====================
let isAdmin = false;
let areaUsuario = null;
let processosAtivos = [];
let equipamentos = [];
let cicloAtual = null;
let materiaisDisponiveis = [];

// ==================== EQUIPAMENTOS PRÉ-DEFINIDOS ====================
const equipamentosPadrao = [
  { id: "autoclave_1", nome: "Autoclave Vertical 200L", tipo: "vapor", status: "disponivel", capacidade: 200 },
  { id: "autoclave_2", nome: "Autoclave Horizontal 400L", tipo: "vapor", status: "disponivel", capacidade: 400 },
  { id: "esterilizadora_1", nome: "Esterilizadora por Calor Seco", tipo: "calor_seco", status: "disponivel", capacidade: 150 },
  { id: "esterilizadora_2", nome: "Esterilizadora Por Plasma", tipo: "plasma", status: "disponivel", capacidade: 100 },
  { id: "autoclave_3", nome: "Autoclave de Mesa 50L", tipo: "vapor", status: "disponivel", capacidade: 50 }
];

// ==================== CICLOS DE ESTERILIZAÇÃO PADRÃO ====================
const ciclosPadrao = [
  { 
    id: "vapor_121", 
    nome: "Vapor Saturado 121°C", 
    tipo: "vapor",
    parametros: { tempo: 30, temperatura: 121, pressao: 1.1 },
    indicadores: { biologico: "Geobacillus stearothermophilus", quimico: "Fita Crepe" }
  },
  { 
    id: "vapor_134", 
    nome: "Vapor Saturado 134°C", 
    tipo: "vapor",
    parametros: { tempo: 15, temperatura: 134, pressao: 2.1 },
    indicadores: { biologico: "Geobacillus stearothermophilus", quimico: "Fita Crepe" }
  },
  { 
    id: "calor_seco_170", 
    nome: "Calor Seco 170°C", 
    tipo: "calor_seco",
    parametros: { tempo: 60, temperatura: 170, pressao: 0 },
    indicadores: { biologico: "Bacillus atrophaeus", quimico: "Indicador de Calor Seco" }
  },
  { 
    id: "plasma_50", 
    nome: "Plasma 50°C", 
    tipo: "plasma",
    parametros: { tempo: 45, temperatura: 50, pressao: 0.5 },
    indicadores: { biologico: "Geobacillus stearothermophilus", quimico: "Indicador de Plasma" }
  }
];

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ==================== INICIALIZAÇÃO ====================
async function inicializarEsterilizacao() {
  console.log("🔄 Inicializando módulo de esterilização...");
  
  try {
    const equipSnap = await get(ref(db, "equipamentos"));
    if (!equipSnap.exists()) {
      console.log("📦 Criando equipamentos padrão...");
      for (const equip of equipamentosPadrao) {
        await set(ref(db, `equipamentos/${equip.id}`), {
          ...equip,
          dataCriacao: Date.now(),
          criadoPor: "sistema"
        });
      }
    }
    
    const ciclosSnap = await get(ref(db, "ciclos_esterilizacao"));
    if (!ciclosSnap.exists()) {
      console.log("📦 Criando ciclos padrão...");
      for (const ciclo of ciclosPadrao) {
        await set(ref(db, `ciclos_esterilizacao/${ciclo.id}`), {
          ...ciclo,
          dataCriacao: Date.now()
        });
      }
    }
    
    await carregarEquipamentos();
    await carregarProcessosAtivos();
    console.log("✅ Módulo de esterilização inicializado!");
  } catch (error) {
    console.error("Erro ao inicializar:", error);
    equipamentos = equipamentosPadrao;
  }
}

async function carregarEquipamentos() {
  const equipSnap = await get(ref(db, "equipamentos"));
  equipamentos = equipSnap.val() ? Object.values(equipSnap.val()) : equipamentosPadrao;
  console.log(`📦 ${equipamentos.length} equipamentos carregados`);
  return equipamentos;
}

async function carregarProcessosAtivos() {
  const processosSnap = await get(ref(db, "processos_esterilizacao"));
  const todos = processosSnap.val() || {};
  processosAtivos = Object.values(todos).filter(p => p.status === "em_andamento");
  console.log(`🔧 ${processosAtivos.length} processos ativos`);
  return processosAtivos;
}

function gerarNumeroLote() {
  const data = new Date();
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  const sequencia = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  return `EST-${ano}${mes}${dia}-${sequencia}`;
}

// ==================== CRIAR MODAL ====================
function criarModalVincularMateriais() {
  let modal = document.getElementById("modalVincularMateriais");
  if (modal) modal.remove();
  
  modal = document.createElement("div");
  modal.id = "modalVincularMateriais";
  modal.className = "modal-estoque";
  modal.style.display = "none";
  modal.innerHTML = `
    <div class="modal-estoque-content" style="max-width: 800px; max-height: 80vh;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
        <h2>📦 Vincular Materiais ao Processo</h2>
        <button onclick="fecharModalVincularMateriais()" style="background: none; border: none; font-size: 24px; cursor: pointer;">&times;</button>
      </div>
      <div id="listaMateriaisVincular" style="max-height: 400px; overflow-y: auto;">
        Carregando materiais...
      </div>
      <div style="margin-top: 20px; display: flex; gap: 10px;">
        <button id="btnFinalizarProcesso" style="background: #28a745; color: white; padding: 10px 20px; border: none; border-radius: 6px; cursor: pointer;">✅ Finalizar Processo</button>
        <button onclick="fecharModalVincularMateriais()" style="background: #6c757d; color: white; padding: 10px 20px; border: none; border-radius: 6px; cursor: pointer;">Cancelar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}

window.fecharModalVincularMateriais = function() {
  const modal = document.getElementById("modalVincularMateriais");
  if (modal) modal.style.display = "none";
};

// ==================== CRIAR PROCESSO ====================
async function criarProcesso() {
  const podeCriar = isAdmin || areaUsuario === "organizacao";
  
  if (!podeCriar) {
    alert("❌ Apenas administradores ou usuários da Organização podem criar processos!");
    return;
  }
  
  const equipamentosDisponiveis = equipamentos.filter(e => e.status === "disponivel");
  
  if (equipamentosDisponiveis.length === 0) {
    alert("❌ Nenhum equipamento disponível no momento!");
    return;
  }
  
  let equipOptions = equipamentosDisponiveis.map((e, i) => `${i + 1} - ${e.nome} (Cap: ${e.capacidade}L)`).join("\n");
  let escolhaEquip = prompt(`🔧 SELECIONAR EQUIPAMENTO:\n\n${equipOptions}\n\nDigite o número:`);
  
  if (!escolhaEquip || isNaN(parseInt(escolhaEquip))) {
    alert("❌ Operação cancelada!");
    return;
  }
  
  const equipSelecionado = equipamentosDisponiveis[parseInt(escolhaEquip) - 1];
  if (!equipSelecionado) {
    alert("❌ Equipamento inválido!");
    return;
  }
  
  const ciclosSnap = await get(ref(db, "ciclos_esterilizacao"));
  const ciclos = ciclosSnap.val() || {};
  const ciclosArray = Object.values(ciclos);
  
  if (ciclosArray.length === 0) {
    alert("❌ Nenhum ciclo de esterilização encontrado!");
    return;
  }
  
  let cicloOptions = ciclosArray.map((c, i) => `${i + 1} - ${c.nome} (${c.parametros.temperatura}°C / ${c.parametros.tempo}min)`).join("\n");
  let escolhaCiclo = prompt(`🔄 SELECIONAR CICLO:\n\n${cicloOptions}\n\nDigite o número:`);
  
  if (!escolhaCiclo || isNaN(parseInt(escolhaCiclo))) {
    alert("❌ Operação cancelada!");
    return;
  }
  
  const cicloSelecionado = ciclosArray[parseInt(escolhaCiclo) - 1];
  if (!cicloSelecionado) {
    alert("❌ Ciclo inválido!");
    return;
  }
  
  cicloAtual = {
    equipamento: equipSelecionado,
    ciclo: cicloSelecionado,
    materiais: [],
    indicadores: { biologico: null, quimico: null, bowieDick: null }
  };
  
  
  criarModalVincularMateriais();

  await carregarMateriaisParaVincular();
  
  const modal = document.getElementById("modalVincularMateriais");
  if (modal) modal.style.display = "flex";
  
  const btnFinalizar = document.getElementById("btnFinalizarProcesso");
  if (btnFinalizar) {
    btnFinalizar.onclick = finalizarProcesso;
  }
}

// ==================== CARREGAR MATERIAIS PARA VINCULAR ====================
async function carregarMateriaisParaVincular() {
  const container = document.getElementById("listaMateriaisVincular");
  if (!container) return;
  
  container.innerHTML = '<div style="text-align: center; padding: 20px;">🔄 Carregando materiais...</div>';
  
  try {
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    const materiaisDisponiveis = [];
    for (let id in materiais) {
      const m = materiais[id];
      if (m.status === "esterilizar" && !m.loteBloqueado) {
        materiaisDisponiveis.push({ id, ...m });
      }
    }
    
    console.log(`📊 Materiais encontrados (apenas ESTERILIZAR): ${materiaisDisponiveis.length}`);
    
    if (materiaisDisponiveis.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px;">
          <div style="font-size: 48px; margin-bottom: 16px;">📦</div>
          <div style="font-size: 16px; color: #666;">Nenhum material aguardando esterilização</div>
          <div style="font-size: 13px; color: #999; margin-top: 8px;">
            Materiais com status "ESTERILIZAR" aparecerão aqui.
          </div>
        </div>
      `;
      return;
    }
    
    let html = `
      <div style="margin-bottom: 15px; padding: 10px; background: #e3f2fd; border-radius: 6px;">
        <strong>📊 Materiais aguardando esterilização:</strong> ${materiaisDisponiveis.length} item(s)
      </div>
    `;
    
    for (const m of materiaisDisponiveis) {
      html += `
        <div style="border: 1px solid #ddd; border-radius: 8px; padding: 10px; margin-bottom: 10px; background: white;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
            <div>
              <strong>📦 ${escapeHtml(m.descricao)}</strong>
              <div style="font-size: 12px; color: #666;">🔢 Quantidade: ${m.quantidade || 1} un</div>
              <div style="font-size: 11px; color: #999;">🏷️ Lote: ${m.lote || "N/A"}</div>
              <div style="font-size: 11px;"><span style="background: #ffc107; color: #333; padding: 2px 6px; border-radius: 4px;">🔥 Aguardando Esterilização</span></div>
            </div>
            <div>
              <label style="display: flex; align-items: center; gap: 8px;">
                <input type="checkbox" class="material-checkbox" data-id="${m.id}" data-desc="${escapeHtml(m.descricao)}" data-qtd="${m.quantidade || 1}" data-lote="${m.lote || "N/A"}">
                <span>Selecionar</span>
              </label>
            </div>
          </div>
        </div>
      `;
    }
    
    container.innerHTML = html;
    
  } catch (error) {
    console.error("Erro ao carregar materiais:", error);
    container.innerHTML = '<div style="text-align: center; padding: 20px; color: #dc3545;">❌ Erro ao carregar materiais</div>';
  }
}

// ==================== FINALIZAR PROCESSO ====================
async function finalizarProcesso() {
  try {
    if (!cicloAtual) {
      alert("❌ Nenhum processo em andamento!");
      return;
    }

    const checkboxes = document.querySelectorAll(".material-checkbox:checked");
    const materiaisSelecionados = [];
    for (const cb of checkboxes) {
      materiaisSelecionados.push({
        id: cb.dataset.id,
        descricao: cb.dataset.desc,
        quantidade: parseInt(cb.dataset.qtd),
        lote: cb.dataset.lote
      });
    }
    
    if (materiaisSelecionados.length === 0) {
      alert("❌ Selecione pelo menos um material para esterilizar!");
      return;
    }
    
    const parametros = prompt(
      `📊 REGISTRAR PARÂMETROS DO CICLO:\n\n` +
      `Equipamento: ${cicloAtual.equipamento.nome}\n` +
      `Ciclo: ${cicloAtual.ciclo.nome}\n\n` +
      `Digite os valores (separados por vírgula):\n` +
      `Temperatura (°C), Tempo (min), Pressão (bar)`
    );
    
    if (!parametros) {
      alert("❌ Parâmetros não registrados. Processo cancelado!");
      return;
    }
    
    const [temp, tempo, pressao] = parametros.split(",").map(v => parseFloat(v.trim()));
    
    if (isNaN(temp) || isNaN(tempo) || isNaN(pressao)) {
      alert("❌ Parâmetros inválidos!");
      return;
    }
    
    const parametrosValidos = 
      Math.abs(temp - cicloAtual.ciclo.parametros.temperatura) <= 5 &&
      Math.abs(tempo - cicloAtual.ciclo.parametros.tempo) <= 5 &&
      Math.abs(pressao - cicloAtual.ciclo.parametros.pressao) <= 0.2;
    
    const indicadorQuimico = prompt(`🔬 INDICADOR QUÍMICO:\n\nResultado do indicador químico (positivo/negativo):`);
    const indicadorBiologico = prompt(`🧫 INDICADOR BIOLÓGICO:\n\nResultado do indicador biológico (positivo/negativo):`);
    const bowieDick = prompt(`📋 TESTE BOWIE-DICK:\n\nResultado do teste Bowie-Dick (positivo/negativo):`);
    
    let numeroLote = prompt(
      `🔢 INFORME O NÚMERO DO LOTE:\n\n` +
      `Digite o número do lote da esterilização para este processo.\n\n` +
      `Pressione ENTER para gerar automaticamente.`
    );

    if (!numeroLote || numeroLote.trim() === "") {
      numeroLote = gerarNumeroLote();
      alert(`✅ Lote gerado automaticamente: ${numeroLote}`);
    } else {
      numeroLote = numeroLote.trim();
      alert(`✅ Lote informado: ${numeroLote}`);
    }
    const usuario = auth.currentUser?.email || "sistema";
    const agora = new Date();
    
    const processoRef = push(ref(db, "processos_esterilizacao"));
    const processoId = processoRef.key;
    
    const validado = parametrosValidos && 
                      indicadorQuimico?.toLowerCase() === "positivo" && 
                      indicadorBiologico?.toLowerCase() === "positivo" &&
                      bowieDick?.toLowerCase() === "positivo";
    
    const processo = {
      id: processoId,
      numeroLote: numeroLote,
      equipamento: cicloAtual.equipamento.nome,
      equipamentoId: cicloAtual.equipamento.id,
      ciclo: cicloAtual.ciclo.nome,
      cicloId: cicloAtual.ciclo.id,
      parametros: {
        temperatura_programada: cicloAtual.ciclo.parametros.temperatura,
        temperatura_registrada: temp,
        tempo_programado: cicloAtual.ciclo.parametros.tempo,
        tempo_registrado: tempo,
        pressao_programada: cicloAtual.ciclo.parametros.pressao,
        pressao_registrada: pressao
      },
      indicadores: {
        quimico: indicadorQuimico,
        biologico: indicadorBiologico,
        bowieDick: bowieDick
      },
      validado: validado,
      materiais: materiaisSelecionados,
      status: validado ? "concluido" : "reprovado",
      dataConclusao: Date.now(),
      dataFormatada: agora.toLocaleString("pt-BR"),
      usuario: usuario,
      observacoes: validado ? "" : "Processo reprovado - parâmetros fora da especificação"
    };
    
    await set(processoRef, processo);
    
    if (validado) {
      for (const m of materiaisSelecionados) {
        await update(ref(db, `materiais/${m.id}`), {
          status: "arsenal_critico",
          lote: numeroLote,
          dataEsterilizacao: Date.now(),
          dataEsterilizacaoFormatada: agora.toLocaleString("pt-BR"),
          processoId: processoId,
          parametrosEsterilizacao: { temperatura: temp, tempo: tempo, pressao: pressao }
        });

        const historicoRef = ref(db, `historico/${m.id}`);
        await push(historicoRef, {
          de: "esterilizar",
          para: "arsenal_critico",
          data: agora.toLocaleString("pt-BR"),
          usuario: usuario,
          timestamp: Date.now(),
          observacao: `Esterilizado no lote ${numeroLote} - VALIDADO`,
          processoId: processoId
        });
      }
      alert(`✅ PROCESSO VALIDADO!\n\n📦 Lote: ${numeroLote}\n📦 Materiais movidos para o Arsenal Crítico!`);
      
    } else {
      for (const m of materiaisSelecionados) {
        await update(ref(db, `materiais/${m.id}`), {
          status: "esterilizar",
          processoId: processoId,
          observacao: `Falha na validação - Temp: ${temp}°C, Tempo: ${tempo}min, Pressão: ${pressao}bar`
        });

        const historicoRef = ref(db, `historico/${m.id}`);
        await push(historicoRef, {
          de: "esterilizar",
          para: "esterilizar (reprovado)",
          data: agora.toLocaleString("pt-BR"),
          usuario: usuario,
          timestamp: Date.now(),
          observacao: `Falha na validação - Temperatura: ${temp}°C, Tempo: ${tempo}min, Pressão: ${pressao}bar`,
          processoId: processoId
        });
      }
      alert(`⚠️ PROCESSO NÃO VALIDADO!\n\n📦 Lote: ${numeroLote}\n\n⚠️ Parâmetros fora da especificação ou indicadores negativos!\n🔧 Os materiais permanecem em ESTERILIZAR para reprocessamento.`);
    }
    
    await update(ref(db, `equipamentos/${cicloAtual.equipamento.id}`), {
      status: "disponivel",
      ultimoUso: Date.now(),
      ultimoProcesso: processoId
    });
    
    cicloAtual = null;
    fecharModalVincularMateriais();
    
    await carregarEquipamentos();
    await carregarProcessosAtivos();
    renderizarProcessos();
    
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    renderizarMateriaisPendentes(materiais);
    
  } catch (error) {
    console.error("❌ Erro ao finalizar processo:", error);
    alert("Erro inesperado ao finalizar o processo. Verifique o console (F12).");
  }
}

/// ==================== RENDERIZAR PROCESSOS ====================
let mostrarTodosProcessos = false; // Controle de exibição

function renderizarProcessos() {
  const container = document.getElementById("listaProcessos");
  if (!container) return;
  
  get(ref(db, "processos_esterilizacao")).then(snap => {
    const processos = snap.val() || {};
    let processosArray = Object.values(processos).filter(p => p.id).sort((a, b) => b.dataConclusao - a.dataConclusao);
    
    // Se NÃO estiver mostrando todos, exibir apenas o último
    const processosExibir = mostrarTodosProcessos ? processosArray : processosArray.slice(0, 1);
    
    if (processosArray.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px;">
          <div style="font-size: 48px; margin-bottom: 16px;">📭</div>
          <div style="font-size: 16px; color: #666;">Nenhum processo de esterilização encontrado</div>
          <div style="font-size: 13px; color: #999; margin-top: 8px;">Clique em "Novo Processo" para começar.</div>
        </div>
      `;
      return;
    }
    
    let html = '';
    
    // Botão para mostrar/ocultar todos os processos (se houver mais de 1)
    if (processosArray.length > 1) {
      html += `
        <div style="display: flex; justify-content: flex-end; margin-bottom: 16px;">
          <button id="btnAlternarProcessos" style="background: #007bff; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer;">
            ${mostrarTodosProcessos ? '📋 Mostrar apenas o último' : '🔍 Ver todos os processos (' + processosArray.length + ')'}
          </button>
        </div>
      `;
    }
    
    for (const p of processosExibir) {
      const materiais = p.materiais || [];
      const materiaisHtml = materiais.length > 0 
        ? materiais.map(m => `📦 ${escapeHtml(m.descricao || m)} (${m.quantidade || 1} un)`).join('<br>')
        : '<span style="color: #999;">Nenhum material vinculado</span>';
      
      const statusColor = p.validado ? "#28a745" : "#dc3545";
      const statusIcon = p.validado ? "✅" : "❌";
      const statusText = p.validado ? "VALIDADO" : "NÃO VALIDADO";
      
      const params = p.parametros || {};
      const indicadores = p.indicadores || {};
      
      html += `
        <div style="border: 2px solid ${statusColor}; border-radius: 12px; padding: 16px; margin-bottom: 16px; background: white;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; margin-bottom: 12px;">
            <div>
              <strong style="font-size: 16px;">🏷️ Lote: ${escapeHtml(p.numeroLote || 'N/A')}</strong>
              <span style="display: inline-block; margin-left: 10px; background: ${statusColor}; color: white; padding: 2px 10px; border-radius: 20px; font-size: 11px;">${statusIcon} ${statusText}</span>
            </div>
            <div style="font-size: 12px; color: #666;">📅 ${p.dataFormatada || 'N/A'}</div>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 16px; margin-bottom: 12px;">
            <div><strong>🔧 Equipamento:</strong> ${escapeHtml(p.equipamento || 'N/A')}</div>
            <div><strong>🔄 Ciclo:</strong> ${escapeHtml(p.ciclo || 'N/A')}</div>
            <div><strong>👤 Usuário:</strong> ${escapeHtml(p.usuario || 'Sistema')}</div>
          </div>
          <div style="background: #f8f9fa; border-radius: 8px; padding: 12px; margin-bottom: 12px;">
            <strong>📊 PARÂMETROS:</strong><br>
            🌡️ Temperatura: ${params.temperatura_registrada || 'N/A'}°C (programado: ${params.temperatura_programada || 'N/A'}°C)<br>
            ⏱️ Tempo: ${params.tempo_registrado || 'N/A'} min (programado: ${params.tempo_programado || 'N/A'} min)<br>
            📊 Pressão: ${params.pressao_registrada || 'N/A'} bar (programado: ${params.pressao_programada || 'N/A'} bar)
          </div>
          <div style="background: #e3f2fd; border-radius: 8px; padding: 12px; margin-bottom: 12px;">
            <strong>🧪 INDICADORES:</strong><br>
            🔬 Químico: ${indicadores.quimico || 'N/A'}<br>
            🧫 Biológico: ${indicadores.biologico || 'N/A'}<br>
            📋 Bowie-Dick: ${indicadores.bowieDick || 'N/A'}
          </div>
          <div style="background: #e8f5e9; border-radius: 8px; padding: 12px;">
            <strong>📦 MATERIAIS ESTERILIZADOS (${materiais.length}):</strong><br>
            ${materiaisHtml}
          </div>
          <button onclick="verDetalhesProcesso('${p.id}')" style="margin-top: 12px; background: #007bff; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer;">🔍 Ver Detalhes</button>
        </div>
      `;
    }
    
    container.innerHTML = html;
    
    // Adicionar evento ao botão de alternar (se existir)
    const btnAlternar = document.getElementById("btnAlternarProcessos");
    if (btnAlternar) {
      btnAlternar.addEventListener("click", () => {
        mostrarTodosProcessos = !mostrarTodosProcessos;
        renderizarProcessos(); // Recarregar com o novo estado
      });
    }
    
  }).catch(error => {
    console.error("Erro ao carregar processos:", error);
    container.innerHTML = '<div style="text-align: center; padding: 40px; color: #dc3545;">❌ Erro ao carregar processos</div>';
  });
}

// ==================== VER DETALHES DO PROCESSO ====================
window.verDetalhesProcesso = async function(processoId) {
  const snap = await get(ref(db, `processos_esterilizacao/${processoId}`));
  const processo = snap.val();
  
  if (!processo) {
    alert("Processo não encontrado!");
    return;
  }
  
  const modalExistente = document.getElementById("modalDetalhesProcesso");
  if (modalExistente) modalExistente.remove();
  
  const modal = document.createElement("div");
  modal.id = "modalDetalhesProcesso";
  modal.style.cssText = `position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 10000;`;
  
  const materiaisList = (processo.materiais || []).map(m => 
    `<li>📦 ${escapeHtml(m.descricao)} - ${m.quantidade} un - Lote: ${m.lote}</li>`
  ).join('');
  
  const statusColor = processo.validado ? "#28a745" : "#dc3545";
  const statusTexto = processo.validado ? "VALIDADO" : "NÃO VALIDADO";
  const params = processo.parametros || {};
  const indicadores = processo.indicadores || {};
  
  modal.innerHTML = `
    <div style="background: white; border-radius: 12px; width: 90%; max-width: 600px; max-height: 80vh; overflow: auto;">
      <div style="padding: 16px; background: ${statusColor}; color: white; border-radius: 12px 12px 0 0;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <h3 style="margin: 0;">📋 Detalhes do Processo</h3>
          <button id="btnFecharModalDetalhes" style="background: none; border: none; color: white; font-size: 24px; cursor: pointer;">&times;</button>
        </div>
      </div>
      <div style="padding: 20px;">
        <div><strong>🏷️ Lote:</strong> ${escapeHtml(processo.numeroLote || 'N/A')}</div>
        <div><strong>🔧 Equipamento:</strong> ${escapeHtml(processo.equipamento || 'N/A')}</div>
        <div><strong>🔄 Ciclo:</strong> ${escapeHtml(processo.ciclo || 'N/A')}</div>
        <div><strong>📅 Data:</strong> ${processo.dataFormatada || 'N/A'}</div>
        <div><strong>👤 Usuário:</strong> ${escapeHtml(processo.usuario || 'Sistema')}</div>
        <div><strong>✅ Validação:</strong> <span style="color: ${statusColor}">${statusTexto}</span></div>
        
        <h4>📊 Parâmetros</h4>
        <table style="width: 100%; margin-bottom: 16px;">
          <tr><td style="padding: 4px;">Temperatura:</td><td>${params.temperatura_registrada || 'N/A'}°C (programado: ${params.temperatura_programada || 'N/A'}°C)</td></tr>
          <tr><td style="padding: 4px;">Tempo:</td><td>${params.tempo_registrado || 'N/A'} min (programado: ${params.tempo_programado || 'N/A'} min)</td></tr>
          <tr><td style="padding: 4px;">Pressão:</td><td>${params.pressao_registrada || 'N/A'} bar (programado: ${params.pressao_programada || 'N/A'} bar)</td></tr>
        </table>
        
        <h4>🧪 Indicadores</h4>
        <table style="width: 100%; margin-bottom: 16px;">
          <tr><td style="padding: 4px;">Químico:</td><td>${indicadores.quimico || 'N/A'}NonNull</td></tr>
          <tr><td style="padding: 4px;">Biológico:</td><td>${indicadores.biologico || 'N/A'}NonNull</td></tr>
          <tr><td style="padding: 4px;">Bowie-Dick:</td><td>${indicadores.bowieDick || 'N/A'}NonNull</td></tr>
        </table>
        
        <h4>📦 Materiais Esterilizados</h4>
        <ul style="margin: 0; padding-left: 20px;">${materiaisList || '<li>Nenhum material</li>'}</ul>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
  
  const btnFechar = document.getElementById("btnFecharModalDetalhes");
  if (btnFechar) {
    btnFechar.onclick = () => modal.remove();
  }
  
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });
};

// ==================== FILTROS ====================
function aplicarFiltrosProcessos() {
  const filtroPeriodo = document.getElementById("filtroPeriodo")?.value;
  const filtroEquipamento = document.getElementById("filtroEquipamento")?.value;
  const filtroStatus = document.getElementById("filtroStatusProcesso")?.value;
  const filtroUsuario = document.getElementById("filtroUsuario")?.value; // 🔥 NOVO - PEGAR VALOR DO FILTRO DE USUÁRIO
  
  get(ref(db, "processos_esterilizacao")).then(snap => {
    let processos = Object.values(snap.val() || {});
    
    // 🔥 FILTRO POR PERÍODO
    if (filtroPeriodo) {
      const agora = new Date();
      let limite;
      switch (filtroPeriodo) {
        case "hoje": limite = new Date(agora.setHours(0,0,0,0)).getTime(); break;
        case "semana": limite = new Date(agora.setDate(agora.getDate() - 7)).getTime(); break;
        case "mes": limite = new Date(agora.setMonth(agora.getMonth() - 1)).getTime(); break;
        default: limite = null;
      }
      if (limite) processos = processos.filter(p => p.dataConclusao >= limite);
    }
    
    // 🔥 FILTRO POR EQUIPAMENTO
    if (filtroEquipamento) {
      processos = processos.filter(p => p.equipamentoId === filtroEquipamento);
    }
    
    // 🔥 FILTRO POR STATUS (validado/não validado)
    if (filtroStatus) {
      const validado = filtroStatus === "valido";
      processos = processos.filter(p => p.validado === validado);
    }
    
    // 🔥🔥🔥 FILTRO POR USUÁRIO (NOVO) 🔥🔥🔥
    if (filtroUsuario && filtroUsuario !== "") {
      processos = processos.filter(p => p.usuario === filtroUsuario);
      console.log(`🔍 Filtrando por usuário: ${filtroUsuario}, encontrados: ${processos.length}`);
    }
    
    const container = document.getElementById("listaProcessos");
    if (container) {
      const processosArray = processos.sort((a, b) => b.dataConclusao - a.dataConclusao);
      
      if (processosArray.length === 0) {
        container.innerHTML = `<div style="text-align: center; padding: 40px;">📭 Nenhum processo encontrado com os filtros selecionados</div>`;
        return;
      }
      
      // Reutilizar a mesma lógica do renderizarProcessos com o botão de alternar
      const mostrarTodos = window.mostrarTodosProcessos || false;
      const processosExibir = mostrarTodos ? processosArray : processosArray.slice(0, 1);
      
      let html = '';
      
      if (processosArray.length > 1) {
        html += `
          <div style="display: flex; justify-content: flex-end; margin-bottom: 16px;">
            <button id="btnAlternarProcessosFiltro" style="background: #007bff; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer;">
              ${mostrarTodos ? '📋 Mostrar apenas o último' : '🔍 Ver todos os processos (' + processosArray.length + ')'}
            </button>
          </div>
        `;
      }
      
      for (const p of processosExibir) {
        const materiais = p.materiais || [];
        const materiaisHtml = materiais.length > 0 
          ? materiais.map(m => `📦 ${escapeHtml(m.descricao || m)} (${m.quantidade || 1} un)`).join('<br>')
          : '<span style="color: #999;">Nenhum material vinculado</span>';
        
        const statusColor = p.validado ? "#28a745" : "#dc3545";
        const statusIcon = p.validado ? "✅" : "❌";
        const statusText = p.validado ? "VALIDADO" : "NÃO VALIDADO";
        
        const params = p.parametros || {};
        const indicadores = p.indicadores || {};
        
        html += `
          <div style="border: 2px solid ${statusColor}; border-radius: 12px; padding: 16px; margin-bottom: 16px; background: white;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; margin-bottom: 12px;">
              <div>
                <strong style="font-size: 16px;">🏷️ Lote: ${escapeHtml(p.numeroLote || 'N/A')}</strong>
                <span style="display: inline-block; margin-left: 10px; background: ${statusColor}; color: white; padding: 2px 10px; border-radius: 20px; font-size: 11px;">${statusIcon} ${statusText}</span>
              </div>
              <div style="font-size: 12px; color: #666;">📅 ${p.dataFormatada || 'N/A'}</div>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 16px; margin-bottom: 12px;">
              <div><strong>🔧 Equipamento:</strong> ${escapeHtml(p.equipamento || 'N/A')}</div>
              <div><strong>🔄 Ciclo:</strong> ${escapeHtml(p.ciclo || 'N/A')}</div>
              <div><strong>👤 Usuário:</strong> ${escapeHtml(p.usuario || 'Sistema')}</div>
            </div>
            <div style="background: #f8f9fa; border-radius: 8px; padding: 12px; margin-bottom: 12px;">
              <strong>📊 PARÂMETROS:</strong><br>
              🌡️ Temperatura: ${params.temperatura_registrada || 'N/A'}°C (programado: ${params.temperatura_programada || 'N/A'}°C)<br>
              ⏱️ Tempo: ${params.tempo_registrado || 'N/A'} min (programado: ${params.tempo_programado || 'N/A'} min)<br>
              📊 Pressão: ${params.pressao_registrada || 'N/A'} bar (programado: ${params.pressao_programada || 'N/A'} bar)
            </div>
            <div style="background: #e3f2fd; border-radius: 8px; padding: 12px; margin-bottom: 12px;">
              <strong>🧪 INDICADORES:</strong><br>
              🔬 Químico: ${indicadores.quimico || 'N/A'}<br>
              🧫 Biológico: ${indicadores.biologico || 'N/A'}<br>
              📋 Bowie-Dick: ${indicadores.bowieDick || 'N/A'}
            </div>
            <div style="background: #e8f5e9; border-radius: 8px; padding: 12px;">
              <strong>📦 MATERIAIS ESTERILIZADOS (${materiais.length}):</strong><br>
              ${materiaisHtml}
            </div>
            <button onclick="verDetalhesProcesso('${p.id}')" style="margin-top: 12px; background: #007bff; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer;">🔍 Ver Detalhes</button>
          </div>
        `;
      }
      
      container.innerHTML = html;
      
      // Evento para o botão de alternar
      const btnAlternar = document.getElementById("btnAlternarProcessosFiltro");
      if (btnAlternar) {
        btnAlternar.addEventListener("click", () => {
          window.mostrarTodosProcessos = !window.mostrarTodosProcessos;
          aplicarFiltrosProcessos(); // Recarregar com os mesmos filtros
        });
      }
    }
  });
}

async function carregarUsuariosFiltro() {
  const filtroUsuario = document.getElementById("filtroUsuario");
  if (!filtroUsuario) return;
  
  try {
    const usuariosSnap = await get(ref(db, "usuarios"));
    const usuarios = usuariosSnap.val() || {};
    
    const processosSnap = await get(ref(db, "processos_esterilizacao"));
    const processos = processosSnap.val() || {};
    
    // Coletar emails únicos dos processos
    const emailsProcessos = new Set();
    for (let id in processos) {
      if (processos[id].usuario) {
        emailsProcessos.add(processos[id].usuario);
      }
    }
    
    console.log("📊 Usuários que realizaram processos:", Array.from(emailsProcessos));
    
    let options = '<option value="">📋 Todos os usuários</option>';
    
    for (let uid in usuarios) {
      const user = usuarios[uid];
      const email = user.email;
      if (email && email !== "sistema") {
        const nome = user.nome || email.split('@')[0];
        const temProcessos = emailsProcessos.has(email);
        const icone = temProcessos ? "✅" : "⭕";
        options += `<option value="${escapeHtml(email)}">${icone} ${escapeHtml(nome)} (${email})</option>`;
      }
    }
    
    filtroUsuario.innerHTML = options;
    
  } catch (error) {
    console.error("Erro ao carregar usuários:", error);
  }
}

// ==================== INICIALIZAR PÁGINA ====================
async function initEsterilizacao() {
  console.log("🔬 Inicializando módulo de esterilização...");
  
  const user = auth.currentUser;
  if (user) {
    const userSnap = await get(ref(db, `usuarios/${user.uid}`));
    const userData = userSnap.val();
    isAdmin = userData?.permissao === "admin";
    areaUsuario = userData?.area || "conferencia";
    console.log(`👤 Usuário: ${user.email}, Admin: ${isAdmin}, Área: ${areaUsuario}`);
  }
  
  await inicializarEsterilizacao();
  renderizarProcessos();
  iniciarListenerMateriais();
  adicionarBotaoLimpeza();
  
  const filtroEquip = document.getElementById("filtroEquipamento");
  if (filtroEquip) {
    const equipSnap = await get(ref(db, "equipamentos"));
    const equipamentosData = equipSnap.val() || {};
    filtroEquip.innerHTML = '<option value="">Todos equipamentos</option>' + 
      Object.values(equipamentosData).map(e => `<option value="${e.id}">${e.nome}</option>`).join('');
  }
  
  // 🔥 CARREGAR USUÁRIOS NO FILTRO 🔥
  await carregarUsuariosFiltro();
  
  document.getElementById("btnNovoProcesso")?.addEventListener("click", criarProcesso);
  document.getElementById("btnRefreshProcessos")?.addEventListener("click", () => renderizarProcessos());
  document.getElementById("btnAplicarFiltros")?.addEventListener("click", aplicarFiltrosProcessos);
  document.getElementById("btnLimparFiltros")?.addEventListener("click", () => {
    const filtros = ["filtroPeriodo", "filtroEquipamento", "filtroStatusProcesso", "filtroUsuario"];
    filtros.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    window.mostrarTodosProcessos = false;
    renderizarProcessos();
    iniciarListenerMateriais();
    adicionarBotaoLimpeza();
  });
}

function getEsterilizacaoHTML() {
  return `
    <div class="esterilizacao-container">
      <div class="esterilizacao-header">
        <h1>🔬 Controle de Esterilização</h1>
        <div>
          <button id="btnNovoProcesso" class="btn-primary">➕ Novo Processo</button>
          <button id="btnRefreshProcessos" class="btn-secondary">🔄 Atualizar</button>
        </div>
      </div>
      
      <div class="materiais-pendentes" style="margin-bottom: 30px;">
        <h3>📦 Materiais Aguardando Esterilização</h3>
        <div id="listaMateriaisPendentes" style="max-height: 300px; overflow-y: auto; border: 1px solid #ddd; border-radius: 8px; padding: 10px; background: #fef9e6;">
          Carregando...
        </div>
      </div>
      
      <div class="filtros-esterilizacao" style="display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap; align-items: center;">
        <select id="filtroPeriodo">
          <option value="">Todos os períodos</option>
          <option value="hoje">Hoje</option>
          <option value="semana">Última semana</option>
          <option value="mes">Último mês</option>
        </select>
        <select id="filtroEquipamento">
          <option value="">Todos equipamentos</option>
        </select>
        <select id="filtroStatusProcesso">
          <option value="">Todos os status</option>
          <option value="valido">Validados</option>
          <option value="invalido">Não validados</option>
        </select>
        
        <!-- 🔥 NOVO FILTRO POR USUÁRIO 🔥 -->
        <select id="filtroUsuario">
          <option value="">Todos os usuários</option>
        </select>
        
        <button id="btnAplicarFiltros" class="btn-filter">🔍 Aplicar</button>
        <button id="btnLimparFiltros" class="btn-clear">🧹 Limpar</button>
        <button id="btnLimparNaoValidados" class="btn-limpar-invalidos" style="display: none; background: #dc3545; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer;">
          🗑️ Limpar Processos Não Validados
        </button>
      </div>
      
      <div id="listaProcessos" class="lista-processos">
        <div style="text-align: center; padding: 40px;">🔄 Carregando processos...</div>
      </div>
    </div>
    
    <style>
      .esterilizacao-container { max-width: 1400px; margin: 0 auto; padding: 20px; }
      .esterilizacao-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px; flex-wrap: wrap; gap: 15px; }
      .btn-primary { background: #28a745; color: white; border: none; padding: 10px 20px; border-radius: 8px; cursor: pointer; font-weight: bold; }
      .btn-secondary { background: #17a2b8; color: white; border: none; padding: 10px 20px; border-radius: 8px; cursor: pointer; margin-left: 10px; }
      .btn-filter { background: #007bff; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; }
      .btn-clear { background: #6c757d; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; }
      .btn-limpar-invalidos { background: #dc3545; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; }
      .btn-limpar-invalidos:hover { background: #c82333; }
      .lista-processos { margin-top: 20px; }
      
      .historico-resumo {
        background: #e9ecef;
        border-radius: 6px;
        padding: 6px 10px;
        margin-top: 8px;
        font-size: 12px;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
      }
      
      .btn-ver-todos-historico {
        background: #007bff;
        color: white;
        border: none;
        padding: 2px 8px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 11px;
      }
      
      .btn-ver-todos-historico:hover {
        background: #0056b3;
      }
      
      .modal-historico-completo {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0,0,0,0.5);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10001;
      }
      
      .modal-historico-completo-content {
        background: white;
        border-radius: 12px;
        width: 90%;
        max-width: 700px;
        max-height: 80vh;
        overflow: auto;
      }
      
      .modal-historico-header {
        padding: 16px;
        background: #007bff;
        color: white;
        border-radius: 12px 12px 0 0;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      
      .timeline-item {
        padding: 10px 12px;
        border-bottom: 1px solid #eee;
      }
      
      .timeline-item:hover {
        background: #f5f5f5;
      }
      
      .timeline-status {
        font-weight: bold;
      }
      
      .timeline-data {
        font-size: 11px;
        color: #666;
      }
      
      .alerta-retrabalho {
        color: #dc3545;
        font-size: 11px;
        font-weight: bold;
      }
    </style>
  `;
}

// ==================== LIMPAR PROCESSOS NÃO VALIDADOS ====================
window.limparProcessosNaoValidados = async function() {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem limpar processos não validados!");
    return;
  }
  
  const confirmar = confirm(
    "⚠️ ATENÇÃO!\n\n" +
    "Isso vai EXCLUIR todos os processos de esterilização NÃO VALIDADOS.\n\n" +
    "Os materiais desses processos também serão removidos do sistema.\n\n" +
    "Esta ação NÃO pode ser desfeita!\n\n" +
    "Deseja continuar?"
  );
  
  if (!confirmar) return;
  
  try {
    const processosSnap = await get(ref(db, "processos_esterilizacao"));
    const processos = processosSnap.val() || {};
    
    let deletados = 0;
    let materiaisDeletados = 0;
    
    for (let id in processos) {
      const p = processos[id];
      
      if (!p.validado) {
        if (p.materiais && p.materiais.length > 0) {
          for (const m of p.materiais) {
            const materialSnap = await get(ref(db, `materiais/${m.id}`));
            if (materialSnap.exists()) {
              await set(ref(db, `materiais/${m.id}`), null);
              materiaisDeletados++;
            }
          }
        }
        
        await set(ref(db, `processos_esterilizacao/${id}`), null);
        deletados++;
      }
    }
    
    alert(`✅ LIMPEZA CONCLUÍDA!\n\n📋 Processos excluídos: ${deletados}\n📦 Materiais removidos: ${materiaisDeletados}`);
    
    renderizarProcessos();
    
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    renderizarMateriaisPendentes(materiais);
    
  } catch (error) {
    console.error("Erro ao limpar processos não validados:", error);
    alert("❌ Erro ao limpar processos. Verifique o console.");
  }
};

function adicionarBotaoLimpeza() {
  if (!isAdmin) return;
  
  // Encontrar o botão dentro da área de filtros
  const btnLimpar = document.getElementById("btnLimparNaoValidados");
  if (btnLimpar) {
    btnLimpar.style.display = "inline-block";
    btnLimpar.onclick = window.limparProcessosNaoValidados;
  }
}

// ==================== EXIBIR HISTÓRICO COMPLETO ====================
window.exibirHistoricoCompleto = async function(materialId, materialDesc) {
  try {
    const historicoSnap = await get(ref(db, `historico/${materialId}`));
    const historico = historicoSnap.val() || {};
    
    const eventos = Object.values(historico).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    
    if (eventos.length === 0) {
      alert("Nenhum histórico encontrado para este material.");
      return;
    }
    
    const modal = document.createElement("div");
    modal.className = "modal-historico-completo";
    modal.id = "modalHistoricoCompleto";
    
    const fluxo = ["conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico", "critico", "esterilizar", "arsenal_nao_critico", "arsenal_critico"];
    
    let html = `
      <div class="modal-historico-completo-content">
        <div class="modal-historico-header">
          <h3 style="margin: 0;">📜 Histórico Completo - ${escapeHtml(materialDesc)}</h3>
          <button onclick="fecharModalHistoricoCompleto()" style="background: none; border: none; color: white; font-size: 24px; cursor: pointer;">&times;</button>
        </div>
        <div style="padding: 16px;">
          <div style="margin-bottom: 16px; padding: 8px; background: #e3f2fd; border-radius: 6px;">
            <strong>📊 Total de eventos:</strong> ${eventos.length}
          </div>
          <div id="listaHistoricoCompleto">
    `;
    
    let anterior = null;
    for (let i = 0; i < eventos.length; i++) {
      const h = eventos[i];
      let alerta = "";
      const posDe = fluxo.indexOf(h.de);
      const posPara = fluxo.indexOf(h.para);
      if (posPara < posDe && posDe !== -1 && posPara !== -1) {
        alerta = '<div class="alerta-retrabalho">⚠️ Retrabalho detectado</div>';
      }
      
      let tempo = "";
      if (anterior && anterior.timestamp && h.timestamp) {
        const diff = Math.abs(h.timestamp - anterior.timestamp);
        const minutos = Math.floor(diff / 60000);
        const horas = Math.floor(minutos / 60);
        tempo = horas > 0 ? `⏱ ${horas}h ${minutos % 60}min` : `⏱ ${minutos} min`;
      }
      
      const numeroEvento = eventos.length - i;
      
      html += `
        <div class="timeline-item">
          <div style="flex: 1;">
            <div class="timeline-status">
              <strong>#${numeroEvento}</strong> ${h.de} → ${h.para}
              ${tempo ? `<span style="font-size: 11px; color: #666; margin-left: 8px;">${tempo}</span>` : ''}
            </div>
            ${alerta}
            <div class="timeline-data">📅 ${h.data || new Date(h.timestamp).toLocaleString("pt-BR")}</div>
            <div class="timeline-data">👤 Usuário: ${h.usuario || "sistema"}</div>
            ${h.observacao ? `<div class="timeline-data" style="margin-top: 4px;">📝 ${escapeHtml(h.observacao)}</div>` : ''}
          </div>
        </div>
      `;
      
      anterior = h;
    }
    
    html += `
          </div>
        </div>
      </div>
    `;
    
    modal.innerHTML = html;
    document.body.appendChild(modal);
    
  } catch (error) {
    console.error("Erro ao exibir histórico completo:", error);
    alert("Erro ao carregar histórico.");
  }
};

window.fecharModalHistoricoCompleto = function() {
  const modal = document.getElementById("modalHistoricoCompleto");
  if (modal) modal.remove();
};

// ==================== EXIBIR MATERIAIS AGUARDANDO ESTERILIZAÇÃO ====================
let unsubscribeMateriais = null;

async function renderizarMateriaisPendentes(materiais) {
  const container = document.getElementById("listaMateriaisPendentes");
  if (!container) return;

  const pendentes = [];
  for (let id in materiais) {
    const m = materiais[id];
    if (m.status === "esterilizar") {
      pendentes.push({ id, ...m });
    }
  }

  if (pendentes.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 20px; background: #f8f9fa; border-radius: 8px;">
        📭 Nenhum material aguardando esterilização.
      </div>
    `;
    return;
  }

  const grupos = {};
  for (const m of pendentes) {
    const desc = m.descricao;
    if (!grupos[desc]) {
      grupos[desc] = {
        quantidade: 0,
        ids: [],
        lote: m.lote,
        kitNome: m.kitNome,
        materialId: m.id
      };
    }
    grupos[desc].quantidade += (m.quantidade || 1);
    grupos[desc].ids.push(m.id);
  }

  let html = `<div style="display: flex; flex-direction: column; gap: 12px;">`;
  
  for (const [desc, grupo] of Object.entries(grupos)) {
    let ultimoMovimento = "Nenhum movimento registrado";
    let ultimaData = "";
    
    try {
      const historicoSnap = await get(ref(db, `historico/${grupo.materialId}`));
      const historico = historicoSnap.val() || {};
      const eventos = Object.values(historico).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      
      if (eventos.length > 0) {
        const ultimo = eventos[0];
        ultimoMovimento = `${ultimo.de} → ${ultimo.para}`;
        ultimaData = ultimo.data || new Date(ultimo.timestamp).toLocaleString("pt-BR");
      }
    } catch (error) {
      console.error("Erro ao buscar histórico:", error);
      ultimoMovimento = "Erro ao carregar";
    }
    
    html += `
      <div style="border: 1px solid #ffc107; border-radius: 8px; padding: 12px; background: #fff8e1;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap;">
          <div style="flex: 1;">
            <strong>📦 ${escapeHtml(desc)}</strong>
            <div style="font-size: 12px; color: #666;">🔢 Quantidade: ${grupo.quantidade}</div>
            ${grupo.lote ? `<div style="font-size: 11px;">🏷️ Lote: ${escapeHtml(grupo.lote)}</div>` : ''}
            ${grupo.kitNome ? `<div style="font-size: 11px;">🎯 Kit: ${escapeHtml(grupo.kitNome)}</div>` : ''}
            
            <div class="historico-resumo">
              <strong>📜 Último movimento:</strong> ${escapeHtml(ultimoMovimento)}
              ${ultimaData ? `<span style="font-size: 10px; color: #666;"> (${ultimaData})</span>` : ''}
              <button class="btn-historico-completo" data-id="${grupo.materialId}" data-desc="${escapeHtml(desc)}">📋 Ver Histórico Completo</button>
            </div>
          </div>
          <button class="btn-incluir-processo" data-desc="${escapeHtml(desc)}" data-ids='${JSON.stringify(grupo.ids)}' 
            style="background: #28a745; color: white; border: none; padding: 6px 12px; border-radius: 6px; cursor: pointer;">
            ➕ Incluir no Processo
          </button>
        </div>
      </div>
    `;
  }
  html += `</div>`;

  container.innerHTML = html;

  document.querySelectorAll(".btn-incluir-processo").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      const desc = btn.dataset.desc;
      const ids = JSON.parse(btn.dataset.ids);
      await iniciarProcessoComMateriais(ids, desc);
    });
  });
  
  document.querySelectorAll(".btn-historico-completo").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      const materialId = btn.dataset.id;
      const materialDesc = btn.dataset.desc;
      await window.exibirHistoricoCompleto(materialId, materialDesc);
    });
  });
}

async function iniciarProcessoComMateriais(ids, descricao) {
  if (cicloAtual) {
    alert("⚠️ Já existe um processo em andamento. Finalize-o antes de criar outro.");
    return;
  }

  const equipamentosDisponiveis = equipamentos.filter(e => e.status === "disponivel");
  if (equipamentosDisponiveis.length === 0) {
    alert("❌ Nenhum equipamento disponível!");
    return;
  }

  let equipOptions = equipamentosDisponiveis.map((e, i) => `${i+1} - ${e.nome}`).join("\n");
  let escolha = prompt(`🔧 Selecione o equipamento:\n${equipOptions}\nNúmero:`);
  if (!escolha) return;
  const equipSelecionado = equipamentosDisponiveis[parseInt(escolha)-1];
  if (!equipSelecionado) return;

  const ciclosSnap = await get(ref(db, "ciclos_esterilizacao"));
  const ciclos = Object.values(ciclosSnap.val() || {});
  if (ciclos.length === 0) return;
  let cicloOptions = ciclos.map((c, i) => `${i+1} - ${c.nome}`).join("\n");
  let escolhaCiclo = prompt(`🔄 Ciclo:\n${cicloOptions}\nNúmero:`);
  if (!escolhaCiclo) return;
  const cicloSelecionado = ciclos[parseInt(escolhaCiclo)-1];
  if (!cicloSelecionado) return;

  const materiaisSelecionados = [];
  for (const id of ids) {
    const snap = await get(ref(db, `materiais/${id}`));
    const m = snap.val();
    if (m) {
      materiaisSelecionados.push({
        id: id,
        descricao: m.descricao,
        quantidade: m.quantidade || 1,
        lote: m.lote
      });
    }
  }

  cicloAtual = {
    equipamento: equipSelecionado,
    ciclo: cicloSelecionado,
    materiais: materiaisSelecionados,
    indicadores: { biologico: null, quimico: null, bowieDick: null }
  };

  criarModalVincularMateriais();
  await carregarMateriaisParaVincular();

  const modal = document.getElementById("modalVincularMateriais");
  if (modal) modal.style.display = "flex";

  const btnFinalizar = document.getElementById("btnFinalizarProcesso");
  if (btnFinalizar) {
    btnFinalizar.onclick = finalizarProcesso;
  }

  setTimeout(() => {
    for (const mat of materiaisSelecionados) {
      const cb = document.querySelector(`.material-checkbox[data-id="${mat.id}"]`);
      if (cb) cb.checked = true;
    }
  }, 100);
}

function iniciarListenerMateriais() {
  if (unsubscribeMateriais) unsubscribeMateriais();
  const materiaisRef = ref(db, "materiais");
  unsubscribeMateriais = onValue(materiaisRef, (snapshot) => {
    const materiais = snapshot.val() || {};
    renderizarMateriaisPendentes(materiais);
  });
}

// ==================== EXPORTAR ====================
export { 
  initEsterilizacao, 
  getEsterilizacaoHTML
};