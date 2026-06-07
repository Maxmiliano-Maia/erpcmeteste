// pacientes.js
import { auth, db } from "./firebase.js";
import { ref, get, set, update, remove, push } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { logout } from './auth.js';

let isAdmin = false;

// ==================== FUNÇÃO AUXILIAR ====================
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ==================== BUSCAR MATERIAIS EM USO POR PACIENTE ====================
async function buscarMateriaisDoPaciente(prontuario) {
  if (!prontuario) return [];
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  const resultado = [];
  for (let id in materiais) {
    const m = materiais[id];
    if (m.status === "em_uso" && m.pacienteVinculado === prontuario) {
      resultado.push({
        descricao: m.descricao,
        quantidade: m.quantidade || 1,
        lote: m.lote,
        setor: m.setorDestino,
        dataEmUso: m.dataEmUso
      });
    }
  }
  
  return resultado;
}

// ==================== CARREGAR PACIENTES ====================
async function carregarPacientes() {
  try {
    const snap = await get(ref(db, "pacientes"));
    const pacientes = snap.val() || {};
    const container = document.getElementById("listaPacientes");
    if (!container) return;
    
    if (Object.keys(pacientes).length === 0) {
      container.innerHTML = '<div style="text-align:center; padding:20px;">Nenhum paciente cadastrado.</div>';
      return;
    }
    
    let html = `<table class="tabela-pacientes">
      <thead>
        <tr><th>Nome</th><th>Prontuário</th><th>Nascimento</th><th>Setor</th><th>Ações</th></tr>
      </thead>
      <tbody>`;
    
    for (let id in pacientes) {
  const p = pacientes[id];

  html += `<tr>
    <td>${escapeHtml(p.nome)}</td>
    <td>${escapeHtml(p.prontuario || '')}</td>
    <td>${
       p.nascimento
    ? p.nascimento.includes('-')
      ? p.nascimento.split('-').reverse().join('/')
      : p.nascimento
    : ''
    }</td>
    <td>${p.setor || ''}</td>
    <td>
      <button class="btn-ver-materiais" data-prontuario="${escapeHtml(p.prontuario)}" title="Ver materiais em uso">🔍 Ver materiais</button>
      <button class="btn-editar" data-id="${id}">✏️ Editar</button>
      <button class="btn-excluir" data-id="${id}">🗑 Excluir</button>
    </td>
  </tr>`;
}
    html += `</tbody></table>`;
    container.innerHTML = html;
    
    // Eventos dos botões
    document.querySelectorAll('.btn-editar').forEach(btn => {
      btn.addEventListener('click', () => editarPaciente(btn.dataset.id));
    });
    document.querySelectorAll('.btn-excluir').forEach(btn => {
      btn.addEventListener('click', () => excluirPaciente(btn.dataset.id));
    });
    
    // Eventos dos botões "Ver materiais"
    document.querySelectorAll('.btn-ver-materiais').forEach(btn => {
      btn.addEventListener('click', async () => {
        const prontuario = btn.dataset.prontuario;
        const materiais = await buscarMateriaisDoPaciente(prontuario);
        if (materiais.length === 0) {
          alert(`📭 Nenhum material em uso para o paciente ${prontuario}.`);
          return;
        }
        
        // Criar modal
        const modal = document.createElement('div');
        modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); display:flex; align-items:center; justify-content:center; z-index:10000;';
        modal.innerHTML = `
          <div style="background:white; border-radius:12px; width:90%; max-width:700px; max-height:80vh; overflow:auto; padding:20px;">
            <h3 style="margin:0 0 15px 0;">📦 Materiais em uso - Paciente ${escapeHtml(prontuario)}</h3>
            <table style="width:100%; border-collapse:collapse;">
              <thead><tr style="background:#f0f0f0;"><th>Material</th><th>Qtd</th><th>Lote</th><th>Setor</th><th>Desde</th></tr></thead>
              <tbody>
                ${materiais.map(m => `
                  <tr>
                    <td>${escapeHtml(m.descricao)}</td>
                    <td style="text-align:center">${m.quantidade}</td>
                    <td>${escapeHtml(m.lote || 'N/A')}</td>
                    <td>${escapeHtml(m.setor || '-')}</td>
                    <td>${m.dataEmUso ? new Date(m.dataEmUso).toLocaleDateString('pt-BR') : '-'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
            <button id="btnFecharModalMateriais" style="margin-top:20px; background:#6c757d; color:white; border:none; padding:8px 16px; border-radius:6px;">Fechar</button>
          </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('#btnFecharModalMateriais').onclick = () => modal.remove();
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
      });
    });
  } catch (error) {
    console.error("Erro ao carregar pacientes:", error);
    document.getElementById("listaPacientes").innerHTML = `<div style="color:red;">Erro ao carregar pacientes.</div>`;
  }
}

