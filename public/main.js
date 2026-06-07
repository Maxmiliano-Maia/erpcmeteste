// ==================== main.js ====================
// Código principal do sistema de fluxo de materiais

// ==================== SETORES CLÍNICOS ====================
const setoresClinicos = {
  "AC": "Alojamento Conjunto",
  "CCC": "Clínica Cirúrgica",
  "CO": "Centro Obstétrico",
  "AMB": "Ambulatório",
  "BL": "Banco de Leite",
  "EF": "Enfermaria",
  "CC": "Centro Cirúrgico"
};

// Cores para cada setor (opcional, para visualização)
const coresSetores = {
  "AC": "#4CAF50",   // Verde
  "CCC": "#2196F3",  // Azul
  "CO": "#FF9800",   // Laranja
  "AMB": "#9C27B0",  // Roxo
  "BL": "#00BCD4",   // Ciano
  "EF": "#FF5722",   // Laranja escuro
  "CC": "#F44336"    // Vermelho
};

import { 
  criarMaterial, 
  listarMateriais, 
  atualizarStatus, 
  deletarMaterial, 
  deletarMaterialSilencioso, 
  atualizarLote 
} from './crud.js';

import { iniciarPresencaGlobal,marcarOfflineInstantaneo  } from './presenca.js';
import { logout, verificarUsuarioAtivo } from './auth.js';
import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get, set, update, push } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { kitsPadrao, adicionarKitAoFluxo, verificarKitCompleto, adicionarMaterialIndividual, verificarDiasRestantes, atualizarValidadePorClassificacao } from './kits.js';
import { setupAutocomplete, carregarMateriaisDoCatalogo } from './autocomplete.js';
import { gerarRelatorioLotes, exibirRelatorio, gerarCSV } from './relatorio.js';

// ==================== FUNÇÕES AUXILIARES FALTANTES ====================

// Remover material do estoque (quantidade específica)
async function removerMaterialDoEstoque(materialId, quantidade, localizacao) {
  try {
    const estoqueRef = ref(db, `estoque/${materialId}`);
    const snap = await get(estoqueRef);
    const estoque = snap.val();
    
    if (!estoque) {
      console.warn(`⚠️ Estoque não encontrado para ${materialId}`);
      return false;
    }
    
    const qtdPorLocal = estoque.quantidadePorLocal || {};
    const quantidadeAtual = qtdPorLocal[localizacao] || 0;
    
    if (quantidadeAtual < quantidade) {
      console.warn(`⚠️ Quantidade insuficiente em ${localizacao}: ${quantidadeAtual} < ${quantidade}`);
      return false;
    }
    
    qtdPorLocal[localizacao] = quantidadeAtual - quantidade;
    const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + (q || 0), 0);
    
    await update(estoqueRef, {
      quantidadePorLocal: qtdPorLocal,
      quantidadeTotal: novoTotal,
      ultimaAtualizacao: Date.now()
    });
    
    console.log(`✅ Removido ${quantidade} de ${localizacao}`);
    return true;
    
  } catch (error) {
    console.error("Erro ao remover material do estoque:", error);
    return false;
  }
}

// Atualizar localização no estoque
async function atualizarLocalizacaoEstoque(materialId, localizacao, quantidade, tipo) {
  try {
    const estoqueRef = ref(db, `estoque/${materialId}`);
    const snap = await get(estoqueRef);
    let estoque = snap.val();
    
    if (!estoque) {
      // Criar estrutura se não existir
      const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
      const catalogo = catalogoSnap.val() || {};
      let nomeMaterial = "Desconhecido";
      let classificacao = "nao_critico";
      
      for (let id in catalogo) {
        if (id === materialId) {
          nomeMaterial = catalogo[id].nome;
          classificacao = catalogo[id].classificacao || "nao_critico";
          break;
        }
      }
      
      await set(estoqueRef, {
        nome: nomeMaterial,
        classificacao: classificacao,
        quantidadeTotal: 0,
        quantidadePorLocal: {
          almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
          arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
        },
        ultimaAtualizacao: Date.now(),
        dataCriacao: Date.now()
      });
      
      const novoSNAP = await get(estoqueRef);
      estoque = novoSNAP.val();
    }
    
    const qtdPorLocal = estoque.quantidadePorLocal || {
      almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
      arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
    };
    
    if (tipo === "entrada") {
      qtdPorLocal[localizacao] = (qtdPorLocal[localizacao] || 0) + quantidade;
    } else if (tipo === "saida") {
      const atual = qtdPorLocal[localizacao] || 0;
      if (atual >= quantidade) {
        qtdPorLocal[localizacao] = atual - quantidade;
      } else {
        console.warn(`⚠️ Quantidade insuficiente em ${localizacao}`);
        return false;
      }
    }
    
    const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + (q || 0), 0);
    
    await update(estoqueRef, {
      quantidadePorLocal: qtdPorLocal,
      quantidadeTotal: novoTotal,
      ultimaAtualizacao: Date.now()
    });
    
    return true;
    
  } catch (error) {
    console.error("Erro ao atualizar localização:", error);
    return false;
  }
}

async function reintegrarMaterial(id, localizacaoOrigem) {
  try {
    console.log(`🔄 [REINTEGRAR] Iniciando reintegração do material ${id} (origem: ${localizacaoOrigem})`);
    
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    if (!material) {
      console.error(`❌ [REINTEGRAR] Material ${id} não encontrado`);
      return false;
    }

    const quantidade = material.quantidade || 1;
    const descricao = material.descricao;
    const statusAtual = material.status || "conferencia";

    // Buscar ID do material no catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    let materialId = null;
    for (let catId in catalogo) {
      if (catalogo[catId].nome === descricao) {
        materialId = catId;
        break;
      }
    }

    // 1. Remover do estoque (localização de origem)
    if (materialId) {
      const removido = await removerMaterialDoEstoque(materialId, quantidade, localizacaoOrigem);
      console.log(`📊 [REINTEGRAR] Remoção do estoque (${localizacaoOrigem}): ${removido ? "sucesso" : "falha"}`);
    }

    // 2. Registrar histórico
    const user = auth.currentUser;
    const historicoRef = ref(db, `historico/${id}`);
    const agora = new Date();
    const dataFormatada = agora.toLocaleDateString("pt-BR") + ", " + agora.toLocaleTimeString("pt-BR");
    await push(historicoRef, {
      de: statusAtual,
      para: "conferencia (reintegração)",
      data: dataFormatada,
      usuario: user ? user.email : "sistema",
      timestamp: Date.now(),
      tipo: "reintegracao",
      observacao: "Material reintegrado do setor clínico"
    });

    // 3. Atualizar status do material (APENAS UPDATE, SEM RECRIAR)
    await update(ref(db, `materiais/${id}`), {
      status: "conferencia",
      dataReintegracao: Date.now(),
      usuarioReintegracao: user ? user.email : "sistema",
      statusAnterior: statusAtual,
      loteBloqueado: false,
      setorDestino: null,
      setorDestinoNome: null,
      dataEmUso: null,
      usuarioEmUso: null
    });

    // 🔥 Pequeno delay para garantir que o Firebase processe a atualização
    await new Promise(resolve => setTimeout(resolve, 100));

    // 4. Adicionar ao expurgo no estoque
    if (materialId) {
      await atualizarLocalizacaoEstoque(materialId, "expurgo", quantidade, "entrada");
      console.log(`✅ [REINTEGRAR] Estoque: +${quantidade} de ${descricao} no Expurgo`);
    }

    console.log(`✅ [REINTEGRAR] Material ${descricao} reintegrado ao Expurgo`);
    return true;
    
  } catch (error) {
    console.error(`❌ [REINTEGRAR] Erro ao reintegrar material ${id}:`, error);
    return false;
  }
}

// ==================== VERIFICAR SE O LOTE ESTÁ BLOQUEADO ====================
async function verificarLoteBloqueado(id) {
  try {
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    
    if (!material) return false;
    
    if (material.loteBloqueado === true) {
      const dataBloqueio = material.dataBloqueioFormatada || (material.dataBloqueio ? new Date(material.dataBloqueio).toLocaleString() : "N/A");
      const motivo = material.motivoBloqueio || "Não especificado";
      const usuario = material.bloqueadoPor || "Sistema";
      
      alert(
        `❌ MATERIAL BLOQUEADO!\n\n` +
        `📦 Lote: ${material.lote || "N/A"}\n` +
        `🔒 Motivo: ${motivo}\n` +
        `📅 Data: ${dataBloqueio}\n` +
        `👤 Bloqueado por: ${usuario}\n\n` +
        `⚠️ Este material NÃO pode ser utilizado em procedimentos clínicos.\n` +
        `🔓 Contate o administrador para desbloquear o lote.`
      );
      return true;
    }
    
    return false;
  } catch (error) {
    console.error("Erro ao verificar bloqueio:", error);
    return false;
  }
}

// ==================== VARIÁVEIS GLOBAIS ====================
let ultimoAlerta = null;
let timeoutAlerta = null;
let filtroAtualGlobal = "";
let renderizarListaRef = null;
let habilitarSelect = false;
let isAdmin = false;
let permissaoUsuario = null;
let areaUsuario = null;
let selecionados = new Set();
let ultimoSelecionado = null;

// ==================== PERMISSÕES ====================
const permissoesArea = {
  admin: ["conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico", "critico", "armazenar", "esterilizar", "arsenal_nao_critico", "arsenal_critico"],
  expurgo: ["conferencia", "lavagem", "desinfeccao"],
  preparo: ["semi_critico", "nao_critico", "critico", "esterilizar", "arsenal_nao_critico", "arsenal_critico"],
  organizacao: ["semi_critico", "nao_critico", "critico", "esterilizar", "arsenal_nao_critico", "arsenal_critico"]
};

const statusToLocalizacao = {
  "conferencia": "expurgo",
  "lavagem": "expurgo",
  "desinfeccao": "expurgo",
  "semi_critico": "preparo",
  "nao_critico": "preparo",
  "critico": "preparo",
  "esterilizar": "organizacao",
  "armazenar": "organizacao",
  "arsenal_nao_critico": "arsenal_nao_critico",
  "arsenal_critico": "arsenal_critico"
};

// ==================== FUNÇÃO AUXILIAR ====================
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatarDataCriacao(timestamp) {
  if (!timestamp) return 'N/A';
  const data = new Date(timestamp);
  return data.toLocaleDateString('pt-BR');
}

// ==================== CONTADOR DE LOTES ====================
async function verificarEresetarContador() {
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    let temMaterialNoArsenal = false;
    for (let id in materiais) {
        const status = materiais[id].status || "conferencia";
        if (status === "arsenal_nao_critico") {
            temMaterialNoArsenal = true;
            break;
        }
    }
    
    if (!temMaterialNoArsenal) {
        localStorage.setItem("proximoNumeroLote", "0");
        console.log("🔄 Arsenal vazio! Contador de lotes resetado.");
        return true;
    }
    return false;
}

function getProximoNumeroLote() {
    let proximo = localStorage.getItem("proximoNumeroLote");
    
    if (proximo === null) {
        proximo = 1;
    } else {
        proximo = parseInt(proximo) + 1;
    }
    
    localStorage.setItem("proximoNumeroLote", proximo);
    return proximo;
}

window.resetarContadorLotes = function() {
    if (!isAdmin) {
        alert("❌ Apenas administradores podem resetar o contador!");
        return;
    }
    
    if (confirm("⚠️ ATENÇÃO! Resetar o contador de lotes pode causar duplicidade de números.\n\nDeseja continuar?")) {
        const novoInicio = prompt("Digite o próximo número de lote (ex: 1, 100, 1000):", "1");
        if (novoInicio && !isNaN(parseInt(novoInicio))) {
            localStorage.setItem("proximoNumeroLote", parseInt(novoInicio) - 1);
            alert(`✅ Contador resetado! Próximo lote será: ${String(parseInt(novoInicio)).padStart(6, '0')}`);
        }
    }
};

// ==================== FUNÇÕES DE VALIDAÇÃO ====================
function isMovimentoPermitido(statusAtual, statusDestino) {
  if (statusAtual === statusDestino) return false;
  
  const movimentosPermitidos = {
    "conferencia": ["lavagem"],
    "lavagem": ["desinfeccao"],
    "desinfeccao": ["semi_critico", "nao_critico", "critico"],
    "semi_critico": ["arsenal_nao_critico"],
    "nao_critico": ["arsenal_nao_critico"],
    "critico": ["esterilizar"],
    "esterilizar": ["arsenal_critico"],
    "arsenal_nao_critico": [],
    "arsenal_critico": []
  };
  
  const permitidos = movimentosPermitidos[statusAtual];
  if (!permitidos) return false;
  return permitidos.includes(statusDestino);
}

function mostrarErroMovimento(statusAtual, statusDestino, id = null) {
  if (statusAtual === statusDestino) return;
  
  const chaveErro = `${statusAtual}_${statusDestino}`;
  if (ultimoAlerta === chaveErro && timeoutAlerta) return;
  
  ultimoAlerta = chaveErro;
  if (timeoutAlerta) clearTimeout(timeoutAlerta);
  timeoutAlerta = setTimeout(() => {
    ultimoAlerta = null;
    timeoutAlerta = null;
  }, 500);
  
  const nomes = {
    conferencia: "Conferência",
    lavagem: "Lavagem",
    desinfeccao: "Desinfecção",
    semi_critico: "Semi-crítico",
    nao_critico: "Não-crítico",
    critico: "Crítico",
    esterilizar: "Esterilização",
    arsenal_nao_critico: "Arsenal (Semi/Ñ-Crítico)",
    arsenal_critico: "Arsenal (Críticos)"
  };
  
  const nomeAtual = nomes[statusAtual] || statusAtual;
  const nomeDestino = nomes[statusDestino] || statusDestino;
  
  if (statusAtual === "semi_critico") {
    alert(`❌ MOVIMENTO NÃO PERMITIDO!\n\nMaterial Semi-crítico deve ir para o Arsenal de Semi e Não-críticos.`);
    return;
  }
  
  if (statusAtual === "nao_critico") {
    alert(`❌ MOVIMENTO NÃO PERMITIDO!\n\nMaterial Não-crítico deve ir para o Arsenal de Semi e Não-críticos.`);
    return;
  }
  
  if (statusAtual === "critico" && statusDestino !== "esterilizar") {
    alert(`❌ MOVIMENTO NÃO PERMITIDO!\n\nMaterial Crítico só pode ser movido para ESTERILIZAR.\n\nNão é possível mover para "${nomeDestino}".`);
    return;
  }
  
  const etapasOrdem = ["conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico", "critico", "esterilizar", "arsenal_nao_critico", "arsenal_critico"];
  const indexAtual = etapasOrdem.indexOf(statusAtual);
  const indexDestino = etapasOrdem.indexOf(statusDestino);
  
  if (indexDestino < indexAtual) {
    alert(`❌ MOVIMENTO NÃO PERMITIDO!\n\nVocê está tentando VOLTAR de "${nomeAtual}" para "${nomeDestino}".\n\nO fluxo do CME é apenas AVANÇAR!`);
  } else {
    alert(`❌ MOVIMENTO NÃO PERMITIDO!\n\nNão é possível mover de "${nomeAtual}" para "${nomeDestino}".\n\nVerifique o fluxo correto do material.`);
  }
}

// ==================== FUNÇÕES DO MODAL ====================
function mostrarModalSelecionarItem(lote, materiais, filtroAtual) {
  const modal = document.getElementById("modalSelecionarItem");
  const listaDiv = document.getElementById("listaItensLote");
  listaDiv.innerHTML = "";
  
  const agrupados = {};
  for (const material of materiais) {
    const desc = material.descricao;
    if (!agrupados[desc]) {
      agrupados[desc] = {
        ids: [],
        quantidadeTotal: 0,
        materiais: []
      };
    }
    agrupados[desc].ids.push(material.id);
    agrupados[desc].quantidadeTotal += (material.quantidade || 1);
    agrupados[desc].materiais.push(material);
  }
  
  const tituloModal = document.createElement("h4");
  tituloModal.textContent = `📦 Lote: ${lote}`;
  tituloModal.style.margin = "0 0 15px 0";
  tituloModal.style.padding = "0 0 8px 0";
  tituloModal.style.borderBottom = "2px solid #28a745";
  tituloModal.style.color = "#28a745";
  listaDiv.appendChild(tituloModal);
  
  for (const [descricao, grupo] of Object.entries(agrupados)) {
    const itemDiv = document.createElement("div");
    itemDiv.style.border = "1px solid #ddd";
    itemDiv.style.borderRadius = "8px";
    itemDiv.style.padding = "10px";
    itemDiv.style.marginBottom = "10px";
    itemDiv.style.backgroundColor = "#f9f9f9";
    
    const nome = document.createElement("div");
    nome.innerHTML = `<strong>📦 ${descricao}</strong>`;
    nome.style.fontSize = "14px";
    nome.style.marginBottom = "5px";
    
    const qtd = document.createElement("div");
    qtd.innerHTML = `<strong>Quantidade total:</strong> ${grupo.quantidadeTotal}`;
    qtd.style.fontSize = "13px";
    qtd.style.color = "#2e7d32";
    qtd.style.marginBottom = "10px";
    qtd.style.fontWeight = "bold";
    
    const botoesDiv = document.createElement("div");
    botoesDiv.style.display = "flex";
    botoesDiv.style.gap = "10px";
    
    const btnSubtrair = document.createElement("button");
    btnSubtrair.textContent = "➖ Subtrair 1";
    btnSubtrair.style.backgroundColor = "#ffc107";
    btnSubtrair.style.color = "#333";
    btnSubtrair.style.flex = "1";
    btnSubtrair.onclick = async () => {
      const localizacaoAtual = lote.includes("KIT") ? "arsenal_nao_critico" : "arsenal_nao_critico";
      
      if (grupo.quantidadeTotal <= 1) {
        if (confirm(`Remover TODOS os "${descricao}" do lote ${lote}?`)) {
          for (const material of grupo.materiais) {
            const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
            const catalogoTemp = catalogoSnapTemp.val() || {};
            let materialIdTemp = null;
            for (let catId in catalogoTemp) {
              if (catalogoTemp[catId].nome === material.descricao) {
                materialIdTemp = catId;
                break;
              }
            }
            if (materialIdTemp) {
              await removerQuantidadeEspecificaEstoque(materialIdTemp, material.quantidade || 1, localizacaoAtual);
            }
            await deletarMaterialSilencioso(material.id);
          }
          alert(`✅ Todos os "${descricao}" removidos!`);
        }
      } else {
        let qtdParaRemover = 1;
        for (const material of grupo.materiais) {
          if (qtdParaRemover <= 0) break;
          const qtdAtual = material.quantidade || 1;
          if (qtdAtual <= qtdParaRemover) {
            const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
            const catalogoTemp = catalogoSnapTemp.val() || {};
            let materialIdTemp = null;
            for (let catId in catalogoTemp) {
              if (catalogoTemp[catId].nome === material.descricao) {
                materialIdTemp = catId;
                break;
              }
            }
            if (materialIdTemp) {
              await removerMaterialDoEstoque(materialIdTemp, qtdAtual, localizacaoAtual);
            }
            await deletarMaterialSilencioso(material.id);
            qtdParaRemover -= qtdAtual;
          } else {
            const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
            const catalogoTemp = catalogoSnapTemp.val() || {};
            let materialIdTemp = null;
            for (let catId in catalogoTemp) {
              if (catalogoTemp[catId].nome === material.descricao) {
                materialIdTemp = catId;
                break;
              }
            }
            if (materialIdTemp) {
              await removerMaterialDoEstoque(materialIdTemp, qtdParaRemover, localizacaoAtual);
            }
            await update(ref(db, `materiais/${material.id}`), { quantidade: qtdAtual - qtdParaRemover });
            qtdParaRemover = 0;
          }
        }
        alert(`✅ Subtraído 1 de "${descricao}".`);
      }
      modal.style.display = "none";
      if (renderizarListaRef) {
        listarMateriais((novosDados) => renderizarListaRef(novosDados, filtroAtual));
      }
    };
    
    const btnExcluir = document.createElement("button");
    btnExcluir.textContent = "🗑 Excluir Todos";
    btnExcluir.style.backgroundColor = "#dc3545";
    btnExcluir.style.flex = "1";
    btnExcluir.onclick = async () => {
      if (confirm(`⚠️ ATENÇÃO! ⚠️\n\nVocê está prestes a excluir TODOS os "${descricao}" do lote ${lote}.\n\nEsta ação não poderá ser desfeita!\n\nDeseja continuar?`)) {
        const localizacaoAtual = lote.includes("KIT") ? "arsenal_nao_critico" : "arsenal_nao_critico";
        for (const material of grupo.materiais) {
          const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
          const catalogoTemp = catalogoSnapTemp.val() || {};
          let materialIdTemp = null;
          for (let catId in catalogoTemp) {
            if (catalogoTemp[catId].nome === material.descricao) {
              materialIdTemp = catId;
              break;
            }
          }
          if (materialIdTemp) {
            await removerQuantidadeEspecificaEstoque(materialIdTemp, material.quantidade || 1, localizacaoAtual);
          }
          await deletarMaterialSilencioso(material.id);
        }
        alert(`✅ Todos os "${descricao}" excluídos!`);
        modal.style.display = "none";
        if (renderizarListaRef) {
          listarMateriais((novosDados) => renderizarListaRef(novosDados, filtroAtual));
        }
      }
    };
    
    botoesDiv.appendChild(btnSubtrair);
    botoesDiv.appendChild(btnExcluir);
    
    itemDiv.appendChild(nome);
    itemDiv.appendChild(qtd);
    itemDiv.appendChild(botoesDiv);
    listaDiv.appendChild(itemDiv);
  }
  
  modal.style.display = "flex";
}

// ==================== FUNÇÕES DE ACESSO ====================
function aplicarPermissoes(area, isAdmin) {
  if (isAdmin) return;
  const permitidos = permissoesArea[area] || [];
  document.querySelectorAll(".coluna").forEach(coluna => {
    const id = coluna.id;
    if (!permitidos.includes(id)) {
      coluna.style.opacity = "0.3";
      coluna.style.pointerEvents = "none";
    } else {
      coluna.style.opacity = "1";
      coluna.style.pointerEvents = "auto";
    }
  });
}

function controlarAcessoCadastro() {
  const descricaoInput = document.getElementById("descricao");
  const quantidadeInput = document.getElementById("quantidade");
  const btnCadastrar = document.getElementById("btnCadastrar");
  
  const areasBloqueadas = ["preparo", "organizacao"];
  
  if (areasBloqueadas.includes(areaUsuario) && !isAdmin) {
    if (descricaoInput) descricaoInput.disabled = true;
    if (quantidadeInput) quantidadeInput.disabled = true;
    if (btnCadastrar) btnCadastrar.disabled = true;
    
    if (descricaoInput) descricaoInput.style.backgroundColor = "#f5f5f5";
    if (descricaoInput) descricaoInput.style.cursor = "not-allowed";
    if (quantidadeInput) quantidadeInput.style.backgroundColor = "#f5f5f5";
    if (quantidadeInput) quantidadeInput.style.cursor = "not-allowed";
    if (btnCadastrar) btnCadastrar.style.backgroundColor = "#ccc";
    if (btnCadastrar) btnCadastrar.style.cursor = "not-allowed";
    
    const linhaCadastro = document.querySelector(".linha-cadastro");
    if (linhaCadastro && linhaCadastro.parentNode) {
      let msgBloqueio = document.querySelector(".msg-bloqueio-cadastro");
      if (!msgBloqueio) {
        msgBloqueio = document.createElement("div");
        msgBloqueio.className = "msg-bloqueio-cadastro";
        msgBloqueio.style.backgroundColor = "#fff3cd";
        msgBloqueio.style.color = "#856404";
        msgBloqueio.style.padding = "8px 12px";
        msgBloqueio.style.borderRadius = "6px";
        msgBloqueio.style.fontSize = "12px";
        msgBloqueio.style.marginTop = "8px";
        msgBloqueio.innerHTML = "⚠️ Usuários da área de Preparo e Organização não podem cadastrar novos materiais.";
        linhaCadastro.parentNode.insertBefore(msgBloqueio, linhaCadastro.nextSibling);
      }
    }
  } else {
    if (descricaoInput) descricaoInput.disabled = false;
    if (quantidadeInput) quantidadeInput.disabled = false;
    if (btnCadastrar) btnCadastrar.disabled = false;
    
    if (descricaoInput) descricaoInput.style.backgroundColor = "";
    if (descricaoInput) descricaoInput.style.cursor = "";
    if (quantidadeInput) quantidadeInput.style.backgroundColor = "";
    if (quantidadeInput) quantidadeInput.style.cursor = "";
    if (btnCadastrar) btnCadastrar.style.backgroundColor = "#28a745";
    if (btnCadastrar) btnCadastrar.style.cursor = "pointer";
    
    const msgBloqueio = document.querySelector(".msg-bloqueio-cadastro");
    if (msgBloqueio) msgBloqueio.remove();
  }
}

function controlarAcessoKits() {
  const kitInput = document.getElementById("kitInput");
  const qtdKit = document.getElementById("qtdKit");
  const btnAdicionarKit = document.getElementById("btnAdicionarKit");
  const kitSelector = document.querySelector(".kit-selector");
  
  const areasPermitidas = ["expurgo"];
  const podeAdicionarKit = isAdmin || areasPermitidas.includes(areaUsuario);
  
  if (!podeAdicionarKit) {
    if (kitInput) kitInput.disabled = true;
    if (qtdKit) qtdKit.disabled = true;
    if (btnAdicionarKit) btnAdicionarKit.disabled = true;
    
    if (kitInput) kitInput.style.backgroundColor = "#f5f5f5";
    if (kitInput) kitInput.style.cursor = "not-allowed";
    if (qtdKit) qtdKit.style.backgroundColor = "#f5f5f5";
    if (qtdKit) qtdKit.style.cursor = "not-allowed";
    if (btnAdicionarKit) btnAdicionarKit.style.backgroundColor = "#ccc";
    if (btnAdicionarKit) btnAdicionarKit.style.cursor = "not-allowed";
    
    if (kitSelector && kitSelector.parentNode) {
      let msgBloqueioKit = document.querySelector(".msg-bloqueio-kit");
      if (!msgBloqueioKit) {
        msgBloqueioKit = document.createElement("div");
        msgBloqueioKit.className = "msg-bloqueio-kit";
        msgBloqueioKit.style.backgroundColor = "#fff3cd";
        msgBloqueioKit.style.color = "#856404";
        msgBloqueioKit.style.padding = "8px 12px";
        msgBloqueioKit.style.borderRadius = "6px";
        msgBloqueioKit.style.fontSize = "12px";
        msgBloqueioKit.style.marginTop = "8px";
        msgBloqueioKit.innerHTML = "⚠️ Apenas usuários da área de Expurgo podem adicionar kits.";
        kitSelector.parentNode.insertBefore(msgBloqueioKit, kitSelector.nextSibling);
      }
    }
  } else {
    if (kitInput) kitInput.disabled = false;
    if (qtdKit) qtdKit.disabled = false;
    if (btnAdicionarKit) btnAdicionarKit.disabled = false;
    
    if (kitInput) kitInput.style.backgroundColor = "";
    if (kitInput) kitInput.style.cursor = "";
    if (qtdKit) qtdKit.style.backgroundColor = "";
    if (qtdKit) qtdKit.style.cursor = "";
    if (btnAdicionarKit) btnAdicionarKit.style.backgroundColor = "#17a2b8";
    if (btnAdicionarKit) btnAdicionarKit.style.cursor = "pointer";
    
    const msgBloqueioKit = document.querySelector(".msg-bloqueio-kit");
    if (msgBloqueioKit) msgBloqueioKit.remove();
  }
}

// ==================== RENDERIZAÇÃO ====================
function getValidadeClass(diasRestantes) {
  if (diasRestantes === null) return "validade-ok";
  if (diasRestantes <= 0) return "validade-vencido";
  if (diasRestantes <= 7) return "validade-proximo";
  return "validade-ok";
}

