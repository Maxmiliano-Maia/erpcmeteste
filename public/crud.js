import { db, auth } from "./firebase.js";
import {
  ref,
  get,
  push,
  onValue,
  update,
  remove,
  set,
  off
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

let materiaisRef = ref(db, "materiais");

const STATUS_VALIDOS = [
  "conferencia", "lavagem", "desinfeccao", "semi_critico", "nao_critico",
  "critico", "armazenar", "esterilizar", "arsenal_nao_critico", "arsenal_critico", "em_uso"
];

// Mapeamento COMPLETO status -> localização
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

// ==================== FUNÇÃO PRINCIPAL DE REGISTRO DE HISTÓRICO ====================
export async function registrarHistorico(id, de, para, usuario = null) {
  try {
    if (!id) {
      console.error("❌ registrarHistorico: ID não fornecido");
      return false;
    }
    
    const historicoRef = ref(db, `historico/${id}`);
    const novoEventoRef = push(historicoRef);
    
    const agora = new Date();
    const dataFormatada = agora.toLocaleDateString("pt-BR") + ", " + agora.toLocaleTimeString("pt-BR");
    const usuarioFinal = usuario || auth.currentUser?.email || "sistema";
    
    const evento = {
      de: de || "?",
      para: para || "?",
      data: dataFormatada,
      usuario: usuarioFinal,
      timestamp: Date.now()
    };
    
    await set(novoEventoRef, evento);
    console.log(`✅ [HISTÓRICO] ${de} → ${para} (${id.substring(0,8)}...) - ${usuarioFinal}`);
    return true;
  } catch (error) {
    console.error("❌ Erro ao registrar histórico:", error);
    return false;
  }
}

// ==================== BUSCAR ID DO MATERIAL NO CATÁLOGO ====================
async function buscarMaterialIdNoCatalogo(descricao) {
  if (!descricao) return null;
  
  try {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    const descricaoLower = descricao.toLowerCase();
    
    for (let catId in catalogo) {
      if (catalogo[catId].nome && catalogo[catId].nome.toLowerCase() === descricaoLower) {
        return catId;
      }
    }
    return null;
  } catch (error) {
    console.error("Erro ao buscar ID no catálogo:", error);
    return null;
  }
}

// ==================== ATUALIZAR ESTOQUE AO REMOVER ====================
async function atualizarEstoqueAoRemover(material) {
  if (!material) return false;
  
  const quantidade = material.quantidade || 1;
  const statusAtual = material.status || "conferencia";
  const localizacao = statusToLocal[statusAtual] || "almoxarifado";
  const descricao = material.descricao;
  
  console.log(`📤 [CRUD] Removendo do estoque: "${descricao}" - ${quantidade} un de ${localizacao} (status: ${statusAtual})`);
  
  const materialId = await buscarMaterialIdNoCatalogo(descricao);
  
  if (!materialId) {
    console.warn(`⚠️ Material "${descricao}" não encontrado no catálogo!`);
    return false;
  }
  
  try {
    const estoqueRef = ref(db, `estoque/${materialId}`);
    const estoqueSnap = await get(estoqueRef);
    const estoque = estoqueSnap.val();
    
    if (!estoque) {
      console.warn(`⚠️ Estoque não encontrado para "${descricao}"`);
      return false;
    }
    
    const quantidadePorLocal = estoque.quantidadePorLocal || {
      almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
      arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
    };
    
    const qtdAtual = quantidadePorLocal[localizacao] || 0;
    
    if (qtdAtual >= quantidade) {
      quantidadePorLocal[localizacao] = qtdAtual - quantidade;
    } else {
      console.warn(`⚠️ Inconsistência: ${localizacao} tem ${qtdAtual}, tentou remover ${quantidade}. Forçando zerar.`);
      quantidadePorLocal[localizacao] = 0;
    }
    
    const novoTotal = Object.values(quantidadePorLocal).reduce((sum, q) => sum + q, 0);
    
    await update(estoqueRef, {
      quantidadePorLocal: quantidadePorLocal,
      quantidadeTotal: novoTotal,
      ultimaAtualizacao: Date.now()
    });
    
    console.log(`✅ [CRUD] Estoque atualizado: -${quantidade} de "${descricao}" em ${localizacao}. Novo total: ${novoTotal}`);
    return true;
  } catch (error) {
    console.error("Erro ao atualizar estoque:", error);
    return false;
  }
}

// ==================== CREATE ====================
export async function criarMaterial(lote, descricao, quantidade = 1) {
  if (!descricao) {
    alert("Preencha o campo descrição!");
    return;
  }
  const snap = await get(materiaisRef);
  const dados = snap.val();
  if (dados) {
    const existe = Object.values(dados).some(m => m.lote === lote);
    if (existe) {
      alert("⚠ Já existe um material com este número de lote!");
      return;
    }
  }
  const novoRef = push(materiaisRef);
  await set(novoRef, {
    lote: lote,
    descricao: descricao,
    status: "conferencia",
    quantidade: quantidade,
    dataCriacao: Date.now()
  });
  
  // Registrar histórico inicial
  await registrarHistorico(novoRef.key, "criacao", "conferencia");
}

// ==================== READ ====================
export function listarMateriais(callback) {
  off(materiaisRef);
  onValue(materiaisRef, (snap) => {
    callback(snap.val());
  });
}

// ==================== REMOVER QUANTIDADE ESPECÍFICA ====================
export async function removerQuantidadeEstoque(materialId, quantidade, localizacao) {
  if (!materialId || quantidade <= 0) return false;
  
  try {
    const estoqueRef = ref(db, `estoque/${materialId}`);
    const snap = await get(estoqueRef);
    const estoque = snap.val();
    
    if (!estoque) {
      console.warn(`⚠️ Estoque não encontrado para ${materialId}`);
      return false;
    }
    
    const qtdPorLocal = estoque.quantidadePorLocal || {
      almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
      arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
    };
    
    const qtdAtual = qtdPorLocal[localizacao] || 0;
    const qtdRemover = Math.min(quantidade, qtdAtual);
    
    if (qtdRemover === 0) {
      console.warn(`⚠️ Nada para remover em ${localizacao}: atual=${qtdAtual}`);
      return false;
    }
    
    qtdPorLocal[localizacao] = qtdAtual - qtdRemover;
    const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
    
    await update(estoqueRef, {
      quantidadePorLocal: qtdPorLocal,
      quantidadeTotal: novoTotal,
      ultimaAtualizacao: Date.now()
    });
    
    console.log(`✅ Estoque: -${qtdRemover} de ${localizacao}`);
    return true;
  } catch (error) {
    console.error("Erro ao remover estoque:", error);
    return false;
  }
}

// ==================== DELETE COM CONFIRMAÇÃO ====================
export async function deletarMaterial(id) {
  if (!id) return;
  if (!confirm("⚠️ Tem certeza que deseja excluir este material permanentemente?\n\nEsta ação também removerá do ESTOQUE e do HISTÓRICO!")) return;
  
  try {
    const materialSnap = await get(ref(db, `materiais/${id}`));
    const material = materialSnap.val();
    if (material) {
      await atualizarEstoqueAoRemover(material);
    }
    await remove(ref(db, `materiais/${id}`));
    await remove(ref(db, `historico/${id}`));
    console.log(`✅ Material ${id} excluído`);
    alert("✅ Material excluído com sucesso!");
    return true;
  } catch (error) {
    console.error("Erro ao excluir material:", error);
    alert("❌ Erro ao excluir material");
    return false;
  }
}

export async function deletarMaterialSilencioso(id) {
  try {
    // Deletar o material
    await set(ref(db, `materiais/${id}`), null);
    
    // 🔥 TAMBÉM DELETAR O HISTÓRICO
    await set(ref(db, `historico/${id}`), null);
    
    console.log(`✅ Material e histórico deletados: ${id}`);
    return true;
  } catch (error) {
    console.error("Erro ao deletar material:", error);
    return false;
  }
}

// ==================== UPDATE LOTE ====================
export function atualizarLote(id, novoLote) {
  update(ref(db, `materiais/${id}`), { lote: novoLote });
}

// ==================== UPDATE QUANTIDADE ====================
export async function atualizarQuantidade(id, novaQuantidade) {
  if (novaQuantidade < 0) return;
  if (novaQuantidade === 0) {
    if (confirm("Quantidade chegou a 0. Deseja remover o material?")) {
      await deletarMaterial(id);
    }
    return;
  }
  await update(ref(db, `materiais/${id}`), { quantidade: novaQuantidade });
}

// ==================== ATUALIZAR STATUS (COM HISTÓRICO DETALHADO) ====================
export async function atualizarStatus(id, novoStatus) {
  if (!STATUS_VALIDOS.includes(novoStatus)) {
    console.warn("Status inválido:", novoStatus);
    return;
  }

  console.log(`📝 [atualizarStatus] Iniciando: ${id} → ${novoStatus}`);

  const snap = await get(ref(db, `materiais/${id}`));
  const material = snap.val();
  if (!material) {
    console.error(`❌ Material ${id} não encontrado`);
    return;
  }

  const statusAtual = material.status || "conferencia";

  if (statusAtual === novoStatus) {
    console.log(`ℹ️ Status já é ${novoStatus}`);
    return;
  }

  // 🔥 REGISTRAR NO HISTÓRICO (CRUCIAL!)
  const agora = new Date();
  const dataFormatada = agora.toLocaleDateString("pt-BR") + ", " + agora.toLocaleTimeString("pt-BR");
  const usuario = auth.currentUser?.email || "sistema";
  
  const historicoRef = ref(db, `historico/${id}`);
  const novoEventoRef = push(historicoRef);
  
  const evento = {
    de: statusAtual,
    para: novoStatus,
    data: dataFormatada,
    usuario: usuario,
    timestamp: Date.now(),
    materialDesc: material.descricao,
    quantidade: material.quantidade || 1
  };
  
  await set(novoEventoRef, evento);
  console.log(`✅ [HISTÓRICO] ${statusAtual} → ${novoStatus} (${id.substring(0,8)}...)`);

  // Atualizar o status
  await update(ref(db, `materiais/${id}`), { 
    status: novoStatus,
    ultimaAtualizacao: Date.now(),
    ultimoStatus: statusAtual,
    dataStatus: Date.now()
  });
  
  console.log(`✅ Material ${id.substring(0,8)}...: ${statusAtual} → ${novoStatus}`);
}

// ==================== SINCRONIZAR ESTOQUE ====================
export async function sincronizarEstoqueComFluxo() {
  if (!confirm("⚠️ ATENÇÃO! Isso vai recalcular TODO o estoque baseado nos materiais do fluxo.\n\nDeseja continuar?")) {
    return false;
  }
  
  console.log("🔄 Sincronizando estoque...");
  
  try {
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    
    const nomeToId = {};
    for (let id in catalogo) {
      if (catalogo[id].nome) {
        nomeToId[catalogo[id].nome.toLowerCase()] = id;
      }
    }
    
    // Resetar todos os estoques
    for (let materialId in nomeToId) {
      await update(ref(db, `estoque/${nomeToId[materialId]}`), {
        quantidadeTotal: 0,
        quantidadePorLocal: {
          almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
          arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
        },
        ultimaAtualizacao: Date.now()
      });
    }
    
    // Recalcular baseado no fluxo
    let total = 0;
    for (let id in materiais) {
      const m = materiais[id];
      const qtd = m.quantidade || 1;
      const status = m.status || "conferencia";
      const local = statusToLocal[status] || "almoxarifado";
      const materialId = nomeToId[m.descricao?.toLowerCase()];
      
      if (materialId) {
        const estoqueRef = ref(db, `estoque/${materialId}`);
        const snap = await get(estoqueRef);
        const estoque = snap.val();
        
        if (estoque) {
          const qtdPorLocal = estoque.quantidadePorLocal || {
            almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
            arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0
          };
          qtdPorLocal[local] = (qtdPorLocal[local] || 0) + qtd;
          const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
          
          await update(estoqueRef, {
            quantidadePorLocal: qtdPorLocal,
            quantidadeTotal: novoTotal,
            ultimaAtualizacao: Date.now()
          });
          total += qtd;
        }
      }
    }
    
    alert(`✅ Sincronização concluída!\n📊 Total no fluxo: ${total}\nA página será recarregada.`);
    setTimeout(() => location.reload(), 2000);
    return true;
  } catch (error) {
    console.error("Erro na sincronização:", error);
    alert("❌ Erro ao sincronizar");
    return false;
  }
}

// ==================== FUNÇÕES DE DIAGNÓSTICO ====================
export async function verificarEstoqueDetalhado(materialNome) {
  const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = catalogoSnap.val() || {};
  let materialId = null;
  
  for (let catId in catalogo) {
    if (catalogo[catId].nome?.toLowerCase() === materialNome?.toLowerCase()) {
      materialId = catId;
      break;
    }
  }
  
  if (!materialId) {
    console.log(`❌ Material "${materialNome}" não encontrado`);
    return null;
  }
  
  const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
  const estoque = estoqueSnap.val();
  
  if (estoque) {
    console.log(`\n📊 ESTOQUE DE "${materialNome}":`);
    console.log(`   Expurgo: ${estoque.quantidadePorLocal?.expurgo || 0}`);
    console.log(`   Preparo: ${estoque.quantidadePorLocal?.preparo || 0}`);
    console.log(`   Organização: ${estoque.quantidadePorLocal?.organizacao || 0}`);
    console.log(`   Almoxarifado: ${estoque.quantidadePorLocal?.almoxarifado || 0}`);
    console.log(`   Arsenal Não-Crítico: ${estoque.quantidadePorLocal?.arsenal_nao_critico || 0}`);
    console.log(`   Arsenal Crítico: ${estoque.quantidadePorLocal?.arsenal_critico || 0}`);
    console.log(`   EM USO: ${estoque.quantidadePorLocal?.em_uso || 0}`);
    console.log(`   TOTAL: ${estoque.quantidadeTotal || 0}`);
    return estoque;
  }
  return null;
}

export async function limparMateriaisOrfaos() {
  console.log("🔧 Removendo históricos órfãos...");
  if (!confirm("⚠️ Remover históricos de materiais que não existem mais?")) return false;
  
  try {
    const materiaisSnap = await get(ref(db, "materiais"));
    const materiais = materiaisSnap.val() || {};
    const idsAtivos = new Set(Object.keys(materiais));
    
    const historicoSnap = await get(ref(db, "historico"));
    const historico = historicoSnap.val() || {};
    
    let removidos = 0;
    for (let materialId in historico) {
      if (!idsAtivos.has(materialId)) {
        await remove(ref(db, `historico/${materialId}`));
        removidos++;
      }
    }
    
    alert(`✅ ${removidos} históricos órfãos removidos`);
    return true;
  } catch (error) {
    console.error("Erro:", error);
    return false;
  }
}

// ==================== FUNÇÃO DE TESTE ====================
export async function testarHistorico(id) {
  console.log("🧪 Testando histórico para material:", id);
  const resultado = await registrarHistorico(id, "teste_inicio", "teste_fim");
  console.log(resultado ? "✅ Histórico de teste criado!" : "❌ Falha ao criar histórico");
  return resultado;
}

// ==================== EXPORTAÇÕES GLOBAIS ====================
window.sincronizarEstoqueComFluxo = sincronizarEstoqueComFluxo;
window.verificarEstoqueDetalhado = verificarEstoqueDetalhado;
window.removerQuantidadeEstoque = removerQuantidadeEstoque;
window.testarHistorico = testarHistorico;
window.limparMateriaisOrfaos = limparMateriaisOrfaos;