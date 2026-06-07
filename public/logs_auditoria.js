import { db, auth } from "./firebase.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

let todosLogs = [];
let isAdmin = false;

// ==================== CARREGAR LOGS ====================
async function carregarLogs(limite = 1000) {
  try {
    const logsRef = ref(db, "logs_auditoria");
    const snap = await get(logsRef);
    todosLogs = [];
    snap.forEach(child => {
      todosLogs.push({ id: child.key, ...child.val() });
    });
    todosLogs.sort((a, b) => b.timestamp - a.timestamp);
    exibirLogs();
    console.log(`📜 ${todosLogs.length} logs carregados`);
  } catch (error) {
    console.error("Erro ao carregar logs:", error);
    document.getElementById("logsContainer").innerHTML = `<div style="color: red;">❌ Erro ao carregar logs: ${error.message}</div>`;
  }
}

function exibirLogs(filtro = {}) {
  let filtrados = [...todosLogs];
  
  if (filtro.usuario && filtro.usuario !== "") {
    filtrados = filtrados.filter(log => log.usuario && log.usuario.toLowerCase().includes(filtro.usuario.toLowerCase()));
  }
  if (filtro.acao && filtro.acao !== "") {
    filtrados = filtrados.filter(log => log.acao === filtro.acao);
  }
  
  // 🔥 CORREÇÃO: tratar datas considerando o horário local e o final do dia
  if (filtro.dataInicio && filtro.dataInicio !== "") {
    const [ano, mes, dia] = filtro.dataInicio.split('-');
    const inicio = new Date(parseInt(ano), parseInt(mes)-1, parseInt(dia)).getTime();
    filtrados = filtrados.filter(log => log.timestamp >= inicio);
  }
  if (filtro.dataFim && filtro.dataFim !== "") {
    const [ano, mes, dia] = filtro.dataFim.split('-');
    const fim = new Date(parseInt(ano), parseInt(mes)-1, parseInt(dia), 23, 59, 59, 999).getTime();
    filtrados = filtrados.filter(log => log.timestamp <= fim);
  }

  const container = document.getElementById("logsContainer");
  if (filtrados.length === 0) {
    container.innerHTML = "<p style='text-align:center; padding:40px;'>📭 Nenhum log encontrado com os filtros selecionados.</p>";
    return;
  }

  let html = `<table class="tabela-logs">
    <thead>
      <tr><th>Data/Hora</th><th>Usuário</th><th>Ação</th><th>Detalhes</th></tr>
    </thead>
    <tbody>`;
  for (const log of filtrados) {
    const data = new Date(log.timestamp).toLocaleString("pt-BR");
    const detalhes = JSON.stringify(log.detalhes, null, 2);
    html += `<tr>
      <td>${data}</td>
      <td>${log.usuario || "?"}</td>
      <td>${log.acao}</td>
      <td><pre style="margin:0; font-size:11px; max-width:300px; overflow-x:auto;">${detalhes}</pre></td>
    </tr>`;
  }
  html += `</tbody></table>`;
  container.innerHTML = html;
}

// ==================== EXPORTAR CSV ====================
function exportarCSV() {
  if (!todosLogs.length) {
    alert("Sem logs para exportar");
    return;
  }
  const dados = todosLogs.map(log => ({
    timestamp: new Date(log.timestamp).toLocaleString("pt-BR"),
    usuario: log.usuario,
    acao: log.acao,
    detalhes: JSON.stringify(log.detalhes)
  }));
  const headers = Object.keys(dados[0]);
  const csvRows = [headers.join(",")];
  for (const row of dados) {
    const values = headers.map(h => `"${(row[h] || "").toString().replace(/"/g, '""')}"`);
    csvRows.push(values.join(","));
  }
  const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `logs_auditoria_${new Date().toISOString().slice(0,19)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

// ==================== APLICAR FILTROS ====================
function aplicarFiltros() {
  const dataInicio = document.getElementById("dataInicio").value;
  const dataFim = document.getElementById("dataFim").value;
  const usuario = document.getElementById("filtroUsuario").value;
  const acao = document.getElementById("filtroAcao").value;
  exibirLogs({ dataInicio, dataFim, usuario, acao });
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
    window.location.href = "login.html";
  } catch (error) {
    console.error("Erro ao fazer logout:", error);
    alert("Erro ao sair. Tente novamente.");
  }
}

// ==================== AUTH STATE ====================
onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.href = "login.html";
  
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) return window.location.href = "login.html";
  
  isAdmin = dados.permissao === "admin";
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;
  
  const adminMenu = document.getElementById("adminMenu");
  if (isAdmin && adminMenu) adminMenu.style.display = "inline-block";
  
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "block";
  }
  
  await carregarLogs();
});

// ==================== EVENTOS ====================
document.getElementById("btnFiltrar")?.addEventListener("click", aplicarFiltros);
document.getElementById("btnExportarCSV")?.addEventListener("click", exportarCSV);

const logoutBtn = document.getElementById("logout");
if (logoutBtn) logoutBtn.addEventListener("click", fazerLogout);

configurarDropdownUsuario();

console.log("📜 Módulo de logs de auditoria carregado");