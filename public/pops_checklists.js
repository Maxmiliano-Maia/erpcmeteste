import { db, auth } from "./firebase.js";
import { ref, get, set, push, update, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { registrarLog } from "./audit.js";

let isAdmin = false;
let isQualidade = false;

// DOM
const formPOPDiv = document.getElementById("formPOP");
const popIdHidden = document.getElementById("popId");
const popTitulo = document.getElementById("popTitulo");
const popDescricao = document.getElementById("popDescricao");
const popObservacoes = document.getElementById("popObservacoes");
const popVersao = document.getElementById("popVersao");
const popEtapas = document.getElementById("popEtapas");
const btnSalvarPOP = document.getElementById("btnSalvarPOP");
const btnCancelarPOP = document.getElementById("btnCancelarPOP");
const tbodyPOPs = document.getElementById("tbodyPOPs");
const modalChecklist = document.getElementById("modalChecklist");
const checklistPOP = document.getElementById("checklistPOP");
const checklistEtapasPanel = document.getElementById("checklistEtapasPanel");
const assinaturaNome = document.getElementById("assinaturaNome");
const checklistObservacao = document.getElementById("checklistObservacao");
const modalHistorico = document.getElementById("modalHistorico");
const historicoLista = document.getElementById("historicoLista");

// Alerta de indisponibilidade do anexo
document.getElementById("btnAnexoPDF")?.addEventListener("click", () => {
  alert("📢 Funcionalidade de anexo de PDF está temporariamente indisponível.\n\nUtilize o campo Observações para incluir informações adicionais.");
});

// Carregar POPs e preencher tabela
async function carregarPOPs() {
  const popsRef = ref(db, "pops");
  const snap = await get(popsRef);
  const pops = snap.val() || {};
  tbodyPOPs.innerHTML = "";
  for (const [id, pop] of Object.entries(pops)) {
    const row = tbodyPOPs.insertRow();
    row.insertCell(0).textContent = pop.titulo;
    row.insertCell(1).textContent = pop.versao;
    const etapasCount = pop.etapas ? pop.etapas.length : 0;
    row.insertCell(2).textContent = `${etapasCount} etapa(s)`;
    const acoes = row.insertCell(3);
    const btnEditar = document.createElement("button");
    btnEditar.textContent = "✏️ Editar";
    btnEditar.className = "btn btn-warning";
    btnEditar.style.marginRight = "5px";
    btnEditar.onclick = () => editarPOP(id, pop);
    acoes.appendChild(btnEditar);
    if (isAdmin || isQualidade) {
      const btnExcluir = document.createElement("button");
      btnExcluir.textContent = "🗑 Excluir";
      btnExcluir.className = "btn btn-danger";
      btnExcluir.onclick = () => excluirPOP(id);
      acoes.appendChild(btnExcluir);
    }
    if (pop.anexoURL) {
      const rowDetail = tbodyPOPs.insertRow();
      const cell = rowDetail.insertCell(0);
      cell.colSpan = 4;
      cell.innerHTML = `<div style="font-size:12px; margin-top:-8px; margin-bottom:8px;">📎 <a href="${pop.anexoURL}" target="_blank">Abrir PDF anexado</a></div>`;
    }
  }
}

function editarPOP(id, pop) {
  formPOPDiv.style.display = "block";
  popIdHidden.value = id;
  popTitulo.value = pop.titulo;
  popDescricao.value = pop.descricao || "";
  popObservacoes.value = pop.observacoes || "";
  popVersao.value = pop.versao;
  const etapasTexto = pop.etapas ? pop.etapas.map(e => e.descricao).join("\n") : "";
  popEtapas.value = etapasTexto;
  document.querySelector("#formPOPTitle").innerText = "✏️ Editar POP";
}

async function excluirPOP(id) {
  if (!confirm("Excluir este POP permanentemente? Os checklists associados não serão apagados.")) return;
  await remove(ref(db, `pops/${id}`));
  await registrarLog("pop_excluido", { id });
  carregarPOPs();
  if (formPOPDiv.style.display === "block") formPOPDiv.style.display = "none";
}

async function salvarPOP() {
  const id = popIdHidden.value;
  const titulo = popTitulo.value.trim();
  if (!titulo) return alert("Título é obrigatório");
  const etapasLinhas = popEtapas.value.split("\n").filter(l => l.trim().length > 0);
  const etapas = etapasLinhas.map((linha, idx) => ({
    ordem: idx + 1,
    descricao: linha.trim()
  }));
  
  const data = {
    titulo,
    descricao: popDescricao.value.trim(),
    observacoes: popObservacoes.value.trim(),
    versao: parseFloat(popVersao.value) || 1,
    etapas,
    atualizadoEm: Date.now()
  };
  const user = auth.currentUser;
  if (!id) {
    data.criadoEm = Date.now();
    data.criadoPor = user.email;
    const novoRef = push(ref(db, "pops"));
    await set(novoRef, data);
    await registrarLog("pop_criado", { id: novoRef.key, titulo });
    alert("POP cadastrado");
  } else {
    await update(ref(db, `pops/${id}`), data);
    await registrarLog("pop_atualizado", { id });
    alert("POP atualizado");
  }
  limparFormPOP();
  carregarPOPs();
}

function limparFormPOP() {
  formPOPDiv.style.display = "none";
  popIdHidden.value = "";
  popTitulo.value = "";
  popDescricao.value = "";
  popObservacoes.value = "";
  popVersao.value = "1";
  popEtapas.value = "";
}

async function carregarPOPsParaChecklist() {
  const popsRef = ref(db, "pops");
  const snap = await get(popsRef);
  const pops = snap.val() || {};
  checklistPOP.innerHTML = '<option value="">Selecione um POP</option>';
  for (const [id, pop] of Object.entries(pops)) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = `${pop.titulo} (v${pop.versao})`;
    checklistPOP.appendChild(option);
  }
}

