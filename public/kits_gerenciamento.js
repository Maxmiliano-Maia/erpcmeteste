import { auth, db } from "./firebase.js";
import { logout, verificarUsuarioAtivo } from './auth.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get, set, update, remove, push } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { kitsPadrao } from './kits.js'; // Removido buscarMaterialIdPorNome (não exportado)

// ==================== VARIÁVEIS GLOBAIS ====================
let isAdmin = false;
let kits = {};
let materiaisCatalogo = [];
let kitEditandoId = null;
let materiaisDoKit = [];

// ==================== FUNÇÕES AUXILIARES ====================
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ==================== CARREGAR KITS ====================
async function carregarKits() {
  console.log("🔄 Carregando kits...");
  try {
    const kitsSnap = await get(ref(db, "kits"));
    kits = kitsSnap.val() || {};
    
    // Sincroniza kits existentes para o nó "tipos_kits" (se ainda não estiverem)
    for (const [id, kit] of Object.entries(kits)) {
      const tiposSnap = await get(ref(db, `tipos_kits/${id}`));
      if (!tiposSnap.exists()) {
        // Converte os materiais do kit (formato antigo) para o formato com materialId
        const materiaisArray = kit.materiais.map(item => ({ nome: item.nome, quantidade: item.quantidade }));
        const materiaisComId = await converterMateriaisParaTiposKits(materiaisArray);
        if (materiaisComId.length > 0) {
          await set(ref(db, `tipos_kits/${id}`), {
            nome: kit.nome,
            descricao: kit.descricao || null,
            versao: "1.0",
            materiais: materiaisComId,
            criadoEm: kit.dataCriacao || Date.now(),
            atualizadoEm: Date.now()
          });
          console.log(`🔄 Kit "${kit.nome}" sincronizado com tipos_kits.`);
        } else {
          console.warn(`⚠️ Não foi possível sincronizar kit "${kit.nome}" (materiais inválidos).`);
        }
      }
    }
    
    // Garantir que os kits padrão existam
    for (let [id, kitPadrao] of Object.entries(kitsPadrao)) {
      if (!kits[id]) {
        await set(ref(db, `kits/${id}`), {
          nome: kitPadrao.nome,
          materiais: kitPadrao.materiais,
          descricao: `Kit padrão: ${kitPadrao.nome}`,
          dataCriacao: Date.now(),
          padrao: true
        });
        kits[id] = {
          nome: kitPadrao.nome,
          materiais: kitPadrao.materiais,
          descricao: `Kit padrão: ${kitPadrao.nome}`,
          padrao: true
        };
        
        // Também sincroniza o kit padrão para tipos_kits
        const materiaisArray = kitPadrao.materiais.map(item => ({ nome: item.nome, quantidade: item.quantidade }));
        const materiaisComId = await converterMateriaisParaTiposKits(materiaisArray);
        if (materiaisComId.length > 0) {
          await set(ref(db, `tipos_kits/${id}`), {
            nome: kitPadrao.nome,
            descricao: `Kit padrão: ${kitPadrao.nome}`,
            versao: "1.0",
            materiais: materiaisComId,
            criadoEm: Date.now(),
            atualizadoEm: Date.now()
          });
        }
      }
    }
    
    console.log(`✅ ${Object.keys(kits).length} kits carregados`);
    renderizarKits();
  } catch (error) {
    console.error("Erro ao carregar kits:", error);
    document.getElementById("listaKits").innerHTML = '<div class="kit-vazio">❌ Erro ao carregar kits</div>';
  }
}

// ==================== CARREGAR CATÁLOGO DE MATERIAIS ====================
async function carregarCatalogoMateriais() {
  try {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    materiaisCatalogo = [];
    for (let id in catalogo) {
      const material = catalogo[id];
      if (material.ativo !== false && material.nome) {
        materiaisCatalogo.push({
          id: id,
          nome: material.nome,
          classificacao: material.classificacao
        });
      }
    }
    materiaisCatalogo.sort((a, b) => a.nome.localeCompare(b.nome));
    const selectMaterial = document.getElementById("selectMaterial");
    if (selectMaterial) {
      selectMaterial.innerHTML = '<option value="">Selecione um material...</option>';
      materiaisCatalogo.forEach(material => {
        const option = document.createElement("option");
        option.value = material.nome;
        option.textContent = `${material.nome} (${material.classificacao === "critico" ? "🔴" : material.classificacao === "semi_critico" ? "🟡" : "🟢"})`;
        selectMaterial.appendChild(option);
      });
    }
    console.log(`✅ ${materiaisCatalogo.length} materiais carregados do catálogo`);
  } catch (error) {
    console.error("Erro ao carregar catálogo:", error);
  }
}

