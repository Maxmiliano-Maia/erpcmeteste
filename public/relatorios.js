import { db, auth } from "./firebase.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

// ==================== FUNÇÕES DE RELATÓRIO (integradas neste arquivo) ====================
async function obterMovimentacoes(filtro = {}) {
  const { dataInicio, dataFim, materialId, usuario } = filtro;
  const snap = await get(ref(db, "historico"));
  const historico = snap.val() || {};
  const movimentos = [];
  for (let mid in historico) {
    if (materialId && mid !== materialId) continue;
    for (let eid in historico[mid]) {
      const ev = historico[mid][eid];
      const ts = ev.timestamp;
      if (dataInicio && ts < new Date(dataInicio).getTime()) continue;
      if (dataFim && ts > new Date(dataFim).getTime()) continue;
      if (usuario && ev.usuario !== usuario) continue;
      movimentos.push({ materialId: mid, eventoId: eid, ...ev });
    }
  }
  return movimentos.sort((a,b) => b.timestamp - a.timestamp);
}

async function relatorioConsumo(dias = 30, setor = null) {
  const dataLimite = Date.now() - (dias * 24 * 60 * 60 * 1000);
  const snap = await get(ref(db, "historico"));
  const historico = snap.val() || {};
  const consumo = {};
  for (let mid in historico) {
    for (let eid in historico[mid]) {
      const ev = historico[mid][eid];
      if (ev.tipo === "uso_clinico" && ev.timestamp >= dataLimite) {
        if (setor && ev.setor !== setor) continue;
        const desc = ev.materialDesc || "Desconhecido";
        const qtd = ev.quantidade || 1;
        consumo[desc] = (consumo[desc] || 0) + qtd;
      }
    }
  }
  return Object.entries(consumo).map(([material, qtd]) => ({ material, qtd }));
}

async function produtividadeOperadores(dias = 30) {
  const dataLimite = Date.now() - (dias * 24 * 60 * 60 * 1000);
  const snap = await get(ref(db, "historico"));
  const historico = snap.val() || {};
  const prod = {};
  for (let mid in historico) {
    for (let eid in historico[mid]) {
      const ev = historico[mid][eid];
      if (ev.timestamp >= dataLimite && ev.usuario) {
        prod[ev.usuario] = (prod[ev.usuario] || 0) + 1;
      }
    }
  }
  return Object.entries(prod).map(([usuario, total]) => ({ usuario, total }));
}

async function tempoMedioProcessamento() {
  const materiaisSnap = await get(ref(db, "materiais"));
  const materiais = materiaisSnap.val() || {};
  const historicoSnap = await get(ref(db, "historico"));
  const historico = historicoSnap.val() || {};
  let tempos = [];
  for (let id in materiais) {
    const m = materiais[id];
    if (m.status === "arsenal_critico" && m.dataCriacao) {
      const eventos = Object.values(historico[id] || {}).sort((a,b) => a.timestamp - b.timestamp);
      const inicio = eventos.find(ev => ev.de === "conferencia" && ev.para === "lavagem")?.timestamp;
      const fim = eventos.find(ev => ev.para === "arsenal_critico")?.timestamp;
      if (inicio && fim) {
        const horas = (fim - inicio) / (1000 * 60 * 60);
        tempos.push(horas);
      }
    }
  }
  const media = tempos.length ? tempos.reduce((a,b) => a+b, 0) / tempos.length : 0;
  return { mediaHoras: media.toFixed(1), amostra: tempos.length };
}

function exportarCSV(dados, nomeArquivo = "relatorio.csv") {
  if (!dados || !dados.length) return alert("Sem dados para exportar");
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
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ==================== VARIÁVEIS ====================
let dadosMovimentacoesAtuais = [];

// ==================== CARREGAR FILTROS ====================
async function carregarMateriaisParaFiltro() {
  const snap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = snap.val() || {};
  const select = document.getElementById("filtroMaterial");
  select.innerHTML = '<option value="">Todos materiais</option>';
  for (let id in catalogo) {
    if (catalogo[id].nome) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = catalogo[id].nome;
      select.appendChild(option);
    }
  }
}

async function carregarUsuariosParaFiltro() {
  const snap = await get(ref(db, "usuarios"));
  const usuarios = snap.val() || {};
  const select = document.getElementById("filtroUsuario");
  select.innerHTML = '<option value="">Todos operadores</option>';
  for (let uid in usuarios) {
    const email = usuarios[uid].email || uid;
    const option = document.createElement("option");
    option.value = email;
    option.textContent = email;
    select.appendChild(option);
  }
}

