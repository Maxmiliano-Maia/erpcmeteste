// localizacoes.js
import { auth, db } from "./firebase.js";
import { ref, get, set, update, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

let isAdmin = false;

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

async function carregarLocalizacoes() {
  try {
    const snap = await get(ref(db, "localizacoes"));
    const locs = snap.val() || {};
    const container = document.getElementById("listaLocalizacoes");
    if (!container) {
      console.error("Elemento #listaLocalizacoes não encontrado");
      return;
    }
    container.innerHTML = "";
    
    if (Object.keys(locs).length === 0) {
      container.innerHTML = '<div style="text-align:center; color:#999; padding:20px;">Nenhuma localização cadastrada</div>';
      return;
    }
    
    for (let [id, loc] of Object.entries(locs)) {
      const card = document.createElement("div");
      card.className = "card";
      card.style.marginBottom = "10px";
      card.style.padding = "15px";
      card.style.borderRadius = "8px";
      card.style.border = "1px solid #ddd";
      card.style.backgroundColor = loc.ativo === false ? "#f8f9fa" : "white";
      card.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <span><strong>📍 ${escapeHtml(loc.nome)}</strong> ${loc.ativo === false ? '(Inativa)' : '(Ativa)'}</span>
          <div>
            <button class="btn-toggle" data-id="${id}" style="background: #17a2b8; color: white; border: none; padding: 5px 10px; border-radius: 4px; margin-right: 5px;">
              ${loc.ativo === false ? 'Ativar' : 'Inativar'}
            </button>
            <button class="btn-excluir" data-id="${id}" style="background: #dc3545; color: white; border: none; padding: 5px 10px; border-radius: 4px;">
              Excluir
            </button>
          </div>
        </div>
      `;
      container.appendChild(card);
    }
    
    // Adicionar eventos após criar os cards
    document.querySelectorAll('.btn-toggle').forEach(btn => {
      btn.removeEventListener('click', toggleHandler);
      btn.addEventListener('click', toggleHandler);
    });
    document.querySelectorAll('.btn-excluir').forEach(btn => {
      btn.removeEventListener('click', excluirHandler);
      btn.addEventListener('click', excluirHandler);
    });
  } catch (error) {
    console.error("Erro ao carregar localizações:", error);
    alert("Erro ao carregar localizações. Verifique as regras de segurança.");
  }
}

// Handlers separados para conseguir remover eventos se necessário
async function toggleHandler(e) {
  const id = e.currentTarget.dataset.id;
  await toggleLocalizacao(id);
}

async function excluirHandler(e) {
  const id = e.currentTarget.dataset.id;
  await excluirLocalizacao(id);
}

async function adicionarLocalizacao() {
  console.log("🔧 adicionarLocalizacao chamada");
  const nome = document.getElementById("novaLocalizacao").value.trim();
  if (!nome) {
    alert("Digite um nome para a localização");
    return;
  }
  const id = nome.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  console.log(`📝 Adicionando localização: ${nome} (ID: ${id})`);
  try {
    await set(ref(db, `localizacoes/${id}`), {
      nome: nome,
      ativo: true,
      criadoEm: Date.now(),
      criadoPor: auth.currentUser?.email || "sistema"
    });
    document.getElementById("novaLocalizacao").value = "";
    await carregarLocalizacoes();
    alert(`✅ Localização "${nome}" adicionada com sucesso!`);
  } catch (error) {
    console.error("Erro ao adicionar localização:", error);
    alert("❌ Erro de permissão. Apenas administradores podem adicionar localizações.");
  }
}

async function toggleLocalizacao(id) {
  try {
    const snap = await get(ref(db, `localizacoes/${id}`));
    const ativo = snap.val()?.ativo;
    await update(ref(db, `localizacoes/${id}`), { ativo: !ativo });
    await carregarLocalizacoes();
  } catch (error) {
    console.error("Erro ao alterar status:", error);
    alert("Erro ao alterar status. Verifique suas permissões.");
  }
}

async function excluirLocalizacao(id) {
  if (!confirm("Tem certeza que deseja excluir permanentemente esta localização?")) return;
  try {
    await remove(ref(db, `localizacoes/${id}`));
    await carregarLocalizacoes();
  } catch (error) {
    console.error("Erro ao excluir:", error);
    alert("Erro ao excluir localização.");
  }
}

onAuthStateChanged(auth, async (user) => {
  console.log("🔐 Auth state changed", user?.email);
  if (!user) {
    window.location.href = "login.html";
    return;
  }
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  console.log("Dados do usuário:", dados);
  if (!dados || dados.permissao !== "admin") {
    alert("Acesso negado. Apenas administradores podem gerenciar localizações.");
    window.location.href = "index.html";
    return;
  }
  isAdmin = true;
  
  // Aguarda o DOM carregar
  const init = () => {
    const btn = document.getElementById("btnAdicionarLocalizacao");
    if (btn) {
      console.log("✅ Botão encontrado, anexando evento");
      btn.addEventListener("click", adicionarLocalizacao);
    } else {
      console.error("❌ Botão #btnAdicionarLocalizacao não encontrado no DOM");
    }
    carregarLocalizacoes();
  };
  
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
});