checklistPOP.addEventListener("change", async () => {
  const popId = checklistPOP.value;
  if (!popId) {
    checklistEtapasPanel.innerHTML = "";
    return;
  }
  const snap = await get(ref(db, `pops/${popId}`));
  const pop = snap.val();
  if (!pop) return;
  let html = `<h4>Etapas do POP: ${pop.titulo}</h4>`;
  if (pop.observacoes) html += `<div style="background:#f0f0f0; padding:8px; margin-bottom:10px; border-radius:6px;"><strong>📝 Instruções:</strong> ${pop.observacoes}</div>`;
  if (pop.anexoURL) html += `<div><a href="${pop.anexoURL}" target="_blank">📄 Abrir PDF do POP</a></div>`;
  html += `<ul style="list-style:none; padding:0;">`;
  for (const etapa of pop.etapas) {
    html += `<li style="margin-bottom: 10px;">
              <label><input type="checkbox" class="etapa-check" data-ordem="${etapa.ordem}"> 
              <strong>${etapa.ordem}.</strong> ${etapa.descricao}</label>
              <input type="text" placeholder="Observação (opcional)" class="etapa-obs" data-ordem="${etapa.ordem}" style="width:100%; margin-top:5px;">
            </li>`;
  }
  html += `</ul>`;
  checklistEtapasPanel.innerHTML = html;
});

async function concluirChecklist() {
  const popId = checklistPOP.value;
  if (!popId) return alert("Selecione um POP");
  const nomeAssinatura = assinaturaNome.value.trim();
  if (!nomeAssinatura) return alert("Informe a assinatura (nome completo)");
  const user = auth.currentUser;
  const checkboxes = document.querySelectorAll(".etapa-check");
  const etapasExecutadas = [];
  for (let cb of checkboxes) {
    const ordem = parseInt(cb.dataset.ordem);
    const concluida = cb.checked;
    const obsInput = document.querySelector(`.etapa-obs[data-ordem="${ordem}"]`);
    const observacao = obsInput ? obsInput.value : "";
    etapasExecutadas.push({
      ordem,
      concluida,
      dataHora: concluida ? Date.now() : null,
      observacao
    });
  }
  const todasConcluidas = etapasExecutadas.every(e => e.concluida === true);
  const status = todasConcluidas ? "concluido" : "em_andamento";
  const popSnap = await get(ref(db, `pops/${popId}`));
  const pop = popSnap.val();
  const checklistData = {
    popId,
    titulo: pop.titulo,
    dataExecucao: Date.now(),
    executadoPor: user.email,
    assinatura: nomeAssinatura,
    etapasExecutadas,
    status,
    observacoes: checklistObservacao?.value.trim() || "",
    criadoEm: Date.now()
  };
  const novoRef = push(ref(db, "checklists"));
  await set(novoRef, checklistData);
  await registrarLog("checklist_executado", { popId, status, id: novoRef.key });
  alert(`Checklist ${status === "concluido" ? "concluído" : "salvo como em andamento"} com sucesso!`);
  modalChecklist.style.display = "none";
  checklistPOP.value = "";
  checklistEtapasPanel.innerHTML = "";
  assinaturaNome.value = "";
  if (checklistObservacao) checklistObservacao.value = "";
}