function getValidadeTexto(diasRestantes) {
  if (diasRestantes === null) return "Sem validade";
  if (diasRestantes <= 0) return "VENCIDO!";
  if (diasRestantes <= 7) return `${diasRestantes} dias restantes`;
  return `${diasRestantes} dias`;
}

// ==================== CADASTRAR MATERIAL (COM PRIORIDADE EM USO) ====================
async function cadastrarMaterial() {
  const descricaoInput = document.getElementById("descricao");
  const qtdInput = document.getElementById("quantidade");
  const descricao = descricaoInput.value.trim();
  const qtdNova = parseInt(qtdInput.value) || 1;

  console.log("=== CADASTRANDO MATERIAL (COM PRIORIDADE EM USO) ===");
  console.log("Descrição:", descricao);
  console.log("Quantidade:", qtdNova);

  if (!descricao) {
    alert("Digite a descrição do material!");
    return;
  }

  if (qtdNova < 1) {
    alert("A quantidade deve ser pelo menos 1!");
    return;
  }

  // Verificar se o material existe no catálogo
  const materiaisCatalogo = await carregarMateriaisDoCatalogo();
  const materialExiste = materiaisCatalogo.some(m => m.toLowerCase() === descricao.toLowerCase());
  
  if (!materialExiste) {
    if (confirm(`⚠️ Material "${descricao}" não encontrado no catálogo!\n\nDeseja cadastrá-lo primeiro no catálogo?`)) {
      window.location.href = "materiais_cadastro.html";
    }
    return;
  }

  // Buscar ID do material no catálogo
  const { db } = await import('./firebase.js');
  const { get, ref, push, set, update } = await import('https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js');
  
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  let catalogoId = null;
  for (let id in catalogo) {
    if (catalogo[id].nome === descricao) {
      catalogoId = id;
      break;
    }
  }
  
  if (!catalogoId) {
    alert("❌ Erro: Material não encontrado no catálogo!");
    return;
  }

  // ========== PRIORIDADE 1: Verificar se há material EM USO disponível ==========
  // Buscar materiais no fluxo com status "em_uso"
  const materiaisSnap = await get(ref(db, "materiais"));
  const todosMateriais = materiaisSnap.val() || {};
  
  let materiaisEmUso = [];
  for (let id in todosMateriais) {
    const m = todosMateriais[id];
    if (m.status === "em_uso" && m.descricao === descricao) {
      materiaisEmUso.push({ id, ...m });
    }
  }
  
  // Calcular quantidade total disponível em EM USO
  let quantidadeEmUso = 0;
  for (const m of materiaisEmUso) {
    quantidadeEmUso += (m.quantidade || 1);
  }
  
  console.log(`📊 Material "${descricao}" em EM USO: ${quantidadeEmUso} unidades disponíveis`);
  
  if (quantidadeEmUso >= qtdNova) {
    // Usar material que está EM USO
    const usarEmUso = confirm(
      `🔄 MATERIAL DISPONÍVEL EM "EM USO"!\n\n` +
      `📦 ${descricao}\n` +
      `📊 Disponível em USO: ${quantidadeEmUso} un\n` +
      `📊 Solicitado: ${qtdNova} un\n\n` +
      `✅ Usar material que já está EM USO (mais rápido - só precisa reprocessar)?\n` +
      `❌ Cancelar para usar material novo do almoxarifado.`
    );
    
    if (usarEmUso) {
      // Transferir materiais de EM USO para CONFERÊNCIA
      let quantidadeRestante = qtdNova;
      
      for (const material of materiaisEmUso) {
        if (quantidadeRestante <= 0) break;
        
        const qtdMaterial = material.quantidade || 1;
        
        if (qtdMaterial <= quantidadeRestante) {
          // Usar o material inteiro
          await update(ref(db, `materiais/${material.id}`), { 
            status: "conferencia",
            dataReintegracao: Date.now(),
            observacao: "Retirado da reserva EM USO",
            ultimaAtualizacao: Date.now()
          });
          quantidadeRestante -= qtdMaterial;
          console.log(`✅ Material ${material.descricao} (${qtdMaterial} un) movido de EM USO para CONFERENCIA`);
        } else {
          // Dividir o material (usar parte)
          await update(ref(db, `materiais/${material.id}`), { 
            quantidade: qtdMaterial - quantidadeRestante,
            ultimaAtualizacao: Date.now()
          });
          
          const novoMaterialRef = push(ref(db, "materiais"));
          await set(novoMaterialRef, {
            lote: `EMUSO_${Date.now()}`,
            descricao: material.descricao,
            status: "conferencia",
            quantidade: quantidadeRestante,
            dataCriacao: Date.now(),
            origem: "reserva_em_uso",
            observacao: `Parcial retirada da reserva EM USO (${quantidadeRestante} un)`
          });
          quantidadeRestante = 0;
          console.log(`✅ ${quantidadeRestante} un de ${material.descricao} movido de EM USO para CONFERENCIA (parcial)`);
        }
      }
      
      // Registrar no histórico de estoque
      await registrarHistoricoEstoque(catalogoId, descricao, "transferencia", qtdNova, "EM USO → CONFERÊNCIA", "Material retirado da reserva EM USO");
      
      alert(`✅ ${qtdNova} unidade(s) de "${descricao}" retiradas da reserva EM USO e enviadas para CONFERÊNCIA!`);
      
      // Limpar formulário
      descricaoInput.value = "";
      qtdInput.value = 1;
      descricaoInput.focus();
      
      // Atualizar a lista
      listarMateriais((materiais) => {
        renderizarLista(materiais, filtroAtualGlobal);
      });
      return;
    }
  }
  
  // ========== PRIORIDADE 2: Verificar almoxarifado ==========
  // Verificar/ Criar estrutura de estoque se não existir
  const estoqueRef = ref(db, `estoque/${catalogoId}`);
  let estoqueSnap = await get(estoqueRef);
  let estoque = estoqueSnap.val();
  
  if (!estoque) {
    console.log("📦 Criando estrutura de estoque...");
    await set(estoqueRef, {
      nome: descricao,
      classificacao: catalogo[catalogoId]?.classificacao || "nao_critico",
      quantidadeTotal: 0,
      quantidadePorLocal: {
        almoxarifado: 0,
        expurgo: 0,
        preparo: 0,
        organizacao: 0,
        arsenal_critico: 0,
        arsenal_nao_critico: 0,
        em_uso: 0
      },
      estoqueMinimo: 10,
      pontoPedido: 20,
      ultimaAtualizacao: Date.now(),
      dataCriacao: Date.now()
    });
    estoque = { quantidadeTotal: 0, quantidadePorLocal: { almoxarifado: 0 } };
  }
  
  // VERIFICAR ESTOQUE NO ALMOXARIFADO
  const quantidadeAlmoxarifado = estoque.quantidadePorLocal?.almoxarifado || 0;
  const quantidadeTotalEstoque = estoque.quantidadeTotal || 0;
  
  console.log(`📊 Estoque no almoxarifado: ${quantidadeAlmoxarifado} unidades`);
  console.log(`📊 Estoque total: ${quantidadeTotalEstoque} unidades`);
  
  // Se não tiver EM USO, verificar almoxarifado
  if (quantidadeAlmoxarifado < qtdNova) {
    const mensagem = `❌ ESTOQUE INSUFICIENTE NO ALMOXARIFADO!\n\n` +
      `📦 Material: ${descricao}\n` +
      `🔢 Disponível no almoxarifado: ${quantidadeAlmoxarifado} un\n` +
      `🔢 Solicitado: ${qtdNova} un\n\n`;
    
    if (isAdmin) {
      const resposta = confirm(mensagem + `Deseja adicionar ${qtdNova} unidades ao estoque?`);
      if (resposta) {
        // Adicionar ao estoque
        const qtdPorLocal = estoque.quantidadePorLocal || { almoxarifado: 0 };
        qtdPorLocal.almoxarifado = (qtdPorLocal.almoxarifado || 0) + qtdNova;
        
        await set(estoqueRef, {
          ...estoque,
          quantidadeTotal: (estoque.quantidadeTotal || 0) + qtdNova,
          quantidadePorLocal: qtdPorLocal,
          ultimaAtualizacao: Date.now()
        });
        console.log(`✅ Adicionado ${qtdNova} unidades ao estoque`);
        
        // Registrar saída e adicionar ao fluxo
        await registrarSaidaEAdicionarAoFluxo(estoqueRef, estoque, catalogoId, descricao, qtdNova, db, ref, push, set);
      } else {
        alert("❌ Operação cancelada. Material não adicionado.");
        return;
      }
    } else {
      alert(mensagem + `\n⚠️ Solicite ao administrador para adicionar estoque.`);
      return;
    }
  } else {
    // Tem estoque suficiente - registrar saída e adicionar ao fluxo
    await registrarSaidaEAdicionarAoFluxo(estoqueRef, estoque, catalogoId, descricao, qtdNova, db, ref, push, set);
  }
  
  // Limpar formulário
  descricaoInput.value = "";
  qtdInput.value = 1;
  descricaoInput.focus();
  
  // Atualizar a lista
  listarMateriais((materiais) => {
    renderizarLista(materiais, filtroAtualGlobal);
  });
}

// Função auxiliar para registrar saída e adicionar ao fluxo
async function registrarSaidaEAdicionarAoFluxo(estoqueRef, estoque, catalogoId, descricao, quantidade, db, ref, push, set) {
  // Registrar saída do estoque
  const qtdPorLocal = estoque.quantidadePorLocal || { almoxarifado: 0 };
  const novoAlmox = Math.max(0, (qtdPorLocal.almoxarifado || 0) - quantidade);
  qtdPorLocal.almoxarifado = novoAlmox;
  
  await set(estoqueRef, {
    ...estoque,
    quantidadeTotal: (estoque.quantidadeTotal || 0) - quantidade,
    quantidadePorLocal: qtdPorLocal,
    ultimaAtualizacao: Date.now()
  });
  console.log(`✅ Saída registrada: -${quantidade} do estoque`);
  
  // Adicionar ao fluxo (conferência)
  const materiaisRef = ref(db, "materiais");
  const novoMaterial = push(materiaisRef);
  
  await set(novoMaterial, {
    lote: `FLUXO_${Date.now()}`,
    descricao: descricao,
    status: "conferencia",
    quantidade: quantidade,
    dataCriacao: Date.now(),
    origem: "almoxarifado",
    catalogoId: catalogoId
  });
  
  console.log(`✅ Material adicionado ao fluxo! ID: ${novoMaterial.key}`);
  alert(`✅ "${descricao}" adicionado com ${quantidade} unidade(s) do ALMOXARIFADO!\n📍 Status: Conferência`);
}

