import { db, auth } from "./firebase.js";
import { ref, get, set } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

// Configuração padrão
const configuracaoPadrao = {
  parametros_gerais: {
    nomeHospital: "Hospital CME",
    expedienteInicio: "08:00",
    expedienteFim: "18:00",
    estoqueMinimoGlobal: 10,
    pontoPedidoGlobal: 20
  },
  regras_validade: {
    critico: 30,
    semi_critico: 60,
    nao_critico: 90,
    kit: 60,
    alertaAmarelo: 15,
    alertaVermelho: 7
  },
  alertas: {
    tempoMaxExpurgo: 2,
    tempoMaxPreparo: 3,
    tempoMaxEsterilizacao: 4,
    alertaEstoqueBaixo: 5,
    intervaloAlertas: 60
  },
  seguranca: {
    tempoSessao: 60,
    exigir2FA: false,
    maxTentativasLogin: 5,
    logAcesso: true
  },
  integracoes: {
    apiERP: "",
    apiKey: "",
    webhookNotificacoes: "",
    sincronizacaoHorario: "02:00",
    integracaoProntuario: false
  }
};

let isAdmin = false;

// Função para obter configurações (exportada para outros módulos)
export async function getConfiguracoes() {
  const configRef = ref(db, "configuracoes_sistema");
  const snap = await get(configRef);
  return snap.val() || configuracaoPadrao;
}

// Carregar configurações do Firebase e preencher os campos
async function carregarConfiguracoes() {
  const config = await getConfiguracoes();
  document.getElementById("nomeHospital").value = config.parametros_gerais?.nomeHospital || "";
  document.getElementById("expedienteInicio").value = config.parametros_gerais?.expedienteInicio || "08:00";
  document.getElementById("expedienteFim").value = config.parametros_gerais?.expedienteFim || "18:00";
  document.getElementById("estoqueMinimoGlobal").value = config.parametros_gerais?.estoqueMinimoGlobal || 10;
  document.getElementById("pontoPedidoGlobal").value = config.parametros_gerais?.pontoPedidoGlobal || 20;

  document.getElementById("validadeCritico").value = config.regras_validade?.critico || 30;
  document.getElementById("validadeSemiCritico").value = config.regras_validade?.semi_critico || 60;
  document.getElementById("validadeNaoCritico").value = config.regras_validade?.nao_critico || 90;
  document.getElementById("validadeKit").value = config.regras_validade?.kit || 60;
  document.getElementById("alertaVencimentoAmarelo").value = config.regras_validade?.alertaAmarelo || 15;
  document.getElementById("alertaVencimentoVermelho").value = config.regras_validade?.alertaVermelho || 7;

  document.getElementById("tempoMaxExpurgo").value = config.alertas?.tempoMaxExpurgo || 2;
  document.getElementById("tempoMaxPreparo").value = config.alertas?.tempoMaxPreparo || 3;
  document.getElementById("tempoMaxEsterilizacao").value = config.alertas?.tempoMaxEsterilizacao || 4;
  document.getElementById("alertaEstoqueBaixo").value = config.alertas?.alertaEstoqueBaixo || 5;
  document.getElementById("intervaloAlertas").value = config.alertas?.intervaloAlertas || 60;

  document.getElementById("tempoSessao").value = config.seguranca?.tempoSessao || 60;
  document.getElementById("exigir2FA").value = config.seguranca?.exigir2FA ? "true" : "false";
  document.getElementById("maxTentativasLogin").value = config.seguranca?.maxTentativasLogin || 5;
  document.getElementById("logAcesso").value = config.seguranca?.logAcesso ? "true" : "false";

  document.getElementById("apiERP").value = config.integracoes?.apiERP || "";
  document.getElementById("apiKey").value = config.integracoes?.apiKey || "";
  document.getElementById("webhookNotificacoes").value = config.integracoes?.webhookNotificacoes || "";
  document.getElementById("sincronizacaoHorario").value = config.integracoes?.sincronizacaoHorario || "02:00";
  document.getElementById("integracaoProntuario").value = config.integracoes?.integracaoProntuario ? "true" : "false";
}