// ==================== RENDERIZAR KITS ====================
function renderizarKits() {
  const container = document.getElementById("listaKits");
  if (!container) return;
  const kitsArray = Object.entries(kits);
  if (kitsArray.length === 0) {
    container.innerHTML = '<div class="kit-vazio">📦 Nenhum kit cadastrado. Clique em "Novo Kit" para começar.</div>';
    return;
  }
  let html = '';
  for (const [id, kit] of kitsArray) {
    const totalMateriais = Array.isArray(kit.materiais) ? kit.materiais.length : 0;
    const quantidadeTotal = Array.isArray(kit.materiais) 
      ? kit.materiais.reduce((total, item) => total + (typeof item === 'object' ? item.quantidade : 1), 0)
      : 0;
    const materiaisAgrupados = {};
    if (Array.isArray(kit.materiais)) {
      kit.materiais.forEach(item => {
        const nome = typeof item === 'string' ? item : item.nome;
        const qtd = typeof item === 'string' ? 1 : (item.quantidade || 1);
        if (materiaisAgrupados[nome]) materiaisAgrupados[nome] += qtd;
        else materiaisAgrupados[nome] = qtd;
      });
    }
    html += `
      <div class="card-kit" data-id="${escapeHtml(id)}">
        <div class="kit-header">
          <span class="kit-nome">🎯 ${escapeHtml(kit.nome)}</span>
          <div class="kit-acoes">
            <button class="btn-editar-kit" onclick="window.editarKit('${escapeHtml(id)}')" ${!isAdmin ? 'disabled style="opacity:0.5;"' : ''}>✏️ Editar</button>
            <button class="btn-excluir-kit" onclick="window.excluirKit('${escapeHtml(id)}')" ${!isAdmin ? 'disabled style="opacity:0.5;"' : ''}>🗑️ Excluir</button>
          </div>
        </div>
        <div class="kit-body">
          ${kit.descricao ? `<p style="font-size: 12px; color: #666; margin-bottom: 10px;">📝 ${escapeHtml(kit.descricao)}</p>` : ''}
          <div class="kit-materiais">
            ${Object.entries(materiaisAgrupados).map(([nome, qtd]) => `
              <div class="kit-material-item">
                <span class="kit-material-nome">📦 ${escapeHtml(nome)}</span>
                <span class="kit-material-qtd">x${qtd}</span>
              </div>
            `).join('')}
          </div>
          <div class="kit-total">
            📊 Total: ${totalMateriais} itens | Quantidade total: ${quantidadeTotal}
          </div>
        </div>
      </div>
    `;
  }
  container.innerHTML = html;
}

// ==================== ABRIR FORMULÁRIO DE KIT ====================
function abrirFormularioKit(editar = false, kitData = null, kitId = null) {
  const formContainer = document.getElementById("formKitContainer");
  const formTitulo = document.getElementById("formKitTitulo");
  if (!formContainer) return;
  if (editar && kitData) {
    formTitulo.textContent = `✏️ Editando Kit: ${kitData.nome}`;
    document.getElementById("kitNome").value = kitData.nome || "";
    document.getElementById("kitDescricao").value = kitData.descricao || "";
    materiaisDoKit = [];
    if (Array.isArray(kitData.materiais)) {
      kitData.materiais.forEach(item => {
        if (typeof item === 'string') materiaisDoKit.push({ nome: item, quantidade: 1 });
        else if (item.nome) materiaisDoKit.push({ nome: item.nome, quantidade: item.quantidade || 1 });
      });
    }
    kitEditandoId = kitId;
  } else {
    formTitulo.textContent = "➕ Criar Novo Kit";
    document.getElementById("kitNome").value = "";
    document.getElementById("kitDescricao").value = "";
    materiaisDoKit = [];
    kitEditandoId = null;
  }
  renderizarMateriaisDoKit();
  formContainer.classList.add("ativo");
  document.getElementById("kitNome").focus();
}

function fecharFormularioKit() {
  const formContainer = document.getElementById("formKitContainer");
  if (formContainer) formContainer.classList.remove("ativo");
  materiaisDoKit = [];
  kitEditandoId = null;
}