// ==================== ADICIONAR KIT (CORRIGIDO) ====================
async function adicionarKit() {
  const kitNome = document.getElementById("kitInput").value.trim();
  const quantidadeKits = parseInt(document.getElementById("qtdKit").value) || 1;
  
  if (!kitNome) {
    alert("Digite o nome do kit!");
    return;
  }
  
  // Buscar kit do Firebase
  const kitsSnap = await get(ref(db, "kits"));
  const todosKits = kitsSnap.val() || {};
  
  let kitEncontrado = null;
  let kitIdEncontrado = null;
  
  for (let id in todosKits) {
    if (todosKits[id].nome && todosKits[id].nome.toLowerCase() === kitNome.toLowerCase()) {
      kitEncontrado = todosKits[id];
      kitIdEncontrado = id;
      break;
    }
  }
  
  if (!kitEncontrado) {
    const nomesKits = [];
    for (let id in todosKits) {
      if (todosKits[id].nome) {
        nomesKits.push(todosKits[id].nome);
      }
    }
    const mensagem = `❌ Kit "${kitNome}" não encontrado!\n\nKits disponíveis:\n${nomesKits.join(", ")}`;
    alert(mensagem);
    return;
  }
  
  // Extrair materiais do kit
  const materiaisBase = [];
  if (Array.isArray(kitEncontrado.materiais)) {
    kitEncontrado.materiais.forEach(item => {
      let nomeMaterial, qtdMaterial;
      if (typeof item === 'string') {
        nomeMaterial = item;
        qtdMaterial = 1;
      } else if (item.nome) {
        nomeMaterial = item.nome;
        qtdMaterial = item.quantidade || 1;
      } else {
        return;
      }
      for (let i = 0; i < qtdMaterial; i++) {
        materiaisBase.push(nomeMaterial);
      }
    });
  }
  
  if (materiaisBase.length === 0) {
    alert("❌ Este kit não contém materiais válidos!");
    return;
  }
  
  // Calcular quantidade necessária para TODOS os kits
  const materiaisNecessarios = {};
  for (const materialNome of materiaisBase) {
    materiaisNecessarios[materialNome] = (materiaisNecessarios[materialNome] || 0) + quantidadeKits;
  }
  
  // Verificar disponibilidade no ALMOXARIFADO para CADA material
  const materiaisFaltando = [];
  const materiaisSuficientes = [];
  
  for (const materialNome in materiaisNecessarios) {
    const quantidadeNecessaria = materiaisNecessarios[materialNome];
    const result = await verificarDisponibilidadeAlmoxarifado(materialNome, quantidadeNecessaria);
    
    if (!result.disponivel) {
      materiaisFaltando.push({
        nome: materialNome,
        disponivel: result.quantidadeDisponivel,
        necessario: quantidadeNecessaria,
        materialId: result.materialId
      });
    } else {
      materiaisSuficientes.push({
        nome: materialNome,
        necessario: quantidadeNecessaria,
        materialId: result.materialId
      });
    }
  }
  
  // SE HOUVER MATERIAIS FALTANDO, PERGUNTAR AO ADMIN
  if (materiaisFaltando.length > 0) {
    let mensagemFalta = "⚠️ ESTOQUE INSUFICIENTE NO ALMOXARIFADO!\n\nMateriais do kit sem estoque:\n";
    for (const m of materiaisFaltando) {
      mensagemFalta += `❌ ${m.nome}: Disponível ${m.disponivel} un (necessário ${m.necessario} un)\n`;
    }
    mensagemFalta += `\nTotal de materiais faltando: ${materiaisFaltando.length}`;
    
    if (isAdmin) {
      mensagemFalta += `\n\n⚠️ Deseja adicionar os materiais faltantes ao ALMOXARIFADO?`;
      const resposta = confirm(mensagemFalta);
      
      if (!resposta) {
        alert("❌ Operação cancelada. O kit não foi adicionado.");
        return;
      }
      
      // Adicionar SOMENTE os materiais faltantes
      for (const m of materiaisFaltando) {
        if (m.materialId) {
          const quantidadeParaAdicionar = m.necessario - m.disponivel;
          if (quantidadeParaAdicionar > 0) {
            await adicionarAoAlmoxarifado(m.materialId, quantidadeParaAdicionar);
            console.log(`✅ Material "${m.nome}" - adicionado ${quantidadeParaAdicionar} ao ALMOXARIFADO`);
          }
          // Agora tem estoque suficiente
          materiaisSuficientes.push({
            nome: m.nome,
            necessario: m.necessario,
            materialId: m.materialId
          });
        } else {
          alert(`❌ Material "${m.nome}" não encontrado no catálogo! Cadastre-o primeiro.`);
          return;
        }
      }
      alert(`✅ Materiais adicionados ao ALMOXARIFADO! Continuando...`);
    } else {
      mensagemFalta += `\n\n⚠️ Apenas administradores podem adicionar mais ao estoque.`;
      alert(mensagemFalta);
      return;
    }
  }
  
  // 🔥 REGISTRAR SAÍDA DO ESTOQUE DO ALMOXARIFADO
  for (const material of materiaisSuficientes) {
    if (material.materialId) {
      await removerDoAlmoxarifado(material.materialId, material.necessario);
      console.log(`✅ Saída registrada: ${material.nome} (${material.necessario} un) do ALMOXARIFADO`);
      
      // Registrar entrada no expurgo
      await adicionarAoExpurgo(material.materialId, material.necessario);
      console.log(`✅ Transferido para EXPURGO: ${material.nome} (${material.necessario} un)`);
    }
  }
  
  // ADICIONAR KIT AO FLUXO
  const dataValidade = new Date();
  dataValidade.setDate(dataValidade.getDate() + 60); // 60 dias padrão para kits
  
  const kitGroupId = `KIT_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
  
  for (let i = 0; i < quantidadeKits; i++) {
    for (const materialNome of materiaisBase) {
      const novoMaterialRef = push(ref(db, "materiais"));
      await set(novoMaterialRef, {
        lote: `KIT_${kitNome}_${Date.now()}`,
        descricao: materialNome,
        status: "conferencia",
        quantidade: 1,
        dataCriacao: Date.now(),
        kitNome: kitNome,
        kitGroupId: kitGroupId,
        kitQuantidade: quantidadeKits,
        dataValidade: dataValidade.toISOString(),
        dataValidadeFormatada: dataValidade.toLocaleDateString('pt-BR')
      });
    }
  }
  
  alert(`✅ Kit "${kitNome}" adicionado com ${quantidadeKits} conjunto(s)! Validade: ${dataValidade.toLocaleDateString('pt-BR')}`);
  document.getElementById("kitInput").value = "";
  document.getElementById("qtdKit").value = "1";
  
  listarMateriais((materiais) => renderizarLista(materiais, filtroAtualGlobal));
}

// ==================== FUNÇÕES AUXILIARES PARA ESTOQUE ====================

async function verificarDisponibilidadeAlmoxarifado(materialNome, quantidadeSolicitada) {
  try {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    let materialId = null;
    for (let id in catalogo) {
      if (catalogo[id].nome === materialNome) {
        materialId = id;
        break;
      }
    }
    
    if (!materialId) {
      return { disponivel: false, quantidadeDisponivel: 0, materialId: null };
    }
    
    const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
    let estoque = estoqueSnap.val();
    
    // Criar estoque se não existir
    if (!estoque) {
      await set(ref(db, `estoque/${materialId}`), {
        nome: materialNome,
        classificacao: catalogo[materialId]?.classificacao || "nao_critico",
        quantidadeTotal: 0,
        quantidadePorLocal: {
          almoxarifado: 0,
          expurgo: 0,
          preparo: 0,
          organizacao: 0,
          arsenal_critico: 0,
          arsenal_nao_critico: 0,
          em_uso: 0
        },
        ultimaAtualizacao: Date.now(),
        dataCriacao: Date.now()
      });
      estoque = { quantidadePorLocal: { almoxarifado: 0 } };
    }
    
    const quantidadeAlmoxarifado = estoque.quantidadePorLocal?.almoxarifado || 0;
    
    return {
      disponivel: quantidadeAlmoxarifado >= quantidadeSolicitada,
      quantidadeDisponivel: quantidadeAlmoxarifado,
      materialId: materialId
    };
    
  } catch (error) {
    console.error("Erro ao verificar disponibilidade:", error);
    return { disponivel: false, quantidadeDisponivel: 0, materialId: null };
  }
}

async function adicionarAoAlmoxarifado(materialId, quantidade) {
  const estoqueRef = ref(db, `estoque/${materialId}`);
  const snap = await get(estoqueRef);
  const estoque = snap.val();
  
  if (!estoque) {
    console.error("Estoque não encontrado!");
    return false;
  }
  
  const qtdPorLocal = estoque.quantidadePorLocal || {
    almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
    arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
  };
  
  qtdPorLocal.almoxarifado = (qtdPorLocal.almoxarifado || 0) + quantidade;
  const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
  
  await update(estoqueRef, {
    quantidadePorLocal: qtdPorLocal,
    quantidadeTotal: novoTotal,
    ultimaAtualizacao: Date.now()
  });
  
  console.log(`✅ Adicionado ${quantidade} ao almoxarifado`);
  return true;
}

async function removerDoAlmoxarifado(materialId, quantidade) {
  const estoqueRef = ref(db, `estoque/${materialId}`);
  const snap = await get(estoqueRef);
  const estoque = snap.val();
  
  if (!estoque) {
    console.error("Estoque não encontrado!");
    return false;
  }
  
  const qtdPorLocal = estoque.quantidadePorLocal || {
    almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
    arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
  };
  
  const atual = qtdPorLocal.almoxarifado || 0;
  if (atual < quantidade) {
    console.warn(`⚠️ Estoque insuficiente: ${atual} < ${quantidade}`);
    return false;
  }
  
  qtdPorLocal.almoxarifado = atual - quantidade;
  const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
  
  await update(estoqueRef, {
    quantidadePorLocal: qtdPorLocal,
    quantidadeTotal: novoTotal,
    ultimaAtualizacao: Date.now()
  });
  
  console.log(`✅ Removido ${quantidade} do almoxarifado`);
  return true;
}

async function adicionarAoExpurgo(materialId, quantidade) {
  const estoqueRef = ref(db, `estoque/${materialId}`);
  const snap = await get(estoqueRef);
  const estoque = snap.val();
  
  if (!estoque) {
    console.error("Estoque não encontrado!");
    return false;
  }
  
  const qtdPorLocal = estoque.quantidadePorLocal || {
    almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
    arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
  };
  
  qtdPorLocal.expurgo = (qtdPorLocal.expurgo || 0) + quantidade;
  const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
  
  await update(estoqueRef, {
    quantidadePorLocal: qtdPorLocal,
    quantidadeTotal: novoTotal,
    ultimaAtualizacao: Date.now()
  });
  
  console.log(`✅ Adicionado ${quantidade} ao expurgo`);
  return true;
}

// ==================== FUNÇÃO CORRIGIDA: EXCLUIR LOTE DO ARSENAL ====================
async function excluirLoteArsenal(lote, grupo) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem excluir lotes!");
    return false;
  }
  
  if (!grupo || !grupo.materiais || grupo.materiais.length === 0) {
    alert("❌ Nenhum material encontrado neste lote!");
    return false;
  }
  
  const quantidadeTotal = grupo.quantidadeTotal || 1;
  const primeiraDescricao = grupo.materiais[0]?.descricao || "Material";
  const statusAtual = grupo.materiais[0]?.status || "arsenal_nao_critico";
  const localizacao = statusAtual === "arsenal_nao_critico" ? "arsenal_nao_critico" : "arsenal_critico";
  
  const confirmar = confirm(
    `⚠️ EXCLUIR LOTE COMPLETO ⚠️\n\n` +
    `📦 Lote: ${lote}\n` +
    `📝 Material: ${primeiraDescricao}\n` +
    `🔢 Quantidade total: ${quantidadeTotal}\n` +
    `📍 Localização: ${localizacao}\n\n` +
    `⚠️ Isso vai REMOVER do estoque e do fluxo!\n\n` +
    `Esta ação NÃO pode ser desfeita!\n\n` +
    `Deseja continuar?`
  );
  
  if (!confirmar) return false;
  
  let excluidos = 0;
  let totalRemovidoEstoque = 0;
  
  // Buscar catálogo uma vez
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  for (const material of grupo.materiais) {
    const quantidade = material.quantidade || 1;
    const descricao = material.descricao;
    
    // Buscar ID do material no catálogo
    let materialId = null;
    for (let catId in catalogo) {
      if (catalogo[catId].nome === descricao) {
        materialId = catId;
        break;
      }
    }
    
    if (materialId) {
      // 🔥 CORREÇÃO: Remover TODA a quantidade do estoque
      await removerQuantidadeEspecificaEstoque(materialId, quantidade, localizacao);
      totalRemovidoEstoque += quantidade;
      console.log(`✅ Estoque: -${quantidade} de ${descricao} do ${localizacao}`);
    } else {
      console.warn(`⚠️ Material sem catálogo: ${descricao}`);
    }
    
    // Remover do fluxo
    await deletarMaterialSilencioso(material.id);
    excluidos++;
  }
  
  alert(`✅ ${excluidos} material(is) removidos!\n📦 Total removido do estoque: ${totalRemovidoEstoque} unidade(s)`);
  
  // Atualizar a lista
  listarMateriais((materiais) => {
    renderizarLista(materiais, filtroAtualGlobal);
  });
  
  return true;
}

// ==================== FUNÇÃO AUXILIAR: REMOVER QUANTIDADE ESPECÍFICA DO ESTOQUE ====================
async function removerQuantidadeEspecificaEstoque(materialId, quantidade, localizacao) {
  try {
    const estoqueRef = ref(db, `estoque/${materialId}`);
    const snap = await get(estoqueRef);
    const estoque = snap.val();
    
    if (!estoque) {
      console.warn(`⚠️ Estoque não encontrado para materialId: ${materialId}`);
      return false;
    }
    
    const quantidadePorLocalAtual = estoque.quantidadePorLocal || {
      almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
      arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
    };
    
    const quantidadeAtual = quantidadePorLocalAtual[localizacao] || 0;
    
    // 🔥 CORREÇÃO IMPORTANTE: Se quantidadeAtual for menor que quantidade, usar quantidadeAtual
    const quantidadeRemover = Math.min(quantidade, quantidadeAtual);
    
    if (quantidadeRemover <= 0) {
      console.warn(`⚠️ Nada para remover em ${localizacao}: atual=${quantidadeAtual}, solicitado=${quantidade}`);
      return false;
    }
    
    const novaQuantidadePorLocal = {
      ...quantidadePorLocalAtual,
      [localizacao]: quantidadeAtual - quantidadeRemover
    };
    
    const novoTotal = Object.values(novaQuantidadePorLocal).reduce((sum, qtd) => sum + qtd, 0);
    
    await update(estoqueRef, {
      quantidadePorLocal: novaQuantidadePorLocal,
      quantidadeTotal: novoTotal,
      ultimaAtualizacao: Date.now()
    });
    
    console.log(`✅ Removido ${quantidadeRemover} de ${localizacao}. Novo total: ${novoTotal}`);
    return true;
    
  } catch (error) {
    console.error("Erro ao remover do estoque:", error);
    return false;
  }
}

// ==================== FUNÇÃO CORRIGIDA: EXCLUIR KIT COMPLETO (AGRUPANDO MATERIAIS) ====================
async function excluirKitCompleto(kitGroupId, kitNome) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem excluir kits!");
    return false;
  }
  
  if (!kitGroupId && !kitNome) {
    alert("❌ ID do kit não encontrado!");
    return false;
  }
  
  console.log(`🗑️ EXCLUINDO KIT: ${kitNome} (ID: ${kitGroupId})`);
  
  try {
    // Buscar materiais do kit
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    // Buscar catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    // Mapear nome para ID do catálogo
    const nomeToId = {};
    for (let catId in catalogo) {
      if (catalogo[catId].nome) {
        nomeToId[catalogo[catId].nome.toLowerCase()] = catId;
      }
    }
    
    // 🔥 CRUCIAL: AGRUPAR materiais por nome e status para somar quantidades
    const materiaisAgrupados = {};
    
    for (let id in materiais) {
      const m = materiais[id];
      if (m.kitGroupId === kitGroupId || (m.kitNome && m.kitNome === kitNome)) {
        const chave = `${m.descricao}_${m.status || "conferencia"}`;
        if (!materiaisAgrupados[chave]) {
          materiaisAgrupados[chave] = {
            descricao: m.descricao,
            quantidade: 0,
            status: m.status || "conferencia",
            ids: []
          };
        }
        materiaisAgrupados[chave].quantidade += (m.quantidade || 1);
        materiaisAgrupados[chave].ids.push(id);
      }
    }
    
    const materiaisDoKit = Object.values(materiaisAgrupados);
    const quantidadeTotal = materiaisDoKit.reduce((sum, m) => sum + m.quantidade, 0);
    
    if (materiaisDoKit.length === 0) {
      alert(`❌ Nenhum material do kit "${kitNome}" foi encontrado.`);
      return false;
    }
    
    console.log(`📦 Encontrados ${materiaisDoKit.length} tipos de materiais, total ${quantidadeTotal} unidades`);
    console.log(materiaisDoKit);
    
    const confirmar = confirm(
      `⚠️ ATENÇÃO! EXCLUSÃO COMPLETA DO KIT ⚠️\n\n` +
      `🎯 Kit: ${kitNome}\n` +
      `📦 Tipos de materiais: ${materiaisDoKit.length}\n` +
      `📊 Quantidade total: ${quantidadeTotal} unidade(s)\n\n` +
      `⚠️ Isso vai excluir do fluxo e do estoque!\n\n` +
      `Deseja continuar?`
    );
    
    if (!confirmar) return false;
    
    let totalRemovidoEstoque = 0;
    
    // Mapeamento status -> localização
    const statusToLocal = {
      "conferencia": "expurgo", "lavagem": "expurgo", "desinfeccao": "expurgo",
      "semi_critico": "preparo", "nao_critico": "preparo", "critico": "preparo",
      "esterilizar": "organizacao", "arsenal_nao_critico": "arsenal_nao_critico",
      "arsenal_critico": "arsenal_critico", "em_uso": "em_uso"
    };
    
    // 🔥 REMOVER DO ESTOQUE (usando quantidades AGRUPADAS)
    for (const material of materiaisDoKit) {
      const localizacao = statusToLocal[material.status] || "almoxarifado";
      const materialId = nomeToId[material.descricao.toLowerCase()];
      
      if (materialId) {
        console.log(`📤 Removendo: ${material.descricao} - ${material.quantidade} un de ${localizacao}`);
        
        // Usar a função removerQuantidadeEspecificaEstoque com a quantidade TOTAL
        const removido = await removerQuantidadeEspecificaEstoque(materialId, material.quantidade, localizacao);
        
        if (removido) {
          totalRemovidoEstoque += material.quantidade;
        } else {
          console.error(`❌ Falha ao remover ${material.descricao} do estoque`);
        }
        
        // Delay para evitar conflitos
        await new Promise(resolve => setTimeout(resolve, 100));
      } else {
        console.warn(`⚠️ Material sem catálogo: ${material.descricao}`);
      }
    }
    
    // 🔥 REMOVER DO FLUXO (todos os IDs individuais)
    for (const material of materiaisDoKit) {
      for (const id of material.ids) {
        await deletarMaterialSilencioso(id);
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    
    alert(`✅ KIT "${kitNome}" EXCLUÍDO!\n📊 Total removido do estoque: ${totalRemovidoEstoque} unidade(s)`);
    
    // Forçar atualização do estoque
    setTimeout(() => {
      if (typeof window.forcarAtualizacaoEstoque === 'function') {
        window.forcarAtualizacaoEstoque();
      }
    }, 500);
    
    listarMateriais((materiais) => renderizarLista(materiais, filtroAtualGlobal));
    return true;
    
  } catch (error) {
    console.error("Erro ao excluir kit:", error);
    alert("❌ Erro ao excluir kit. Verifique o console.");
    return false;
  }
}

// ==================== FUNÇÃO PARA VERIFICAR ESTOQUE ATUAL ====================
async function verificarEstoqueMaterial(materialNome) {
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  let materialId = null;
  for (let catId in catalogo) {
    if (catalogo[catId].nome === materialNome) {
      materialId = catId;
      break;
    }
  }
  
  if (!materialId) {
    console.log(`❌ Material ${materialNome} não encontrado no catálogo`);
    return;
  }
  
  const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
  const estoque = estoqueSnap.val();
  
  if (estoque) {
    console.log(`📊 ESTOQUE DE ${materialNome}:`);
    console.log(`   Almoxarifado: ${estoque.quantidadePorLocal?.almoxarifado || 0}`);
    console.log(`   Expurgo: ${estoque.quantidadePorLocal?.expurgo || 0}`);
    console.log(`   Preparo: ${estoque.quantidadePorLocal?.preparo || 0}`);
    console.log(`   Organização: ${estoque.quantidadePorLocal?.organizacao || 0}`);
    console.log(`   Arsenal Não-Crítico: ${estoque.quantidadePorLocal?.arsenal_nao_critico || 0}`);
    console.log(`   Arsenal Crítico: ${estoque.quantidadePorLocal?.arsenal_critico || 0}`);
    console.log(`   TOTAL: ${estoque.quantidadeTotal || 0}`);
  } else {
    console.log(`❌ Estoque não encontrado para ${materialNome}`);
  }
}

// ==================== CORRIGIR BOTÃO DE EXCLUSÃO NO MODAL ====================
// Atualizar o onclick do botão "🗑 Excluir Todos" no modal
// No código do modal, substitua o btnExcluir.onclick por:

// btnExcluir.onclick = async () => {
//   if (confirm(`⚠️ ATENÇÃO! Excluir TODOS os "${descricao}" do lote?`)) {
//     const localizacaoAtual = lote.includes("KIT") ? "arsenal_nao_critico" : "arsenal_nao_critico";
//     let totalRemovido = 0;
//     
//     for (const material of grupo.materiais) {
//       const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
//       const catalogoTemp = catalogoSnapTemp.val() || {};
//       let materialIdTemp = null;
//       for (let catId in catalogoTemp) {
//         if (catalogoTemp[catId].nome === material.descricao) {
//           materialIdTemp = catId;
//           break;
//         }
//       }
//       if (materialIdTemp) {
//         await removerQuantidadeEspecificaEstoque(materialIdTemp, material.quantidade || 1, localizacaoAtual);
//         totalRemovido += (material.quantidade || 1);
//       }
//       await deletarMaterialSilencioso(material.id);
//     }
//     alert(`✅ Todos os "${descricao}" excluídos!\n📦 Total removido do estoque: ${totalRemovido} unidade(s)`);
//     modal.style.display = "none";
//     if (renderizarListaRef) {
//       listarMateriais((novosDados) => renderizarListaRef(novosDados, filtroAtualGlobal));
//     }
//   }
// };

// ==================== EXPORTAR FUNÇÕES ====================
window.excluirLoteArsenal = excluirLoteArsenal;
window.removerQuantidadeEspecificaEstoque = removerQuantidadeEspecificaEstoque;
window.verificarEstoqueMaterial = verificarEstoqueMaterial;

console.log("✅ Funções de exclusão corrigidas carregadas!");
console.log("📌 Use verificarEstoqueMaterial('nome do material') para verificar estoque");

// ==================== RENDERIZAR LISTA ====================
function renderizarLista(dados, filtro = "") {

    console.log("===== RENDERIZANDO LISTA =====");
  for (let id in dados) {
    const m = dados[id];
    console.log(`📦 ${m.descricao} | Status: ${m.status} | Qtd: ${m.quantidade || 1}`);
  }

  filtroAtualGlobal = filtro;
  const colunas = {
    conferencia: document.getElementById("conferencia"),
    lavagem: document.getElementById("lavagem"),
    desinfeccao: document.getElementById("desinfeccao"),
    semi_critico: document.getElementById("semi_critico"),
    nao_critico: document.getElementById("nao_critico"),
    critico: document.getElementById("critico"),
    esterilizar: document.getElementById("esterilizar"),
    arsenal_nao_critico: document.getElementById("arsenal_nao_critico"),
    arsenal_critico: document.getElementById("arsenal_critico")
  };
  
  let contadores = {
    conferencia: 0, lavagem: 0, desinfeccao: 0,
    semi_critico: 0, nao_critico: 0, critico: 0,
    esterilizar: 0, arsenal_nao_critico: 0, arsenal_critico: 0,
    organizacao: 0
  };
  
  Object.entries(colunas).forEach(([status, coluna]) => {
    if (!coluna) return;
    coluna.addEventListener("dragover", (e) => e.preventDefault());
    // Dentro de renderizarLista(), na configuração do drop
coluna.addEventListener("drop", async (e) => {
  e.preventDefault();
  const ids = JSON.parse(e.dataTransfer.getData("ids"));
  const statusDestino = status;
  
  let alertaMostrado = false;
  
  // 🔥 VERIFICAR SE O DESTINO EXIGE LOTE
  const destinosQueExigemLote = ["arsenal_nao_critico", "arsenal_critico"];
  const exigeLote = destinosQueExigemLote.includes(statusDestino);
  
  if (exigeLote) {
    // Verificar se algum material não tem lote
    let materiaisSemLote = [];
    for (const id of ids) {
      const snap = await get(ref(db, `materiais/${id}`));
      const material = snap.val();
      if (material && (!material.lote || material.lote === "SEM_LOTE")) {
        materiaisSemLote.push(material.descricao);
      }
    }
    
    if (materiaisSemLote.length > 0) {
      const msg = `⚠️ Os seguintes materiais não possuem número de lote:\n\n${materiaisSemLote.join(", ")}\n\nO sistema gerará um lote automaticamente para cada material. Deseja continuar?`;
      if (!confirm(msg)) {
        return;
      }
    }
  }
  
  // Verificar bloqueio
  let temBloqueado = false;
  for (const id of ids) {
    const estaBloqueado = await verificarLoteBloqueado(id);
    if (estaBloqueado) {
      temBloqueado = true;
      if (!alertaMostrado) {
        alertaMostrado = true;
      }
    }
  }
  
  if (temBloqueado) {
    console.log("❌ Movimento cancelado: um ou mais materiais estão bloqueados");
    return;
  }
  
  // Processar movimento
  for (const id of ids) {
    try {
      const snap = await get(ref(db, `materiais/${id}`));
      const material = snap.val();
      if (!material) continue;
      
      const statusAtual = material.status || "conferencia";
      
      if (statusAtual === statusDestino) continue;
      
      // Se exige lote e não tem, gerar antes de mover
      if (exigeLote && (!material.lote || material.lote === "SEM_LOTE")) {
        const novoLote = await gerarLoteDataSequencial();
        await update(ref(db, `materiais/${id}`), { lote: novoLote });
        console.log(`✅ Lote ${novoLote} gerado para ${material.descricao}`);
      }
      
      if (isAdmin) {
        if (!isMovimentoPermitido(statusAtual, statusDestino)) {
          if (!alertaMostrado) {
            mostrarErroMovimento(statusAtual, statusDestino, id);
            alertaMostrado = true;
          }
          continue;
        }
        await window.mudar(id, statusDestino);
        continue;
      }
      
      const permitidos = permissoesArea[areaUsuario] || [];
      if (!permitidos.includes(statusDestino)) {
        if (!alertaMostrado) {
          alert(`⚠️ Você não tem permissão para mover para "${statusDestino}"!`);
          alertaMostrado = true;
        }
        continue;
      }
      
      if (!isMovimentoPermitido(statusAtual, statusDestino)) {
        if (!alertaMostrado) {
          mostrarErroMovimento(statusAtual, statusDestino, id);
          alertaMostrado = true;
        }
        continue;
      }
      
      await window.mudar(id, statusDestino);
    } catch (error) {
      console.error("Erro ao processar drop:", error);
    }
  }
});
  });

  Object.values(colunas).forEach(c => {
    if (c) c.querySelectorAll(".material").forEach(e => e.remove());
  });
  
  document.querySelectorAll(".grupo-lote").forEach(e => e.remove());
  
  const materiaisAgrupadosPorDescricao = {};
  const materiaisPorLote = {};
  
  for (let id in dados) {
    const m = dados[id];
    m.status = m.status || "conferencia";

    if (m.status === "esterilizar") {
      if (!materiaisAgrupadosPorDescricao["esterilizar"]) {
        materiaisAgrupadosPorDescricao["esterilizar"] = {};
      }
      
      const descricao = m.descricao;
      if (!materiaisAgrupadosPorDescricao["esterilizar"][descricao]) {
        materiaisAgrupadosPorDescricao["esterilizar"][descricao] = {
          ids: [],
          quantidadeTotal: 0,
          materiais: [],
          lote: m.lote,
          kitNome: m.kitNome,
          dataValidade: m.dataValidade,
          dataValidadeFormatada: m.dataValidadeFormatada
        };
      }
      
      materiaisAgrupadosPorDescricao["esterilizar"][descricao].ids.push(id);
      materiaisAgrupadosPorDescricao["esterilizar"][descricao].quantidadeTotal += (m.quantidade || 1);
      materiaisAgrupadosPorDescricao["esterilizar"][descricao].materiais.push({ id, ...m });
      continue;
    }

    if (m.status === "arsenal_critico") {
      const lote = m.lote || "SEM LOTE";
      
      if (!materiaisPorLote[lote]) {
        materiaisPorLote[lote] = {
          status: m.status,
          materiais: [],
          quantidadeTotal: 0,
          descricoes: new Set(),
          dataValidade: m.dataValidade,
          dataValidadeFormatada: m.dataValidadeFormatada,
          kitNome: m.kitNome,
          lote: lote
        };
      }
      
      materiaisPorLote[lote].materiais.push({ id, ...m });
      materiaisPorLote[lote].quantidadeTotal += (m.quantidade || 1);
      materiaisPorLote[lote].descricoes.add(m.descricao);
      continue;
    }
    
    if (m.status === "arsenal_nao_critico") {
      if (!materiaisAgrupadosPorDescricao["arsenal_nao_critico"]) {
        materiaisAgrupadosPorDescricao["arsenal_nao_critico"] = {};
      }
      
      const descricao = m.descricao;
      if (!materiaisAgrupadosPorDescricao["arsenal_nao_critico"][descricao]) {
        materiaisAgrupadosPorDescricao["arsenal_nao_critico"][descricao] = {
          ids: [],
          quantidadeTotal: 0,
          materiais: [],
          lote: m.lote,
          kitNome: m.kitNome,
          dataValidade: m.dataValidade,
          dataValidadeFormatada: m.dataValidadeFormatada,
          dataCriacao: m.dataCriacao || m.dataCadastro || Date.now()
        };
      }
      
      materiaisAgrupadosPorDescricao["arsenal_nao_critico"][descricao].ids.push(id);
      materiaisAgrupadosPorDescricao["arsenal_nao_critico"][descricao].quantidadeTotal += (m.quantidade || 1);
      materiaisAgrupadosPorDescricao["arsenal_nao_critico"][descricao].materiais.push({ id, ...m });
      continue;
    }
    
    if (!materiaisAgrupadosPorDescricao[m.status]) {
      materiaisAgrupadosPorDescricao[m.status] = {};
    }
    
    const descricao = m.descricao;
    if (!materiaisAgrupadosPorDescricao[m.status][descricao]) {
      materiaisAgrupadosPorDescricao[m.status][descricao] = {
        ids: [],
        quantidadeTotal: 0,
        materiais: [],
        lote: m.lote,
        kitNome: m.kitNome
      };
    }
    
    materiaisAgrupadosPorDescricao[m.status][descricao].ids.push(id);
    materiaisAgrupadosPorDescricao[m.status][descricao].quantidadeTotal += (m.quantidade || 1);
    materiaisAgrupadosPorDescricao[m.status][descricao].materiais.push({ id, ...m });
  }
  
  function passarNoFiltro(item, filtro) {
    if (!filtro) return true;
    const filtroLower = filtro.toLowerCase();
    
    if (item.descricao && item.descricao.toLowerCase().includes(filtroLower)) return true;
    if (item.lote && String(item.lote).toLowerCase().includes(filtroLower)) return true;
    if (item.kitNome && item.kitNome.toLowerCase().includes(filtroLower)) return true;
    
    return false;
  }
  
  for (let status in materiaisAgrupadosPorDescricao) {
    if (status === "arsenal_nao_critico" || status === "esterilizar") continue;
    
    const coluna = colunas[status];
    if (!coluna) continue;
    
    for (let descricao in materiaisAgrupadosPorDescricao[status]) {
      const grupo = materiaisAgrupadosPorDescricao[status][descricao];
      
      if (filtro && !passarNoFiltro({ descricao: descricao, lote: grupo.lote, kitNome: grupo.kitNome }, filtro)) {
        continue;
      }
      
      const div = document.createElement("div");
      div.className = "material";
      div.setAttribute("data-id", grupo.ids[0]);
      div.setAttribute("draggable", "true");

      if (selecionados.has(grupo.ids[0])) {
          div.classList.add("material-selecionado");
      }

      div.addEventListener("click", (e) => {
          if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              if (selecionados.has(grupo.ids[0])) {
                  selecionados.delete(grupo.ids[0]);
                  div.classList.remove("material-selecionado");
              } else {
                  selecionados.add(grupo.ids[0]);
                  div.classList.add("material-selecionado");
              }
              atualizarContadorSelecionados();
          } else if (e.shiftKey && ultimoSelecionado) {
              e.preventDefault();
              selecionarIntervalo(grupo.ids[0]);
          } else {
              if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
                  limparSelecao();
                  selecionados.add(grupo.ids[0]);
                  div.classList.add("material-selecionado");
                  ultimoSelecionado = grupo.ids[0];
                  atualizarContadorSelecionados();
              }
          }
      });

      div.addEventListener("dragstart", (e) => {
          let idsParaMover = [];
          if (selecionados.size > 0 && selecionados.has(grupo.ids[0])) {
              idsParaMover = Array.from(selecionados);
          } else {
              idsParaMover = grupo.ids;
          }
          e.dataTransfer.setData("ids", JSON.stringify(idsParaMover));
          e.dataTransfer.effectAllowed = "move";
          div.style.opacity = "0.5";
      });

      div.addEventListener("dragend", (e) => {
          div.style.opacity = "1";
      });

      const acoes = document.createElement("div");
      acoes.className = "acoes";

      if (["semi_critico", "nao_critico"].includes(status)) {
        const btnMenos = document.createElement("button");
        btnMenos.textContent = "➖";
        btnMenos.className = "btn-secundario";
        btnMenos.onclick = async () => {
          if (grupo.quantidadeTotal <= 1) {
            if (confirm(`Remover "${descricao}" completamente?`)) {
              for (const id of grupo.ids) {
                await deletarMaterialSilencioso(id);
              }
              alert(`✅ "${descricao}" removido!`);
            }
          } else {
            let qtdParaRemover = 1;
            for (const id of grupo.ids) {
              if (qtdParaRemover <= 0) break;
              const snap = await get(ref(db, `materiais/${id}`));
              const material = snap.val();
              const qtdAtual = material.quantidade || 1;
              if (qtdAtual <= qtdParaRemover) {
                await deletarMaterialSilencioso(id);
                qtdParaRemover -= qtdAtual;
              } else {
                await update(ref(db, `materiais/${id}`), { quantidade: qtdAtual - qtdParaRemover });
                qtdParaRemover = 0;
              }
            }
          }
          listarMateriais((novosDados) => renderizarLista(novosDados, filtroAtualGlobal));
        };
        acoes.appendChild(btnMenos);
      }

      if (contadores[status] !== undefined) {
        contadores[status] += grupo.quantidadeTotal;
      }

      const linha = document.createElement("div");
      linha.style.display = "flex";
      linha.style.alignItems = "center";
      linha.style.justifyContent = "space-between";
      linha.style.gap = "6px";

      const desc = document.createElement("div");
      desc.innerHTML = `<strong>${descricao}</strong>`;
      desc.style.fontSize = "13px";

      const qtd = document.createElement("div");
      qtd.style.fontSize = "12px";
      qtd.style.fontWeight = "bold";
      qtd.textContent = grupo.quantidadeTotal;

      linha.appendChild(desc);
      linha.appendChild(qtd);
      div.appendChild(linha);

      const btnHistorico = document.createElement("button");
      btnHistorico.textContent = "🕑";
      btnHistorico.className = "btn-historico";
      btnHistorico.onclick = () => verHistorico(grupo.ids[0]);
      acoes.appendChild(btnHistorico);

      if (isAdmin) {
        const btn = document.createElement("button");
        btn.textContent = "🗑";
        btn.className = "btn-excluir";
        btn.onclick = () => {
          if (confirm(`Excluir ${grupo.quantidadeTotal} unidade(s) de "${descricao}"?`)) {
            for (const id of grupo.ids) {
              deletarMaterialSilencioso(id);
            }
          }
        };
        acoes.appendChild(btn);
      }
      
      div.appendChild(acoes);
      coluna.appendChild(div);
    }
  }
  
  if (materiaisAgrupadosPorDescricao["esterilizar"]) {
    const colunaEsterilizar = colunas["esterilizar"];
    
    for (let descricao in materiaisAgrupadosPorDescricao["esterilizar"]) {
      const grupo = materiaisAgrupadosPorDescricao["esterilizar"][descricao];
      
      if (filtro && !passarNoFiltro({ descricao: descricao, lote: grupo.lote, kitNome: grupo.kitNome }, filtro)) {
        continue;
      }
      
      const grupoDiv = document.createElement("div");
      grupoDiv.className = "grupo-lote";
      grupoDiv.style.border = "2px solid #ffc107";
      grupoDiv.style.borderRadius = "8px";
      grupoDiv.style.padding = "10px";
      grupoDiv.style.marginBottom = "10px";
      grupoDiv.style.backgroundColor = "#fff8e1";

      const titulo = document.createElement("h4");
      titulo.textContent = `📦 ${descricao}`;
      titulo.style.margin = "0 0 8px 0";
      titulo.style.fontSize = "14px";
      titulo.style.color = "#e65100";
      titulo.style.borderBottom = "1px solid #ffc107";
      titulo.style.paddingBottom = "5px";
      grupoDiv.appendChild(titulo);
      
      if (grupo.kitNome) {
        const kitInfo = document.createElement("div");
        kitInfo.textContent = `🎯 Kit: ${grupo.kitNome}`;
        kitInfo.style.fontSize = "11px";
        kitInfo.style.color = "#6c757d";
        kitInfo.style.marginBottom = "5px";
        grupoDiv.appendChild(kitInfo);
      }
      
      if (grupo.dataValidade) {
        const diasRestantes = verificarDiasRestantes(grupo.dataValidade);
        const validadeDiv = document.createElement("div");
        validadeDiv.style.fontSize = "11px";
        validadeDiv.style.marginTop = "5px";
        validadeDiv.style.marginBottom = "5px";
        validadeDiv.className = `validade-badge ${getValidadeClass(diasRestantes)}`;
        validadeDiv.innerHTML = `📅 Validade: ${grupo.dataValidadeFormatada} (${getValidadeTexto(diasRestantes)})`;
        grupoDiv.appendChild(validadeDiv);
      }

      const qtdDiv = document.createElement("div");
      qtdDiv.style.display = "flex";
      qtdDiv.style.alignItems = "center";
      qtdDiv.style.justifyContent = "space-between";
      qtdDiv.style.marginTop = "6px";
      qtdDiv.style.padding = "4px 6px";
      qtdDiv.style.backgroundColor = "#fff3e0";
      qtdDiv.style.borderRadius = "6px";

      const qtdTexto = document.createElement("span");
      qtdTexto.innerHTML = `<strong>Quantidade total:</strong> ${grupo.quantidadeTotal}`;
      qtdTexto.style.fontSize = "13px";
      
      const btnDetalhes = document.createElement("button");
      btnDetalhes.textContent = "🔍 Detalhes";
      btnDetalhes.className = "btn-secundario";
      btnDetalhes.style.padding = "4px 10px";
      btnDetalhes.style.fontSize = "12px";
      btnDetalhes.style.margin = "0";
      btnDetalhes.style.backgroundColor = "#1976d2";
      
      btnDetalhes.onclick = () => {
        mostrarModalSelecionarItem(descricao, grupo.materiais, filtroAtualGlobal);
      };
      
      qtdDiv.appendChild(qtdTexto);
      qtdDiv.appendChild(btnDetalhes);
      grupoDiv.appendChild(qtdDiv);

      // 🔥 NOVO: Botão de excluir para esterilização
      if (isAdmin) {
        const btnExcluirEsterilizar = document.createElement("button");
        btnExcluirEsterilizar.textContent = "🗑 Excluir Lote";
        btnExcluirEsterilizar.style.width = "100%";
        btnExcluirEsterilizar.style.marginTop = "8px";
        btnExcluirEsterilizar.style.padding = "6px";
        btnExcluirEsterilizar.style.backgroundColor = "#dc3545";
        btnExcluirEsterilizar.style.color = "white";
        btnExcluirEsterilizar.style.border = "none";
        btnExcluirEsterilizar.style.borderRadius = "4px";
        btnExcluirEsterilizar.style.cursor = "pointer";
        
        btnExcluirEsterilizar.onclick = async () => {
          if (confirm(`⚠️ ATENÇÃO! Excluir ${grupo.quantidadeTotal} unidade(s) de "${descricao}" da ESTERILIZAÇÃO?\n\nEsta ação NÃO pode ser desfeita!`)) {
            for (const material of grupo.materiais) {
              await deletarMaterialSilencioso(material.id);
            }
            alert(`✅ "${descricao}" removido da esterilização!`);
            listarMateriais((novosDados) => renderizarLista(novosDados, filtroAtualGlobal));
          }
        };
        grupoDiv.appendChild(btnExcluirEsterilizar);
      }

      const btnAvancar = document.createElement("button");
      btnAvancar.textContent = "➡ Avançar para Arsenal Crítico";
      btnAvancar.className = "btn-secundario";
      btnAvancar.style.width = "100%";
      btnAvancar.style.marginTop = "8px";
      btnAvancar.style.padding = "6px";
      btnAvancar.style.backgroundColor = "#28a745";
      btnAvancar.style.color = "white";
      
      btnAvancar.onclick = async () => {
        const loteInformado = prompt("🔢 INFORME O NÚMERO DO LOTE:\n\nDigite o número do lote da esterilização para este grupo:");
        if (!loteInformado) {
          alert("❌ Operação cancelada!");
          return;
        }
        
        for (const material of grupo.materiais) {
          await update(ref(db, `materiais/${material.id}`), { lote: String(loteInformado) });
          await atualizarStatus(material.id, "arsenal_critico");
        }
        alert(`✅ ${grupo.quantidadeTotal} unidade(s) de "${descricao}" movidas para o Arsenal Crítico com lote ${loteInformado}!`);
        listarMateriais((novosDados) => renderizarLista(novosDados, filtroAtualGlobal));
      };
      grupoDiv.appendChild(btnAvancar);

      colunaEsterilizar.appendChild(grupoDiv);
      contadores.esterilizar += grupo.quantidadeTotal;
    }
  }
  
  if (materiaisAgrupadosPorDescricao["arsenal_nao_critico"]) {
    const colunaArsenalNaoCritico = colunas["arsenal_nao_critico"];
    
    for (let descricao in materiaisAgrupadosPorDescricao["arsenal_nao_critico"]) {
      const grupo = materiaisAgrupadosPorDescricao["arsenal_nao_critico"][descricao];
      
      if (filtro && !passarNoFiltro({ descricao: descricao, lote: grupo.lote, kitNome: grupo.kitNome }, filtro)) {
        continue;
      }
      
      const grupoDiv = document.createElement("div");
      grupoDiv.className = "grupo-lote";
      grupoDiv.style.border = "2px solid #17a2b8";
      grupoDiv.style.borderRadius = "6px";
      grupoDiv.style.padding = "6px 8px";
      grupoDiv.style.marginBottom = "8px";
      grupoDiv.style.backgroundColor = "#e1f5fe";

      const titulo = document.createElement("div");
      const numeroLote = grupo.lote && grupo.lote !== "SEM_LOTE" ? grupo.lote : "SEM LOTE";
      const dataCriacao = grupo.dataCriacao ? formatarDataCriacao(grupo.dataCriacao) : "N/A";
      
      titulo.innerHTML = `
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-bottom: 6px;">
          <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
            <code style="background: #f0f0f0; padding: 3px 8px; border-radius: 15px; font-size: 12px;">${escapeHtml(descricao)}</code>
            <span style="background: #6c757d; color: white; padding: 2px 8px; border-radius: 15px; font-size: 10px; font-weight: bold;">🎫 ${escapeHtml(numeroLote)}</span>
          </div>
          <div style="font-size: 10px; color: #666;">
            📅 ${dataCriacao}
          </div>
        </div>
      `;
      grupoDiv.appendChild(titulo);
      
      if (grupo.kitNome) {
        const kitInfo = document.createElement("div");
        kitInfo.textContent = `🎯 Kit: ${grupo.kitNome}`;
        kitInfo.style.fontSize = "10px";
        kitInfo.style.color = "#6c757d";
        kitInfo.style.marginBottom = "4px";
        grupoDiv.appendChild(kitInfo);
      }
      
      if (grupo.dataValidade) {
        const diasRestantes = verificarDiasRestantes(grupo.dataValidade);
        const validadeDiv = document.createElement("div");
        validadeDiv.style.fontSize = "10px";
        validadeDiv.style.marginBottom = "4px";
        validadeDiv.className = `validade-badge ${getValidadeClass(diasRestantes)}`;
        validadeDiv.innerHTML = `📅 Val: ${grupo.dataValidadeFormatada} (${getValidadeTexto(diasRestantes)})`;
        grupoDiv.appendChild(validadeDiv);
      }

      const linhaAcoes = document.createElement("div");
      linhaAcoes.style.display = "flex";
      linhaAcoes.style.alignItems = "center";
      linhaAcoes.style.gap = "8px";
      linhaAcoes.style.marginTop = "4px";
      linhaAcoes.style.flexWrap = "wrap";

      const qtdSpan = document.createElement("span");
      qtdSpan.innerHTML = `<strong>📊 ${grupo.quantidadeTotal} un</strong>`;
      qtdSpan.style.fontSize = "11px";
      qtdSpan.style.color = "#2e7d32";
      linhaAcoes.appendChild(qtdSpan);

      const btnDetalhes = document.createElement("button");
      btnDetalhes.textContent = "🔍";
      btnDetalhes.style.padding = "3px 8px";
      btnDetalhes.style.fontSize = "11px";
      btnDetalhes.style.backgroundColor = "#1976d2";
      btnDetalhes.style.color = "white";
      btnDetalhes.style.border = "none";
      btnDetalhes.style.borderRadius = "4px";
      btnDetalhes.style.cursor = "pointer";
      btnDetalhes.title = "Ver detalhes";
      btnDetalhes.onclick = () => {
        mostrarModalSelecionarItem(grupo.lote || descricao, grupo.materiais, filtroAtualGlobal);
      };
      linhaAcoes.appendChild(btnDetalhes);

      const btnSubtrair = document.createElement("button");
      btnSubtrair.textContent = "➖ 1";
      btnSubtrair.style.padding = "3px 8px";
      btnSubtrair.style.fontSize = "11px";
      btnSubtrair.style.backgroundColor = "#ffc107";
      btnSubtrair.style.color = "#333";
      btnSubtrair.style.border = "none";
      btnSubtrair.style.borderRadius = "4px";
      btnSubtrair.style.cursor = "pointer";
      btnSubtrair.onclick = async () => {
        const localizacaoAtual = "arsenal_nao_critico";
        if (grupo.quantidadeTotal <= 1) {
          if (confirm(`Remover TODOS os "${descricao}" do arsenal?`)) {
            for (const material of grupo.materiais) {
              const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
              const catalogoTemp = catalogoSnapTemp.val() || {};
              let materialIdTemp = null;
              for (let catId in catalogoTemp) {
                if (catalogoTemp[catId].nome === material.descricao) {
                  materialIdTemp = catId;
                  break;
                }
              }
              if (materialIdTemp) {
                await removerQuantidadeEspecificaEstoque(materialIdTemp, material.quantidade || 1, localizacaoAtual);
              }
              await deletarMaterialSilencioso(material.id);
            }
            alert(`✅ Todos os "${descricao}" removidos!`);
          }
        } else {
          let qtdParaRemover = 1;
          for (const material of grupo.materiais) {
            if (qtdParaRemover <= 0) break;
            const qtdAtual = material.quantidade || 1;
            if (qtdAtual <= qtdParaRemover) {
              const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
              const catalogoTemp = catalogoSnapTemp.val() || {};
              let materialIdTemp = null;
              for (let catId in catalogoTemp) {
                if (catalogoTemp[catId].nome === material.descricao) {
                  materialIdTemp = catId;
                  break;
                }
              }
              if (materialIdTemp) {
                await removerMaterialDoEstoque(materialIdTemp, qtdAtual, localizacaoAtual);
              }
              await deletarMaterialSilencioso(material.id);
              qtdParaRemover -= qtdAtual;
            } else {
              const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
              const catalogoTemp = catalogoSnapTemp.val() || {};
              let materialIdTemp = null;
              for (let catId in catalogoTemp) {
                if (catalogoTemp[catId].nome === material.descricao) {
                  materialIdTemp = catId;
                  break;
                }
              }
              if (materialIdTemp) {
                await removerMaterialDoEstoque(materialIdTemp, qtdParaRemover, localizacaoAtual);
              }
              await update(ref(db, `materiais/${material.id}`), { 
                quantidade: qtdAtual - qtdParaRemover 
              });
              qtdParaRemover = 0;
            }
          }
        }
        listarMateriais((novosDados) => renderizarLista(novosDados, filtroAtualGlobal));
      };
      linhaAcoes.appendChild(btnSubtrair);

      const btnExcluir = document.createElement("button");
      btnExcluir.textContent = "🗑";
      btnExcluir.style.padding = "3px 8px";
      btnExcluir.style.fontSize = "11px";
      btnExcluir.style.backgroundColor = "#dc3545";
      btnExcluir.style.color = "white";
      btnExcluir.style.border = "none";
      btnExcluir.style.borderRadius = "4px";
      btnExcluir.style.cursor = "pointer";
      btnExcluir.title = "Excluir todos";
      btnExcluir.onclick = async () => {
        if (confirm(`⚠️ Excluir TODOS "${descricao}"?`)) {
          const localizacaoAtual = "arsenal_nao_critico";
          for (const material of grupo.materiais) {
            const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
            const catalogoTemp = catalogoSnapTemp.val() || {};
            let materialIdTemp = null;
            for (let catId in catalogoTemp) {
              if (catalogoTemp[catId].nome === material.descricao) {
                materialIdTemp = catId;
                break;
              }
            }
            if (materialIdTemp) {
              await removerQuantidadeEspecificaEstoque(materialIdTemp, material.quantidade || 1, localizacaoAtual);
            }
            await deletarMaterialSilencioso(material.id);
          }
          alert(`✅ "${descricao}" excluído!`);
          listarMateriais((novosDados) => renderizarLista(novosDados, filtroAtualGlobal));
        }
      };
      linhaAcoes.appendChild(btnExcluir);

      const btnHistorico = document.createElement("button");
      btnHistorico.textContent = "📜";
      btnHistorico.style.padding = "3px 8px";
      btnHistorico.style.fontSize = "11px";
      btnHistorico.style.backgroundColor = "#6c757d";
      btnHistorico.style.color = "white";
      btnHistorico.style.border = "none";
      btnHistorico.style.borderRadius = "4px";
      btnHistorico.style.cursor = "pointer";
      btnHistorico.title = "Ver histórico";
      btnHistorico.onclick = () => {
        if (grupo.materiais.length > 0) {
          verHistorico(grupo.materiais[0].id);
        }
      };
      linhaAcoes.appendChild(btnHistorico);

      // 🔥 NOVO BOTÃO: MARCAR COMO EM USO (para arsenal_nao_critico)
      const btnEmUso = document.createElement("button");
      btnEmUso.textContent = "📤 EM USO";
      btnEmUso.style.padding = "3px 8px";
      btnEmUso.style.fontSize = "11px";
      btnEmUso.style.backgroundColor = "#9c27b0";
      btnEmUso.style.color = "white";
      btnEmUso.style.border = "none";
      btnEmUso.style.borderRadius = "4px";
      btnEmUso.style.cursor = "pointer";
      btnEmUso.title = "Marcar material como EM USO";
      btnEmUso.onclick = async () => {
        if (grupo.materiais.length === 1) {
          await marcarComoEmUso(grupo.materiais[0].id, "arsenal_nao_critico");
        } else {
          const escolha = confirm(`Este lote contém ${grupo.materiais.length} materiais.\n\nDeseja marcar TODOS como EM USO?`);
          if (escolha) {
            for (const material of grupo.materiais) {
              await marcarComoEmUso(material.id, "arsenal_nao_critico");
            }
          } else {
            await marcarComoEmUso(grupo.materiais[0].id, "arsenal_nao_critico");
          }
        }
      };
      linhaAcoes.appendChild(btnEmUso);

      // 🔥 BOTÃO EXCLUIR KIT COMPLETO (para arsenal_nao_critico)
        if (grupo.kitNome) {
          const btnExcluirKit = document.createElement("button");
          btnExcluirKit.textContent = "🗑 Excluir Kit";
          btnExcluirKit.style.padding = "3px 8px";
          btnExcluirKit.style.fontSize = "11px";
          btnExcluirKit.style.backgroundColor = "#dc3545";
          btnExcluirKit.style.color = "white";
          btnExcluirKit.style.border = "none";
          btnExcluirKit.style.borderRadius = "4px";
          btnExcluirKit.style.cursor = "pointer";
          btnExcluirKit.style.marginLeft = "8px";
          btnExcluirKit.title = "Excluir todo o kit do fluxo e estoque";
          
         btnExcluirKit.onclick = async () => {
          await excluirKitCompleto(grupo.kitGroupId || grupo.lote, grupo.kitNome);
        };
          linhaAcoes.appendChild(btnExcluirKit);
        }

      grupoDiv.appendChild(linhaAcoes);
      colunaArsenalNaoCritico.appendChild(grupoDiv);
      contadores.arsenal_nao_critico += grupo.quantidadeTotal;
    }
}
  
  for (let lote in materiaisPorLote) {
    const grupo = materiaisPorLote[lote];
    if (grupo.status !== "arsenal_critico") continue;
    
    if (filtro) {
      let encontrou = false;
      for (const material of grupo.materiais) {
        if (passarNoFiltro(material, filtro)) {
          encontrou = true;
          break;
        }
      }
      if (!encontrou) continue;
    }
    
    const colunaArsenalCritico = colunas["arsenal_critico"];
    if (!colunaArsenalCritico) continue;

    const grupoDiv = document.createElement("div");
    grupoDiv.className = "grupo-lote";
    grupoDiv.style.border = "2px solid #dc3545";
    grupoDiv.style.borderRadius = "8px";
    grupoDiv.style.padding = "10px";
    grupoDiv.style.marginBottom = "10px";
    grupoDiv.style.backgroundColor = "#fff5f5";

    const titulo = document.createElement("div");
    let dataCriacaoLote = "N/A";
    if (grupo.materiais.length > 0 && grupo.materiais[0].dataCriacao) {
      dataCriacaoLote = formatarDataCriacao(grupo.materiais[0].dataCriacao);
    } else if (grupo.materiais.length > 0 && grupo.materiais[0].dataCadastro) {
      dataCriacaoLote = formatarDataCriacao(grupo.materiais[0].dataCadastro);
    }
    
    titulo.innerHTML = `
      <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          🔴 <strong style="color: #c62828;">Lote: ${escapeHtml(lote)}</strong>
        </div>
        <div style="font-size: 11px; color: #666;">
          📅 Criado: ${dataCriacaoLote}
        </div>
      </div>
    `;
    titulo.style.margin = "0 0 8px 0";
    titulo.style.fontSize = "14px";
    titulo.style.borderBottom = "1px solid #dc3545";
    titulo.style.paddingBottom = "5px";
    grupoDiv.appendChild(titulo);
    
    if (grupo.kitNome) {
      const kitInfo = document.createElement("div");
      kitInfo.textContent = `🎯 Kit: ${grupo.kitNome}`;
      kitInfo.style.fontSize = "11px";
      kitInfo.style.color = "#6c757d";
      kitInfo.style.marginBottom = "5px";
      grupoDiv.appendChild(kitInfo);
    }
    
    const listaMateriais = document.createElement("div");
    listaMateriais.style.marginBottom = "8px";
    listaMateriais.style.fontSize = "12px";
    listaMateriais.style.color = "#555";
    listaMateriais.innerHTML = `<strong>Materiais:</strong> ${Array.from(grupo.descricoes).join(", ")}`;
    grupoDiv.appendChild(listaMateriais);
    
    if (grupo.dataValidade) {
      const diasRestantes = verificarDiasRestantes(grupo.dataValidade);
      const validadeDiv = document.createElement("div");
      validadeDiv.style.fontSize = "11px";
      validadeDiv.style.marginTop = "5px";
      validadeDiv.style.marginBottom = "5px";
      validadeDiv.className = `validade-badge ${getValidadeClass(diasRestantes)}`;
      validadeDiv.innerHTML = `📅 Validade: ${grupo.dataValidadeFormatada} (${getValidadeTexto(diasRestantes)})`;
      grupoDiv.appendChild(validadeDiv);
    }

    const qtdDiv = document.createElement("div");
    qtdDiv.style.display = "flex";
    qtdDiv.style.alignItems = "center";
    qtdDiv.style.justifyContent = "space-between";
    qtdDiv.style.marginTop = "8px";
    qtdDiv.style.padding = "8px";
    qtdDiv.style.backgroundColor = "#ffe8e8";
    qtdDiv.style.borderRadius = "6px";

    const qtdTexto = document.createElement("span");
    qtdTexto.innerHTML = `<strong>Quantidade total:</strong> ${grupo.quantidadeTotal}`;
    qtdTexto.style.fontSize = "13px";
    
    const btnDetalhes = document.createElement("button");
    btnDetalhes.textContent = "🔍 Detalhes";
    btnDetalhes.className = "btn-secundario";
    btnDetalhes.style.padding = "4px 10px";
    btnDetalhes.style.fontSize = "12px";
    btnDetalhes.style.margin = "0";
    btnDetalhes.style.backgroundColor = "#1976d2";
    
    btnDetalhes.onclick = () => {
      mostrarModalSelecionarItem(lote, grupo.materiais, filtroAtualGlobal);
    };
    
    qtdDiv.appendChild(qtdTexto);
    qtdDiv.appendChild(btnDetalhes);
    grupoDiv.appendChild(qtdDiv);

    const btnSubtrair = document.createElement("button");
    btnSubtrair.textContent = "➖ Subtrair 1";
    btnSubtrair.className = "btn-secundario";
    btnSubtrair.style.width = "100%";
    btnSubtrair.style.marginTop = "8px";
    btnSubtrair.style.padding = "6px";
    btnSubtrair.style.backgroundColor = "#ffc107";
    btnSubtrair.style.color = "#333";
    
    btnSubtrair.onclick = async () => {
      const localizacaoAtual = "arsenal_critico";
      if (grupo.quantidadeTotal <= 1) {
        if (confirm(`Remover TODOS os materiais do lote ${lote}?`)) {
          for (const material of grupo.materiais) {
            const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
            const catalogoTemp = catalogoSnapTemp.val() || {};
            let materialIdTemp = null;
            for (let catId in catalogoTemp) {
              if (catalogoTemp[catId].nome === material.descricao) {
                materialIdTemp = catId;
                break;
              }
            }
            if (materialIdTemp) {
              await removerQuantidadeEspecificaEstoque(materialIdTemp, material.quantidade || 1, localizacaoAtual);
            }
            await deletarMaterialSilencioso(material.id);
          }
          alert(`✅ Lote ${lote} removido completamente!`);
        }
      } else {
        let qtdParaRemover = 1;
        for (const material of grupo.materiais) {
          if (qtdParaRemover <= 0) break;
          const qtdAtual = material.quantidade || 1;
          if (qtdAtual <= qtdParaRemover) {
            const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
            const catalogoTemp = catalogoSnapTemp.val() || {};
            let materialIdTemp = null;
            for (let catId in catalogoTemp) {
              if (catalogoTemp[catId].nome === material.descricao) {
                materialIdTemp = catId;
                break;
              }
            }
            if (materialIdTemp) {
              await removerMaterialDoEstoque(materialIdTemp, qtdAtual, localizacaoAtual);
            }
            await deletarMaterialSilencioso(material.id);
            qtdParaRemover -= qtdAtual;
          } else {
            const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
            const catalogoTemp = catalogoSnapTemp.val() || {};
            let materialIdTemp = null;
            for (let catId in catalogoTemp) {
              if (catalogoTemp[catId].nome === material.descricao) {
                materialIdTemp = catId;
                break;
              }
            }
            if (materialIdTemp) {
              await removerMaterialDoEstoque(materialIdTemp, qtdParaRemover, localizacaoAtual);
            }
            await update(ref(db, `materiais/${material.id}`), { 
              quantidade: qtdAtual - qtdParaRemover 
            });
            qtdParaRemover = 0;
          }
        }
      }
      listarMateriais((novosDados) => renderizarLista(novosDados, filtroAtualGlobal));
    };
    grupoDiv.appendChild(btnSubtrair);

    const btnExcluirLoteCritico = document.createElement("button");
    btnExcluirLoteCritico.textContent = "🗑 Excluir Lote Inteiro";
    btnExcluirLoteCritico.className = "btn-excluir";
    btnExcluirLoteCritico.style.width = "100%";
    btnExcluirLoteCritico.style.marginTop = "8px";
    btnExcluirLoteCritico.style.padding = "6px";
    btnExcluirLoteCritico.style.backgroundColor = "#dc3545";
    btnExcluirLoteCritico.style.color = "white";
    
    btnExcluirLoteCritico.onclick = async () => {
      if (confirm(`⚠️ ATENÇÃO! ⚠️\n\nVocê está prestes a excluir TODOS os materiais do lote ${lote}.\n\nEsta ação não poderá ser desfeita!\n\nDeseja continuar?`)) {
        const localizacaoAtual = "arsenal_critico";
        for (const material of grupo.materiais) {
          const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
          const catalogoTemp = catalogoSnapTemp.val() || {};
          let materialIdTemp = null;
          for (let catId in catalogoTemp) {
            if (catalogoTemp[catId].nome === material.descricao) {
              materialIdTemp = catId;
              break;
            }
          }
          if (materialIdTemp) {
            await removerQuantidadeEspecificaEstoque(materialIdTemp, material.quantidade || 1, localizacaoAtual);
          }
          await deletarMaterialSilencioso(material.id);
        }
        alert(`✅ Lote ${lote} excluído completamente!`);
        listarMateriais((novosDados) => renderizarLista(novosDados, filtroAtualGlobal));
      }
    };
    grupoDiv.appendChild(btnExcluirLoteCritico);

    const btnHistorico = document.createElement("button");
    btnHistorico.textContent = "🕑 Ver Histórico";
    btnHistorico.className = "btn-historico";
    btnHistorico.style.width = "100%";
    btnHistorico.style.marginTop = "8px";
    btnHistorico.style.padding = "6px";
    btnHistorico.onclick = () => {
      if (grupo.materiais.length > 0) {
        verHistorico(grupo.materiais[0].id);
      }
    };
    grupoDiv.appendChild(btnHistorico);

    // 🔥 NOVO BOTÃO: MARCAR LOTE COMO EM USO 🔥
    // COLOQUE ESTE CÓDIGO AQUI (DEPOIS do btnHistorico, ANTES do appendChild)
    const btnEmUsoCritico = document.createElement("button");
    btnEmUsoCritico.textContent = "📤 Marcar Lote como EM USO";
    btnEmUsoCritico.className = "btn-secundario";
    btnEmUsoCritico.style.width = "100%";
    btnEmUsoCritico.style.marginTop = "8px";
    btnEmUsoCritico.style.padding = "6px";
    btnEmUsoCritico.style.backgroundColor = "#9c27b0";
    btnEmUsoCritico.style.color = "white";
    btnEmUsoCritico.style.border = "none";
    btnEmUsoCritico.style.borderRadius = "4px";
    btnEmUsoCritico.style.cursor = "pointer";
    
    btnEmUsoCritico.onclick = async () => {
      if (confirm(`⚠️ Marcar TODO o lote "${lote}" como EM USO?\n\n${grupo.quantidadeTotal} unidade(s) serão movidas para a reserva "EM USO".`)) {
        let marcados = 0;
        for (const material of grupo.materiais) {
          const sucesso = await marcarComoEmUso(material.id, "arsenal_critico");
          if (sucesso) marcados++;
        }
        alert(`✅ ${marcados} material(is) marcados como EM USO!`);
        listarMateriais((novosDados) => renderizarLista(novosDados, filtroAtualGlobal));
      }
    };
    grupoDiv.appendChild(btnEmUsoCritico);

       // 🔥 BOTÃO EXCLUIR KIT COMPLETO (para arsenal_critico)
      if (grupo.kitNome) {
        const btnExcluirKitCritico = document.createElement("button");
        btnExcluirKitCritico.textContent = "🗑 Excluir Kit";
        btnExcluirKitCritico.className = "btn-excluir";
        btnExcluirKitCritico.style.width = "100%";
        btnExcluirKitCritico.style.marginTop = "8px";
        btnExcluirKitCritico.style.padding = "6px";
        btnExcluirKitCritico.style.backgroundColor = "#dc3545";
        btnExcluirKitCritico.style.color = "white";
        btnExcluirKitCritico.style.border = "none";
        btnExcluirKitCritico.style.borderRadius = "4px";
        btnExcluirKitCritico.style.cursor = "pointer";
        
        btnExcluirKitCritico.onclick = async () => {
          await excluirKitCompleto(lote, grupo.kitNome);
        };
        grupoDiv.appendChild(btnExcluirKitCritico);
      }

    colunaArsenalCritico.appendChild(grupoDiv);
    contadores.arsenal_critico += grupo.quantidadeTotal;
}
  
  Object.keys(contadores).forEach(s => {
    const el = document.getElementById("count-" + s);
    if (el) el.textContent = contadores[s];
  });

  contadores.organizacao = contadores.esterilizar + contadores.arsenal_nao_critico + contadores.arsenal_critico;

// Atualizar todos os contadores
Object.keys(contadores).forEach(s => {
  const el = document.getElementById("count-" + s);
  if (el) el.textContent = contadores[s];
});
}

// ==================== MOVER MATERIAL (CORRIGIDO COM GERAÇÃO DE LOTE) ====================
window.mudar = async (id, statusDestino) => {
  const estaBloqueado = await verificarLoteBloqueado(id);
  if (estaBloqueado) {
    console.log("❌ Movimento bloqueado: material em lote bloqueado");
    return;
  }
  
  try {
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    if (!material) {
      console.error("Material não encontrado:", id);
      return;
    }
    
    const statusAtual = material.status || "conferencia";
    
    if (statusAtual === statusDestino) return;
    
    // 🔥 NOVO: Verificar se precisa gerar lote ao entrar no arsenal não crítico
    const precisaGerarLote = (statusDestino === "arsenal_nao_critico" && 
                               (statusAtual === "semi_critico" || statusAtual === "nao_critico"));
    
    if (precisaGerarLote) {
      console.log(`🎯 Gerando lote para material movido via drag: ${material.descricao}`);
      
      // Gerar lote no formato data-sequencial
      const loteFinal = await gerarLoteDataSequencial();
      
      // Atualizar o material com o novo lote
      await update(ref(db, `materiais/${id}`), {
        lote: loteFinal,
        dataEntradaArsenal: Date.now()
      });
      
      console.log(`✅ Lote ${loteFinal} atribuído ao material ${material.descricao}`);
    }
    
    // 🔥 Caso especial: Esterilização para Arsenal Crítico (já tem tratamento)
    if (statusAtual === "esterilizar" && statusDestino === "arsenal_critico") {
      const loteInformado = prompt("🔢 INFORME O NÚMERO DO LOTE:\n\nDigite o número do lote da esterilização para este material:", material.lote || "");
      
      if (!loteInformado) {
        alert("❌ Operação cancelada! O material não foi movido para o Arsenal.");
        return;
      }
      
      const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
      const catalogo = catalogoSnap.val() || {};
      
      let diasValidade = 30;
      let classificacaoEncontrada = "critico";
      
      for (let catId in catalogo) {
        if (catalogo[catId].nome === material.descricao) {
          classificacaoEncontrada = catalogo[catId].classificacao;
          if (catalogo[catId].vidaUtilDias && catalogo[catId].vidaUtilDias > 90) {
            diasValidade = catalogo[catId].vidaUtilDias;
          } else {
            if (classificacaoEncontrada === "critico") diasValidade = 30;
            else if (classificacaoEncontrada === "semi_critico") diasValidade = 60;
            else if (classificacaoEncontrada === "nao_critico") diasValidade = 90;
          }
          break;
        }
      }
      
      const dataAtual = new Date();
      const dataValidade = new Date(dataAtual);
      dataValidade.setDate(dataValidade.getDate() + diasValidade);
      
      await update(ref(db, `materiais/${id}`), { 
        lote: String(loteInformado),
        dataValidade: dataValidade.toISOString(),
        dataValidadeFormatada: dataValidade.toLocaleDateString('pt-BR'),
        loteBloqueado: false
      });
      
      await atualizarStatus(id, "arsenal_critico");
      await verificarKitCompleto(material.kitGroupId);
      
      listarMateriais((materiais) => {
        renderizarLista(materiais, filtroAtualGlobal);
      });
      return;
    }
    
    // 🔥 Caso especial: Material crítico indo para Esterilizar (manter lote existente)
    if (statusAtual === "critico" && statusDestino === "esterilizar") {
      // Manter o lote atual se existir
      if (!material.lote) {
        const loteTemporario = `CRITICO_${Date.now()}`;
        await update(ref(db, `materiais/${id}`), { lote: loteTemporario });
      }
    }
    
    // Verificar permissões
    if (isAdmin) {
      if (!isMovimentoPermitido(statusAtual, statusDestino)) {
        mostrarErroMovimento(statusAtual, statusDestino);
        return;
      }
    } else {
      const permitidos = permissoesArea[areaUsuario] || [];
      if (!permitidos.includes(statusDestino)) {
        alert(`⚠️ Você não tem permissão para mover materiais para a área "${statusDestino}"!`);
        return;
      }
      
      if (!isMovimentoPermitido(statusAtual, statusDestino)) {
        mostrarErroMovimento(statusAtual, statusDestino);
        return;
      }
    }
    
    // Atualizar estoque
    const localAtual = statusToLocalizacao[statusAtual] || "almoxarifado";
    const novoLocal = statusToLocalizacao[statusDestino] || "almoxarifado";
    const qtd = material.quantidade || 1;
    
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    let materialId = null;
    for (let catId in catalogo) {
      if (catalogo[catId].nome === material.descricao) {
        materialId = catId;
        break;
      }
    }
    
    if (materialId && localAtual !== novoLocal) {  
      await transferirEstoque(materialId, localAtual, novoLocal, qtd);
    }
    
    // Atualizar status
    await atualizarStatus(id, statusDestino);
    await verificarKitCompleto(material.kitGroupId);
    
    // Atualizar a lista
    listarMateriais((materiais) => {
      renderizarLista(materiais, filtroAtualGlobal);
    });
    
  } catch (error) {
    console.error("Erro ao mover material:", error);
    alert("Erro ao mover material. Tente novamente.");
  }
};

// ==================== CLASSIFICAR MATERIAL (MOVIMENTO INDIVIDUAL) ====================
window.classificarMaterial = async function(id, classificacao) {
  try {
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    if (!material) return;
    
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    let diasValidade = 30;
    if (classificacao === "semi_critico") diasValidade = 60;
    else if (classificacao === "nao_critico") diasValidade = 90;
    else if (classificacao === "critico") diasValidade = 30;
    
    if (classificacao !== "critico") {
      for (let catId in catalogo) {
        if (catalogo[catId].nome === material.descricao) {
          if (catalogo[catId].vidaUtilDias && catalogo[catId].vidaUtilDias > 90) {
            diasValidade = catalogo[catId].vidaUtilDias;
          }
          break;
        }
      }
    }
    
    const dataAtual = new Date();
    const dataValidade = new Date(dataAtual);
    dataValidade.setDate(dataValidade.getDate() + diasValidade);
    
    await update(ref(db, `materiais/${id}`), {
      status: classificacao,
      tipoMaterial: classificacao,
      classificacao: classificacao,
      dataValidade: dataValidade.toISOString(),
      dataValidadeFormatada: dataValidade.toLocaleDateString('pt-BR')
    });
    
  } catch (error) {
    console.error("Erro ao classificar material:", error);
  }
};

window.verHistorico = async (id) => {
    const fluxo = ["conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico", "critico", "armazenar", "esterilizar", "arsenal_nao_critico", "arsenal_critico"];
    const timeline = document.getElementById("timeline");
    timeline.innerHTML = "";
    
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    
    if (!material) {
        timeline.innerHTML = "<p>Material não encontrado</p>";
        return;
    }
    
    // 🔥 Se este material tem histórico combinado (fundido)
    if (material.historicoIds && material.historicoIds.length > 0) {
        timeline.innerHTML = "<h4>📜 Histórico Combinado (Materiais Fundidos):</h4>";
        
        // Buscar histórico de cada material original
        for (const originalId of material.historicoIds) {
            const historicoSnap = await get(ref(db, "historico/" + originalId));
            if (historicoSnap.exists()) {
                const historicoTitle = document.createElement("div");
                historicoTitle.className = "timeline-group-title";
                historicoTitle.innerHTML = `<strong>📦 Material Original ID: ${originalId.substring(0,8)}...</strong>`;
                historicoTitle.style.marginTop = "10px";
                historicoTitle.style.padding = "5px";
                historicoTitle.style.backgroundColor = "#e3f2fd";
                historicoTitle.style.borderRadius = "4px";
                timeline.appendChild(historicoTitle);
                
                const eventos = Object.values(historicoSnap.val()).sort((a, b) => a.timestamp - b.timestamp);
                let anterior = null;
                
                eventos.forEach(h => {
                    let alerta = "";
                    const posDe = fluxo.indexOf(h.de);
                    const posPara = fluxo.indexOf(h.para);
                    if (posPara < posDe) alerta = "⚠ Retrabalho detectado";
                    let tempo = "";
                    if (anterior) {
                        const diff = h.timestamp - anterior.timestamp;
                        const minutos = Math.floor(diff / 60000);
                        const horas = Math.floor(minutos / 60);
                        tempo = horas > 0 ? `⏱ ${horas}h ${minutos % 60}min` : `⏱ ${minutos} min`;
                    }
                    const item = document.createElement("div");
                    item.className = "timeline-item";
                    item.innerHTML = `
                        <div><strong>${h.de} → ${h.para}</strong></div>
                        <div>${tempo}</div>
                        ${alerta ? `<div class="alerta">${alerta}</div>` : ""}
                        <div class="timeline-data">${h.data}</div>
                        <div class="timeline-data">${h.usuario}</div>
                    `;
                    timeline.appendChild(item);
                    anterior = h;
                });
            }
        }
    } else {
        // Comportamento original para materiais normais
        const historicoSnap = await get(ref(db, "historico/" + id));
        
        if (!historicoSnap.exists()) {
            timeline.innerHTML = "<p>Sem histórico ainda</p>";
        } else {
            const eventos = Object.values(historicoSnap.val()).sort((a, b) => a.timestamp - b.timestamp);
            let anterior = null;
            eventos.forEach(h => {
                let alerta = "";
                const posDe = fluxo.indexOf(h.de);
                const posPara = fluxo.indexOf(h.para);
                if (posPara < posDe) alerta = "⚠ Retrabalho detectado";
                let tempo = "";
                if (anterior) {
                    const diff = h.timestamp - anterior.timestamp;
                    const minutos = Math.floor(diff / 60000);
                    const horas = Math.floor(minutos / 60);
                    tempo = horas > 0 ? `⏱ ${horas}h ${minutos % 60}min` : `⏱ ${minutos} min`;
                }
                const item = document.createElement("div");
                item.className = "timeline-item";
                item.innerHTML = `
                    <div><strong>${h.de} → ${h.para}</strong></div>
                    <div>${tempo}</div>
                    ${alerta ? `<div class="alerta">${alerta}</div>` : ""}
                    <div class="timeline-data">${h.data}</div>
                    <div class="timeline-data">${h.usuario}</div>
                `;
                timeline.appendChild(item);
                anterior = h;
            });
        }
    }
    
    document.getElementById("modalHistorico").style.display = "flex";
};

window.fecharHistorico = () => {
  document.getElementById("modalHistorico").style.display = "none";
};

// ==================== AVANÇAR COLUNA ====================
// ==================== AVANÇAR COLUNA ====================
window.avancarColuna = async function(statusAtual) {
  const snap = await get(ref(db, "materiais"));
  const dados = snap.val();
  if (!dados) return;
  
  // 🔥 VERIFICAR BLOQUEIO DEPOIS DE CARREGAR OS DADOS
  let temBloqueado = false;
  for (let id in dados) {
    if (dados[id].status === statusAtual) {
      const estaBloqueado = await verificarLoteBloqueado(id);
      if (estaBloqueado) {
        temBloqueado = true;
      }
    }
  }
  
  if (temBloqueado) {
    alert("❌ Existem materiais bloqueados nesta coluna. Não é possível avançar.");
    return;
  }

  let proximo;

  if (statusAtual === "conferencia") {
    proximo = "lavagem";
  } 
  else if (statusAtual === "lavagem") {
    proximo = "desinfeccao";
  }
  
  else if (statusAtual === "desinfeccao") {
  console.log("🎯 MOVENDO DA DESINFECÇÃO PARA CLASSIFICAÇÃO");
  
  const escolha = prompt("Classificação do material (RDC 15/2012):\n\n1 - Semi-crítico (60 dias)\n2 - Não crítico (90 dias)\n3 - Crítico (30 dias)");
  
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  let proximoStatus = null;
  let diasValidade = null;
  
  if (escolha === "1") {
    proximoStatus = "semi_critico";
    diasValidade = 60;
  } 
  else if (escolha === "2") {
    proximoStatus = "nao_critico";
    diasValidade = 90;
  } 
  else if (escolha === "3") {
    proximoStatus = "critico";
    diasValidade = 30;
  } 
  else {
    alert("Operação cancelada");
    return;
  }
  
  console.log(`📋 Classificação escolhida: ${proximoStatus} (${diasValidade} dias)`);
  
  let materiaisMovidos = 0;
  let movidos = [];
  
  for (let id in dados) {
    if (dados[id].status === statusAtual) {
      const material = dados[id];
      const qtd = material.quantidade || 1;
      
      console.log(`📦 Movendo: ${material.descricao} (${qtd} un) para ${proximoStatus}`);
      
      // Atualizar localização no estoque
      const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
      const catalogoTemp = catalogoSnapTemp.val() || {};
      let materialId = null;
      for (let catId in catalogoTemp) {
        if (catalogoTemp[catId].nome === material.descricao) {
          materialId = catId;
          break;
        }
      }
      
      if (materialId) {
        await transferirEstoque(materialId, "expurgo", "preparo", qtd);
        console.log(`✅ Estoque transferido: expurgo → preparo (${qtd} un)`);
      }
      
      // Atualizar validade
      let validadeDias = diasValidade;
      for (let catId in catalogo) {
        if (catalogo[catId].nome === material.descricao && catalogo[catId].vidaUtilDias) {
          validadeDias = catalogo[catId].vidaUtilDias;
          console.log(`📅 Validade personalizada: ${validadeDias} dias`);
          break;
        }
      }
      
      const dataAtual = new Date();
      const dataValidade = new Date(dataAtual);
      dataValidade.setDate(dataValidade.getDate() + validadeDias);
      
      await update(ref(db, `materiais/${id}`), {
        status: proximoStatus,
        tipoMaterial: proximoStatus,
        classificacao: proximoStatus,
        dataValidade: dataValidade.toISOString(),
        dataValidadeFormatada: dataValidade.toLocaleDateString('pt-BR')
      });
      
      console.log(`✅ Material movido: ${material.descricao} → ${proximoStatus}`);
      materiaisMovidos++;
      movidos.push(material.descricao);
    }
  }
  
  if (materiaisMovidos > 0) {
    console.log(`✅ ${materiaisMovidos} material(is) movido(s) para ${proximoStatus}`);
    console.log(`📋 Materiais movidos: ${movidos.join(", ")}`);
    
    // Forçar atualização da lista
    listarMateriais((materiais) => {
      renderizarLista(materiais, filtroAtualGlobal);
    });
  } else {
    console.log("⚠️ Nenhum material encontrado para mover");
  }
  
  return;
}
  
else if (statusAtual === "semi_critico" || statusAtual === "nao_critico") {
    console.log(`🎯 MOVENDO ${statusAtual} para ARSENAL NÃO-CRÍTICO (modo individual)`);
    
    let materiaisMovidos = 0;
    let erros = 0;
    
    // Processar cada material individualmente, sem agrupar
    for (let id in dados) {
        if (dados[id].status === statusAtual) {
            const material = dados[id];
            const qtd = material.quantidade || 1;
            const descricao = material.descricao;
            
            // 1. Gerar ou usar lote existente (se não tiver, cria um)
            let loteFinal = material.lote;
            if (!loteFinal || loteFinal === "SEM_LOTE") {
                loteFinal = await gerarLoteDataSequencial();
            }
            
            // 2. Atualizar o estoque: transferir de "preparo" para "arsenal_nao_critico"
            const catalogoSnapTemp = await get(ref(db, "materiais_cadastrados"));
            const catalogoTemp = catalogoSnapTemp.val() || {};
            let materialId = null;
            for (let catId in catalogoTemp) {
                if (catalogoTemp[catId].nome === descricao) {
                    materialId = catId;
                    break;
                }
            }
            if (materialId) {
                await transferirEstoque(materialId, "preparo", "arsenal_nao_critico", qtd);
            }
            
            // 3. Atualizar o próprio material (não criar novo!)
            await update(ref(db, `materiais/${id}`), {
                status: "arsenal_nao_critico",
                lote: loteFinal,
                dataEntradaArsenal: Date.now(),
                ultimaAtualizacao: Date.now()
            });
            
            // 4. Registrar histórico de movimentação (opcional, mas útil)
            const usuario = auth.currentUser?.email || "sistema";
            const agora = new Date();
            const dataFormatada = agora.toLocaleDateString("pt-BR") + ", " + agora.toLocaleTimeString("pt-BR");
            const historicoRef = ref(db, `historico/${id}`);
            await push(historicoRef, {
                de: statusAtual,
                para: "arsenal_nao_critico",
                data: dataFormatada,
                usuario: usuario,
                timestamp: Date.now(),
                observacao: "Movimentação em massa (individual)"
            });
            
            materiaisMovidos++;
            console.log(`✅ Material ${descricao} (${qtd} un) movido para arsenal não-crítico.`);
        }
    }
    
    if (materiaisMovidos > 0) {
        alert(`✅ ${materiaisMovidos} material(is) movido(s) para o Arsenal Não-Crítico!`);
    } else {
        alert("⚠️ Nenhum material foi movido.");
    }
    
    // Forçar atualização da lista
    listarMateriais((materiais) => renderizarLista(materiais, filtroAtualGlobal));
    return;
}

  else if (statusAtual === "critico") {
    // 🔥 NOVA FUNCIONALIDADE: Perguntar destino do material crítico
    const escolha = prompt(
        "🔴 MATERIAL CRÍTICO - ESCOLHA O DESTINO:\n\n" +
        "1 - Esterilizar (Enviar para ESTERILIZAÇÃO)\n" +
        "2 - Arsenal Crítico (Enviar direto para ARSENAL CRÍTICO)\n\n" +
        "Digite 1 ou 2:"
    );
    
    if (escolha === "1") {
        proximo = "esterilizar";
        console.log("✅ Materiais críticos serão enviados para ESTERILIZAÇÃO");
        
        let materiaisMovidos = 0;
        
        for (let id in dados) {
            if (dados[id].status === statusAtual) {
                if (!isAdmin && !isMovimentoPermitido(statusAtual, proximo)) {
                    console.log(`Movimento bloqueado: ${statusAtual} → ${proximo}`);
                    continue;
                }
                
                const material = dados[id];
                const novaLocalizacao = statusToLocalizacao[proximo] || "almoxarifado";
                const qtd = material.quantidade || 1;
                
                const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
                const catalogo = catalogoSnap.val() || {};
                let materialId = null;
                for (let catId in catalogo) {
                    if (catalogo[catId].nome === material.descricao) {
                        materialId = catId;
                        break;
                    }
                }
                
                if (materialId) {
                    const localAtual = statusToLocalizacao[statusAtual] || "almoxarifado";
                    if (localAtual !== novaLocalizacao) {
                        await transferirEstoque(materialId, localAtual, novaLocalizacao, qtd);
                    }
                }
                
                await atualizarStatus(id, proximo);
                materiaisMovidos++;
            }
        }
        
        if (materiaisMovidos > 0) {
            console.log(`✅ ${materiaisMovidos} material(is) movido(s) de ${statusAtual} para ${proximo}`);
            listarMateriais((materiais) => {
                renderizarLista(materiais, filtroAtualGlobal);
            });
        }
        return;
        
    } else if (escolha === "2") {
        // 🔥 ENVIAR DIRETO PARA ARSENAL CRÍTICO
        const loteInformado = prompt("🔢 INFORME O NÚMERO DO LOTE:\n\nDigite o número do lote para este material crítico (será enviado direto ao Arsenal):");
        
        if (!loteInformado) {
            alert("❌ Operação cancelada! Nenhum material foi movido.");
            return;
        }
        
        const dataAtual = new Date();
        const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
        const catalogo = catalogoSnap.val() || {};
        
        const gruposPorDescricao = {};
        
        for (let id in dados) {
            if (dados[id].status === statusAtual) {
                const descricao = dados[id].descricao;
                const qtd = dados[id].quantidade || 1;
                
                if (!gruposPorDescricao[descricao]) {
                    gruposPorDescricao[descricao] = {
                        ids: [],
                        quantidadeTotal: 0,
                        materiais: [],
                        descricao: descricao,
                        kitNome: dados[id].kitNome || null
                    };
                }
                
                gruposPorDescricao[descricao].ids.push(id);
                gruposPorDescricao[descricao].quantidadeTotal += qtd;
                gruposPorDescricao[descricao].materiais.push(dados[id]);
            }
        }
        
        let materiaisMovidos = 0;
        
        for (let descricao in gruposPorDescricao) {
            const grupo = gruposPorDescricao[descricao];
            
            // Buscar classificação e validade
            let diasValidade = 30;
            let classificacaoEncontrada = "critico";
            
            for (let catId in catalogo) {
                if (catalogo[catId].nome === descricao) {
                    classificacaoEncontrada = catalogo[catId].classificacao;
                    if (catalogo[catId].vidaUtilDias && catalogo[catId].vidaUtilDias > 90) {
                        diasValidade = catalogo[catId].vidaUtilDias;
                    } else {
                        if (classificacaoEncontrada === "critico") diasValidade = 30;
                        else if (classificacaoEncontrada === "semi_critico") diasValidade = 60;
                        else if (classificacaoEncontrada === "nao_critico") diasValidade = 90;
                    }
                    break;
                }
            }
            
            const dataValidade = new Date(dataAtual);
            dataValidade.setDate(dataValidade.getDate() + diasValidade);
            
            // 🔥 ATUALIZAR ESTOQUE: Transferir do Preparo para o Arsenal Crítico
            let materialId = null;
            for (let catId in catalogo) {
                if (catalogo[catId].nome === descricao) {
                    materialId = catId;
                    break;
                }
            }
            
            if (materialId) {
                await transferirEstoque(materialId, "preparo", "arsenal_critico", grupo.quantidadeTotal);
                console.log(`✅ Estoque atualizado: ${grupo.quantidadeTotal} de "${descricao}" do Preparo para Arsenal Crítico`);
            }
            
            // Deletar os materiais originais
            for (const id of grupo.ids) {
                await deletarMaterialSilencioso(id);
            }
            
            // Criar novo material no Arsenal Crítico
            const novoMaterialRef = push(ref(db, "materiais"));
            await set(novoMaterialRef, {
                lote: String(loteInformado),
                descricao: descricao,
                status: "arsenal_critico",
                quantidade: grupo.quantidadeTotal,
                kitNome: grupo.kitNome || null,
                classificacao: classificacaoEncontrada,
                tipoMaterial: classificacaoEncontrada,
                dataValidade: dataValidade.toISOString(),
                dataValidadeFormatada: dataValidade.toLocaleDateString('pt-BR'),
                loteBloqueado: false,
                dataCriacao: Date.now(),
                materiaisOriginais: grupo.ids,
                quantidadeOriginal: grupo.quantidadeTotal
            });
            
            materiaisMovidos += grupo.quantidadeTotal;
            console.log(`✅ ${grupo.quantidadeTotal} unidade(s) de "${descricao}" enviadas direto para Arsenal Crítico com lote ${loteInformado}`);
        }
        
        if (materiaisMovidos > 0) {
            alert(`✅ ${materiaisMovidos} unidade(s) movidas direto para o Arsenal Crítico, organizadas em ${Object.keys(gruposPorDescricao).length} lote(s) agrupados por tipo!`);
        } else {
            alert("⚠️ Nenhum material foi movido.");
        }
        return;
        
    } else {
        alert("❌ Opção inválida! Operação cancelada. Digite 1 para Esterilizar ou 2 para Arsenal Crítico.");
        return;
    }
}
  else if (statusAtual === "esterilizar") {
    const loteInformado = prompt("🔢 INFORME O NÚMERO DO LOTE:\n\nDigite o número do lote da esterilização para estes materiais:");
    if (!loteInformado) { 
        alert("❌ Operação cancelada! Nenhum material foi movido.");
        return; 
    }

    const dataAtual = new Date();
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    const gruposPorDescricao = {};
    
    for (let id in dados) {
        if (dados[id].status === statusAtual) {
            const descricao = dados[id].descricao;
            const qtd = dados[id].quantidade || 1;
            
            if (!gruposPorDescricao[descricao]) {
                gruposPorDescricao[descricao] = {
                    ids: [],
                    quantidadeTotal: 0,
                    materiais: [],
                    descricao: descricao,
                    kitNome: dados[id].kitNome || null
                };
            }
            
            gruposPorDescricao[descricao].ids.push(id);
            gruposPorDescricao[descricao].quantidadeTotal += qtd;
            gruposPorDescricao[descricao].materiais.push(dados[id]);
        }
    }
    
    let materiaisMovidos = 0;
    
    for (let descricao in gruposPorDescricao) {
        const grupo = gruposPorDescricao[descricao];
        
        let diasValidade = 30;
        let classificacaoEncontrada = "critico";
        
        for (let catId in catalogo) {
            if (catalogo[catId].nome === descricao) {
                classificacaoEncontrada = catalogo[catId].classificacao;
                if (catalogo[catId].vidaUtilDias && catalogo[catId].vidaUtilDias > 90) {
                    diasValidade = catalogo[catId].vidaUtilDias;
                } else {
                    if (classificacaoEncontrada === "critico") diasValidade = 30;
                    else if (classificacaoEncontrada === "semi_critico") diasValidade = 60;
                    else if (classificacaoEncontrada === "nao_critico") diasValidade = 90;
                }
                break;
            }
        }
        
        const dataValidade = new Date(dataAtual);
        dataValidade.setDate(dataValidade.getDate() + diasValidade);
        
        // 🔥 CORREÇÃO: Buscar materialId para atualizar o estoque
        let materialId = null;
        for (let catId in catalogo) {
            if (catalogo[catId].nome === descricao) {
                materialId = catId;
                break;
            }
        }
        
        // 🔥 ATUALIZAR ESTOQUE: Transferir da Organização para o Arsenal Crítico
        if (materialId) {
            await transferirEstoque(materialId, "organizacao", "arsenal_critico", grupo.quantidadeTotal);
            console.log(`✅ Estoque atualizado: ${grupo.quantidadeTotal} de "${descricao}" da Organização para Arsenal Crítico`);
        }
        
        // Deletar os materiais originais
        for (const id of grupo.ids) {
            await deletarMaterialSilencioso(id);
        }
        
        const novoMaterialRef = push(ref(db, "materiais"));
        await set(novoMaterialRef, {
            lote: String(loteInformado),
            descricao: descricao,
            status: "arsenal_critico",
            quantidade: grupo.quantidadeTotal,
            kitNome: grupo.kitNome || null,
            classificacao: classificacaoEncontrada,
            tipoMaterial: classificacaoEncontrada,
            dataValidade: dataValidade.toISOString(),
            dataValidadeFormatada: dataValidade.toLocaleDateString('pt-BR'),
            loteBloqueado: false,
            dataCriacao: Date.now(),
            materiaisOriginais: grupo.ids,
            quantidadeOriginal: grupo.quantidadeTotal
        });
        
        materiaisMovidos += grupo.quantidadeTotal;
        console.log(`✅ ${grupo.quantidadeTotal} unidade(s) de "${descricao}" agrupadas em UM lote: ${loteInformado}`);
    }
    
    if (materiaisMovidos > 0) {
        alert(`✅ ${materiaisMovidos} unidade(s) movidas para o Arsenal Crítico, organizadas em ${Object.keys(gruposPorDescricao).length} lote(s) agrupados por tipo!`);
    } else {
        alert("⚠️ Nenhum material foi movido.");
    }
    return;
}
  else if (statusAtual === "arsenal_nao_critico" || statusAtual === "arsenal_critico") {
    alert("✅ Material já está no Arsenal final!");
    return;
  }
  else {
    alert(`❌ Não sei como avançar de "${statusAtual}"`);
    return;
  }

  let materiaisMovidos = 0;
for (let id in dados) {
  if (dados[id].status === statusAtual) {
    if (!isAdmin && !isMovimentoPermitido(statusAtual, proximo)) {
      console.log(`Movimento bloqueado: ${statusAtual} → ${proximo} para material ${dados[id].descricao}`);
      continue;
    }
    
    // 🔥 ATUALIZAR LOCALIZAÇÃO NO ESTOQUE (APENAS ESTA CHAMADA)
    const material = dados[id];
    const novaLocalizacao = statusToLocalizacao[proximo] || "almoxarifado";
    const qtd = material.quantidade || 1;
    
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    let materialId = null;
    for (let catId in catalogo) {
      if (catalogo[catId].nome === material.descricao) {
        materialId = catId;
        break;
      }
    }
    
    if (materialId) {
      const localAtual = statusToLocalizacao[statusAtual] || "almoxarifado";
      // ✅ SÓ TRANSFERIR SE AS LOCALIZAÇÕES FOREM DIFERENTES
      if (localAtual !== novaLocalizacao) {
        await transferirEstoque(materialId, localAtual, novaLocalizacao, qtd);
      }
    }
    
    await atualizarStatus(id, proximo);
    materiaisMovidos++;
  }
}
// ❌ REMOVA QUALQUER CHAMADA EXTRA DE transferirEstoque AQUI FORA DO LOOP
  
  if (materiaisMovidos > 0) {
    console.log(`✅ ${materiaisMovidos} material(is) movido(s) de ${statusAtual} para ${proximo}`);
    listarMateriais((materiais) => {
      renderizarLista(materiais, filtroAtualGlobal);
    });
  }
};

function configurarEventos() {
  // ========== ELEMENTOS COMUNS (presentes em todas as páginas) ==========
  const logoutBtn = document.getElementById("logout");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      try {
        const user = auth.currentUser;
        if (user) await marcarOfflineInstantaneo(user.uid, user.email);
        await logout();
        window.location.href = "login.html";
      } catch (error) {
        console.error("Erro ao fazer logout:", error);
        alert("Erro ao sair. Tente novamente.");
      }
    });
  }

  const usuarioMenu = document.getElementById("usuarioMenu");
  const dropdown = document.getElementById("dropdownMenu");
  if (usuarioMenu && dropdown) {
    usuarioMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      dropdown.style.display = dropdown.style.display === "block" ? "none" : "block";
    });
    document.addEventListener("click", () => {
      dropdown.style.display = "none";
    });
  }

  // ========== ELEMENTOS DA PÁGINA DE FLUXO (CME) ==========
  const btnCadastrar = document.getElementById("btnCadastrar");
  if (btnCadastrar) {
    btnCadastrar.addEventListener("click", cadastrarMaterial);
  }

  const descricaoInput = document.getElementById("descricao");
  if (descricaoInput) {
    descricaoInput.addEventListener("keypress", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const btn = document.getElementById("btnCadastrar");
        if (btn) btn.click();
      }
    });
  }

  const quantidadeInput = document.getElementById("quantidade");
  if (quantidadeInput) {
    quantidadeInput.addEventListener("keypress", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const btn = document.getElementById("btnCadastrar");
        if (btn) btn.click();
      }
    });
  }

  const kitInput = document.getElementById("kitInput");
  if (kitInput) {
    kitInput.addEventListener("keypress", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const btn = document.getElementById("btnAdicionarKit");
        if (btn) btn.click();
      }
    });
  }

  const btnAdicionarKit = document.getElementById("btnAdicionarKit");
  if (btnAdicionarKit) {
    btnAdicionarKit.addEventListener("click", adicionarKit);
  }

  const btnFecharModalItem = document.getElementById("btnFecharModalItem");
  if (btnFecharModalItem) {
    btnFecharModalItem.addEventListener("click", () => {
      const modal = document.getElementById("modalSelecionarItem");
      if (modal) modal.style.display = "none";
    });
  }

  // ========== ELEMENTOS DA PÁGINA DE ESTOQUE (caso existam) ==========
  const btnRefreshEstoque = document.getElementById("btnRefreshEstoque");
  if (btnRefreshEstoque) {
    btnRefreshEstoque.addEventListener("click", () => {
      if (typeof forcarAtualizacao === "function") forcarAtualizacao();
    });
  }

  const filtroEstoque = document.getElementById("filtroEstoque");
  if (filtroEstoque) {
    filtroEstoque.addEventListener("input", () => {
      if (typeof aplicarFiltros === "function") aplicarFiltros();
    });
  }

  const filtroLocalizacao = document.getElementById("filtroLocalizacao");
  if (filtroLocalizacao) {
    filtroLocalizacao.addEventListener("change", () => {
      if (typeof aplicarFiltros === "function") aplicarFiltros();
    });
  }

  const filtroStatusEstoque = document.getElementById("filtroStatusEstoque");
  if (filtroStatusEstoque) {
    filtroStatusEstoque.addEventListener("change", () => {
      if (typeof aplicarFiltros === "function") aplicarFiltros();
    });
  }

  const filtroQuantidade = document.getElementById("filtroQuantidade");
  if (filtroQuantidade) {
    filtroQuantidade.addEventListener("change", () => {
      if (typeof aplicarFiltros === "function") aplicarFiltros();
    });
  }

  const filtroSetor = document.getElementById("filtroSetor");
  if (filtroSetor) {
    filtroSetor.addEventListener("change", () => {
      if (typeof aplicarFiltros === "function") aplicarFiltros();
    });
  }

  const btnLimparFiltrosEstoque = document.getElementById("btnLimparFiltrosEstoque");
  if (btnLimparFiltrosEstoque) {
    btnLimparFiltrosEstoque.addEventListener("click", () => {
      const filtroEstoque = document.getElementById("filtroEstoque");
      const filtroLocalizacao = document.getElementById("filtroLocalizacao");
      const filtroStatusEstoque = document.getElementById("filtroStatusEstoque");
      const filtroQuantidade = document.getElementById("filtroQuantidade");
      const filtroSetor = document.getElementById("filtroSetor");
      if (filtroEstoque) filtroEstoque.value = "";
      if (filtroLocalizacao) filtroLocalizacao.value = "";
      if (filtroStatusEstoque) filtroStatusEstoque.value = "";
      if (filtroQuantidade) filtroQuantidade.value = "todos";
      if (filtroSetor) filtroSetor.value = "";
      if (typeof aplicarFiltros === "function") aplicarFiltros();
    });
  }

  // Elementos que podem estar comentados no HTML – mantenha comentados ou com verificação
  // const btnRelatorio = document.getElementById("btnRelatorio");
  // if (btnRelatorio) btnRelatorio.addEventListener("click", async () => { ... });
}

// ==================== INICIALIZAÇÃO ====================
function desabilitarEOcultar() {
  const pesquisa = document.getElementById("pesquisa");
  if (pesquisa) {
    pesquisa.disabled = false;
    pesquisa.style.display = 'flex';
  }
}

function atualizarBotoesAvancar() {
  const colunasSemAvanco = [];
  colunasSemAvanco.forEach(id => {
    const coluna = document.getElementById(id);
    if (coluna) {
      const btn = coluna.querySelector("button");
      if (btn) {
        btn.disabled = false;
        btn.style.display = "inline-block";
      }
    }
  });
}

function init() {
  configurarEventos();
  
  // 🔥 Configurar autocomplete (sem preCarregarDados)
  setTimeout(() => {
    setupAutocomplete(document.getElementById("descricao"), "material");
    setupAutocomplete(document.getElementById("kitInput"), "kit");
  }, 100);

  // Adicione isso dentro da função init(), ANTES do onAuthStateChanged

// Botão temporário para corrigir estoque (apenas para admin)
// if (isAdmin) {
//   const botaoCorrigir = document.createElement("button");
//   botaoCorrigir.textContent = "🔧 CORRIGIR ESTOQUE";
//   botaoCorrigir.style.cssText = `
//     position: fixed;
//     bottom: 20px;
//     right: 20px;
//     z-index: 9999;
//     background: #dc3545;
//     color: white;
//     border: none;
//     padding: 12px 20px;
//     border-radius: 8px;
//     font-weight: bold;
//     cursor: pointer;
//     box-shadow: 0 2px 10px rgba(0,0,0,0.3);
//   `;
  
//   botaoCorrigir.onclick = async () => {
//     if (confirm("⚠️ ATENÇÃO! Isso vai recalcular TODO o estoque baseado nos materiais do fluxo.\n\nDeseja continuar?")) {
//       await corrigirEstoqueCompleto();
//     }
//   };
  
//   document.body.appendChild(botaoCorrigir);
// }
  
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

    iniciarPresencaGlobal(user.uid, user.email);

    const snap = await get(ref(db, `usuarios/${user.uid}`));
    let dados = snap.val();

    if (!dados) {
      dados = {
        email: user.email,
        area: "conferencia",
        permissao: "usuario",
        ativo: true
      };
      await set(ref(db, `usuarios/${user.uid}`), dados);
    }

    // 🔥 PRIORIDADE: área salva na sessão (escolhida no login)
    let areaSessao = sessionStorage.getItem('areaTrabalho');
    console.log(`🔍 [main.js] Área na sessão: ${areaSessao}`);

    if (areaSessao && ['expurgo', 'preparo', 'organizacao'].includes(areaSessao)) {
        areaUsuario = areaSessao;
        console.log(`✅ [main.js] Área definida pela SESSÃO: ${areaUsuario}`);
    } else {
        areaUsuario = dados.area || 'expurgo';
        console.log(`⚠️ [main.js] Área definida pelo BANCO (fallback): ${areaUsuario}`);
    }

    permissaoUsuario = dados.permissao || "usuario";
    const nomeSpan = document.getElementById("nomeUsuario");
    nomeSpan.textContent = dados.nome || dados.email;
    isAdmin = permissaoUsuario === "admin";

    aplicarPermissoes(areaUsuario, isAdmin);
    controlarAcessoCadastro();
    controlarAcessoKits();

    const btnUsuarios = document.getElementById("btnUsuarios");
    if (isAdmin && btnUsuarios) {
      btnUsuarios.style.display = "inline-block";
    }
    if (btnUsuarios) {
      btnUsuarios.addEventListener("click", () => window.location.href = "usuarios.html");
    }

    listarMateriais((materiais) => {
      renderizarLista(materiais);
    });

    const avatarAreaIcon = {
      conferencia: "📋", lavagem: "🧼", desinfeccao: "🧴",
      semi_critico: "🟡", nao_critico: "🟢", critico: "🔴",
      armazenar: "📦", esterilizar: "🔥", arsenal_nao_critico: "📦", arsenal_critico: "🔴"
    };

    const avatar = avatarAreaIcon[dados.area] || "👤";
    const info = document.getElementById("infoUsuario");
    info.innerHTML = `
      <div style="font-weight:bold;font-size:16px;">
        ${avatar} ${dados.nome || "Sem nome"} (${dados.email})
      </div>
      <div>🏥 Área: ${dados.area}</div>
      <div>🔑 Permissão: ${permissaoUsuario}</div>
      <div>${dados.ativo === false ? '❌ Usuário Inativo' : '✅ Usuário Ativo'}</div>
    `;

    const campoPesquisa = document.getElementById("pesquisa");
    campoPesquisa.addEventListener("input", () => {
      const filtro = campoPesquisa.value.toLowerCase();
      listarMateriais((dados) => renderizarLista(dados, filtro));
    });
  });

  desabilitarEOcultar();
  atualizarBotoesAvancar();
}

