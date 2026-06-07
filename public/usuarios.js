import { auth, db } from "./firebase.js";
import { iniciarPresencaGlobal, pararPresenca,marcarOfflineInstantaneo } from './presenca.js';
import { signOut, onAuthStateChanged, createUserWithEmailAndPassword } 
  from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { 
  ref, 
  onValue, 
  update, 
  remove, 
  get, 
  set 
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBdTLWybH4KfRtfUJpGP9PIBgvg84xDBhE",
  authDomain: "erpcmeteste.firebaseapp.com",
  databaseURL: "https://erpcmeteste-default-rtdb.firebaseio.com",
  projectId: "erpcmeteste",
  storageBucket: "erpcmeteste.firebasestorage.app",
  messagingSenderId: "245226284844",
  appId: "1:245226284844:web:922f6448c1952965652e89",
  measurementId: "G-0RQD8S5QK2"
};

const secondaryApp = initializeApp(firebaseConfig, "Secondary");
const secondaryAuth = getAuth(secondaryApp);

let isAdmin = false;
let currentUserEmail = null;
let currentUserUid = null;
let mostrarDesativados = false;
let presenceRef = null;
const listaUsuarios = document.getElementById("listaUsuarios");
const mostrarDesativadosCheckbox = document.getElementById("mostrarDesativados");

const avatarArea = {
  expurgo: "🧹",
  preparo: "🧪",
  organizacao: "📦"
};

// Event Listeners
document.getElementById("btnVoltar")?.addEventListener("click", () => {
  window.location.href = "index.html";
});

document.getElementById("btnLogout")?.addEventListener("click", async () => {
  if (!confirm("Deseja realmente sair?")) return;
  
  await marcarOfflineInstantaneo(currentUserUid, currentUserEmail);
  
  // Fazer logout
  await signOut(auth);
  window.location.href = "login.html";
});

mostrarDesativadosCheckbox?.addEventListener("change", (e) => {
  mostrarDesativados = e.target.checked;
  carregarUsuarios();
});

document.getElementById("btnCriarUsuario")?.addEventListener("click", async () => {
  if (!isAdmin) {
    alert("Apenas admin pode criar usuários!");
    return;
  }

  const nome = document.getElementById("novoNome")?.value.trim();
  const email = document.getElementById("novoEmail")?.value.trim();
  const senha = document.getElementById("novaSenha")?.value.trim();
  const area = document.getElementById("novaArea")?.value;
  const permissao = document.getElementById("novaPermissao")?.value;

  if (!email || !email.includes("@")) {
    alert("Email inválido");
    return;
  }

  if (!senha || senha.length < 6) {
    alert("Senha precisa ter pelo menos 6 caracteres");
    return;
  }

  if (!nome) {
    alert("Nome é obrigatório");
    return;
  }

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, senha);
    const uid = cred.user.uid;

    await set(ref(db, `usuarios/${uid}`), {
      nome: nome,
      email: email,
      area: area,
      permissao: permissao,
      ativo: true
    });

    alert("Usuário criado com sucesso!");
    
    document.getElementById("novoNome").value = "";
    document.getElementById("novoEmail").value = "";
    document.getElementById("novaSenha").value = "";
    document.getElementById("novaArea").value = "expurgo";
    document.getElementById("novaPermissao").value = "usuario";
    
    carregarUsuarios();
    
  } catch (erro) {
    console.error("Erro ao criar usuário:", erro);
    alert("Erro: " + erro.message);
  }
});

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "login.html";
    return;
  }

  currentUserEmail = user.email;
  currentUserUid = user.uid;
  
  // 🔥 INICIAR SISTEMA DE PRESENÇA
  iniciarPresencaGlobal(user.uid, user.email);
  
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();

  if (!dados || dados.permissao !== "admin") {
    alert("Acesso negado! Você não tem permissão de administrador.");
    window.location.href = "index.html";
    return;
  }

  isAdmin = true;
  carregarUsuarios();
});