// ==================== RENDERIZAR MATERIAIS DO KIT ====================
function renderizarMateriaisDoKit() {
  const container = document.getElementById("listaMateriaisKit");
  if (!container) return;
  if (materiaisDoKit.length === 0) {
    container.innerHTML = '<div style="text-align: center; color: #999; padding: 20px;">Nenhum material adicionado. Selecione um material e clique em "Adicionar".</div>';
    return;
  }
  const agrupados = {};
  materiaisDoKit.forEach(item => {
    if (agrupados[item.nome]) agrupados[item.nome] += item.quantidade;
    else agrupados[item.nome] = item.quantidade;
  });
  let html = '';
  for (const [nome, quantidade] of Object.entries(agrupados)) {
    html += `
      <div class="material-kit-item">
        <div class="material-kit-info">
          <span class="material-kit-nome">📦 ${escapeHtml(nome)}</span>
          <span class="material-kit-quantidade">Quantidade: ${quantidade}</span>
        </div>
        <button class="btn-remover-material" onclick="removerMaterialDoKit('${escapeHtml(nome)}')">🗑️ Remover</button>
      </div>
    `;
  }
  container.innerHTML = html;
}

// ==================== ADICIONAR MATERIAL AO KIT ====================
function adicionarMaterialAoKit() {
  const selectMaterial = document.getElementById("selectMaterial");
  const quantidadeInput = document.getElementById("quantidadeMaterial");
  const materialNome = selectMaterial.value;
  const quantidade = parseInt(quantidadeInput.value) || 1;
  if (!materialNome) { alert("❌ Selecione um material!"); return; }
  if (quantidade < 1) { alert("❌ A quantidade deve ser pelo menos 1!"); return; }
  const materialExiste = materiaisCatalogo.some(m => m.nome === materialNome);
  if (!materialExiste) {
    alert(`❌ Material "${materialNome}" não encontrado no catálogo! Cadastre-o primeiro em "Catálogo de Materiais".`);
    return;
  }
  materiaisDoKit.push({ nome: materialNome, quantidade: quantidade });
  renderizarMateriaisDoKit();
  selectMaterial.value = "";
  quantidadeInput.value = "1";
}

// ==================== REMOVER MATERIAL DO KIT ====================
window.removerMaterialDoKit = function(nome) {
  materiaisDoKit = materiaisDoKit.filter(item => item.nome !== nome);
  renderizarMateriaisDoKit();
};

// ==================== CONVERSÃO PARA TIPOS_KITS ====================
async function converterMateriaisParaTiposKits(materiais) {
  const materiaisConvertidos = [];
  for (const item of materiais) {
    const materialId = materiaisCatalogo.find(m => m.nome === item.nome)?.id;
    if (!materialId) {
      console.warn(`⚠️ Material "${item.nome}" não encontrado no catálogo. Será ignorado.`);
      continue;
    }
    materiaisConvertidos.push({
      materialId: materialId,
      nome: item.nome,
      quantidade: item.quantidade
    });
  }
  return materiaisConvertidos;
}

// ==================== SALVAR KIT ====================
async function salvarKit() {
  const kitNome = document.getElementById("kitNome").value.trim();
  const kitDescricao = document.getElementById("kitDescricao").value.trim();
  if (!kitNome) { alert("❌ O nome do kit é obrigatório!"); return; }
  if (materiaisDoKit.length === 0) { alert("❌ Adicione pelo menos um material ao kit!"); return; }
  
  const materiaisArray = materiaisDoKit.map(item => ({ nome: item.nome, quantidade: item.quantidade }));
  const kitId = kitEditandoId || kitNome.toLowerCase().replace(/ /g, "_").replace(/[^a-z0-9_]/g, "");
  
  const kitData = { 
    nome: kitNome, 
    materiais: materiaisArray, 
    descricao: kitDescricao || null, 
    dataAtualizacao: Date.now() 
  };
  if (!kitEditandoId) kitData.dataCriacao = Date.now();
  
  // 1. Salvar no nó "kits" (original)
  await set(ref(db, `kits/${kitId}`), kitData);
  
  // 2. Salvar também no nó "tipos_kits" (para aparecer nas solicitações)
  const materiaisComId = await converterMateriaisParaTiposKits(materiaisArray);
  if (materiaisComId.length === 0) {
    alert("❌ Nenhum material válido encontrado no catálogo. O kit não será criado em tipos_kits.");
  } else {
    const tiposKitData = {
      nome: kitNome,
      descricao: kitDescricao || null,
      versao: "1.0",
      materiais: materiaisComId,
      atualizadoEm: Date.now()
    };
    if (!kitEditandoId) tiposKitData.criadoEm = Date.now();
    await set(ref(db, `tipos_kits/${kitId}`), tiposKitData);
  }
  
  alert(kitEditandoId ? `✅ Kit "${kitNome}" atualizado com sucesso!` : `✅ Kit "${kitNome}" criado com sucesso!`);
  fecharFormularioKit();
  await carregarKits(); // recarrega a lista de kits (do nó "kits")
}

