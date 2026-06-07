import { auth, db } from "./firebase.js";
import { logout, verificarUsuarioAtivo } from './auth.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get, set, update, push, onValue, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// ==================== VARIÁVEIS GLOBAIS ====================
let isAdmin = false;
let equipamentos = {};
let equipamentoEditando = null;

// ==================== FUNÇÕES AUXILIARES ====================
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatarData(dataString) {
  if (!dataString) return 'N/A';
  const data = new Date(dataString);
  return data.toLocaleDateString('pt-BR');
}

function formatarDataHora(timestamp) {
  if (!timestamp) return 'N/A';
  return new Date(timestamp).toLocaleDateString('pt-BR') + ' ' + new Date(timestamp).toLocaleTimeString('pt-BR');
}

// ==================== CARREGAR EQUIPAMENTOS ====================
async function carregarEquipamentos() {
  try {
    const equipSnap = await get(ref(db, "equipamentos"));
    equipamentos = equipSnap.val() || {};
    
    console.log(`📦 ${Object.keys(equipamentos).length} equipamentos carregados`);
    renderizarEquipamentos();
  } catch (error) {
    console.error("Erro ao carregar equipamentos:", error);
  }
}

// ==================== RENDERIZAR EQUIPAMENTOS ====================
function renderizarEquipamentos() {
  const container = document.getElementById("listaEquipamentos");
  if (!container) return;
  
  const filtroNome = document.getElementById("filtroNome")?.value.toLowerCase() || "";
  const filtroStatus = document.getElementById("filtroStatus")?.value || "";
  const filtroTipo = document.getElementById("filtroTipo")?.value || "";
  
  const equipamentosArray = Object.entries(equipamentos);
  const equipamentosFiltrados = equipamentosArray.filter(([id, eq]) => {
    if (filtroNome && !eq.nome?.toLowerCase().includes(filtroNome)) return false;
    if (filtroStatus && eq.status !== filtroStatus) return false;
    if (filtroTipo && eq.tipo !== filtroTipo) return false;
    return true;
  });
  
  if (equipamentosFiltrados.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 60px; color: #999;">
        <div style="font-size: 48px; margin-bottom: 16px;">🔧</div>
        <div style="font-size: 16px;">Nenhum equipamento encontrado</div>
        <div style="font-size: 13px; margin-top: 8px;">Clique em "Novo Equipamento" para começar.</div>
      </div>
    `;
    return;
  }
  
  let html = '';
  const hoje = new Date();
  
  for (const [id, eq] of equipamentosFiltrados) {
    const statusClass = `status-${eq.status || 'disponivel'}`;
    const statusText = {
      disponivel: "✅ Disponível",
      em_uso: "🔄 Em Uso",
      manutencao: "🔧 Manutenção",
      falha: "⚠️ Com Falha",
      inativo: "❌ Inativo"
    }[eq.status] || "✅ Disponível";
    
    // Verificar manutenção vencida
    const proximaManutencao = eq.proximaManutencao ? new Date(eq.proximaManutencao) : null;
    const diasParaManutencao = proximaManutencao ? Math.ceil((proximaManutencao - hoje) / (1000 * 60 * 60 * 24)) : null;
    const manutencaoVencida = diasParaManutencao !== null && diasParaManutencao < 0;
    const manutencaoProxima = diasParaManutencao !== null && diasParaManutencao <= 7 && diasParaManutencao >= 0;
    
    // Verificar falha ativa
    const temFalhaAtiva = eq.falhaAtiva === true;
    
    html += `
      <div class="card-equipamento" data-id="${escapeHtml(id)}">
        <div class="equipamento-header">
          <div class="equipamento-nome">🔧 ${escapeHtml(eq.nome)}</div>
          <span class="equipamento-status ${statusClass}">${statusText}</span>
        </div>
        <div class="equipamento-body">
          <div class="equipamento-info">
            <span class="equipamento-info-item">🏷️ ${escapeHtml(eq.tipo || 'N/A')}</span>
            <span class="equipamento-info-item">📏 ${escapeHtml(eq.capacidade || 'N/A')}L</span>
            <span class="equipamento-info-item">🏭 ${escapeHtml(eq.fabricante || 'N/A')}</span>
            <span class="equipamento-info-item">📅 Aquisição: ${formatarData(eq.dataAquisicao)}</span>
          </div>
          
          ${manutencaoVencida ? `
            <div class="alertas-manutencao">
              ⚠️ <strong>MANUTENÇÃO VENCIDA!</strong><br>
              A manutenção estava prevista para ${formatarData(eq.proximaManutencao)}.
            </div>
          ` : manutencaoProxima ? `
            <div class="alertas-manutencao">
              🔔 <strong>Manutenção programada!</strong><br>
              Próxima manutenção em ${diasParaManutencao} dia(s) (${formatarData(eq.proximaManutencao)}).
            </div>
          ` : ''}
          
          ${temFalhaAtiva ? `
            <div class="alertas-falha">
              ⚠️ <strong>FALHA ATIVA!</strong><br>
              ${escapeHtml(eq.falhaDescricao || 'Equipamento com falha reportada')}<br>
              Data: ${formatarData(eq.falhaData)}
            </div>
          ` : ''}
          
          <div class="equipamento-acoes">
            <button class="btn-manutencao" onclick="window.abrirModalManutencao('${escapeHtml(id)}', '${escapeHtml(eq.nome)}')">🔧 Manutenção</button>
            <button class="btn-falha" onclick="window.abrirModalFalha('${escapeHtml(id)}', '${escapeHtml(eq.nome)}')">⚠️ Falha</button>
            <button class="btn-historico" onclick="window.verHistoricoEquipamento('${escapeHtml(id)}', '${escapeHtml(eq.nome)}')">📜 Histórico</button>
            ${isAdmin ? `
              <button class="btn-editar" onclick="window.editarEquipamento('${escapeHtml(id)}')">✏️ Editar</button>
              <button class="btn-excluir" onclick="window.excluirEquipamento('${escapeHtml(id)}', '${escapeHtml(eq.nome)}')">🗑️ Excluir</button>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  }
  
  container.innerHTML = html;
}

// ==================== ABRIR MODAL CADASTRO/EDIÇÃO ====================
window.abrirModalEquipamento = function(id = null) {
  const equipamento = id ? equipamentos[id] : null;
  equipamentoEditando = id;
  
  const modal = document.createElement("div");
  modal.className = "modal-equipamento";
  modal.id = "modalEquipamento";
  
  modal.innerHTML = `
    <div class="modal-equipamento-content">
      <div class="modal-header">
        <h3 style="margin: 0;">${id ? '✏️ Editar Equipamento' : '➕ Novo Equipamento'}</h3>
        <button onclick="this.closest('.modal-equipamento').remove()" style="background: none; border: none; color: white; font-size: 24px; cursor: pointer;">&times;</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label>📝 Nome do Equipamento *</label>
          <input type="text" id="equipamentoNome" value="${escapeHtml(equipamento?.nome || '')}" required>
        </div>
        <div class="form-group">
          <label>🔧 Tipo</label>
          <select id="equipamentoTipo">
            <option value="vapor" ${equipamento?.tipo === 'vapor' ? 'selected' : ''}>💨 Vapor (Autoclave)</option>
            <option value="calor_seco" ${equipamento?.tipo === 'calor_seco' ? 'selected' : ''}>🔥 Calor Seco</option>
            <option value="plasma" ${equipamento?.tipo === 'plasma' ? 'selected' : ''}>⚡ Plasma</option>
            <option value="outro" ${equipamento?.tipo === 'outro' ? 'selected' : ''}>📦 Outro</option>
          </select>
        </div>
        <div class="form-group">
          <label>📏 Capacidade (L)</label>
          <input type="number" id="equipamentoCapacidade" value="${escapeHtml(equipamento?.capacidade || '')}">
        </div>
        <div class="form-group">
          <label>🏭 Fabricante</label>
          <input type="text" id="equipamentoFabricante" value="${escapeHtml(equipamento?.fabricante || '')}">
        </div>
        <div class="form-group">
          <label>📅 Data de Aquisição</label>
          <input type="date" id="equipamentoDataAquisicao" value="${equipamento?.dataAquisicao || ''}">
        </div>
        <div class="form-group">
          <label>📌 Modelo</label>
          <input type="text" id="equipamentoModelo" value="${escapeHtml(equipamento?.modelo || '')}">
        </div>
        <div class="form-group">
          <label>⚙️ Status</label>
          <select id="equipamentoStatus">
            <option value="disponivel" ${equipamento?.status === 'disponivel' ? 'selected' : ''}>✅ Disponível</option>
            <option value="em_uso" ${equipamento?.status === 'em_uso' ? 'selected' : ''}>🔄 Em Uso</option>
            <option value="manutencao" ${equipamento?.status === 'manutencao' ? 'selected' : ''}>🔧 Manutenção</option>
            <option value="falha" ${equipamento?.status === 'falha' ? 'selected' : ''}>⚠️ Com Falha</option>
            <option value="inativo" ${equipamento?.status === 'inativo' ? 'selected' : ''}>❌ Inativo</option>
          </select>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-cancelar" onclick="this.closest('.modal-equipamento').remove()">Cancelar</button>
        <button class="btn-salvar" onclick="window.salvarEquipamento()">💾 Salvar</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
};

// ==================== SALVAR EQUIPAMENTO ====================
window.salvarEquipamento = async function() {
  const nome = document.getElementById("equipamentoNome")?.value.trim();
  if (!nome) {
    alert("❌ O nome do equipamento é obrigatório!");
    return;
  }
  
  const dados = {
    nome: nome,
    tipo: document.getElementById("equipamentoTipo")?.value,
    capacidade: parseInt(document.getElementById("equipamentoCapacidade")?.value) || null,
    fabricante: document.getElementById("equipamentoFabricante")?.value,
    dataAquisicao: document.getElementById("equipamentoDataAquisicao")?.value,
    modelo: document.getElementById("equipamentoModelo")?.value,
    status: document.getElementById("equipamentoStatus")?.value,
    dataAtualizacao: Date.now()
  };
  
  try {
    const id = equipamentoEditando || nome.toLowerCase().replace(/ /g, "_").replace(/[^a-z0-9_]/g, "");
    
    if (!equipamentoEditando) {
      dados.dataCriacao = Date.now();
      dados.criadoPor = auth.currentUser?.email || "sistema";
    }
    
    await set(ref(db, `equipamentos/${id}`), dados);
    
    alert(`✅ Equipamento ${equipamentoEditando ? 'atualizado' : 'cadastrado'} com sucesso!`);
    
    const modal = document.getElementById("modalEquipamento");
    if (modal) modal.remove();
    
    equipamentoEditando = null;
    await carregarEquipamentos();
    
  } catch (error) {
    console.error("Erro ao salvar equipamento:", error);
    alert("❌ Erro ao salvar equipamento");
  }
};

// ==================== EDITAR EQUIPAMENTO ====================
window.editarEquipamento = function(id) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem editar equipamentos!");
    return;
  }
  window.abrirModalEquipamento(id);
};

