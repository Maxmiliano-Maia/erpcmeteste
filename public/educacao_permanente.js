import { db, auth } from "./firebase.js";
import { ref, get, set, push, update, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { registrarLog } from "./audit.js";

let isAdmin = false;
let isQualidade = false;
let currentUserEmail = "";

// DOM elements
const painelTrilhas = document.getElementById("painelTrilhas");
const painelCapacitacoes = document.getElementById("painelCapacitacoes");
const painelMinhas = document.getElementById("painelMinhas");
const tbodyTrilhas = document.getElementById("tbodyTrilhas");
const tbodyCapacitacoes = document.getElementById("tbodyCapacitacoes");
const tbodyMinhas = document.getElementById("tbodyMinhas");
const capTrilhaId = document.getElementById("capTrilhaId");
const modalCertificado = document.getElementById("modalCertificado");
const certificadoHtml = document.getElementById("certificadoHtml");

// ==================== TRILHAS ====================
async function carregarTrilhas() {
  const snap = await get(ref(db, "trilhas"));
  const trilhas = snap.val() || {};
  tbodyTrilhas.innerHTML = "";
  for (const [id, trilha] of Object.entries(trilhas)) {
    const row = tbodyTrilhas.insertRow();
    row.insertCell(0).textContent = trilha.nome;
    row.insertCell(1).textContent = trilha.descricao || "";
    const acoes = row.insertCell(2);
    if (isAdmin || isQualidade) {
      const btnExcluir = document.createElement("button");
      btnExcluir.textContent = "🗑 Excluir";
      btnExcluir.className = "btn btn-danger";
      btnExcluir.onclick = () => excluirTrilha(id);
      acoes.appendChild(btnExcluir);
    }
  }
  // popular select de trilhas no formulário de capacitação
  capTrilhaId.innerHTML = '<option value="">Selecione uma trilha</option>';
  for (const [id, trilha] of Object.entries(trilhas)) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = trilha.nome;
    capTrilhaId.appendChild(option);
  }
}

async function excluirTrilha(id) {
  if (!confirm("Excluir esta trilha? Todas as capacitações associadas serão perdidas.")) return;
  await remove(ref(db, `trilhas/${id}`));
  await registrarLog("trilha_excluida", { id });
  carregarTrilhas();
  carregarCapacitacoes();
}

async function adicionarTrilha() {
  const nome = document.getElementById("novaTrilhaNome").value.trim();
  const desc = document.getElementById("novaTrilhaDesc").value.trim();
  if (!nome) return alert("Digite o nome da trilha");
  const nova = { nome, descricao: desc, criadaEm: Date.now() };
  const novoRef = push(ref(db, "trilhas"));
  await set(novoRef, nova);
  await registrarLog("trilha_criada", { id: novoRef.key, nome });
  document.getElementById("novaTrilhaNome").value = "";
  document.getElementById("novaTrilhaDesc").value = "";
  carregarTrilhas();
}

// ==================== CAPACITAÇÕES ====================
async function carregarCapacitacoes() {
  const snap = await get(ref(db, "capacitacoes"));
  const caps = snap.val() || {};
  const trilhasSnap = await get(ref(db, "trilhas"));
  const trilhas = trilhasSnap.val() || {};
  tbodyCapacitacoes.innerHTML = "";
  for (const [id, cap] of Object.entries(caps)) {
    const trilhaNome = trilhas[cap.trilhaId]?.nome || "Sem trilha";
    const row = tbodyCapacitacoes.insertRow();
    row.insertCell(0).textContent = cap.titulo;
    row.insertCell(1).textContent = trilhaNome;
    row.insertCell(2).textContent = cap.cargaHoraria + "h";
    row.insertCell(3).textContent = cap.dataRealizacao ? new Date(cap.dataRealizacao).toLocaleDateString("pt-BR") : "Não definida";
    const acoes = row.insertCell(4);
    if (isAdmin || isQualidade) {
      const btnEditar = document.createElement("button");
      btnEditar.textContent = "✏️";
      btnEditar.className = "btn btn-warning";
      btnEditar.style.marginRight = "5px";
      btnEditar.onclick = () => editarCapacitacao(id, cap);
      acoes.appendChild(btnEditar);
      const btnExcluir = document.createElement("button");
      btnExcluir.textContent = "🗑";
      btnExcluir.className = "btn btn-danger";
      btnExcluir.onclick = () => excluirCapacitacao(id);
      acoes.appendChild(btnExcluir);
    }
  }
}

function editarCapacitacao(id, cap) {
  document.getElementById("capId").value = id;
  document.getElementById("capTitulo").value = cap.titulo;
  document.getElementById("capDescricao").value = cap.descricao || "";
  document.getElementById("capCargaHoraria").value = cap.cargaHoraria;
  document.getElementById("capTrilhaId").value = cap.trilhaId || "";
  if (cap.dataRealizacao) {
    const dataStr = new Date(cap.dataRealizacao).toISOString().slice(0,10);
    document.getElementById("capData").value = dataStr;
  }
  document.getElementById("formCapTitle").innerText = "✏️ Editar Capacitação";
}