function carregarUsuarios() {
  onValue(ref(db, "usuarios"), (snap) => {
    const dados = snap.val();
    
    // 🔥 TAMBÉM CARREGAR DADOS DE PRESENÇA
    onValue(ref(db, "presenca"), (presencaSnap) => {
      const presenca = presencaSnap.val() || {};
      
      if (!listaUsuarios) return;
      listaUsuarios.innerHTML = "";

      if (!dados) {
        listaUsuarios.innerHTML = "<div style='text-align:center;padding:40px;color:#999;'>Nenhum usuário encontrado</div>";
        return;
      }

      let usuariosArray = [];
      for (let uid in dados) {
        const u = dados[uid];
        const userPresence = presenca[uid] || { status: "offline", ultimaAtividade: null };
        usuariosArray.push({ uid, ...u, presenca: userPresence });
      }
      
      const usuariosFiltrados = mostrarDesativados 
        ? usuariosArray 
        : usuariosArray.filter(u => u.ativo !== false);
      
      if (usuariosFiltrados.length === 0) {
        listaUsuarios.innerHTML = "<div style='text-align:center;padding:40px;color:#999;'>Nenhum usuário ativo encontrado</div>";
        return;
      }
      
      for (const usuario of usuariosFiltrados) {
        const card = criarCardUsuario(usuario.uid, usuario);
        listaUsuarios.appendChild(card);
      }
    });
  });
}

window.desativarUsuario = async (uid, email) => {
  if (!isAdmin) return;
  if (email === currentUserEmail) {
    alert("Você não pode desativar a si mesmo!");
    return;
  }
  
  if (!confirm(`Desativar usuário: ${email}?`)) return;
  
  try {
    await update(ref(db, `usuarios/${uid}`), { ativo: false });
    alert(`✅ Usuário ${email} desativado!`);
    carregarUsuarios();
  } catch (erro) {
    console.error("Erro ao desativar:", erro);
    alert("Erro ao desativar usuário");
  }
};

window.reativarUsuario = async (uid, email) => {
  if (!isAdmin) return;
  if (!confirm(`Reativar usuário: ${email}?`)) return;
  
  try {
    await update(ref(db, `usuarios/${uid}`), { ativo: true });
    alert(`✅ Usuário ${email} reativado!`);
    carregarUsuarios();
  } catch (erro) {
    console.error("Erro ao reativar:", erro);
    alert("Erro ao reativar usuário");
  }
};