// ==================== EXCLUIR EQUIPAMENTO ====================
window.excluirEquipamento = async function(id, nome) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem excluir equipamentos!");
    return;
  }
  
  if (!confirm(`⚠️ Tem certeza que deseja excluir o equipamento "${nome}"?\n\nEsta ação não poderá ser desfeita!`)) return;
  
  try {
    await remove(ref(db, `equipamentos/${id}`));
    await remove(ref(db, `manutencoes/${id}`));
    await remove(ref(db, `falhas/${id}`));
    
    alert(`✅ Equipamento "${nome}" excluído!`);
    await carregarEquipamentos();
  } catch (error) {
    console.error("Erro ao excluir:", error);
    alert("❌ Erro ao excluir equipamento");
  }
};

// ==================== MODAL MANUTENÇÃO ====================
window.abrirModalManutencao = async function(id, nome) {
  const modal = document.createElement("div");
  modal.className = "modal-equipamento";
  modal.id = "modalManutencao";
  
  modal.innerHTML = `
    <div class="modal-equipamento-content">
      <div class="modal-header">
        <h3 style="margin: 0;">🔧 Registrar Manutenção - ${escapeHtml(nome)}</h3>
        <button onclick="this.closest('.modal-equipamento').remove()" style="background: none; border: none; color: white; font-size: 24px; cursor: pointer;">&times;</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label>📅 Data da Manutenção *</label>
          <input type="date" id="manutencaoData" value="${new Date().toISOString().split('T')[0]}" required>
        </div>
        <div class="form-group">
          <label>🔧 Tipo de Manutenção</label>
          <select id="manutencaoTipo">
            <option value="preventiva">🛡️ Preventiva</option>
            <option value="corretiva">🔨 Corretiva</option>
            <option value="urgencia">🚨 Urgência</option>
          </select>
        </div>
        <div class="form-group">
          <label>📝 Descrição</label>
          <textarea id="manutencaoDescricao" rows="3" placeholder="Descreva os serviços realizados..."></textarea>
        </div>
        <div class="form-group">
          <label>👨‍🔧 Técnico Responsável</label>
          <input type="text" id="manutencaoTecnico" placeholder="Nome do técnico">
        </div>
        <div class="form-group">
          <label>📅 Próxima Manutenção (opcional)</label>
          <input type="date" id="manutencaoProximaData">
        </div>
        <div class="form-group">
          <label>💰 Custo (opcional)</label>
          <input type="number" id="manutencaoCusto" placeholder="R$ 0,00">
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-cancelar" onclick="this.closest('.modal-equipamento').remove()">Cancelar</button>
        <button class="btn-salvar" onclick="window.salvarManutencao('${id}', '${escapeHtml(nome)}')">💾 Registrar</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
};

// ==================== SALVAR MANUTENÇÃO ====================
window.salvarManutencao = async function(equipamentoId, equipamentoNome) {
  const dataManutencao = document.getElementById("manutencaoData")?.value;
  if (!dataManutencao) {
    alert("❌ A data da manutenção é obrigatória!");
    return;
  }
  
  const manutencao = {
    equipamentoId: equipamentoId,
    equipamentoNome: equipamentoNome,
    data: dataManutencao,
    tipo: document.getElementById("manutencaoTipo")?.value,
    descricao: document.getElementById("manutencaoDescricao")?.value,
    tecnico: document.getElementById("manutencaoTecnico")?.value,
    proximaData: document.getElementById("manutencaoProximaData")?.value || null,
    custo: parseFloat(document.getElementById("manutencaoCusto")?.value) || null,
    usuario: auth.currentUser?.email || "sistema",
    timestamp: Date.now()
  };
  
  try {
    const manutencaoRef = push(ref(db, `manutencoes/${equipamentoId}`));
    await set(manutencaoRef, manutencao);
    
    // Atualizar o equipamento com a data da última e próxima manutenção
    const updates = {
      ultimaManutencao: dataManutencao,
      ultimaManutencaoTimestamp: Date.now()
    };
    
    if (manutencao.proximaData) {
      updates.proximaManutencao = manutencao.proximaData;
    }
    
    // Se estava em manutenção, voltar para disponível
    if (equipamentos[equipamentoId]?.status === "manutencao") {
      updates.status = "disponivel";
    }
    
    await update(ref(db, `equipamentos/${equipamentoId}`), updates);
    
    alert(`✅ Manutenção registrada com sucesso!`);
    
    const modal = document.getElementById("modalManutencao");
    if (modal) modal.remove();
    
    await carregarEquipamentos();
    
  } catch (error) {
    console.error("Erro ao registrar manutenção:", error);
    alert("❌ Erro ao registrar manutenção");
  }
};

// ==================== MODAL FALHA ====================
window.abrirModalFalha = async function(id, nome) {
  const modal = document.createElement("div");
  modal.className = "modal-equipamento";
  modal.id = "modalFalha";
  
  modal.innerHTML = `
    <div class="modal-equipamento-content">
      <div class="modal-header">
        <h3 style="margin: 0;">⚠️ Reportar Falha - ${escapeHtml(nome)}</h3>
        <button onclick="this.closest('.modal-equipamento').remove()" style="background: none; border: none; color: white; font-size: 24px; cursor: pointer;">&times;</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label>📅 Data da Falha *</label>
          <input type="date" id="falhaData" value="${new Date().toISOString().split('T')[0]}" required>
        </div>
        <div class="form-group">
          <label>⚠️ Descrição da Falha *</label>
          <textarea id="falhaDescricao" rows="3" placeholder="Descreva o problema..."></textarea>
        </div>
        <div class="form-group">
          <label>🔧 Solução (se já resolvido)</label>
          <textarea id="falhaSolucao" rows="2" placeholder="Como foi resolvido..."></textarea>
        </div>
        <div class="form-group">
          <label>📌 Status</label>
          <select id="falhaStatus">
            <option value="aberta">🟡 Aberta</option>
            <option value="resolvida">✅ Resolvida</option>
          </select>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-cancelar" onclick="this.closest('.modal-equipamento').remove()">Cancelar</button>
        <button class="btn-salvar" onclick="window.salvarFalha('${id}', '${escapeHtml(nome)}')">💾 Salvar</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
};