async function excluirCapacitacao(id) {
  if (!confirm("Excluir esta capacitação? Todas as participações serão perdidas.")) return;
  await remove(ref(db, `capacitacoes/${id}`));
  await registrarLog("capacitacao_excluida", { id });
  carregarCapacitacoes();
}

async function salvarCapacitacao() {
  const id = document.getElementById("capId").value;
  const titulo = document.getElementById("capTitulo").value.trim();
  if (!titulo) return alert("Título obrigatório");
  const dataRealizacao = document.getElementById("capData").value ? new Date(document.getElementById("capData").value).getTime() : null;
  const data = {
    titulo,
    descricao: document.getElementById("capDescricao").value.trim(),
    cargaHoraria: parseFloat(document.getElementById("capCargaHoraria").value) || 0,
    trilhaId: document.getElementById("capTrilhaId").value || null,
    dataRealizacao,
    atualizadaEm: Date.now()
  };
  const user = auth.currentUser;
  if (!id) {
    data.criadaEm = Date.now();
    data.criadaPor = user.email;
    const novoRef = push(ref(db, "capacitacoes"));
    await set(novoRef, data);
    await registrarLog("capacitacao_criada", { id: novoRef.key, titulo });
  } else {
    await update(ref(db, `capacitacoes/${id}`), data);
    await registrarLog("capacitacao_atualizada", { id });
  }
  limparFormCap();
  carregarCapacitacoes();
}

function limparFormCap() {
  document.getElementById("capId").value = "";
  document.getElementById("capTitulo").value = "";
  document.getElementById("capDescricao").value = "";
  document.getElementById("capCargaHoraria").value = "";
  document.getElementById("capTrilhaId").value = "";
  document.getElementById("capData").value = "";
  document.getElementById("formCapTitle").innerText = "Nova Capacitação";
}

// ==================== MINHAS CAPACITAÇÕES (inscrição e conclusão) ====================
async function carregarMinhasCapacitacoes() {
  const user = auth.currentUser;
  if (!user) return;
  currentUserEmail = user.email;
  const capsSnap = await get(ref(db, "capacitacoes"));
  const caps = capsSnap.val() || {};
  const partSnap = await get(ref(db, "participacoes"));
  const todasParts = partSnap.val() || {};
  const minhasParts = Object.entries(todasParts).filter(([_, p]) => p.usuarioEmail === currentUserEmail);
  const minhasMap = new Map();
  for (const [partId, part] of minhasParts) {
    minhasMap.set(part.capacitacaoId, { partId, part });
  }
  const trilhasSnap = await get(ref(db, "trilhas"));
  const trilhas = trilhasSnap.val() || {};
  tbodyMinhas.innerHTML = "";
  for (const [capId, cap] of Object.entries(caps)) {
    const participacao = minhasMap.get(capId);
    const status = participacao ? participacao.part.status : "nao_inscrito";
    const dataInscricao = participacao ? new Date(participacao.part.dataInscricao).toLocaleDateString("pt-BR") : "-";
    const dataConclusao = participacao?.part.dataConclusao ? new Date(participacao.part.dataConclusao).toLocaleDateString("pt-BR") : "-";
    const row = tbodyMinhas.insertRow();
    row.insertCell(0).textContent = cap.titulo;
    row.insertCell(1).textContent = trilhas[cap.trilhaId]?.nome || "Sem trilha";
    row.insertCell(2).innerHTML = status === "concluido" ? '<span class="badge badge-success">✅ Concluído</span>' : 
                                  (status === "inscrito" ? '<span class="badge badge-warning">🟡 Inscrito</span>' : '❌ Não inscrito');
    row.insertCell(3).textContent = dataInscricao;
    row.insertCell(4).textContent = dataConclusao;
    const acoes = row.insertCell(5);
    if (status === "nao_inscrito") {
      const btnInscrever = document.createElement("button");
      btnInscrever.textContent = "📝 Inscrever-se";
      btnInscrever.className = "btn btn-primary";
      btnInscrever.onclick = () => inscrever(capId);
      acoes.appendChild(btnInscrever);
    } else if (status === "inscrito") {
      const btnConcluir = document.createElement("button");
      btnConcluir.textContent = "✅ Concluir e emitir certificado";
      btnConcluir.className = "btn btn-success";
      btnConcluir.onclick = () => concluirParticipacao(participacao.partId, cap);
      acoes.appendChild(btnConcluir);
    } else if (status === "concluido") {
      const btnCert = document.createElement("button");
      btnCert.textContent = "📜 Ver Certificado";
      btnCert.className = "btn btn-warning";
      btnCert.onclick = () => exibirCertificado(participacao.partId, cap);
      acoes.appendChild(btnCert);
    }
  }
}