// ==================== ATUALIZAR RELATÓRIOS ====================
async function atualizarRelatorios() {
  const dataInicio = document.getElementById("dataInicio").value;
  const dataFim = document.getElementById("dataFim").value;
  const materialId = document.getElementById("filtroMaterial").value;
  const usuario = document.getElementById("filtroUsuario").value;

  const filtro = { dataInicio, dataFim, materialId, usuario };
  const movs = await obterMovimentacoes(filtro);
  dadosMovimentacoesAtuais = movs;
  exibirTabelaMovimentacoes(movs);

  const consumo = await relatorioConsumo(30);
  exibirConsumo(consumo);
  renderizarGraficoConsumo(consumo)

  const prod = await produtividadeOperadores(30);
  exibirProdutividade(prod);

  const tempo = await tempoMedioProcessamento();
  document.getElementById("tempoProcessamento").innerHTML = `<strong>${tempo.mediaHoras} horas</strong> (baseado em ${tempo.amostra} materiais)`;
}

function exibirTabelaMovimentacoes(movs) {
  if (!movs.length) {
    document.getElementById("movimentacoesTabela").innerHTML = "<p>Nenhuma movimentação encontrada.</p>";
    return;
  }
  let html = '<table class="tabela-relatorio"><thead><tr><th>Data/Hora</th><th>Material</th><th>De</th><th>Para</th><th>Usuário</th><th>Quantidade</th></tr></thead><tbody>';
  for (const m of movs) {
    const data = new Date(m.timestamp).toLocaleString("pt-BR");
    html += `<tr>
      <td>${data}</td>
      <td>${m.materialDesc || m.materialId}</td>
      <td>${m.de}</td>
      <td>${m.para}</td>
      <td>${m.usuario}</td>
      <td>${m.quantidade || 1}</td>
    </tr>`;
  }
  html += "</tbody></table>";
  document.getElementById("movimentacoesTabela").innerHTML = html;
}

function exibirConsumo(consumo) {
  if (!consumo.length) {
    document.getElementById("consumoTabela").innerHTML = "<p>Sem dados de consumo no período.</p>";
    return;
  }
  let html = '<table class="tabela-relatorio"><thead><tr><th>Material</th><th>Quantidade consumida</th></tr></thead><tbody>';
  for (const item of consumo) {
    html += `<tr><td>${item.material}</td><td>${item.qtd}</td></tr>`;
  }
  html += "</tbody></table>";
  document.getElementById("consumoTabela").innerHTML = html;
}

function exibirProdutividade(prod) {
  if (!prod.length) {
    document.getElementById("produtividadeTabela").innerHTML = "<p>Sem dados de produtividade.</p>";
    return;
  }
  let html = '<table class="tabela-relatorio"><thead><tr><th>Operador</th><th>Total de ações</th></tr></thead><tbody>';
  for (const p of prod) {
    html += `<tr><td>${p.usuario}</td><td>${p.total}</td></tr>`;
  }
  html += "</tbody></table>";
  document.getElementById("produtividadeTabela").innerHTML = html;
}

// ==================== CONTROLE DO DROPDOWN E LOGOUT ====================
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
  // Verificar usuário ativo (opcional, mas mantido)
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) return window.location.href = "login.html";
  
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;
  const isAdmin = dados.permissao === "admin";
  
  // Mostrar menu Admin no topo
  const adminMenu = document.getElementById("adminMenu");
  if (isAdmin && adminMenu) adminMenu.style.display = "inline-block";
  
  // Botão Gerenciar Funcionários
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "block";
    btnUsuarios.addEventListener("click", () => window.location.href = "usuarios.html");
  }
  
  // Botão Configurações
  const btnConfig = document.getElementById("btnConfiguracoes");
  if (btnConfig) {
    btnConfig.addEventListener("click", () => window.location.href = "configuracoes.html");
  }
  
  // Carregar filtros e relatórios
  await carregarMateriaisParaFiltro();
  await carregarUsuariosParaFiltro();
  await atualizarRelatorios();
});

function renderizarGraficoConsumo(consumo) {
  const ctx = document.getElementById('graficoConsumo').getContext('2d');
  const materiais = consumo.slice(0, 10).map(c => c.material);
  const quantidades = consumo.slice(0, 10).map(c => c.qtd);
  new Chart(ctx, {
    type: 'bar',
    data: { labels: materiais, datasets: [{ label: 'Quantidade consumida', data: quantidades, backgroundColor: '#28a745' }] },
    options: { responsive: true, plugins: { legend: { position: 'top' } } }
  });
}


// ==================== EVENTOS ====================
document.getElementById("btnAplicarFiltros")?.addEventListener("click", atualizarRelatorios);
document.getElementById("btnExportarCSV")?.addEventListener("click", () => {
  if (dadosMovimentacoesAtuais.length) {
    exportarCSV(dadosMovimentacoesAtuais, `movimentacoes_${new Date().toISOString().slice(0,19)}.csv`);
  } else {
    alert("Nenhum dado para exportar");
  }
});

const logoutBtn = document.getElementById("logout");
if (logoutBtn) logoutBtn.addEventListener("click", fazerLogout);

configurarDropdownUsuario();