// ==================== SALVAR FALHA ====================
window.salvarFalha = async function(equipamentoId, equipamentoNome) {
  const dataFalha = document.getElementById("falhaData")?.value;
  const descricao = document.getElementById("falhaDescricao")?.value;
  
  if (!dataFalha) {
    alert("❌ A data da falha é obrigatória!");
    return;
  }
  
  if (!descricao) {
    alert("❌ A descrição da falha é obrigatória!");
    return;
  }
  
  const statusFalha = document.getElementById("falhaStatus")?.value;
  const resolvida = statusFalha === "resolvida";
  
  const falha = {
    equipamentoId: equipamentoId,
    equipamentoNome: equipamentoNome,
    data: dataFalha,
    descricao: descricao,
    solucao: document.getElementById("falhaSolucao")?.value,
    status: statusFalha,
    resolvida: resolvida,
    usuario: auth.currentUser?.email || "sistema",
    timestamp: Date.now()
  };
  
  try {
    const falhaRef = push(ref(db, `falhas/${equipamentoId}`));
    await set(falhaRef, falha);
    
    // Atualizar status do equipamento
    const updates = {
      falhaAtiva: !resolvida,
      ultimaFalha: dataFalha,
      falhaDescricao: descricao,
      falhaData: dataFalha
    };
    
    if (!resolvida) {
      updates.status = "falha";
    } else {
      updates.falhaSolucao = document.getElementById("falhaSolucao")?.value;
      if (equipamentos[equipamentoId]?.status === "falha") {
        updates.status = "disponivel";
      }
    }
    
    await update(ref(db, `equipamentos/${equipamentoId}`), updates);
    
    alert(`✅ Falha ${resolvida ? 'registrada e resolvida' : 'reportada'} com sucesso!`);
    
    const modal = document.getElementById("modalFalha");
    if (modal) modal.remove();
    
    await carregarEquipamentos();
    
  } catch (error) {
    console.error("Erro ao registrar falha:", error);
    alert("❌ Erro ao registrar falha");
  }
};