function criarCardUsuario(uid, usuario) {
  const card = document.createElement("div");
  const isCurrentUser = uid === currentUserUid;
  
  card.className = `usuario-card ${usuario.ativo === false ? 'desativado' : ''}`;
  
  if (isCurrentUser) {
    card.classList.add('usuario-atual');
  }

  // 🔥 DETERMINAR STATUS ONLINE
  const presenca = usuario.presenca || { status: "offline", ultimaAtividade: null };
  const isOnline = presenca.status === "online";
  
  // Verificar se a última atividade foi há menos de 1 minuto (fallback)
  const ultimaAtividade = presenca.ultimaAtividade || 0;
  const agora = Date.now();
  const minutosDesdeUltima = Math.floor((agora - ultimaAtividade) / 60000);
  const estaOnline = (isOnline && minutosDesdeUltima < 2) || (ultimaAtividade && minutosDesdeUltima < 1);
  
  const statusIcon = estaOnline ? "🟢" : "⚫";
  const statusText = estaOnline ? "Online" : "Offline";
  const statusClass = estaOnline ? "status-online" : "status-offline";
  
  // 🔥 INFO DE ÚLTIMA ATIVIDADE
  let ultimaAtividadeTexto = "";
  if (ultimaAtividade && !estaOnline) {
    const diffMins = minutosDesdeUltima;
    if (diffMins < 60) {
      ultimaAtividadeTexto = `⏱️ ${diffMins} min atrás`;
    } else if (diffMins < 1440) {
      ultimaAtividadeTexto = `⏱️ ${Math.floor(diffMins / 60)}h atrás`;
    } else {
      ultimaAtividadeTexto = `📅 ${new Date(ultimaAtividade).toLocaleDateString("pt-BR")}`;
    }
  }

  const avatar = avatarArea[usuario.area] || "👤";
  const voceIndicator = isCurrentUser ? '<span style="background: #ffc107; color: #333; padding: 2px 8px; border-radius: 12px; font-size: 10px; margin-left: 8px;">⭐ VOCÊ</span>' : '';
  
  card.innerHTML = `
    <div class="card-header">
      <div class="usuario-nome">
        ${avatar} ${usuario.nome || "Sem nome"}
        ${voceIndicator}
        <span class="status-badge ${usuario.ativo === false ? 'status-inativo' : 'status-ativo'}">
          ${usuario.ativo === false ? '❌ INATIVO' : '✅ ATIVO'}
        </span>
      </div>
      <div class="status-presenca ${statusClass}" title="${statusText} - ${ultimaAtividadeTexto}">
        ${statusIcon} ${statusText}
      </div>
    </div>
    <div class="usuario-email">📧 ${usuario.email}</div>
    ${ultimaAtividadeTexto ? `<div class="usuario-ultima-atividade">${ultimaAtividadeTexto}</div>` : ''}
    <div class="usuario-info">
      <span class="usuario-area">🏥 ${usuario.area}</span>
      <span class="usuario-permissao ${usuario.permissao === 'admin' ? 'admin' : ''}">
        ${usuario.permissao === 'admin' ? '👑 Admin' : '👤 Usuário'}
      </span>
    </div>
    <div class="card-acoes">
      <select class="select-mini" data-uid="${uid}" data-field="area" ${isCurrentUser ? 'disabled' : ''}>
        <option value="expurgo" ${usuario.area === 'expurgo' ? 'selected' : ''}>🧼 Expurgo</option>
        <option value="preparo" ${usuario.area === 'preparo' ? 'selected' : ''}>⚕️ Preparo</option>
        <option value="organizacao" ${usuario.area === 'organizacao' ? 'selected' : ''}>📦 Organização</option>
      </select>
      <select class="select-mini" data-uid="${uid}" data-field="permissao" ${isCurrentUser ? 'disabled' : ''}>
        <option value="usuario" ${usuario.permissao === 'usuario' ? 'selected' : ''}>👤 Usuário</option>
        <option value="admin" ${usuario.permissao === 'admin' ? 'selected' : ''}>👑 Admin</option>
      </select>
      ${usuario.ativo === false 
        ? `<button class="btn-reativar" data-uid="${uid}" data-email="${usuario.email}" ${isCurrentUser ? 'disabled' : ''}>🔄 Reativar</button>`
        : `<button class="btn-desativar" data-uid="${uid}" data-email="${usuario.email}" ${isCurrentUser ? 'disabled' : ''}>🔴 Desativar</button>`
      }
    </div>
  `;

  if (!isCurrentUser) {
    card.querySelectorAll('.select-mini').forEach(select => {
      const field = select.dataset.field;
      const userId = select.dataset.uid;
      select.addEventListener('change', (e) => {
        const newValue = e.target.value;
        if (field === 'area') {
          alterarArea(userId, newValue);
        } else if (field === 'permissao') {
          alterarPermissao(userId, newValue);
        }
      });
    });

    const btn = card.querySelector('.btn-desativar, .btn-reativar');
    if (btn) {
      const userId = btn.dataset.uid;
      const userEmail = btn.dataset.email;
      if (btn.classList.contains('btn-desativar')) {
        btn.addEventListener('click', () => desativarUsuario(userId, userEmail));
      } else {
        btn.addEventListener('click', () => reativarUsuario(userId, userEmail));
      }
    }
  } else {
    card.querySelectorAll('select, button').forEach(el => {
      el.style.opacity = '0.5';
      el.style.cursor = 'not-allowed';
    });
  }

  return card;
}

window.alterarArea = (uid, novaArea) => {
  if (!isAdmin) return;
  if (!confirm(`Alterar área para "${novaArea}"?`)) return;
  
  update(ref(db, `usuarios/${uid}`), { area: novaArea })
    .then(() => carregarUsuarios())
    .catch((erro) => alert("Erro ao atualizar área"));
};

window.alterarPermissao = (uid, novaPermissao) => {
  if (!isAdmin) return;
  if (!confirm(`Alterar permissão para "${novaPermissao}"?`)) return;
  
  update(ref(db, `usuarios/${uid}`), { permissao: novaPermissao })
    .then(() => carregarUsuarios())
    .catch((erro) => alert("Erro ao atualizar permissão"));
};