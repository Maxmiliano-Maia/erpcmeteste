import { login, recuperarSenha } from './auth.js';
import { auth, db } from './firebase.js';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';
import { ref, get, push, set } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

const emailInput = document.getElementById('email');
const senhaInput = document.getElementById('senha');
const btnEntrar = document.getElementById('btnEntrar');
const btnResetSenha = document.getElementById('btnResetSenha');
const lembrarCheckbox = document.getElementById('lembrar');
const mensagemErro = document.getElementById('mensagemErro');

let isLoggingIn = false;

function mostrarErro(mensagem) {
  mensagemErro.textContent = mensagem;
  mensagemErro.style.display = 'block';
  setTimeout(() => {
    mensagemErro.style.display = 'none';
  }, 5000);
}

// Carregar email salvo
const emailSalvo = localStorage.getItem('email_salvo');
if (emailSalvo) {
  emailInput.value = emailSalvo;
  lembrarCheckbox.checked = true;
}

// 🔥 MODAL DE ESCOLHA DE ÁREA
function mostrarModalEscolhaArea() {
  return new Promise((resolve) => {
    const modal = document.createElement('div');
    modal.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100%; height: 100%;
      background: rgba(0,0,0,0.6); display: flex; justify-content: center;
      align-items: center; z-index: 10000;
    `;
    const card = document.createElement('div');
    card.style.cssText = `
      background: white; border-radius: 16px; padding: 24px;
      text-align: center; max-width: 280px; width: 90%;
      box-shadow: 0 4px 20px rgba(0,0,0,0.3);
    `;
    card.innerHTML = `<h3 style="margin-top:0;">🌐 Selecione sua área de trabalho</h3>`;
    
    const areas = [
      { id: 'expurgo', nome: '🧹 Expurgo' },
      { id: 'preparo', nome: '🧪 Preparo' },
      { id: 'organizacao', nome: '📦 Organização' }
    ];
    
    areas.forEach(area => {
      const btn = document.createElement('button');
      btn.textContent = area.nome;
      btn.style.cssText = `
        display: block; width: 100%; margin: 12px 0; padding: 12px;
        background: #007bff; color: white; border: none; border-radius: 8px;
        font-size: 16px; cursor: pointer;
      `;
      btn.onclick = () => {
        console.log(`✅ Área escolhida: ${area.id}`);
        document.body.removeChild(modal);
        resolve(area.id);
      };
      card.appendChild(btn);
    });
    
    modal.appendChild(card);
    document.body.appendChild(modal);
  });
}

// Submit do login
document.getElementById('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const email = emailInput.value.trim();
  const senha = senhaInput.value.trim();
  const lembrar = lembrarCheckbox.checked;

  if (!email || !senha) {
    mostrarErro('Preencha email e senha!');
    return;
  }

  btnEntrar.disabled = true;
  btnEntrar.textContent = '⏳ Entrando...';
  isLoggingIn = true;

  try {
    if (lembrar) {
      localStorage.setItem('email_salvo', email);
    } else {
      localStorage.removeItem('email_salvo');
    }
    
    await login(email, senha);
    
    // Após login, exibe modal e aguarda escolha da área
    const areaEscolhida = await mostrarModalEscolhaArea();
    sessionStorage.setItem('areaTrabalho', areaEscolhida);
    console.log(`📦 Salvando área na sessão: ${areaEscolhida}`);
    console.log(`📦 sessionStorage após salvar:`, sessionStorage.getItem('areaTrabalho'))
    
    // 🔥 Registrar log de auditoria (integração com logs_auditoria)
    const user = auth.currentUser;
    if (user) {
      const logRef = push(ref(db, 'logs_auditoria'));
      await set(logRef, {
        usuario: user.email,
        acao: 'selecionar_area',
        detalhes: {
          area: areaEscolhida,
          uid: user.uid,
          dataHora: new Date().toISOString()
        },
        timestamp: Date.now()
      });
      console.log(`📝 Log registrado: usuário ${user.email} escolheu área ${areaEscolhida}`);
    }
    
    // Redireciona para o sistema
    window.location.href = 'index.html';
    
  } catch (error) {
    console.error('Erro:', error);
    mostrarErro(error.message);
    senhaInput.value = '';
    senhaInput.focus();
  } finally {
    btnEntrar.disabled = false;
    btnEntrar.textContent = 'Entrar';
    isLoggingIn = false;
  }
});

btnResetSenha.addEventListener('click', async () => {
  const email = emailInput.value.trim();
  if (!email) {
    mostrarErro('Digite seu email primeiro!');
    return;
  }
  await recuperarSenha(email);
});

// 🔥 onAuthStateChanged só redireciona se NÃO estiver no meio do login
onAuthStateChanged(auth, (user) => {
  if (user && window.location.pathname.includes('login.html') && !isLoggingIn) {
    window.location.href = 'index.html';
  }
});

senhaInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    btnEntrar.click();
  }
});