// ==================== SALVAR PACIENTE ====================
async function salvarPaciente() {
  const id = document.getElementById("pacienteIdEdit").value;
  const nome = document.getElementById("pacienteNome").value.trim();
  if (!nome) {
    alert("Nome é obrigatório");
    return;
  }
  
  const data = {
    nome: nome,
    prontuario: document.getElementById("pacienteProntuario").value.trim(),
    nascimento: document.getElementById("pacienteNascimento").value,
    setor: document.getElementById("pacienteSetor").value,
    atualizadoEm: Date.now()
  };
  
  try {
    if (id) {
      await update(ref(db, `pacientes/${id}`), data);
      alert("✅ Paciente atualizado com sucesso!");
    } else {
      data.criadoEm = Date.now();
      const novoRef = push(ref(db, "pacientes"));
      await set(novoRef, data);
      alert("✅ Paciente cadastrado com sucesso!");
    }
    limparFormulario();
    await carregarPacientes();
  } catch (error) {
    console.error("Erro ao salvar paciente:", error);
    alert("❌ Erro ao salvar paciente. Verifique o console.");
  }
}

// ==================== EDITAR PACIENTE ====================
async function editarPaciente(id) {
  try {
    const snap = await get(ref(db, `pacientes/${id}`));
    const paciente = snap.val();
    if (!paciente) return;
    
    document.getElementById("pacienteIdEdit").value = id;
    document.getElementById("pacienteNome").value = paciente.nome || "";
    document.getElementById("pacienteProntuario").value = paciente.prontuario || "";
    document.getElementById("pacienteNascimento").value = paciente.nascimento || "";
    document.getElementById("pacienteSetor").value = paciente.setor || "";
  } catch (error) {
    console.error("Erro ao editar paciente:", error);
    alert("Erro ao carregar dados do paciente.");
  }
}

// ==================== EXCLUIR PACIENTE ====================
async function excluirPaciente(id) {
  if (!confirm("Tem certeza que deseja excluir este paciente permanentemente?")) return;
  try {
    await remove(ref(db, `pacientes/${id}`));
    alert("✅ Paciente excluído!");
    await carregarPacientes();
  } catch (error) {
    console.error("Erro ao excluir paciente:", error);
    alert("❌ Erro ao excluir paciente.");
  }
}

// ==================== LIMPAR FORMULÁRIO ====================
function limparFormulario() {
  document.getElementById("pacienteIdEdit").value = "";
  document.getElementById("pacienteNome").value = "";
  document.getElementById("pacienteProntuario").value = "";
  document.getElementById("pacienteNascimento").value = "";
  document.getElementById("pacienteSetor").value = "";
}

// ==================== CONFIGURAR DROPDOWN DO USUÁRIO ====================
function configurarDropdownUsuario() {
  const usuarioMenu = document.getElementById("usuarioMenu");
  const dropdownMenu = document.getElementById("dropdownMenu");
  if (usuarioMenu && dropdownMenu) {
    usuarioMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      dropdownMenu.classList.toggle("show");
    });
    document.addEventListener("click", () => {
      dropdownMenu.classList.remove("show");
    });
  }
}

// ==================== LOGOUT ====================
async function fazerLogout() {
  try {
    await logout();
    window.location.href = "login.html";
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
  
  isAdmin = dados.permissao === "admin";
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;
  
  // Mostrar menu Admin no topo
  const adminMenu = document.getElementById("adminMenu");
  if (isAdmin && adminMenu) {
    adminMenu.style.display = "inline-block";
  }
  
  // Botão "Gerenciar Funcionários" (dentro do dropdown do usuário)
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "block";
  }
  
  configurarDropdownUsuario();
  await carregarPacientes();
});

// ==================== EVENTOS ====================
document.getElementById("btnSalvarPaciente").addEventListener("click", salvarPaciente);

const logoutBtn = document.getElementById("logout");
if (logoutBtn) logoutBtn.addEventListener("click", fazerLogout);