// ==================== FUNÇÕES DE SELEÇÃO MÚLTIPLA ====================

function limparSelecao() {
  document.querySelectorAll(".material-selecionado").forEach(el => {
    el.classList.remove("material-selecionado");
  });
  selecionados.clear();
  ultimoSelecionado = null;
  atualizarContadorSelecionados();
}

function atualizarContadorSelecionados() {
  const total = selecionados.size;
  let indicador = document.getElementById("contadorSelecionados");
  if (!indicador) {
    indicador = document.createElement("div");
    indicador.id = "contadorSelecionados";
    indicador.style.cssText = `
      position: fixed;
      bottom: 20px;
      left: 20px;
      background: #1976d2;
      color: white;
      padding: 8px 16px;
      border-radius: 20px;
      font-size: 12px;
      font-weight: bold;
      z-index: 1000;
      box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    `;
    document.body.appendChild(indicador);
  }
  
  if (total > 0) {
    indicador.innerHTML = `✅ ${total} material(is) selecionado(s) | Pressione Ctrl para selecionar múltiplos | Arraste para mover todos`;
    indicador.style.display = "block";
  } else {
    indicador.innerHTML = `💡 Pressione Ctrl para selecionar múltiplos materiais`;
    indicador.style.display = "block";
  }
  
  if (total === 0) {
    setTimeout(() => {
      if (selecionados.size === 0) {
        indicador.style.display = "none";
      }
    }, 3000);
  }
}