async function exibirHistorico() {
  const checklistsRef = ref(db, "checklists");
  const snap = await get(checklistsRef);
  const checklists = snap.val() || {};
  const lista = Object.entries(checklists).map(([id, c]) => ({ id, ...c }));
  lista.sort((a,b) => b.dataExecucao - a.dataExecucao);
  historicoLista.innerHTML = "";
  if (lista.length === 0) {
    historicoLista.innerHTML = "<p>Nenhum checklist executado ainda.</p>";
  } else {
    for (const c of lista) {
      const div = document.createElement("div");
      div.style.border = "1px solid #ddd";
      div.style.padding = "10px";
      div.style.marginBottom = "10px";
      div.style.borderRadius = "8px";
      div.innerHTML = `
        <strong>${c.titulo}</strong><br>
        Data: ${new Date(c.dataExecucao).toLocaleString("pt-BR")}<br>
        Executado por: ${c.executadoPor}<br>
        Assinatura: ${c.assinatura}<br>
        Status: ${c.status === "concluido" ? "✅ Concluído" : "🟡 Em andamento"}<br>
        Etapas: ${c.etapasExecutadas.filter(e => e.concluida).length} / ${c.etapasExecutadas.length} concluídas<br>
        ${c.observacoes ? `<strong>Observações:</strong> ${c.observacoes}<br>` : ''}
      `;
      historicoLista.appendChild(div);
    }
  }
  modalHistorico.style.display = "flex";
}

// ==================== CONTROLE DO DROPDOWN DO USUÁRIO ====================
function configurarDropdownUsuario() {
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

// ==================== LOGOUT CORRIGIDO ====================
async function fazerLogout() {
  try {
    // Importa a função logout do auth.js (se não estiver no escopo global)
    const { logout } = await import("./auth.js");
    await logout();               // Aguarda o logout completar
    await registrarLog("logout", {});  // Registra no log de auditoria
    window.location.href = "login.html";  // Redireciona após logout
  } catch (error) {
    console.error("Erro ao fazer logout:", error);
    alert("Erro ao sair. Tente novamente.");
  }
}

// ==================== AUTH STATE ====================
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "login.html";
    return;
  }
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) {
    window.location.href = "login.html";
    return;
  }
  const permissao = dados.permissao;
  isAdmin = permissao === "admin";
  const area = dados.area || "";
  isQualidade = area === "qualidade";
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;

  // Botões administrativos
  if (isAdmin) {
    const btnSistema = document.getElementById("btnSistema");
    if (btnSistema) {
      btnSistema.style.display = "inline-block";
      btnSistema.addEventListener("click", () => window.location.href = "configuracoes.html");
    }
    const btnUsuarios = document.getElementById("btnUsuarios");
    if (btnUsuarios) {
      btnUsuarios.style.display = "inline-block";
      btnUsuarios.addEventListener("click", () => window.location.href = "usuarios.html");
    }
  }
  
  await carregarPOPs();
  await carregarPOPsParaChecklist();
});

// Eventos
document.getElementById("btnListarPOPs")?.addEventListener("click", () => carregarPOPs());
document.getElementById("btnNovoPOP")?.addEventListener("click", () => {
  limparFormPOP();
  formPOPDiv.style.display = "block";
  document.querySelector("#formPOPTitle").innerText = "✏️ Cadastrar POP";
});
document.getElementById("btnExecutarChecklist")?.addEventListener("click", async () => {
  await carregarPOPsParaChecklist();
  modalChecklist.style.display = "flex";
});
document.getElementById("btnHistoricoChecklists")?.addEventListener("click", exibirHistorico);
btnSalvarPOP?.addEventListener("click", salvarPOP);
btnCancelarPOP?.addEventListener("click", limparFormPOP);
document.getElementById("btnConcluirChecklist")?.addEventListener("click", concluirChecklist);
document.getElementById("btnFecharChecklist")?.addEventListener("click", () => modalChecklist.style.display = "none");
document.getElementById("btnFecharHistorico")?.addEventListener("click", () => modalHistorico.style.display = "none");

// Logout com a nova função
const logoutBtn = document.getElementById("logout");
if (logoutBtn) {
  logoutBtn.addEventListener("click", fazerLogout);
}

// Configurar dropdown
configurarDropdownUsuario();