// ==================== EDITAR KIT ====================
window.editarKit = async function(id) {
  if (!isAdmin) { alert("❌ Apenas administradores podem editar kits!"); return; }
  const kit = kits[id];
  if (!kit) { alert("Kit não encontrado!"); return; }
  await carregarCatalogoMateriais();
  abrirFormularioKit(true, kit, id);
};

// ==================== EXCLUIR KIT ====================
let kitParaExcluir = null;

window.excluirKit = function(id) {
  if (!isAdmin) {
    alert("❌ Apenas administradores podem excluir kits!");
    return;
  }
  const kit = kits[id];
  if (!kit) return;
  kitParaExcluir = { id, nome: kit.nome };
  const modal = document.getElementById("modalConfirmar");
  const mensagem = document.getElementById("modalMensagem");
  mensagem.innerHTML = `⚠️ Tem certeza que deseja excluir o kit "<strong>${escapeHtml(kit.nome)}</strong>"?\n\nEsta ação não poderá ser desfeita!`;
  modal.style.display = "flex";
};

async function confirmarExclusaoKit() {
  if (!kitParaExcluir) return;
  try {
    await remove(ref(db, `kits/${kitParaExcluir.id}`));
    await remove(ref(db, `tipos_kits/${kitParaExcluir.id}`)); // remove também de tipos_kits
    alert(`✅ Kit "${kitParaExcluir.nome}" excluído com sucesso!`);
    await carregarKits();
  } catch (error) {
    console.error("Erro ao excluir kit:", error);
    alert("❌ Erro ao excluir kit");
  } finally {
    fecharModalExclusao();
  }
}

function fecharModalExclusao() {
  const modal = document.getElementById("modalConfirmar");
  modal.style.display = "none";
  kitParaExcluir = null;
}

// ==================== EVENTOS ====================
function configurarEventos() {
  document.getElementById("btnNovoKit")?.addEventListener("click", async () => {
    if (!isAdmin) { alert("❌ Apenas administradores podem criar novos kits!"); return; }
    await carregarCatalogoMateriais();
    abrirFormularioKit(false);
  });
  document.getElementById("btnAdicionarMaterial")?.addEventListener("click", adicionarMaterialAoKit);
  document.getElementById("btnSalvarKit")?.addEventListener("click", salvarKit);
  document.getElementById("btnCancelarKit")?.addEventListener("click", fecharFormularioKit);
  document.getElementById("btnConfirmarExclusao")?.addEventListener("click", confirmarExclusaoKit);
  document.getElementById("btnCancelarExclusao")?.addEventListener("click", fecharModalExclusao);
  const modal = document.getElementById("modalConfirmar");
  modal?.addEventListener("click", (e) => { if (e.target === modal) fecharModalExclusao(); });
  document.getElementById("logout")?.addEventListener("click", async () => { await logout(); window.location.href = "login.html"; });
  const usuarioMenu = document.getElementById("usuarioMenu");
  const dropdown = document.getElementById("dropdownMenu");
  usuarioMenu?.addEventListener("click", (e) => { e.stopPropagation(); dropdown?.classList.toggle("show"); });
  document.addEventListener("click", () => { dropdown?.classList.remove("show"); });
}

// ==================== AUTH STATE ====================
let currentUserEmail = "";
onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.href = "login.html";
  const isActive = await verificarUsuarioAtivo(user);
  if (!isActive) return window.location.href = "login.html";
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  document.getElementById("nomeUsuario").textContent = dados?.nome || user.email;
  isAdmin = dados?.permissao === "admin";
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) btnUsuarios.style.display = "inline-block";
  const btnSistema = document.getElementById("btnSistema");
  if (btnSistema) { btnSistema.style.display = "inline-block"; btnSistema.addEventListener("click", () => window.location.href = "configuracoes.html"); }
  btnUsuarios?.addEventListener("click", () => window.location.href = "usuarios.html");
  await carregarCatalogoMateriais();
  await carregarKits();
});
configurarEventos();