function selecionarIntervalo(idAtual) {
  const materiaisVisiveis = [];
  document.querySelectorAll(".material[data-id]").forEach(el => {
    materiaisVisiveis.push(el.getAttribute("data-id"));
  });
  
  const indexAtual = materiaisVisiveis.indexOf(idAtual);
  const indexAnterior = materiaisVisiveis.indexOf(ultimoSelecionado);
  
  if (indexAtual !== -1 && indexAnterior !== -1) {
    const inicio = Math.min(indexAtual, indexAnterior);
    const fim = Math.max(indexAtual, indexAnterior);
    
    for (let i = inicio; i <= fim; i++) {
      const id = materiaisVisiveis[i];
      if (!selecionados.has(id)) {
        selecionados.add(id);
        const elemento = document.querySelector(`.material[data-id="${id}"]`);
        if (elemento) elemento.classList.add("material-selecionado");
      }
    }
    ultimoSelecionado = idAtual;
    atualizarContadorSelecionados();
  }
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    limparSelecao();
  }
});

// ==================== DIAGNÓSTICO DE CONSISTÊNCIA ====================
async function diagnosticarInconsistencias() {
  console.log("🔍 === DIAGNÓSTICO DE CONSISTÊNCIA ===");
  
  try {
    // 1. Buscar todos os materiais do fluxo
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    // 2. Buscar todos os materiais do catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    // 3. Buscar estoque
    const estoqueSnap = await get(ref(db, "estoque"));
    const estoque = estoqueSnap.val() || {};
    
    console.log("📊 MATERIAIS NO FLUXO:");
    let totalFluxo = 0;
    let porStatus = {
      conferencia: 0, lavagem: 0, desinfeccao: 0,
      semi_critico: 0, nao_critico: 0, critico: 0,
      esterilizar: 0, arsenal_nao_critico: 0, arsenal_critico: 0
    };
    
    for (let id in materiais) {
      const m = materiais[id];
      const qtd = m.quantidade || 1;
      const status = m.status || "conferencia";
      totalFluxo += qtd;
      
      if (porStatus[status] !== undefined) {
        porStatus[status] += qtd;
      }
      
      console.log(`   📦 ${m.descricao} | Status: ${status} | Qtd: ${qtd} | ID: ${id.substring(0, 8)}...`);
    }
    
    console.log(`\n📊 TOTAL NO FLUXO: ${totalFluxo}`);
    console.log("📊 POR STATUS:", porStatus);
    
    // 4. Verificar estoque
    console.log("\n📊 ESTOQUE POR LOCALIZAÇÃO:");
    let totalEstoque = 0;
    let porLocal = {
      almoxarifado: 0, expurgo: 0, preparo: 0, 
      organizacao: 0, arsenal_nao_critico: 0, arsenal_critico: 0
    };
    
    for (let id in estoque) {
      const e = estoque[id];
      if (e.quantidadePorLocal) {
        for (let local in e.quantidadePorLocal) {
          porLocal[local] = (porLocal[local] || 0) + (e.quantidadePorLocal[local] || 0);
          totalEstoque += (e.quantidadePorLocal[local] || 0);
        }
      }
    }
    
    console.log("   Almoxarifado:", porLocal.almoxarifado);
    console.log("   Expurgo:", porLocal.expurgo);
    console.log("   Preparo:", porLocal.preparo);
    console.log("   Organização:", porLocal.organizacao);
    console.log("   Arsenal Não-Crítico:", porLocal.arsenal_nao_critico);
    console.log("   Arsenal Crítico:", porLocal.arsenal_critico);
    console.log(`\n📊 TOTAL NO ESTOQUE: ${totalEstoque}`);
    
    // 5. Verificar discrepâncias
    console.log("\n⚠️ DISCREPÂNCIAS:");
    
    // Verificar se o estoque de preparo corresponde aos status semi_critico + nao_critico + critico
    const totalPreparoFluxo = porStatus.semi_critico + porStatus.nao_critico + porStatus.critico;
    if (totalPreparoFluxo !== porLocal.preparo) {
      console.log(`   ❌ Preparo: Fluxo tem ${totalPreparoFluxo}, Estoque tem ${porLocal.preparo} (diferença: ${totalPreparoFluxo - porLocal.preparo})`);
    }
    
    // Verificar expurgo
    const totalExpurgoFluxo = porStatus.conferencia + porStatus.lavagem + porStatus.desinfeccao;
    if (totalExpurgoFluxo !== porLocal.expurgo) {
      console.log(`   ❌ Expurgo: Fluxo tem ${totalExpurgoFluxo}, Estoque tem ${porLocal.expurgo} (diferença: ${totalExpurgoFluxo - porLocal.expurgo})`);
    }
    
    // Verificar arsenal não crítico
    if (porStatus.arsenal_nao_critico !== porLocal.arsenal_nao_critico) {
      console.log(`   ❌ Arsenal Não-Crítico: Fluxo tem ${porStatus.arsenal_nao_critico}, Estoque tem ${porLocal.arsenal_nao_critico} (diferença: ${porStatus.arsenal_nao_critico - porLocal.arsenal_nao_critico})`);
    }
    
    // Verificar arsenal crítico
    if (porStatus.arsenal_critico !== porLocal.arsenal_critico) {
      console.log(`   ❌ Arsenal Crítico: Fluxo tem ${porStatus.arsenal_critico}, Estoque tem ${porLocal.arsenal_critico} (diferença: ${porStatus.arsenal_critico - porLocal.arsenal_critico})`);
    }
    
    // 6. Verificar materiais "órfãos" no fluxo (sem correspondência no catálogo)
    console.log("\n🔍 MATERIAIS SEM CATÁLOGO:");
    for (let id in materiais) {
      const m = materiais[id];
      let encontrado = false;
      for (let catId in catalogo) {
        if (catalogo[catId].nome === m.descricao) {
          encontrado = true;
          break;
        }
      }
      if (!encontrado) {
        console.log(`   ⚠️ Material sem catálogo: ${m.descricao} (ID: ${id.substring(0, 8)}...)`);
      }
    }
    
    // 7. Verificar materiais com status inválido
    console.log("\n🔍 STATUS INVÁLIDOS:");
    const statusValidos = ["conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico", "critico", "esterilizar", "arsenal_nao_critico", "arsenal_critico"];
    for (let id in materiais) {
      const m = materiais[id];
      if (!statusValidos.includes(m.status)) {
        console.log(`   ⚠️ Status inválido: ${m.status} para material ${m.descricao}`);
      }
    }
    
    return { totalFluxo, totalEstoque, porStatus, porLocal };
    
  } catch (error) {
    console.error("Erro no diagnóstico:", error);
  }
}

