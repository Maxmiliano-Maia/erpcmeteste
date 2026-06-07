import { db, auth } from "./firebase.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

// ==================== RASTREAMENTO POR PACIENTE ====================
async function rastrearPorPaciente(pacienteId) {
  const vinculosSnap = await get(ref(db, "vinculos_paciente"));
  const vinculos = vinculosSnap.val() || {};
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  const resultado = [];
  for (let vid in vinculos) {
    const v = vinculos[vid];
    if (v.pacienteId === pacienteId) {
      const material = materiais[v.materialId] || {};
      resultado.push({
        material: material.descricao || "Material não encontrado",
        lote: material.lote || "N/A",
        setor: v.setor,
        dataVinculo: new Date(v.dataVinculo).toLocaleString("pt-BR"),
        dataDesvinculo: v.dataDesvinculo ? new Date(v.dataDesvinculo).toLocaleString("pt-BR") : "Em uso",
        observacao: v.observacao || ""
      });
    }
  }
  return resultado;
}

// ==================== EXIBIR RESULTADOS ====================
function exibirResultado(dados) {
  const divResultado = document.getElementById("resultado");
  if (!dados.length) {
    divResultado.innerHTML = '<div class="sem-resultado">✅ Nenhum material encontrado para este paciente.</div>';
    return;
  }
  let html = `<table><thead><tr><th>Material</th><th>Lote</th><th>Setor</th><th>Data Vínculo</th><th>Data Desvinculo</th><th>Obs</th></tr></thead><tbody>`;
  for (const item of dados) {
    html += `<tr>
              <td>${item.material}</td>
              <td>${item.lote}</td>
              <td>${item.setor}</td>
              <td>${item.dataVinculo}</td>
              <td>${item.dataDesvinculo}</td>
              <td>${item.observacao}</td>
            </tr>`;
  }
  html += `</tbody></table>`;
  divResultado.innerHTML = html;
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

// ==================== BOTÕES ADMINISTRATIVOS ====================
function configurarBotoesAdmin(isAdmin) {
  // Botão Configurações
  const btnConfig = document.getElementById("btnConfiguracoes");
  if (btnConfig) {
    btnConfig.addEventListener("click", () => window.location.href = "configuracoes.html");
  }
  // Botão Gerenciar Funcionários (só aparece se admin)
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "block";
    btnUsuarios.addEventListener("click", () => window.location.href = "usuarios.html");
  } else if (btnUsuarios) {
    btnUsuarios.style.display = "none";
  }
  // Menu Admin no topo
  const adminMenu = document.getElementById("adminMenu");
  if (isAdmin && adminMenu) adminMenu.style.display = "inline-block";
}

// ==================== EVENTO DO BOTÃO BUSCAR ====================
document.getElementById("btnBuscar").addEventListener("click", async () => {
  const pacienteId = document.getElementById("pacienteId").value.trim();
  if (!pacienteId) return alert("Digite o ID do paciente");
  const dados = await rastrearPorPaciente(pacienteId);
  exibirResultado(dados);
});

// ==================== AUTH STATE ====================
onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.href = "login.html";
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) return window.location.href = "login.html";
  
  const isAdmin = dados.permissao === "admin";
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;
  
  configurarBotoesAdmin(isAdmin);
  configurarDropdownUsuario();
});

// ==================== LOGOUT ====================
const logoutBtn = document.getElementById("logout");
if (logoutBtn) logoutBtn.addEventListener("click", fazerLogout);