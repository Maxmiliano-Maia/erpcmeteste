import { db, auth } from "./firebase.js";
import { ref, get, set, update } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged, updatePassword, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

let currentUser = null;
let userData = {};

// ==================== CARREGAR DADOS DO USUÁRIO ====================
async function carregarPerfil() {
  const user = auth.currentUser;
  if (!user) return;
  currentUser = user;
  document.getElementById("emailInfo").innerText = user.email;
  
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val() || {};
  userData = dados;
  
  document.getElementById("nome").value = dados.nome || "";
  document.getElementById("telefone").value = dados.telefone || "";
  document.getElementById("area").value = dados.area || "";
  document.getElementById("permissao").value = dados.permissao || "usuario";
  
  // Se não for admin, desabilitar campo de permissão (já está disabled)
  // mas podemos manter disabled para todos.
}

// ==================== SALVAR DADOS ====================
async function salvarPerfil(e) {
  e.preventDefault();
  const nome = document.getElementById("nome").value.trim();
  if (!nome) {
    exibirMensagem("Nome é obrigatório!", "erro");
    return;
  }
  const telefone = document.getElementById("telefone").value.trim();
  const area = document.getElementById("area").value;
  // Permissão: só admin pode alterar, então pegamos do userData existente
  const permissao = userData.permissao || "usuario";
  
  try {
    await update(ref(db, `usuarios/${currentUser.uid}`), {
      nome: nome,
      telefone: telefone,
      area: area,
      permissao: permissao,
      email: currentUser.email
    });
    exibirMensagem("✅ Perfil atualizado com sucesso!", "sucesso");
    // Atualizar nome na topbar
    document.getElementById("nomeUsuario").innerText = nome || currentUser.email;
  } catch (error) {
    console.error(error);
    exibirMensagem("❌ Erro ao salvar: " + error.message, "erro");
  }
}

// ==================== ALTERAR SENHA ====================
async function alterarSenha() {
  const senhaAtual = prompt("Digite sua senha atual:");
  if (!senhaAtual) return;
  const novaSenha = prompt("Digite a nova senha (mínimo 6 caracteres):");
  if (!novaSenha || novaSenha.length < 6) {
    alert("A nova senha deve ter pelo menos 6 caracteres.");
    return;
  }
  const confirmar = prompt("Confirme a nova senha:");
  if (novaSenha !== confirmar) {
    alert("As senhas não coincidem.");
    return;
  }
  
  try {
    const credential = EmailAuthProvider.credential(currentUser.email, senhaAtual);
    await reauthenticateWithCredential(currentUser, credential);
    await updatePassword(currentUser, novaSenha);
    alert("✅ Senha alterada com sucesso!");
  } catch (error) {
    console.error(error);
    if (error.code === 'auth/wrong-password') {
      alert("❌ Senha atual incorreta.");
    } else {
      alert("❌ Erro ao alterar senha: " + error.message);
    }
  }
}

// ==================== MENSAGEM ====================
function exibirMensagem(msg, tipo) {
  const div = document.getElementById("mensagem");
  div.textContent = msg;
  div.className = `mensagem ${tipo}`;
  div.style.display = "block";
  setTimeout(() => {
    div.style.display = "none";
  }, 4000);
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

// ==================== LOGOUT ====================
async function fazerLogout() {
  try {
    const { logout } = await import("./auth.js");
    await logout();
    window.location.href = "login.html";
  } catch (error) {
    console.error(error);
    alert("Erro ao sair.");
  }
}

// ==================== BOTÕES ADMIN ====================
function configurarBotoesAdmin(isAdmin) {
  const btnConfig = document.getElementById("btnConfiguracoes");
  if (btnConfig) btnConfig.addEventListener("click", () => location.href = "configuracoes.html");
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "block";
    btnUsuarios.addEventListener("click", () => location.href = "usuarios.html");
  }
  const adminMenu = document.getElementById("adminMenu");
  if (isAdmin && adminMenu) adminMenu.style.display = "inline-block";
}

// ==================== AUTH STATE ====================
onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.href = "login.html";
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) return window.location.href = "login.html";
  
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;
  const isAdmin = dados.permissao === "admin";
  configurarBotoesAdmin(isAdmin);
  await carregarPerfil();
});

// ==================== EVENTOS ====================
document.getElementById("formPerfil").addEventListener("submit", salvarPerfil);
document.getElementById("btnAlterarSenha").addEventListener("click", alterarSenha);
document.getElementById("logout").addEventListener("click", fazerLogout);
document.getElementById("meuPerfil")?.addEventListener("click", () => location.href = "perfil.html");

configurarDropdownUsuario();