// Adicionar ao window para executar no console
window.diagnosticarInconsistencias = diagnosticarInconsistencias;

// ==================== CORRIGIR DISCREPÂNCIAS ====================
async function corrigirDiscrepancias() {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem corrigir discrepâncias!");
    return;
  }
  
  if (!confirm("⚠️ ATENÇÃO! Isso vai corrigir inconsistências entre fluxo e estoque.\n\nDeseja continuar?")) {
    return;
  }
  
  console.log("🔧 Iniciando correção de discrepâncias...");
  
  try {
    // Buscar todos os materiais do fluxo
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    // Buscar catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    // Mapear nome do material para ID do catálogo
    const nomeToId = {};
    for (let id in catalogo) {
      if (catalogo[id].nome) {
        nomeToId[catalogo[id].nome] = id;
      }
    }
    
    // Resetar contadores do estoque para ZERO
    for (let materialId in nomeToId) {
      const estoqueRef = ref(db, `estoque/${nomeToId[materialId]}`);
      const estoqueSnap = await get(estoqueRef);
      if (estoqueSnap.exists()) {
        await update(estoqueRef, {
          quantidadePorLocal: {
            almoxarifado: 0,
            expurgo: 0,
            preparo: 0,
            organizacao: 0,
            arsenal_critico: 0,
            arsenal_nao_critico: 0
          },
          quantidadeTotal: 0,
          ultimaAtualizacao: Date.now()
        });
      }
    }
    
    console.log("✅ Estoque zerado. Agora recalculando...");
    
    // Recalcular baseado nos materiais do fluxo
    let totalRecalculado = 0;
    for (let id in materiais) {
      const material = materiais[id];
      const quantidade = material.quantidade || 1;
      const status = material.status || "conferencia";
      const localizacao = statusToLocalizacao[status] || "almoxarifado";
      const materialId = nomeToId[material.descricao];
      
      if (materialId) {
        const estoqueRef = ref(db, `estoque/${materialId}`);
        const snap = await get(estoqueRef);
        const estoque = snap.val();
        
        if (estoque) {
          const qtdPorLocal = estoque.quantidadePorLocal || {
            almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0, 
            arsenal_critico: 0, arsenal_nao_critico: 0
          };
          
          qtdPorLocal[localizacao] = (qtdPorLocal[localizacao] || 0) + quantidade;
          const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
          
          await update(estoqueRef, {
            quantidadePorLocal: qtdPorLocal,
            quantidadeTotal: novoTotal,
            ultimaAtualizacao: Date.now()
          });
          
          totalRecalculado += quantidade;
        }
      }
    }
    
    console.log(`✅ Correção concluída! Total recalculado: ${totalRecalculado}`);
    alert(`✅ Estoque corrigido! Total de materiais no fluxo: ${totalRecalculado}\n\nRecarregue a página para ver as mudanças.`);
    
    // Recarregar a página para atualizar a view
    setTimeout(() => location.reload(), 2000);
    
  } catch (error) {
    console.error("Erro na correção:", error);
    alert("❌ Erro ao corrigir discrepâncias");
  }
}

window.corrigirDiscrepancias = corrigirDiscrepancias;

init();
renderizarListaRef = renderizarLista;

// ==================== BOTÃO DE CORREÇÃO DE ESTOQUE ====================
async function corrigirEstoqueCompleto() {
  console.log("🔧 Iniciando correção completa...");
  
  if (!confirm("⚠️ ATENÇÃO! Isso vai recalcular TODO o estoque baseado nos materiais do fluxo.\n\nDeseja continuar?")) {
    return;
  }
  
  try {
    // 1. Buscar todos os materiais do fluxo
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    // 2. Buscar catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    // 3. Mapear nome para ID
    const nomeToId = {};
    for (let id in catalogo) {
      if (catalogo[id].nome) {
        nomeToId[catalogo[id].nome] = id;
      }
    }
    
    // 4. Mapeamento status -> localização
    const statusToLocal = {
      "conferencia": "expurgo",
      "lavagem": "expurgo",
      "desinfeccao": "expurgo",
      "semi_critico": "preparo",
      "nao_critico": "preparo",
      "critico": "preparo",
      "esterilizar": "organizacao",
      "armazenar": "organizacao",
      "arsenal_nao_critico": "arsenal_nao_critico",
      "arsenal_critico": "arsenal_critico"
    };
    
    let contagem = {
      almoxarifado: 0,
      expurgo: 0,
      preparo: 0,
      organizacao: 0,
      arsenal_critico: 0,
      arsenal_nao_critico: 0
    };
    
    // Primeiro, zerar todos os estoques
    console.log("📦 Zerando estoque...");
    for (let materialId in nomeToId) {
      const estoqueRef = ref(db, `estoque/${nomeToId[materialId]}`);
      const estoqueSnap = await get(estoqueRef);
      if (estoqueSnap.exists()) {
        await update(estoqueRef, {
          quantidadeTotal: 0,
          quantidadePorLocal: {
            almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
            arsenal_critico: 0, arsenal_nao_critico: 0
          },
          ultimaAtualizacao: Date.now()
        });
      }
    }
    
    // Depois, recalcular baseado no fluxo
    console.log("🔄 Recalculando estoque a partir do fluxo...");
    for (let id in materiais) {
      const m = materiais[id];
      const qtd = m.quantidade || 1;
      let status = m.status || "conferencia";
      if (status === "armazenar") status = "organizacao";
      
      const local = statusToLocal[status] || "almoxarifado";
      const materialId = nomeToId[m.descricao];
      
      if (materialId) {
        const estoqueRef = ref(db, `estoque/${materialId}`);
        const snap = await get(estoqueRef);
        const estoque = snap.val();
        
        if (estoque) {
          const qtdPorLocal = estoque.quantidadePorLocal || {
            almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
            arsenal_critico: 0, arsenal_nao_critico: 0
          };
          
          qtdPorLocal[local] = (qtdPorLocal[local] || 0) + qtd;
          const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
          
          await update(estoqueRef, {
            quantidadePorLocal: qtdPorLocal,
            quantidadeTotal: novoTotal,
            ultimaAtualizacao: Date.now()
          });
          
          contagem[local] += qtd;
          console.log(`   ✅ ${m.descricao} → ${local} +${qtd}`);
        }
      } else {
        console.warn(`   ⚠️ Material sem catálogo: ${m.descricao}`);
      }
    }
    
    const totalGeral = Object.values(contagem).reduce((a,b) => a+b, 0);
    
    alert(`✅ CORREÇÃO CONCLUÍDA!\n\n📊 NOVO ESTOQUE:\n🏠 Almoxarifado: ${contagem.almoxarifado}\n🧼 Expurgo: ${contagem.expurgo}\n⚕️ Preparo: ${contagem.preparo}\n📦 Organização: ${contagem.organizacao}\n📦 Arsenal Não-Crítico: ${contagem.arsenal_nao_critico}\n🔴 Arsenal Crítico: ${contagem.arsenal_critico}\n\n📊 TOTAL: ${totalGeral}\n\nA página será recarregada.`);
    
    setTimeout(() => location.reload(), 2000);
    
  } catch (error) {
    console.error("Erro na correção:", error);
    alert("❌ Erro ao corrigir estoque. Verifique o console.");
  }
}

// ==================== LIMPAR ESTOQUE DE MATERIAIS ÓRFÃOS ====================
async function limparEstoqueOrfao() {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem limpar estoque órfão!");
    return;
  }
  
  if (!confirm("⚠️ ATENÇÃO! Isso vai remover do estoque todos os materiais que não existem mais no fluxo.\n\nDeseja continuar?")) {
    return;
  }
  
  console.log("🔧 Limpando estoque de materiais órfãos...");
  
  try {
    // Buscar todos os materiais do fluxo
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    // Buscar catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    // Criar mapa de materiais ativos no fluxo por nome
    const materiaisAtivos = {};
    for (let id in materiais) {
      const m = materiais[id];
      const nome = m.descricao;
      const qtd = m.quantidade || 1;
      const status = m.status || "conferencia";
      const localizacao = statusToLocalizacao[status] || "almoxarifado";
      
      if (!materiaisAtivos[nome]) {
        materiaisAtivos[nome] = { quantidade: 0, localizacao: localizacao };
      }
      materiaisAtivos[nome].quantidade += qtd;
    }
    
    // Para cada material no catálogo, sincronizar o estoque
    let removidos = 0;
    for (let materialId in catalogo) {
      const material = catalogo[materialId];
      const nome = material.nome;
      
      const estoqueRef = ref(db, `estoque/${materialId}`);
      const snap = await get(estoqueRef);
      const estoque = snap.val();
      
      if (estoque && materiaisAtivos[nome]) {
        // Material existe no fluxo - sincronizar
        const qtdEsperada = materiaisAtivos[nome].quantidade;
        const localEsperada = materiaisAtivos[nome].localizacao;
        
        const qtdPorLocal = {
          almoxarifado: 0,
          expurgo: 0,
          preparo: 0,
          organizacao: 0,
          arsenal_critico: 0,
          arsenal_nao_critico: 0
        };
        
        qtdPorLocal[localEsperada] = qtdEsperada;
        
        await update(estoqueRef, {
          quantidadePorLocal: qtdPorLocal,
          quantidadeTotal: qtdEsperada,
          ultimaAtualizacao: Date.now()
        });
        
        console.log(`✅ Sincronizado: ${nome} → ${localEsperada}: ${qtdEsperada}`);
        
      } else if (estoque && !materiaisAtivos[nome]) {
        // Material não existe no fluxo - zerar estoque
        const qtdPorLocal = {
          almoxarifado: 0,
          expurgo: 0,
          preparo: 0,
          organizacao: 0,
          arsenal_critico: 0,
          arsenal_nao_critico: 0
        };
        
        await update(estoqueRef, {
          quantidadePorLocal: qtdPorLocal,
          quantidadeTotal: 0,
          ultimaAtualizacao: Date.now()
        });
        
        console.log(`🗑️ Estoque zerado: ${nome} (não encontrado no fluxo)`);
        removidos++;
      }
    }
    
    alert(`✅ Limpeza concluída! ${removidos} material(is) tiveram o estoque zerado.`);
    console.log(`✅ ${removidos} materiais órfãos removidos do estoque`);
    
  } catch (error) {
    console.error("Erro ao limpar estoque:", error);
    alert("❌ Erro ao limpar estoque");
  }
}

window.limparEstoqueOrfao = limparEstoqueOrfao;

// Adicionar botão de sincronização (apenas admin)
function adicionarBotaoSincronizacao() {
  if (!isAdmin) return;
  
  const btnSync = document.createElement("button");
  btnSync.textContent = "🔄 SINCRONIZAR ESTOQUE";
  btnSync.style.cssText = `
    position: fixed;
    bottom: 20px;
    left: 20px;
    z-index: 9999;
    background: #28a745;
    color: white;
    border: none;
    padding: 10px 15px;
    border-radius: 8px;
    font-weight: bold;
    cursor: pointer;
    box-shadow: 0 2px 10px rgba(0,0,0,0.3);
    font-size: 12px;
  `;
  
  btnSync.onclick = async () => {
    const { sincronizarEstoqueComFluxo } = await import('./crud.js');
    await sincronizarEstoqueComFluxo();
  };
  
  document.body.appendChild(btnSync);
}

// ==================== USAR E REINTEGRAR MATERIAL ====================
async function usarEReintegrarMaterial(id, localizacaoOrigem) {
  try {
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    if (!material) {
      alert("❌ Material não encontrado!");
      return false;
    }
    
    const quantidade = material.quantidade || 1;
    const descricao = material.descricao;
    const statusAtual = material.status || "conferencia";
    
    // Verificar se está no arsenal
    if (statusAtual !== "arsenal_nao_critico" && statusAtual !== "arsenal_critico") {
      alert("❌ Apenas materiais no Arsenal podem ser usados!");
      return false;
    }
    
    const confirmar = confirm(
      `📤 USAR E REINTEGRAR MATERIAL\n\n` +
      `📦 Material: ${descricao}\n` +
      `🔢 Quantidade: ${quantidade}\n` +
      `📍 Origem: ${statusAtual === "arsenal_nao_critico" ? "Arsenal Não-Crítico" : "Arsenal Crítico"}\n` +
      `🎯 Destino: Conferência (início do fluxo)\n\n` +
      `✅ O material será removido do arsenal, registrado como EM USO e reiniciado no fluxo.\n\n` +
      `Deseja continuar?`
    );
    
    if (!confirmar) return false;
    
    // 1. Buscar ID do material no catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    let materialId = null;
    for (let catId in catalogo) {
      if (catalogo[catId].nome === descricao) {
        materialId = catId;
        break;
      }
    }
    
    // 2. Remover do estoque (arsenal)
    if (materialId) {
      const localizacao = statusAtual === "arsenal_nao_critico" ? "arsenal_nao_critico" : "arsenal_critico";
      await removerMaterialDoEstoque(materialId, quantidade, localizacao);
      console.log(`✅ Estoque: -${quantidade} de ${descricao} do ${localizacao}`);
    }
    
    // 3. Registrar no histórico com tipo "uso_clinico"
    const user = auth.currentUser;
    const historicoRef = ref(db, `historico/${id}`);
    const agora = new Date();
    const dataFormatada = agora.toLocaleDateString("pt-BR") + ", " + agora.toLocaleTimeString("pt-BR");
    
    await push(historicoRef, {
      de: statusAtual,
      para: "conferencia (reintegração por uso)",
      data: dataFormatada,
      usuario: user ? user.email : "desconhecido",
      timestamp: Date.now(),
      tipo: "uso_clinico",
      observacao: "Material utilizado em procedimento e reintegrado ao fluxo"
    });
    
    // 4. Mover para CONFERENCIA (início do fluxo)
    await update(ref(db, `materiais/${id}`), {
      status: "conferencia",
      ultimoUso: dataFormatada,
      usuarioUltimoUso: user ? user.email : "sistema",
      statusAnterior: statusAtual
    });
    
    // 5. Adicionar ao expurgo (estoque)
    if (materialId) {
      await atualizarLocalizacaoEstoque(materialId, "expurgo", quantidade, "entrada");
      console.log(`✅ Estoque: +${quantidade} de ${descricao} no Expurgo`);
    }
    
    alert(`✅ Material "${descricao}" utilizado e reintegrado ao fluxo!\n\n📍 Novo status: Conferência\n🔄 O material será reprocessado.`);
    
    // Atualizar a lista
    listarMateriais((materiais) => {
      renderizarLista(materiais, filtroAtualGlobal);
    });
    
    return true;
    
  } catch (error) {
    console.error("Erro ao usar e reintegrar:", error);
    alert("❌ Erro ao processar. Tente novamente.");
    return false;
  }
}

