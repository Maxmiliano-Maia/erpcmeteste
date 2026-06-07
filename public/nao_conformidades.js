import { db, auth } from "./firebase.js";
import { ref, get, set, push, update, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { registrarLog } from "./audit.js";

let isAdmin = false;
let isQualidade = false;

// DOM elements
const tipoEl = document.getElementById("tipo");
const gravidadeEl = document.getElementById("gravidade");
const materialIdEl = document.getElementById("materialId");
const loteEl = document.getElementById("lote");
const descricaoEl = document.getElementById("descricao");
const evidenciasEl = document.getElementById("evidencias");
const acaoCorretivaEl = document.getElementById("acaoCorretiva");
const statusEl = document.getElementById("status");
const ncIdHidden = document.getElementById("ncId");
const tabelaBody = document.getElementById("listaNC");

// ==================== FUNÇÕES PRINCIPAIS ====================
async function carregarNCs() {
  const snap = await get(ref(db, "nao_conformidades"));
  const dados = snap.val() || {};
  const lista = Object.entries(dados).map(([id, nc]) => ({ id, ...nc }));
  lista.sort((a,b) => b.criadaEm - a.criadaEm);
  exibirTabela(lista);
}

function exibirTabela(ncs) {
  tabelaBody.innerHTML = "";
  for (const nc of ncs) {
    const row = tabelaBody.insertRow();
    row.insertCell(0).textContent = new Date(nc.criadaEm).toLocaleString("pt-BR");
    row.insertCell(1).textContent = nc.tipo;
    row.insertCell(2).innerHTML = `<span class="badge badge-${nc.gravidade}">${nc.gravidade.toUpperCase()}</span>`;
    row.insertCell(3).textContent = nc.descricao.substring(0,50) + (nc.descricao.length > 50 ? "…" : "");
    row.insertCell(4).innerHTML = `<span class="badge" style="background:#17a2b8">${nc.status.toUpperCase()}</span>`;
    const acoes = row.insertCell(5);
    acoes.className = "acoes";
    
    const btnEditar = document.createElement("button");
    btnEditar.textContent = "✏️ Editar";
    btnEditar.onclick = () => editarNC(nc);
    acoes.appendChild(btnEditar);
    
    const btnCorrigir = document.createElement("button");
    btnCorrigir.textContent = "🔧 Ação Corretiva";
    btnCorrigir.onclick = () => abrirModalAcao(nc.id);
    acoes.appendChild(btnCorrigir);
    
    const btnExcluir = document.createElement("button");
    btnExcluir.textContent = "🗑 Excluir";
    btnExcluir.className = "btn-danger";
    btnExcluir.onclick = () => excluirNC(nc.id);
    acoes.appendChild(btnExcluir);
  }
}

function editarNC(nc) {
  document.getElementById("formTitle").innerText = "✏️ Editar Não Conformidade";
  ncIdHidden.value = nc.id;
  tipoEl.value = nc.tipo;
  gravidadeEl.value = nc.gravidade;
  materialIdEl.value = nc.materialId || "";
  loteEl.value = nc.lote || "";
  descricaoEl.value = nc.descricao;
  evidenciasEl.value = (nc.evidencias || []).join(", ");
  acaoCorretivaEl.value = nc.acao_corretiva || "";
  statusEl.value = nc.status;
}

async function salvarNC() {
  const user = auth.currentUser;
  if (!user) return alert("Usuário não autenticado");
  
  const data = {
    tipo: tipoEl.value,
    gravidade: gravidadeEl.value,
    materialId: materialIdEl.value.trim() || null,
    lote: loteEl.value.trim() || null,
    descricao: descricaoEl.value.trim(),
    evidencias: evidenciasEl.value.split(",").map(s=>s.trim()).filter(s=>s),
    status: statusEl.value,
    acao_corretiva: acaoCorretivaEl.value.trim() || null,
    atualizadaEm: Date.now()
  };
  if (!data.descricao) return alert("Descreva a não conformidade");
  
  const ncId = ncIdHidden.value;
  if (ncId) {
    await update(ref(db, `nao_conformidades/${ncId}`), data);
    await registrarLog("nc_atualizada", { id: ncId });
    alert("Atualizada!");
  } else {
    data.criadaEm = Date.now();
    data.responsavelRegistro = user.email;
    data.status = "aberta";
    const novoRef = push(ref(db, "nao_conformidades"));
    await set(novoRef, data);
    await registrarLog("nc_criada", { id: novoRef.key, tipo: data.tipo });
    alert("Registrada!");
  }
  limparFormulario();
  carregarNCs();
}

async function excluirNC(id) {
  if (!confirm("Excluir permanentemente?")) return;
  await remove(ref(db, `nao_conformidades/${id}`));
  await registrarLog("nc_excluida", { id });
  carregarNCs();
}

function limparFormulario() {
  ncIdHidden.value = "";
  document.getElementById("formTitle").innerText = "🔴 Nova Não Conformidade";
  tipoEl.value = "material_danificado";
  gravidadeEl.value = "media";
  materialIdEl.value = "";
  loteEl.value = "";
  descricaoEl.value = "";
  evidenciasEl.value = "";
  acaoCorretivaEl.value = "";
  statusEl.value = "aberta";
}

function abrirModalAcao(id) {
  document.getElementById("acaoNcId").value = id;
  document.getElementById("acaoTexto").value = "";
  document.getElementById("acaoResponsavel").value = auth.currentUser?.email || "";
  document.getElementById("modalAcao").style.display = "flex";
}

async function registrarAcaoCorretiva() {
  const id = document.getElementById("acaoNcId").value;
  const texto = document.getElementById("acaoTexto").value.trim();
  const responsavel = document.getElementById("acaoResponsavel").value.trim();
  if (!texto) return alert("Descreva a ação");
  await update(ref(db, `nao_conformidades/${id}`), {
    acao_corretiva: texto,
    responsavelCorrecao: responsavel,
    dataCorrecao: Date.now(),
    status: "corrigida",
    atualizadaEm: Date.now()
  });
  await registrarLog("acao_corretiva_registrada", { ncId: id });
  alert("Ação registrada!");
  document.getElementById("modalAcao").style.display = "none";
  carregarNCs();
}

async function gerarRelatorioQualidade() {
  const snap = await get(ref(db, "nao_conformidades"));
  const dados = snap.val() || {};
  const rows = Object.values(dados).map(nc => ({
    data: new Date(nc.criadaEm).toLocaleString("pt-BR"),
    tipo: nc.tipo,
    gravidade: nc.gravidade,
    descricao: nc.descricao,
    status: nc.status,
    acao_corretiva: nc.acao_corretiva || "",
    responsavel: nc.responsavelRegistro || ""
  }));
  if (!rows.length) return alert("Nenhum registro");
  const headers = Object.keys(rows[0]);
  const csvRows = [headers.join(",")];
  for (const row of rows) {
    const values = headers.map(h => `"${(row[h] || "").replace(/"/g, '""')}"`);
    csvRows.push(values.join(","));
  }
  const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `relatorio_qualidade_${new Date().toISOString().slice(0,19)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

// ==================== CONTROLE DO DROPDOWN E BOTÕES ====================
function configurarDropdown() {
  const usuarioMenu = document.getElementById("usuarioMenu");
  const dropdownMenu = document.getElementById("dropdownMenu");
  if (usuarioMenu && dropdownMenu) {
    usuarioMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      dropdownMenu.style.display = dropdownMenu.style.display === "block" ? "none" : "block";
    });
    document.addEventListener("click", () => {
      dropdownMenu.style.display = "none";
    });
  }
}

function configurarBotoesUsuario() {
  // Botão Configurações
  const btnConfig = document.getElementById("btnConfiguracoes");
  if (btnConfig) {
    btnConfig.addEventListener("click", () => window.location.href = "configuracoes.html");
  }
  // Botão Gerenciar Funcionários (só aparece se admin)
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (btnUsuarios) {
    btnUsuarios.addEventListener("click", () => window.location.href = "usuarios.html");
  }
  // Logout
  const logoutBtn = document.getElementById("logout");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      const { logout } = await import("./auth.js");
      await logout();
      window.location.href = "login.html";
    });
  }
}

// ==================== AUTH STATE ====================
onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.href = "login.html";
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) return window.location.href = "login.html";
  
  isAdmin = dados.permissao === "admin";
  isQualidade = dados.area === "qualidade";
  
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;
  
  // Exibir botões administrativos se for admin (ignoramos qualidade para testes)
  const btnUsuarios = document.getElementById("btnUsuarios");
  const adminMenu = document.getElementById("adminMenu");
  if (isAdmin) {
    if (btnUsuarios) btnUsuarios.style.display = "block";
    if (adminMenu) adminMenu.style.display = "inline-block";
  } else {
    if (btnUsuarios) btnUsuarios.style.display = "none";
    if (adminMenu) adminMenu.style.display = "none";
  }
  
  await carregarNCs();
  configurarDropdown();
  configurarBotoesUsuario();
});

// Eventos do formulário
document.getElementById("btnSalvar").addEventListener("click", salvarNC);
document.getElementById("btnCancelar").addEventListener("click", limparFormulario);
document.getElementById("btnRelatorioQualidade").addEventListener("click", gerarRelatorioQualidade);
document.getElementById("btnSalvarAcao").addEventListener("click", registrarAcaoCorretiva);
document.getElementById("btnFecharModal").addEventListener("click", () => {
  document.getElementById("modalAcao").style.display = "none";
});