// Salvar configurações no Firebase
async function salvarConfiguracoes() {
  const novaConfig = {
    parametros_gerais: {
      nomeHospital: document.getElementById("nomeHospital").value,
      expedienteInicio: document.getElementById("expedienteInicio").value,
      expedienteFim: document.getElementById("expedienteFim").value,
      estoqueMinimoGlobal: parseInt(document.getElementById("estoqueMinimoGlobal").value) || 10,
      pontoPedidoGlobal: parseInt(document.getElementById("pontoPedidoGlobal").value) || 20
    },
    regras_validade: {
      critico: parseInt(document.getElementById("validadeCritico").value) || 30,
      semi_critico: parseInt(document.getElementById("validadeSemiCritico").value) || 60,
      nao_critico: parseInt(document.getElementById("validadeNaoCritico").value) || 90,
      kit: parseInt(document.getElementById("validadeKit").value) || 60,
      alertaAmarelo: parseInt(document.getElementById("alertaVencimentoAmarelo").value) || 15,
      alertaVermelho: parseInt(document.getElementById("alertaVencimentoVermelho").value) || 7
    },
    alertas: {
      tempoMaxExpurgo: parseInt(document.getElementById("tempoMaxExpurgo").value) || 2,
      tempoMaxPreparo: parseInt(document.getElementById("tempoMaxPreparo").value) || 3,
      tempoMaxEsterilizacao: parseInt(document.getElementById("tempoMaxEsterilizacao").value) || 4,
      alertaEstoqueBaixo: parseInt(document.getElementById("alertaEstoqueBaixo").value) || 5,
      intervaloAlertas: parseInt(document.getElementById("intervaloAlertas").value) || 60
    },
    seguranca: {
      tempoSessao: parseInt(document.getElementById("tempoSessao").value) || 60,
      exigir2FA: document.getElementById("exigir2FA").value === "true",
      maxTentativasLogin: parseInt(document.getElementById("maxTentativasLogin").value) || 5,
      logAcesso: document.getElementById("logAcesso").value === "true"
    },
    integracoes: {
      apiERP: document.getElementById("apiERP").value,
      apiKey: document.getElementById("apiKey").value,
      webhookNotificacoes: document.getElementById("webhookNotificacoes").value,
      sincronizacaoHorario: document.getElementById("sincronizacaoHorario").value,
      integracaoProntuario: document.getElementById("integracaoProntuario").value === "true"
    }
  };
  const configRef = ref(db, "configuracoes_sistema");
  await set(configRef, novaConfig);
  const statusDiv = document.getElementById("statusMsg");
  statusDiv.textContent = "✅ Configurações salvas com sucesso!";
  statusDiv.className = "status-msg status-success";
  statusDiv.style.display = "block";
  setTimeout(() => { statusDiv.style.display = "none"; }, 3000);
}

// Abas
function initTabs() {
  const tabs = document.querySelectorAll(".tab-btn");
  tabs.forEach(btn => {
    btn.addEventListener("click", () => {
      const tabId = btn.getAttribute("data-tab");
      tabs.forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".tab-pane").forEach(pane => pane.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${tabId}`).classList.add("active");
    });
  });
}

// Menu dropdown do usuário
function initUserMenu() {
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
  // Botão Sair
  document.getElementById("logout")?.addEventListener("click", async () => {
    const { logout } = await import("./auth.js");
    await logout();
    window.location.href = "login.html";
  });
}

// Controle de permissões e inicialização
onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.href = "login.html";
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) return window.location.href = "login.html";
  isAdmin = dados.permissao === "admin";
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;
  // Mostrar botão de gerenciar funcionários apenas para admin
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "block";
    btnUsuarios.addEventListener("click", () => window.location.href = "usuarios.html");
  } else if (btnUsuarios) {
    btnUsuarios.style.display = "none";
  }
  // Mostrar menu Admin no topo (dropdown)
  const adminMenu = document.getElementById("adminMenu");
  if (isAdmin && adminMenu) adminMenu.style.display = "inline-block";
  // Carregar configurações
  await carregarConfiguracoes();
  initTabs();
  initUserMenu();
  document.getElementById("btnSalvarConfig").addEventListener("click", salvarConfiguracoes);
});