// Reintegrar lote inteiro
async function usarEReintegrarLote(lote, grupo) {
  try {
    if (!grupo || !grupo.materiais || grupo.materiais.length === 0) {
      alert("❌ Nenhum material encontrado neste lote!");
      return false;
    }
    
    const quantidadeTotal = grupo.quantidadeTotal || 1;
    const primeiraDescricao = grupo.materiais[0]?.descricao || "Material";
    const statusAtual = grupo.materiais[0]?.status || "arsenal_nao_critico";
    
    const confirmar = confirm(
      `📤 USAR E REINTEGRAR LOTE COMPLETO\n\n` +
      `📦 Lote: ${lote}\n` +
      `📝 Material: ${primeiraDescricao}\n` +
      `🔢 Quantidade total: ${quantidadeTotal}\n` +
      `📍 Origem: ${statusAtual === "arsenal_nao_critico" ? "Arsenal Não-Crítico" : "Arsenal Crítico"}\n` +
      `🎯 Destino: Conferência\n\n` +
      `⚠️ Todo o lote será reintegrado ao fluxo!\n\n` +
      `Deseja continuar?`
    );
    
    if (!confirmar) return false;
    
    let reintegrados = 0;
    
    for (const material of grupo.materiais) {
      const sucesso = await usarEReintegrarMaterial(material.id, statusAtual);
      if (sucesso) reintegrados++;
    }
    
    alert(`✅ ${reintegrados} material(is) utilizados e reintegrados ao fluxo!`);
    
    listarMateriais((materiais) => {
      renderizarLista(materiais, filtroAtualGlobal);
    });
    
    return true;
    
  } catch (error) {
    console.error("Erro ao reintegrar lote:", error);
    alert("❌ Erro ao processar lote");
    return false;
  }
}

// ==================== REINTEGRAR LOTE COMPLETO ====================
async function reintegrarLote(lote, grupo) {
  try {
    if (!grupo || !grupo.materiais || grupo.materiais.length === 0) {
      alert("❌ Nenhum material encontrado neste lote!");
      return false;
    }
    
    const quantidadeTotal = grupo.quantidadeTotal || 1;
    const primeiraDescricao = grupo.materiais[0]?.descricao || "Material";
    const statusAtual = grupo.materiais[0]?.status || "arsenal_nao_critico";
    
    const confirmar = confirm(
      `📤 REINTEGRAR LOTE COMPLETO AO FLUXO\n\n` +
      `📦 Lote: ${lote}\n` +
      `📝 Material: ${primeiraDescricao}\n` +
      `🔢 Quantidade total: ${quantidadeTotal}\n` +
      `📍 Origem: ${statusAtual === "arsenal_nao_critico" ? "Arsenal Não-Crítico" : "Arsenal Crítico"}\n` +
      `🎯 Destino: Conferência (início do fluxo)\n\n` +
      `⚠️ Isso vai reintegrar TODOS os materiais deste lote!\n\n` +
      `Deseja continuar?`
    );
    
    if (!confirmar) return false;
    
    let reintegrados = 0;
    
    for (const material of grupo.materiais) {
      const sucesso = await reintegrarMaterial(material.id, statusAtual);
      if (sucesso) reintegrados++;
    }
    
    alert(`✅ ${reintegrados} material(is) reintegrados ao fluxo!`);
    
    // Atualizar a lista
    listarMateriais((materiais) => {
      renderizarLista(materiais, filtroAtualGlobal);
    });
    
    return true;
    
  } catch (error) {
    console.error("Erro ao reintegrar lote:", error);
    alert("❌ Erro ao reintegrar lote");
    return false;
  }
}

// ==================== MARCAR MATERIAL COMO EM USO (COM SETOR) ====================
async function marcarComoEmUso(id, localizacaoOrigem) {
  const estaBloqueado = await verificarLoteBloqueado(id);
  if (estaBloqueado) {
    alert("❌ Não é possível marcar como EM USO. O lote está bloqueado!");
    return false;
  }
  
  try {
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    if (!material) {
      alert("❌ Material não encontrado!");
      return false;
    }
    
    const quantidade = material.quantidade || 1;
    const descricao = material.descricao;
    const statusAtual = material.status || "conferencia";
    const lote = material.lote || "N/A";
    
    if (statusAtual !== "arsenal_nao_critico" && statusAtual !== "arsenal_critico") {
      alert("❌ Apenas materiais no Arsenal podem ser marcados como EM USO!");
      return false;
    }
    
    // 🔥 NOVO: Mostrar modal para selecionar setor
    return new Promise(async (resolve) => {
      mostrarModalSetorClinico(
        {
          descricao: descricao,
          quantidade: quantidade,
          origem: statusAtual,
          lote: lote
        },
        async (setorSigla, setorNome) => {
          if (!setorSigla) {
            alert("❌ Operação cancelada!");
            resolve(false);
            return;
          }
          
          const confirmar = confirm(
            `📤 MARCAR COMO EM USO\n\n` +
            `📦 Material: ${descricao}\n` +
            `🔢 Quantidade: ${quantidade}\n` +
            `📍 Origem: ${statusAtual === "arsenal_nao_critico" ? "Arsenal Não-Crítico" : "Arsenal Crítico"}\n` +
            `🏥 Destino: ${setorSigla} - ${setorNome}\n\n` +
            `⚠️ O material ficará reservado em "EM USO" até ser reintegrado.\n\n` +
            `Deseja continuar?`
          );
          
          if (!confirmar) {
            resolve(false);
            return;
          }
          
          try {
            // 1. Buscar ID no catálogo
            const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
            const catalogo = catalogoSnap.val() || {};
            let materialId = null;
            for (let catId in catalogo) {
              if (catalogo[catId].nome === descricao) {
                materialId = catId;
                break;
              }
            }
            
            // 2. Transferir do arsenal para EM_USO no estoque
            if (materialId) {
              const localizacao = statusAtual === "arsenal_nao_critico" ? "arsenal_nao_critico" : "arsenal_critico";
              await transferirEstoque(materialId, localizacao, "em_uso", quantidade);
              console.log(`✅ Estoque: ${quantidade} de ${descricao} transferido para EM USO`);
            }
            
            // 3. Registrar no histórico com informações do setor
            const user = auth.currentUser;
            const historicoRef = ref(db, `historico/${id}`);
            const agora = new Date();
            const dataFormatada = agora.toLocaleDateString("pt-BR") + ", " + agora.toLocaleTimeString("pt-BR");
            
            await push(historicoRef, {
              de: statusAtual,
              para: "em_uso",
              data: dataFormatada,
              usuario: user ? user.email : "desconhecido",
              timestamp: Date.now(),
              tipo: "uso_clinico",
              setor: setorSigla,
              setorNome: setorNome,
              observacao: `Material enviado para ${setorSigla} - ${setorNome}`
            });
            
            // 4. Atualizar status do material
            await update(ref(db, `materiais/${id}`), {
              status: "em_uso",
              dataEmUso: Date.now(),
              usuarioEmUso: user ? user.email : "sistema",
              statusAnterior: statusAtual,
              setorDestino: setorSigla,
              setorDestinoNome: setorNome
            });
            
            alert(`✅ Material "${descricao}" marcado como EM USO!\n📍 Destino: ${setorSigla} - ${setorNome}\n🔄 Aguardando reintegração ao Expurgo.`);
            
            // Atualizar a lista
            listarMateriais((materiais) => {
              renderizarLista(materiais, filtroAtualGlobal);
            });
            
            resolve(true);
            
          } catch (error) {
            console.error("Erro ao marcar como EM USO:", error);
            alert("❌ Erro ao processar. Tente novamente.");
            resolve(false);
          }
        }
      );
    });
    
  } catch (error) {
    console.error("Erro ao marcar como EM USO:", error);
    alert("❌ Erro ao processar. Tente novamente.");
    return false;
  }
}

// ==================== FUNÇÕES PARA GERENCIAR "EM USO" ====================

// Verificar disponibilidade de material EM USO
async function verificarDisponibilidadeEmUso(materialNome, quantidadeSolicitada) {
  try {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    let materialId = null;
    for (let id in catalogo) {
      if (catalogo[id].nome === materialNome) {
        materialId = id;
        break;
      }
    }
    
    if (!materialId) {
      return { disponivel: false, quantidadeDisponivel: 0, materialId: null };
    }
    
    const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
    const estoque = estoqueSnap.val();
    
    if (!estoque) {
      return { disponivel: false, quantidadeDisponivel: 0, materialId: materialId };
    }
    
    // Verificar a quantidade na localização "em_uso"
    const quantidadeEmUso = estoque.quantidadePorLocal?.em_uso || 0;
    const disponivel = quantidadeEmUso >= quantidadeSolicitada;
    
    console.log(`🔍 Verificando EM USO para ${materialNome}: ${quantidadeEmUso} disponível, solicitado ${quantidadeSolicitada}`);
    
    return {
      disponivel: disponivel,
      quantidadeDisponivel: quantidadeEmUso,
      materialId: materialId
    };
    
  } catch (error) {
    console.error("Erro ao verificar EM USO:", error);
    return { disponivel: false, quantidadeDisponivel: 0, materialId: null };
  }
}

// Usar material que está EM USO (transferir do "em_uso" para o fluxo)
async function usarMaterialEmUso(materialNome, quantidade) {
  try {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    let materialId = null;
    for (let id in catalogo) {
      if (catalogo[id].nome === materialNome) {
        materialId = id;
        break;
      }
    }
    
    if (!materialId) {
      alert("❌ Material não encontrado no catálogo!");
      return false;
    }
    
    // Transferir de EM_USO para EXPURGO no estoque
    await transferirEstoque(materialId, "em_uso", "expurgo", quantidade);
    console.log(`✅ Estoque: ${quantidade} de ${materialNome} transferido de EM USO para EXPURGO`);
    
    // Buscar materiais EM USO no fluxo
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    let quantidadeRestante = quantidade;
    let materiaisUsados = [];
    
    for (let id in materiais) {
      if (quantidadeRestante <= 0) break;
      
      const m = materiais[id];
      if (m.descricao === materialNome && m.status === "em_uso") {
        const qtdMaterial = m.quantidade || 1;
        materiaisUsados.push({ id, qtd: qtdMaterial, descricao: m.descricao });
        
        if (qtdMaterial <= quantidadeRestante) {
          // Usar o material inteiro
          await update(ref(db, `materiais/${id}`), { 
            status: "conferencia",
            dataReintegracao: Date.now(),
            observacao: "Retirado da reserva EM USO"
          });
          quantidadeRestante -= qtdMaterial;
          console.log(`✅ Material ${m.descricao} (${qtdMaterial} un) movido de EM USO para CONFERENCIA`);
        } else {
          // Dividir o material (usar parte)
          await update(ref(db, `materiais/${id}`), { 
            quantidade: qtdMaterial - quantidadeRestante 
          });
          
          const novoMaterialRef = push(ref(db, "materiais"));
          await set(novoMaterialRef, {
            lote: `${m.lote}_PARCIAL_${Date.now()}`,
            descricao: m.descricao,
            status: "conferencia",
            quantidade: quantidadeRestante,
            dataCriacao: Date.now(),
            origem: "em_uso",
            observacao: "Parcial retirada da reserva EM USO"
          });
          quantidadeRestante = 0;
          console.log(`✅ ${quantidadeRestante} un de ${m.descricao} movido de EM USO para CONFERENCIA (parcial)`);
        }
      }
    }
    
    if (materiaisUsados.length === 0) {
      // Se não encontrou materiais EM USO no fluxo, criar um novo
      const novoMaterialRef = push(ref(db, "materiais"));
      await set(novoMaterialRef, {
        lote: `EMUSO_${Date.now()}`,
        descricao: materialNome,
        status: "conferencia",
        quantidade: quantidade,
        dataCriacao: Date.now(),
        origem: "reserva_em_uso",
        observacao: "Material retirado da reserva EM USO"
      });
      console.log(`✅ Novo registro criado para ${quantidade} un de ${materialNome} (não havia no fluxo)`);
    }
    
    alert(`✅ ${quantidade} unidade(s) de "${materialNome}" retiradas da reserva EM USO e enviadas para CONFERÊNCIA!`);
    return true;
    
  } catch (error) {
    console.error("Erro ao usar material EM USO:", error);
    alert("❌ Erro ao processar material EM USO");
    return false;
  }
}

// ==================== FUNÇÃO CORRIGIDA: EXCLUIR MATERIAL COM ESTOQUE ====================
async function excluirMaterialComEstoque(id) {
  try {
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    if (!material) return false;
    
    const quantidade = material.quantidade || 1;
    const descricao = material.descricao;
    const statusAtual = material.status || "conferencia";
    
    // Mapear status para localização no estoque
    const statusToLocal = {
      "conferencia": "expurgo",
      "lavagem": "expurgo",
      "desinfeccao": "expurgo",
      "semi_critico": "preparo",
      "nao_critico": "preparo",
      "critico": "preparo",
      "esterilizar": "organizacao",
      "armazenar": "organizacao",
      "arsenal_nao_critico": "arsenal_nao_critico",
      "arsenal_critico": "arsenal_critico",
      "em_uso": "em_uso"
    };
    
    const localizacao = statusToLocal[statusAtual] || "almoxarifado";
    
    console.log(`🗑️ EXCLUINDO: "${descricao}" - ${quantidade} un, local: ${localizacao}, status: ${statusAtual}`);
    
    // Buscar ID do material no catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    let materialId = null;
    for (let catId in catalogo) {
      if (catalogo[catId].nome === descricao) {
        materialId = catId;
        break;
      }
    }
    
    // Remover do estoque se existir
    if (materialId) {
      const removido = await removerQuantidadeEspecificaEstoque(materialId, quantidade, localizacao);
      console.log(`📊 Resultado da remoção do estoque: ${removido ? "SUCESSO" : "FALHA"}`);
    } else {
      console.warn(`⚠️ Material sem catálogo: ${descricao}`);
    }
    
    // Remover do fluxo
    await deletarMaterialSilencioso(id);
    console.log(`✅ Material removido do fluxo: ${descricao}`);
    
    return true;
    
  } catch (error) {
    console.error("Erro ao excluir material com estoque:", error);
    return false;
  }
}

// ==================== FUNÇÃO CORRIGIDA: EXCLUIR LOTE COMPLETO ====================
async function excluirLoteCompleto(lote, grupo) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem excluir lotes!");
    return false;
  }
  
  if (!grupo || !grupo.materiais || grupo.materiais.length === 0) {
    alert("❌ Nenhum material encontrado neste lote!");
    return false;
  }
  
  const quantidadeTotal = grupo.quantidadeTotal || 1;
  const primeiraDescricao = grupo.materiais[0]?.descricao || "Material";
  
  const confirmar = confirm(
    `⚠️ EXCLUIR LOTE COMPLETO ⚠️\n\n` +
    `📦 Lote: ${lote}\n` +
    `📝 Material: ${primeiraDescricao}\n` +
    `🔢 Quantidade total: ${quantidadeTotal}\n\n` +
    `⚠️ Isso vai REMOVER do estoque e do fluxo!\n\n` +
    `Esta ação NÃO pode ser desfeita!\n\n` +
    `Deseja continuar?`
  );
  
  if (!confirmar) return false;
  
  let excluidos = 0;
  
  for (const material of grupo.materiais) {
    const sucesso = await excluirMaterialComEstoque(material.id);
    if (sucesso) excluidos++;
  }
  
  alert(`✅ ${excluidos} material(is) removidos do fluxo e estoque!`);
  
  // Atualizar a lista
  listarMateriais((materiais) => {
    renderizarLista(materiais, filtroAtualGlobal);
  });
  
  return true;
}

// ==================== FUNÇÃO CORRIGIDA: SUBTRAIR MATERIAL ====================
async function subtrairMaterialComEstoque(grupo, descricao, localizacaoAtual) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem subtrair materiais!");
    return false;
  }
  
  if (grupo.quantidadeTotal <= 1) {
    // Remover completamente
    const confirmar = confirm(`⚠️ Remover TODOS os "${descricao}" do fluxo e estoque?\n\nQuantidade: ${grupo.quantidadeTotal}\nLocalização: ${localizacaoAtual}`);
    if (!confirmar) return false;
    
    for (const material of grupo.materiais) {
      await excluirMaterialComEstoque(material.id);
    }
    alert(`✅ Todos os "${descricao}" removidos!`);
  } else {
    // Subtrair apenas 1 unidade
    let qtdParaRemover = 1;
    for (const material of grupo.materiais) {
      if (qtdParaRemover <= 0) break;
      
      const qtdAtual = material.quantidade || 1;
      const descricaoMaterial = material.descricao;
      const statusAtual = material.status || "conferencia";
      
      const statusToLocal = {
        "conferencia": "expurgo", "lavagem": "expurgo", "desinfeccao": "expurgo",
        "semi_critico": "preparo", "nao_critico": "preparo", "critico": "preparo",
        "esterilizar": "organizacao", "arsenal_nao_critico": "arsenal_nao_critico",
        "arsenal_critico": "arsenal_critico", "em_uso": "em_uso"
      };
      const localEstoque = statusToLocal[statusAtual] || "almoxarifado";
      
      // Buscar ID no catálogo
      const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
      const catalogo = catalogoSnap.val() || {};
      let materialId = null;
      for (let catId in catalogo) {
        if (catalogo[catId].nome === descricaoMaterial) {
          materialId = catId;
          break;
        }
      }
      
      if (qtdAtual <= qtdParaRemover) {
        // Remover o material inteiro
        if (materialId) {
          await removerMaterialDoEstoque(materialId, qtdAtual, localEstoque);
        }
        await deletarMaterialSilencioso(material.id);
        qtdParaRemover -= qtdAtual;
      } else {
        // Reduzir quantidade
        if (materialId) {
          await removerMaterialDoEstoque(materialId, qtdParaRemover, localEstoque);
        }
        await update(ref(db, `materiais/${material.id}`), { 
          quantidade: qtdAtual - qtdParaRemover 
        });
        qtdParaRemover = 0;
      }
    }
    alert(`✅ Subtraído 1 de "${descricao}".`);
  }
  
  // Atualizar a lista
  listarMateriais((materiais) => {
    renderizarLista(materiais, filtroAtualGlobal);
  });
}

// ==================== FUNÇÃO PARA SINCRONIZAR ESTOQUE COMPLETO ====================
async function sincronizarEstoqueCompleto() {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem sincronizar o estoque!");
    return;
  }
  
  if (!confirm("⚠️ ATENÇÃO! Isso vai recalcular TODO o estoque baseado nos materiais do fluxo.\n\nMateriais que não existem mais no fluxo serão removidos do estoque.\n\nDeseja continuar?")) {
    return;
  }
  
  console.log("🔄 Iniciando sincronização completa...");
  
  try {
    // 1. Buscar todos os materiais do fluxo
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    // 2. Buscar catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    // 3. Mapear status para localização
    const statusToLocal = {
      "conferencia": "expurgo",
      "lavagem": "expurgo",
      "desinfeccao": "expurgo",
      "semi_critico": "preparo",
      "nao_critico": "preparo",
      "critico": "preparo",
      "esterilizar": "organizacao",
      "armazenar": "organizacao",
      "arsenal_nao_critico": "arsenal_nao_critico",
      "arsenal_critico": "arsenal_critico",
      "em_uso": "em_uso"
    };
    
    // 4. Calcular quantidade por material por localização baseada no fluxo
    const novoEstoque = {};
    
    for (let id in materiais) {
      const m = materiais[id];
      const nome = m.descricao;
      const qtd = m.quantidade || 1;
      const status = m.status || "conferencia";
      const local = statusToLocal[status] || "almoxarifado";
      
      // Buscar ID do catálogo
      let materialId = null;
      for (let catId in catalogo) {
        if (catalogo[catId].nome === nome) {
          materialId = catId;
          break;
        }
      }
      
      if (!materialId) {
        console.warn(`⚠️ Material sem catálogo: ${nome}`);
        continue;
      }
      
      if (!novoEstoque[materialId]) {
        novoEstoque[materialId] = {
          nome: nome,
          classificacao: catalogo[materialId]?.classificacao || "nao_critico",
          quantidadePorLocal: {
            almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
            arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
          }
        };
      }
      
      novoEstoque[materialId].quantidadePorLocal[local] += qtd;
    }
    
    // 5. Aplicar ao Firebase
    let totalAtualizado = 0;
    for (let materialId in novoEstoque) {
      const item = novoEstoque[materialId];
      const quantidadeTotal = Object.values(item.quantidadePorLocal).reduce((sum, q) => sum + q, 0);
      
      await update(ref(db, `estoque/${materialId}`), {
        quantidadePorLocal: item.quantidadePorLocal,
        quantidadeTotal: quantidadeTotal,
        ultimaAtualizacao: Date.now(),
        nome: item.nome,
        classificacao: item.classificacao
      });
      
      totalAtualizado += quantidadeTotal;
      console.log(`✅ Sincronizado: ${item.nome} → Total: ${quantidadeTotal}`);
    }
    
    // 6. Zerar estoque de materiais que não existem mais no fluxo
    const estoqueSnap = await get(ref(db, "estoque"));
    const estoque = estoqueSnap.val() || {};
    
    let zerados = 0;
    for (let materialId in estoque) {
      if (!novoEstoque[materialId]) {
        const qtdPorLocalZerado = {
          almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
          arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
        };
        
        await update(ref(db, `estoque/${materialId}`), {
          quantidadePorLocal: qtdPorLocalZerado,
          quantidadeTotal: 0,
          ultimaAtualizacao: Date.now()
        });
        zerados++;
        console.log(`🗑️ Estoque zerado para material ID: ${materialId} (não encontrado no fluxo)`);
      }
    }
    
    alert(`✅ Sincronização concluída!\n\n📊 Total no estoque: ${totalAtualizado}\n🗑️ Materiais zerados: ${zerados}\n\nA página será recarregada.`);
    
    // Recarregar a página
    setTimeout(() => location.reload(), 2000);
    
  } catch (error) {
    console.error("Erro na sincronização:", error);
    alert("❌ Erro ao sincronizar estoque. Verifique o console.");
  }
}