// ==================== VER HISTÓRICO COMPLETO ====================
window.verHistoricoEquipamento = async function(equipamentoId, equipamentoNome) {
  const modal = document.createElement("div");
  modal.className = "modal-equipamento";
  modal.id = "modalHistoricoEquipamento";
  
  modal.innerHTML = `
    <div class="modal-equipamento-content" style="max-width: 700px;">
      <div class="modal-header">
        <h3 style="margin: 0;">📜 Histórico - ${escapeHtml(equipamentoNome)}</h3>
        <button onclick="this.closest('.modal-equipamento').remove()" style="background: none; border: none; color: white; font-size: 24px; cursor: pointer;">&times;</button>
      </div>
      <div class="modal-body">
        <div id="historicoConteudo" style="max-height: 500px; overflow-y: auto;">
          <div style="text-align: center; padding: 20px;">🔄 Carregando histórico...</div>
        </div>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
  
  try {
    // Buscar manutenções
    const manutencoesSnap = await get(ref(db, `manutencoes/${equipamentoId}`));
    const manutencoes = manutencoesSnap.val() || {};
    
    // Buscar falhas
    const falhasSnap = await get(ref(db, `falhas/${equipamentoId}`));
    const falhas = falhasSnap.val() || {};
    
    let eventos = [];
    
    for (let id in manutencoes) {
      const m = manutencoes[id];
      eventos.push({
        tipo: "manutencao",
        data: m.data,
        descricao: m.descricao,
        tecnico: m.tecnico,
        tipoManutencao: m.tipo,
        usuario: m.usuario,
        timestamp: m.timestamp
      });
    }
    
    for (let id in falhas) {
      const f = falhas[id];
      eventos.push({
        tipo: "falha",
        data: f.data,
        descricao: f.descricao,
        solucao: f.solucao,
        status: f.status,
        usuario: f.usuario,
        timestamp: f.timestamp
      });
    }
    
    eventos.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    
    if (eventos.length === 0) {
      document.getElementById("historicoConteudo").innerHTML = `
        <div style="text-align: center; padding: 40px; color: #666;">
          📭 Nenhum registro de manutenção ou falha encontrado.
        </div>
      `;
    } else {
      let html = '';
      for (const ev of eventos) {
        if (ev.tipo === "manutencao") {
          html += `
            <div class="historico-item">
              <div class="historico-data">📅 ${formatarData(ev.data)}</div>
              <div class="historico-tipo">🔧 ${ev.tipoManutencao === 'preventiva' ? '🛡️ Preventiva' : ev.tipoManutencao === 'corretiva' ? '🔨 Corretiva' : '🚨 Urgência'}</div>
              <div>📝 ${escapeHtml(ev.descricao || 'Sem descrição')}</div>
              ${ev.tecnico ? `<div>👨‍🔧 Técnico: ${escapeHtml(ev.tecnico)}</div>` : ''}
              <div style="font-size: 11px; color: #999;">👤 ${ev.usuario || 'sistema'}</div>
            </div>
          `;
        } else {
          html += `
            <div class="historico-item" style="border-left-color: ${ev.status === 'resolvida' ? '#28a745' : '#dc3545'}">
              <div class="historico-data">📅 ${formatarData(ev.data)}</div>
              <div class="historico-tipo">⚠️ Falha - ${ev.status === 'resolvida' ? '✅ Resolvida' : '🟡 Aberta'}</div>
              <div>📝 ${escapeHtml(ev.descricao)}</div>
              ${ev.solucao ? `<div>🔧 Solução: ${escapeHtml(ev.solucao)}</div>` : ''}
              <div style="font-size: 11px; color: #999;">👤 ${ev.usuario || 'sistema'}</div>
            </div>
          `;
        }
      }
      document.getElementById("historicoConteudo").innerHTML = html;
    }
  } catch (error) {
    console.error("Erro ao carregar histórico:", error);
    document.getElementById("historicoConteudo").innerHTML = `<div style="color: red;">❌ Erro ao carregar histórico</div>`;
  }
};

// ==================== INICIALIZAÇÃO ====================
function configurarEventos() {
  document.getElementById("btnNovoEquipamento")?.addEventListener("click", () => {
    if (!isAdmin) {
      alert("❌ Apenas administradores podem cadastrar equipamentos!");
      return;
    }
    window.abrirModalEquipamento();
  });
  
  document.getElementById("btnAplicarFiltros")?.addEventListener("click", () => renderizarEquipamentos());
  document.getElementById("btnLimparFiltros")?.addEventListener("click", () => {
    document.getElementById("filtroNome").value = "";
    document.getElementById("filtroStatus").value = "";
    document.getElementById("filtroTipo").value = "";
    renderizarEquipamentos();
  });
  
  document.getElementById("logout")?.addEventListener("click", async () => {
    await logout();
    window.location.href = "login.html";
  });
  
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
  
  document.getElementById("nomeUsuario").textContent = dados?.nome || user.email;
  isAdmin = dados?.permissao === "admin";
  
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "inline-block";
    btnUsuarios.onclick = () => window.location.href = "usuarios.html";
  }
  
  await carregarEquipamentos();
});

configurarEventos();

console.log("🔧 Módulo de equipamentos carregado!");