async function inscrever(capacitacaoId) {
  const user = auth.currentUser;
  if (!user) return;
  const partRef = push(ref(db, "participacoes"));
  await set(partRef, {
    capacitacaoId,
    usuarioEmail: user.email,
    dataInscricao: Date.now(),
    status: "inscrito",
    dataConclusao: null
  });
  await registrarLog("inscricao_capacitacao", { capacitacaoId });
  alert("Inscrição realizada com sucesso!");
  carregarMinhasCapacitacoes();
}

async function concluirParticipacao(participacaoId, capacitacao) {
  if (!confirm(`Confirmar conclusão da capacitação "${capacitacao.titulo}"?`)) return;
  await update(ref(db, `participacoes/${participacaoId}`), {
    status: "concluido",
    dataConclusao: Date.now()
  });
  await registrarLog("conclusao_capacitacao", { participacaoId, capacitacaoId: capacitacao.id });
  // Gerar certificado (salvar no nó certificados)
  const certRef = push(ref(db, "certificados"));
  const certData = {
    participacaoId,
    usuarioEmail: auth.currentUser.email,
    tituloCapacitacao: capacitacao.titulo,
    cargaHoraria: capacitacao.cargaHoraria,
    dataEmissao: Date.now(),
    hash: btoa(`${participacaoId}-${Date.now()}-${Math.random()}`)
  };
  await set(certRef, certData);
  alert("Capacitação concluída! Certificado gerado.");
  carregarMinhasCapacitacoes();
}

function exibirCertificado(participacaoId, capacitacao) {
  const userEmail = auth.currentUser.email;
  const dataConclusao = new Date().toLocaleDateString("pt-BR");
  const html = `
    <h2>Certificado de Conclusão</h2>
    <h3>${capacitacao.titulo}</h3>
    <p>Certificamos que <strong>${userEmail}</strong> concluiu com aproveitamento a capacitação em <strong>${capacitacao.titulo}</strong>, com carga horária de <strong>${capacitacao.cargaHoraria} horas</strong>.</p>
    <p>Data de emissão: ${dataConclusao}</p>
    <div class="certificado-footer">CME - Centro de Material e Esterilização<br>Certificado digital válido mediante consulta ao sistema de auditoria.</div>
  `;
  certificadoHtml.innerHTML = html;
  modalCertificado.style.display = "flex";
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
    const { logout } = await import("./auth.js");
    await logout();
    await registrarLog("logout", {});
    window.location.href = "login.html";
  } catch (error) {
    console.error("Erro ao fazer logout:", error);
    alert("Erro ao sair. Tente novamente.");
  }
}

// ==================== EVENTOS E INICIALIZAÇÃO ====================
document.getElementById("btnGerenciarTrilhas").addEventListener("click", () => {
  painelTrilhas.style.display = "block";
  painelCapacitacoes.style.display = "none";
  painelMinhas.style.display = "none";
  carregarTrilhas();
});
document.getElementById("btnGerenciarCapacitacoes").addEventListener("click", () => {
  painelTrilhas.style.display = "none";
  painelCapacitacoes.style.display = "block";
  painelMinhas.style.display = "none";
  carregarCapacitacoes();
  carregarTrilhas(); // para o select
});
document.getElementById("btnMinhasCapacitacoes").addEventListener("click", () => {
  painelTrilhas.style.display = "none";
  painelCapacitacoes.style.display = "none";
  painelMinhas.style.display = "block";
  carregarMinhasCapacitacoes();
});
document.getElementById("btnAdicionarTrilha").addEventListener("click", adicionarTrilha);
document.getElementById("btnSalvarCapacitacao").addEventListener("click", salvarCapacitacao);
document.getElementById("btnCancelarCap").addEventListener("click", limparFormCap);
document.getElementById("btnImprimirCertificado").addEventListener("click", () => {
  window.print();
});
document.getElementById("btnFecharCertificado").addEventListener("click", () => modalCertificado.style.display = "none");

// ==================== AUTH STATE ====================
onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.href = "login.html";
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) return window.location.href = "login.html";
  isAdmin = dados.permissao === "admin";
  isQualidade = dados.area === "qualidade";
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
  
  // Inicia com o painel de minhas capacitações (mais comum)
  painelMinhas.style.display = "block";
  painelTrilhas.style.display = "none";
  painelCapacitacoes.style.display = "none";
  await carregarMinhasCapacitacoes();
});

// ==================== LOGOUT ====================
const logoutBtn = document.getElementById("logout");
if (logoutBtn) {
  logoutBtn.addEventListener("click", fazerLogout);
}

// ==================== DROPDOWN DO USUÁRIO ====================
configurarDropdownUsuario();