// ==================== ADICIONAR BOTÃO DE SINCRONIZAÇÃO ====================
function adicionarBotaoSincronizacaoFluxo() {
  const btnSync = document.createElement("button");
  btnSync.textContent = "🔄 SINCRONIZAR (Fluxo → Estoque)";
  btnSync.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    z-index: 9999;
    background: #17a2b8;
    color: white;
    border: none;
    padding: 10px 15px;
    border-radius: 8px;
    font-weight: bold;
    cursor: pointer;
    box-shadow: 0 2px 10px rgba(0,0,0,0.3);
    font-size: 12px;
  `;
  
  btnSync.onclick = sincronizarEstoqueCompleto;
  
  // Só adicionar se for admin
  if (isAdmin) {
    document.body.appendChild(btnSync);
  }
}

// ==================== FUNÇÃO UNIFICADA: EXCLUIR KIT COMPLETO ====================
async function excluirKitCompletoUnificado(kitGroupId, kitNome) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem excluir kits!");
    return false;
  }
  
  if (!kitGroupId && !kitNome) {
    alert("❌ ID do kit não encontrado!");
    return false;
  }
  
  try {
    // Buscar materiais do kit
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    // Buscar catálogo
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    // Mapear nome para ID do catálogo
    const nomeToId = {};
    for (let catId in catalogo) {
      if (catalogo[catId].nome) {
        nomeToId[catalogo[catId].nome.toLowerCase()] = catId;
      }
    }
    
    // Coletar todos os materiais do kit
    const materiaisDoKit = [];
    let quantidadeTotal = 0;
    
    for (let id in materiais) {
      const m = materiais[id];
      if (m.kitGroupId === kitGroupId || (m.kitNome && m.kitNome === kitNome)) {
        materiaisDoKit.push({
          id: id,
          descricao: m.descricao,
          quantidade: m.quantidade || 1,
          status: m.status || "conferencia"
        });
        quantidadeTotal += (m.quantidade || 1);
      }
    }
    
    if (materiaisDoKit.length === 0) {
      alert(`❌ Nenhum material do kit "${kitNome}" foi encontrado.`);
      return false;
    }
    
    const confirmar = confirm(
      `⚠️ ATENÇÃO! EXCLUSÃO COMPLETA DO KIT ⚠️\n\n` +
      `🎯 Kit: ${kitNome}\n` +
      `📦 ID do grupo: ${kitGroupId}\n` +
      `🔢 Total de materiais: ${materiaisDoKit.length} registro(s)\n` +
      `📊 Quantidade total: ${quantidadeTotal} unidade(s)\n\n` +
      `⚠️ Isso vai excluir TODOS os materiais deste kit do fluxo e do estoque!\n\n` +
      `Esta ação NÃO pode ser desfeita!\n\n` +
      `Deseja continuar?`
    );
    
    if (!confirmar) return false;
    
    let excluidos = 0;
    let totalRemovidoEstoque = 0;
    
    // Mapeamento status -> localização
    const statusToLocal = {
      "conferencia": "expurgo",
      "lavagem": "expurgo",
      "desinfeccao": "expurgo",
      "semi_critico": "preparo",
      "nao_critico": "preparo",
      "critico": "preparo",
      "esterilizar": "organizacao",
      "arsenal_nao_critico": "arsenal_nao_critico",
      "arsenal_critico": "arsenal_critico",
      "em_uso": "em_uso"
    };
    
    // REMOVER DO ESTOQUE PRIMEIRO (para cada material individualmente)
    for (const material of materiaisDoKit) {
      const localizacao = statusToLocal[material.status] || "almoxarifado";
      const materialId = nomeToId[material.descricao.toLowerCase()];
      
      if (materialId) {
        // Usar a função removerQuantidadeEspecificaEstoque
        await removerQuantidadeEspecificaEstoque(materialId, material.quantidade, localizacao);
        totalRemovidoEstoque += material.quantidade;
        console.log(`✅ Estoque: -${material.quantidade} de "${material.descricao}" do ${localizacao}`);
      } else {
        console.warn(`⚠️ Material sem catálogo: ${material.descricao}`);
      }
    }
    
    // Pequeno delay para garantir que as operações de estoque terminaram
    await new Promise(resolve => setTimeout(resolve, 200));
    
    // DEPOIS REMOVER DO FLUXO
    for (const material of materiaisDoKit) {
      await deletarMaterialSilencioso(material.id);
      excluidos++;
    }
    
    alert(`✅ KIT "${kitNome}" EXCLUÍDO!\n📦 ${excluidos} material(is) removido(s)\n📊 Total removido do estoque: ${totalRemovidoEstoque} unidade(s)`);
    
    // Atualizar a lista
    listarMateriais((materiais) => {
      renderizarLista(materiais, filtroAtualGlobal);
    });
    
    return true;
    
  } catch (error) {
    console.error("Erro ao excluir kit:", error);
    alert("❌ Erro ao excluir kit. Verifique o console.");
    return false;
  }
}

// ==================== FORÇAR ATUALIZAÇÃO DO ESTOQUE ====================
async function forcarAtualizacaoEstoque() {
  console.log("🔄 Forçando atualização do estoque...");
  try {
    const estoqueSnap = await get(ref(db, "estoque"));
    dadosEstoque = estoqueSnap.val() || {};
    console.log(`✅ Estoque forçado: ${Object.keys(dadosEstoque).length} materiais`);
    
    // Se estiver na página de estoque, atualizar a view
    if (typeof aplicarFiltros === 'function') {
      aplicarFiltros();
    }
  } catch (error) {
    console.error("Erro ao forçar atualização:", error);
  }
}

// ==================== DIAGNÓSTICO EM TEMPO REAL ====================
async function diagnosticarEstoque(materialNome) {
  console.log(`\n🔍 DIAGNÓSTICO PARA: ${materialNome}`);
  
  // Buscar materiais no fluxo
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  
  let totalNoFluxo = 0;
  let statusNoFluxo = {};
  
  for (let id in materiais) {
    const m = materiais[id];
    if (m.descricao && m.descricao.toLowerCase() === materialNome.toLowerCase()) {
      const qtd = m.quantidade || 1;
      const status = m.status || "conferencia";
      totalNoFluxo += qtd;
      statusNoFluxo[status] = (statusNoFluxo[status] || 0) + qtd;
      console.log(`   📦 Fluxo: ${m.descricao} | ${status} | ${qtd} un`);
    }
  }
  
  // Buscar estoque
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  let materialId = null;
  for (let catId in catalogo) {
    if (catalogo[catId].nome && catalogo[catId].nome.toLowerCase() === materialNome.toLowerCase()) {
      materialId = catId;
      break;
    }
  }
  
  if (materialId) {
    const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
    const estoque = estoqueSnap.val();
    
    if (estoque) {
      console.log(`\n📊 ESTOQUE ATUAL:`);
      console.log(`   Expurgo: ${estoque.quantidadePorLocal?.expurgo || 0}`);
      console.log(`   Preparo: ${estoque.quantidadePorLocal?.preparo || 0}`);
      console.log(`   Organização: ${estoque.quantidadePorLocal?.organizacao || 0}`);
      console.log(`   TOTAL: ${estoque.quantidadeTotal || 0}`);
    }
  }
  
  console.log(`\n📊 TOTAL NO FLUXO: ${totalNoFluxo}`);
  
  if (totalNoFluxo !== (estoque?.quantidadeTotal || 0)) {
    console.log(`⚠️ INCONSISTÊNCIA: Fluxo tem ${totalNoFluxo}, Estoque tem ${estoque?.quantidadeTotal || 0}`);
  } else {
    console.log(`✅ CONSISTENTE: Fluxo e Estoque têm ${totalNoFluxo}`);
  }
  
  return { totalNoFluxo, estoque: estoque?.quantidadeTotal || 0 };
}

// ==================== DIAGNÓSTICO DE KIT ====================
async function diagnosticarKit(kitNome) {
  console.log(`\n🔍 DIAGNÓSTICO DO KIT: ${kitNome}`);
  
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  
  // Agrupar materiais do kit
  const materiaisDoKit = {};
  let totalUnidades = 0;
  
  for (let id in materiais) {
    const m = materiais[id];
    if (m.kitNome && m.kitNome === kitNome) {
      const chave = `${m.descricao}_${m.status}`;
      if (!materiaisDoKit[chave]) {
        materiaisDoKit[chave] = {
          descricao: m.descricao,
          quantidade: 0,
          status: m.status,
          ids: []
        };
      }
      materiaisDoKit[chave].quantidade += (m.quantidade || 1);
      materiaisDoKit[chave].ids.push(id);
      totalUnidades += (m.quantidade || 1);
    }
  }
  
  console.log(`\n📊 MATERIAIS DO KIT:`);
  for (const item of Object.values(materiaisDoKit)) {
    console.log(`   📦 ${item.descricao}: ${item.quantidade} un (status: ${item.status})`);
  }
  console.log(`\n📊 TOTAL DE UNIDADES NO FLUXO: ${totalUnidades}`);
  
  // Verificar estoque
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  for (const item of Object.values(materiaisDoKit)) {
    let materialId = null;
    for (let catId in catalogo) {
      if (catalogo[catId].nome === item.descricao) {
        materialId = catId;
        break;
      }
    }
    
    if (materialId) {
      const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
      const estoque = estoqueSnap.val();
      
      if (estoque) {
        const statusToLocal = {
          "conferencia": "expurgo", "lavagem": "expurgo", "desinfeccao": "expurgo",
          "semi_critico": "preparo", "nao_critico": "preparo", "critico": "preparo",
          "esterilizar": "organizacao"
        };
        const localizacao = statusToLocal[item.status] || "almoxarifado";
        const qtdEstoque = estoque.quantidadePorLocal?.[localizacao] || 0;
        
        console.log(`   📍 ${item.descricao} em ${localizacao}: ${qtdEstoque} un (esperado: ${item.quantidade})`);
        
        if (qtdEstoque !== item.quantidade) {
          console.log(`   ⚠️ INCONSISTÊNCIA!`);
        }
      }
    }
  }
  
  return materiaisDoKit;
}

// ==================== DIAGNÓSTICO DE EXCLUSÃO ====================
async function diagnosticarExclusao(materialNome) {
  console.log(`\n🔍 DIAGNÓSTICO DE EXCLUSÃO PARA: ${materialNome}`);
  
  // 1. Verificar materiais no fluxo
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  
  let totalNoFluxo = 0;
  let ids = [];
  for (let id in materiais) {
    const m = materiais[id];
    if (m.descricao && m.descricao.toLowerCase() === materialNome.toLowerCase()) {
      totalNoFluxo += (m.quantidade || 1);
      ids.push(id);
      console.log(`   📦 ID: ${id.substring(0,8)}... | Status: ${m.status} | Qtd: ${m.quantidade || 1}`);
    }
  }
  console.log(`📊 Total no fluxo: ${totalNoFluxo} unidades em ${ids.length} registros`);
  
  // 2. Verificar estoque
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  let materialId = null;
  for (let catId in catalogo) {
    if (catalogo[catId].nome && catalogo[catId].nome.toLowerCase() === materialNome.toLowerCase()) {
      materialId = catId;
      break;
    }
  }
  
  if (materialId) {
    const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
    const estoque = estoqueSnap.val();
    if (estoque) {
      console.log(`\n📊 ESTOQUE:`);
      console.log(`   Expurgo: ${estoque.quantidadePorLocal?.expurgo || 0}`);
      console.log(`   Preparo: ${estoque.quantidadePorLocal?.preparo || 0}`);
      console.log(`   Organização: ${estoque.quantidadePorLocal?.organizacao || 0}`);
      console.log(`   TOTAL: ${estoque.quantidadeTotal || 0}`);
    }
  }
  
  return { totalNoFluxo, ids };
}

// ==================== CADASTRAR MATERIAL (VERSÃO COMPLETA COM ESTOQUE) ====================
async function cadastrarMaterialCompleto() {
  const descricaoInput = document.getElementById("descricao");
  const qtdInput = document.getElementById("quantidade");
  const descricao = descricaoInput.value.trim();
  const qtdNova = parseInt(qtdInput.value) || 1;

  console.log("=== CADASTRANDO MATERIAL (COM ESTOQUE) ===");
  console.log("Descrição:", descricao);
  console.log("Quantidade:", qtdNova);

  if (!descricao) {
    alert("Digite a descrição do material!");
    return;
  }

  if (qtdNova < 1) {
    alert("A quantidade deve ser pelo menos 1!");
    return;
  }

  // 1. Verificar se o material existe no catálogo
  const materiaisCatalogo = await carregarMateriaisDoCatalogo();
  const materialExiste = materiaisCatalogo.some(m => m.toLowerCase() === descricao.toLowerCase());
  
  if (!materialExiste) {
    if (confirm(`⚠️ Material "${descricao}" não encontrado no catálogo!\n\nDeseja cadastrá-lo primeiro no catálogo?`)) {
      window.location.href = "materiais_cadastro.html";
    }
    return;
  }

  // 2. Buscar ID do material no catálogo
  const { db } = await import('./firebase.js');
  const { get, ref, push, set } = await import('https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js');
  
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  
  let catalogoId = null;
  for (let id in catalogo) {
    if (catalogo[id].nome === descricao) {
      catalogoId = id;
      break;
    }
  }
  
  // 3. Verificar/ Criar estoque se não existir
  const estoqueRef = ref(db, `estoque/${catalogoId}`);
  let estoqueSnap = await get(estoqueRef);
  let estoque = estoqueSnap.val();
  
  if (!estoque) {
    console.log("📦 Criando entrada no estoque...");
    await set(estoqueRef, {
      nome: descricao,
      classificacao: catalogo[catalogoId]?.classificacao || "nao_critico",
      quantidadeTotal: 0,
      quantidadePorLocal: {
        almoxarifado: 0,
        expurgo: 0,
        preparo: 0,
        organizacao: 0,
        arsenal_critico: 0,
        arsenal_nao_critico: 0,
        em_uso: 0
      },
      estoqueMinimo: 10,
      pontoPedido: 20,
      ultimaAtualizacao: Date.now(),
      dataCriacao: Date.now()
    });
    estoque = { quantidadeTotal: 0, quantidadePorLocal: { almoxarifado: 0 } };
  }
  
  // 4. Verificar se tem estoque disponível
  const quantidadeDisponivel = estoque.quantidadeTotal || 0;
  console.log(`📊 Estoque disponível: ${quantidadeDisponivel} unidades`);
  
  if (quantidadeDisponivel < qtdNova) {
    if (isAdmin) {
      const adicionar = confirm(`❌ Estoque insuficiente!\n\nDisponível: ${quantidadeDisponivel}\nNecessário: ${qtdNova}\n\nDeseja adicionar ${qtdNova} unidades ao estoque?`);
      if (!adicionar) {
        return;
      }
      // Adicionar ao estoque
      const qtdPorLocal = estoque.quantidadePorLocal || { almoxarifado: 0 };
      qtdPorLocal.almoxarifado = (qtdPorLocal.almoxarifado || 0) + qtdNova;
      
      await set(estoqueRef, {
        ...estoque,
        quantidadeTotal: (estoque.quantidadeTotal || 0) + qtdNova,
        quantidadePorLocal: qtdPorLocal,
        ultimaAtualizacao: Date.now()
      });
      console.log(`✅ Adicionado ${qtdNova} unidades ao estoque`);
    } else {
      alert(`❌ Estoque insuficiente!\n\nDisponível: ${quantidadeDisponivel}\nNecessário: ${qtdNova}\n\nSolicite ao administrador.`);
      return;
    }
  }
  
  // 5. Registrar saída do estoque (se tiver quantidade)
  if (quantidadeDisponivel >= qtdNova) {
    const qtdPorLocal = estoque.quantidadePorLocal || { almoxarifado: 0 };
    const novoAlmox = Math.max(0, (qtdPorLocal.almoxarifado || 0) - qtdNova);
    qtdPorLocal.almoxarifado = novoAlmox;
    
    await set(estoqueRef, {
      ...estoque,
      quantidadeTotal: (estoque.quantidadeTotal || 0) - qtdNova,
      quantidadePorLocal: qtdPorLocal,
      ultimaAtualizacao: Date.now()
    });
    console.log(`✅ Saída registrada: -${qtdNova} do estoque`);
  }
  
  // 6. Adicionar ao fluxo
  const materiaisRef = ref(db, "materiais");
  const novoMaterial = push(materiaisRef);
  
  await set(novoMaterial, {
    lote: `FLUXO_${Date.now()}`,
    descricao: descricao,
    status: "conferencia",
    quantidade: qtdNova,
    dataCriacao: Date.now(),
    origem: "cadastro_com_estoque"
  });
  
  console.log(`✅ Material adicionado ao fluxo! ID: ${novoMaterial.key}`);

  alert(`✅ "${descricao}" adicionado com ${qtdNova} unidade(s)!\n📍 Status: Conferência`);

  // Limpar formulário
  descricaoInput.value = "";
  qtdInput.value = 1;
  descricaoInput.focus();
  
  // Atualizar a lista
  listarMateriais((materiais) => {
    renderizarLista(materiais, filtroAtualGlobal);
  });
}

// ==================== FUNÇÃO DE EMERGÊNCIA PARA REGISTRAR HISTÓRICO ====================
async function registrarHistoricoEmergencia(id, de, para) {
  try {
    const user = auth.currentUser;
    const agora = new Date();
    const dataFormatada = agora.toLocaleDateString("pt-BR") + ", " + agora.toLocaleTimeString("pt-BR");
    
    const snap = await get(ref(db, `materiais/${id}`));
    const material = snap.val();
    
    const historicoRef = ref(db, `historico/${id}`);
    const novoEvento = push(historicoRef);
    
    await set(novoEvento, {
      de: de,
      para: para,
      data: dataFormatada,
      usuario: user?.email || "sistema",
      timestamp: Date.now(),
      materialDesc: material?.descricao || "desconhecido"
    });
    
    console.log(`🔥 [EMERGENCIA] Histórico salvo: ${de} → ${para}`);
    return true;
  } catch (error) {
    console.error("Erro no histórico de emergência:", error);
    return false;
  }
}

// Função auxiliar para registrar histórico de estoque
async function registrarHistoricoEstoque(materialId, materialNome, tipo, quantidade, localizacao, observacao = "") {
  try {
    // Importa o módulo inteiro e usa a função diretamente
const estoqueModule = await import('./estoque.js');
if (typeof estoqueModule.registrarHistoricoEstoque === 'function') {
    await estoqueModule.registrarHistoricoEstoque(catalogoId, descricao, "transferencia", qtdNova, "EM USO → CONFERÊNCIA", "Material retirado da reserva EM USO");
} else {
    console.warn("⚠️ Função registrarHistoricoEstoque não encontrada no estoque.js");
}
    return true;
  } catch (error) {
    console.warn("⚠️ Não foi possível registrar histórico de estoque:", error);
    return false;
  }
}

// ==================== TRANSFERIR ESTOQUE ====================
async function transferirEstoque(materialId, origem, destino, quantidade) {
  try {
    console.log(`🔄 TRANSFERÊNCIA: ${quantidade} de ${origem} para ${destino}`);
    
    const estoqueRef = ref(db, `estoque/${materialId}`);
    const snap = await get(estoqueRef);
    const estoque = snap.val();
    
    if (!estoque) {
      console.warn(`⚠️ Estoque não encontrado para ${materialId}`);
      return false;
    }
    
    const quantidadePorLocalAtual = estoque.quantidadePorLocal || {
      almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
      arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
    };
    
    if ((quantidadePorLocalAtual[origem] || 0) < quantidade) {
      console.warn(`⚠️ Quantidade insuficiente em ${origem}`);
      return false;
    }
    
    const novaQuantidadePorLocal = {
      ...quantidadePorLocalAtual,
      [origem]: (quantidadePorLocalAtual[origem] || 0) - quantidade,
      [destino]: (quantidadePorLocalAtual[destino] || 0) + quantidade
    };
    
    const novoTotal = Object.values(novaQuantidadePorLocal).reduce((sum, qtd) => sum + qtd, 0);
    
    await update(estoqueRef, {
      quantidadePorLocal: novaQuantidadePorLocal,
      quantidadeTotal: novoTotal,
      ultimaAtualizacao: Date.now()
    });
    
    console.log(`✅ Transferido ${quantidade} de ${origem} para ${destino}`);
    return true;
    
  } catch (error) {
    console.error("Erro ao transferir estoque:", error);
    return false;
  }
}

// ==================== LIMPAR HISTÓRICO DE MATERIAIS EXCLUÍDOS ====================
async function limparHistoricoExcluidos() {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem limpar históricos órfãos!");
    return;
  }
  
  const confirmar = confirm(
    "⚠️ ATENÇÃO!\n\n" +
    "Isso vai remover TODOS os históricos de materiais que NÃO EXISTEM mais no fluxo.\n\n" +
    "Materiais que foram excluídos terão seu histórico apagado.\n" +
    "Esta ação NÃO pode ser desfeita!\n\n" +
    "Deseja continuar?"
  );
  
  if (!confirmar) return;
  
  console.log("🔧 Iniciando limpeza de históricos órfãos...");
  
  try {
    // 1. Buscar todos os IDs de materiais ativos no fluxo
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiaisAtivos = materiaisSnap.val() || {};
    const idsAtivos = new Set(Object.keys(materiaisAtivos));
    
    console.log(`📦 Materiais ativos no fluxo: ${idsAtivos.size}`);
    
    // 2. Buscar todos os históricos
    const historicoSnap = await get(ref(db, "historico"));
    const historico = historicoSnap.val() || {};
    
    let deletados = 0;
    let totalHistoricos = 0;
    
    for (let materialId in historico) {
      totalHistoricos++;
      
      // Se o material não existe mais no fluxo, deletar seu histórico
      if (!idsAtivos.has(materialId)) {
        await set(ref(db, `historico/${materialId}`), null);
        deletados++;
        console.log(`🗑️ Histórico removido para material ID: ${materialId.substring(0,8)}...`);
      }
    }
    
    alert(`✅ LIMPEZA CONCLUÍDA!\n\n📋 Históricos analisados: ${totalHistoricos}\n🗑️ Históricos removidos: ${deletados}\n📦 Materiais ativos mantidos: ${idsAtivos.size}`);
    
    console.log(`✅ ${deletados} históricos removidos, ${idsAtivos.size} materiais ativos mantidos`);
    
  } catch (error) {
    console.error("Erro ao limpar históricos:", error);
    alert("❌ Erro ao limpar históricos. Verifique o console.");
  }
}

// ==================== MODAL PARA SELECIONAR SETOR CLÍNICO ====================
function mostrarModalSetorClinico(materialInfo, callback) {
  // Criar modal se não existir
  let modal = document.getElementById("modalSetorClinico");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "modalSetorClinico";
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
  
  // Conteúdo do modal
  modal.innerHTML = `
    <div style="background: white; border-radius: 12px; padding: 24px; max-width: 500px; width: 90%; box-shadow: 0 4px 20px rgba(0,0,0,0.3);">
      <h3 style="margin: 0 0 15px 0; color: #9c27b0; border-bottom: 2px solid #9c27b0; padding-bottom: 10px;">
        📤 Selecionar Destino do Material
      </h3>
      
      <div style="margin-bottom: 20px;">
        <div style="background: #f5f5f5; padding: 12px; border-radius: 8px; margin-bottom: 15px;">
          <div><strong>📦 Material:</strong> ${escapeHtml(materialInfo.descricao)}</div>
          <div><strong>🔢 Quantidade:</strong> ${materialInfo.quantidade} unidade(s)</div>
          <div><strong>📍 Origem:</strong> ${materialInfo.origem === "arsenal_critico" ? "Arsenal Crítico" : "Arsenal Não-Crítico"}</div>
          ${materialInfo.lote ? `<div><strong>🎫 Lote:</strong> ${escapeHtml(materialInfo.lote)}</div>` : ''}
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
        <button id="btnCancelarSetor" style="padding: 10px 20px; background: #6c757d; color: white; border: none; border-radius: 6px; cursor: pointer;">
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
  
  document.getElementById("btnCancelarSetor").onclick = () => {
    modal.style.display = "none";
    callback(null, null);
  };
}

// Ícones para cada setor
function getIconeSetor(sigla) {
  const icones = {
    "AC": "👶",
    "CCC": "🏥",
    "CO": "🤰",
    "AMB": "🚑",
    "BL": "🍼",
    "EF": "🛏️",
    "CC": "🔪"
  };
  return icones[sigla] || "🏥";
}

// ==================== RELATÓRIO DE USO POR SETOR ====================
async function gerarRelatorioUsoPorSetor(dias = 30) {
  console.log(`📊 Gerando relatório de uso por setor (últimos ${dias} dias)...`);
  
  const dataLimite = Date.now() - (dias * 24 * 60 * 60 * 1000);
  const historicoSnap = await get(ref(db, "historico"));
  const todosHistoricos = historicoSnap.val() || {};
  
  const usoPorSetor = {};
  
  // Inicializar contadores
  Object.keys(setoresClinicos).forEach(sigla => {
    usoPorSetor[sigla] = {
      nome: setoresClinicos[sigla],
      quantidade: 0,
      materiais: {},
      ultimoUso: null
    };
  });
  
  // Analisar histórico
  for (let materialId in todosHistoricos) {
    const historico = todosHistoricos[materialId];
    for (let eventoId in historico) {
      const evento = historico[eventoId];
      
      // Filtrar eventos de USO CLÍNICO nos últimos X dias
      if (evento.tipo === "uso_clinico" && evento.setor && evento.timestamp >= dataLimite) {
        const setor = evento.setor;
        const quantidade = evento.quantidade || 1;
        
        if (usoPorSetor[setor]) {
          usoPorSetor[setor].quantidade += quantidade;
          
          // Contar por tipo de material
          const materialNome = evento.materialDesc || "Desconhecido";
          if (!usoPorSetor[setor].materiais[materialNome]) {
            usoPorSetor[setor].materiais[materialNome] = 0;
          }
          usoPorSetor[setor].materiais[materialNome] += quantidade;
          
          // Atualizar último uso
          if (!usoPorSetor[setor].ultimoUso || evento.timestamp > usoPorSetor[setor].ultimoUso) {
            usoPorSetor[setor].ultimoUso = evento.timestamp;
          }
        }
      }
    }
  }
  
  // Exibir relatório
  console.log("\n=== RELATÓRIO DE USO POR SETOR ===");
  console.log(`Período: Últimos ${dias} dias\n`);
  
  let totalGeral = 0;
  for (let [sigla, dados] of Object.entries(usoPorSetor)) {
    if (dados.quantidade > 0) {
      console.log(`\n📍 ${sigla} - ${dados.nome}:`);
      console.log(`   📊 Total de itens: ${dados.quantidade}`);
      console.log(`   📦 Materiais mais usados:`);
      
      const topMateriais = Object.entries(dados.materiais)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);
      
      topMateriais.forEach(([nome, qtd]) => {
        console.log(`      - ${nome}: ${qtd}`);
      });
      
      if (dados.ultimoUso) {
        console.log(`   🕐 Último uso: ${new Date(dados.ultimoUso).toLocaleDateString('pt-BR')}`);
      }
      
      totalGeral += dados.quantidade;
    }
  }
  
  console.log(`\n📈 TOTAL GERAL: ${totalGeral} itens utilizados`);
  
  // Salvar relatório no Firebase (opcional)
  const relatorioRef = ref(db, `relatorios/uso_por_setor_${Date.now()}`);
  await set(relatorioRef, {
    periodo: `${dias} dias`,
    dataGeracao: Date.now(),
    totalGeral: totalGeral,
    usoPorSetor: usoPorSetor
  });
  
  return usoPorSetor;
}

// Função para exibir o relatório em um modal
async function exibirRelatorioSetores() {
  const dias = prompt("Período em dias para análise:", "30");
  if (!dias) return;
  
  const relatorio = await gerarRelatorioUsoPorSetor(parseInt(dias));
  
  let html = `
    <div style="max-height: 500px; overflow-y: auto;">
      <table style="width: 100%; border-collapse: collapse;">
        <thead>
          <tr><th style="padding: 8px; background: #9c27b0; color: white;">Setor</th>
            <th style="padding: 8px; background: #9c27b0; color: white;">Total Itens</th>
            <th style="padding: 8px; background: #9c27b0; color: white;">Principais Materiais</th>
          </tr>
        </thead>
        <tbody>
  `;
  
  for (let [sigla, dados] of Object.entries(relatorio)) {
    if (dados.quantidade > 0) {
      const topMateriais = Object.entries(dados.materiais)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([nome, qtd]) => `${nome} (${qtd})`)
        .join(", ");
      
      html += `
        <tr style="border-bottom: 1px solid #ddd;">
          <td style="padding: 8px;"><strong>${sigla}</strong><br><small>${dados.nome}</small></td>
          <td style="padding: 8px; text-align: center; font-weight: bold;">${dados.quantidade}</td>
          <td style="padding: 8px; font-size: 12px;">${topMateriais || "Nenhum"}</td>
        </tr>
      `;
    }
  }
  
  html += `
        </tbody>
      </table>
    </div>
  `;
  
  // Criar modal para exibir
  const modal = document.createElement("div");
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
    z-index: 10001;
  `;
  modal.innerHTML = `
    <div style="background: white; border-radius: 12px; padding: 24px; max-width: 800px; width: 90%; max-height: 80%; overflow-y: auto;">
      <h3>📊 Relatório de Uso por Setor</h3>
      ${html}
      <div style="margin-top: 20px; text-align: right;">
        <button id="btnFecharRelatorio" style="padding: 8px 16px; background: #6c757d; color: white; border: none; border-radius: 6px; cursor: pointer;">Fechar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  
  document.getElementById("btnFecharRelatorio").onclick = () => modal.remove();
}

// ==================== GERAR LOTE COM DATA + SEQUENCIAL ====================
// Adicione esta função no seu main.js

async function gerarLoteDataSequencial() {
  const hoje = new Date();
  const dia = String(hoje.getDate()).padStart(2, '0');
  const mes = String(hoje.getMonth() + 1).padStart(2, '0');
  const ano = hoje.getFullYear();
  const dataStr = `${dia}${mes}${ano}`; // Formato: 15012025
  
  // Buscar todos os materiais do arsenal não crítico
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  
  // Encontrar o maior número sequencial usado hoje
  let maiorSequencial = 0;
  const prefixo = `${dataStr}-`;
  
  for (let id in materiais) {
    const m = materiais[id];
    if (m.status === "arsenal_nao_critico" && m.lote && m.lote.startsWith(prefixo)) {
      const sequencial = parseInt(m.lote.split('-')[1]);
      if (!isNaN(sequencial) && sequencial > maiorSequencial) {
        maiorSequencial = sequencial;
      }
    }
  }
  
  // Também verificar materiais que estão entrando agora (no mesmo momento)
  // para evitar conflitos em operações concorrentes
  const novoSequencial = maiorSequencial + 1;
  const novoLote = `${dataStr}-${novoSequencial}`;
  
  console.log(`📅 Gerando lote: ${novoLote} (${novoSequencial}º lote do dia)`);
  
  return novoLote;
}

// ==================== GERAR LOTE COM DATA + HORA (Opção 2) ====================
async function gerarLoteDataHora() {
  const agora = new Date();
  const dia = String(agora.getDate()).padStart(2, '0');
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const ano = agora.getFullYear();
  const hora = String(agora.getHours()).padStart(2, '0');
  const minuto = String(agora.getMinutes()).padStart(2, '0');
  
  const dataStr = `${dia}${mes}${ano}`;
  const horaStr = `${hora}${minuto}`;
  
  return `${dataStr}-${horaStr}`;
}

// ==================== GERAR LOTE COM DATA + HORA + MINUTO + SEGUNDO (Opção 3) ====================
async function gerarLoteDataHoraSegundo() {
  const agora = new Date();
  const dia = String(agora.getDate()).padStart(2, '0');
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const ano = agora.getFullYear();
  const hora = String(agora.getHours()).padStart(2, '0');
  const minuto = String(agora.getMinutes()).padStart(2, '0');
  const segundo = String(agora.getSeconds()).padStart(2, '0');
  
  const dataStr = `${dia}${mes}${ano}`;
  const horaStr = `${hora}${minuto}${segundo}`;
  
  return `${dataStr}-${horaStr}`;
}

// ==================== GERAR LOTE ÚNICO (DATA + SEQUENCIAL + TIMESTAMP) ====================
async function gerarLoteDataUnico() {
  const hoje = new Date();
  const dia = String(hoje.getDate()).padStart(2, '0');
  const mes = String(hoje.getMonth() + 1).padStart(2, '0');
  const ano = hoje.getFullYear();
  const dataStr = `${dia}${mes}${ano}`;
  
  // Usar timestamp como fallback para garantir unicidade
  const timestamp = Date.now().toString().slice(-6); // últimos 6 dígitos
  
  // Buscar materiais do arsenal com lote hoje
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  
  let maiorSequencial = 0;
  const prefixo = `${dataStr}-`;
  
  for (let id in materiais) {
    const m = materiais[id];
    if ((m.status === "arsenal_nao_critico" || m.status === "arsenal_critico") && 
        m.lote && m.lote.startsWith(prefixo)) {
      const sequencial = parseInt(m.lote.split('-')[1]?.split('_')[0]); // ignora suffixo
      if (!isNaN(sequencial) && sequencial > maiorSequencial) {
        maiorSequencial = sequencial;
      }
    }
  }
  
  const novoSequencial = maiorSequencial + 1;
  const novoLote = `${dataStr}-${novoSequencial}_${timestamp}`;
  
  console.log(`📅 Lote gerado: ${novoLote}`);
  
  return novoLote;
}

// Exportar funções
window.gerarRelatorioUsoPorSetor = gerarRelatorioUsoPorSetor;
window.exibirRelatorioSetores = exibirRelatorioSetores;

// Adicionar ao window para executar no console
window.limparHistoricoExcluidos = limparHistoricoExcluidos;

// Exportar globalmente
window.transferirEstoque = transferirEstoque;

// Substituir a função original
window.cadastrarMaterial = cadastrarMaterialCompleto;

window.diagnosticarExclusao = diagnosticarExclusao;

window.diagnosticarKit = diagnosticarKit;

window.diagnosticarEstoque = diagnosticarEstoque;

// Adicionar ao window
window.excluirKitCompleto = excluirKitCompleto;
window.excluirLoteCompleto = excluirLoteCompleto;
window.subtrairMaterialComEstoque = subtrairMaterialComEstoque;
window.sincronizarEstoqueCompleto = sincronizarEstoqueCompleto;
window.removerQuantidadeEspecificaEstoque = removerQuantidadeEspecificaEstoque;