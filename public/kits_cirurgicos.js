import { db, auth } from "./firebase.js";
import { ref, get, set, push, update, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { registrarLog } from "./audit.js";
import { adicionarKitAoFluxo, adicionarKitAoFluxoComStatus } from './kits.js';
import { transferirEstoque } from './estoque.js';

// ==================== FUNÇÃO AUXILIAR ESCAPE HTML ====================
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ==================== VARIÁVEIS GLOBAIS ====================
let isAdmin = false;
let currentUserEmail = "";
let materiaisCatalogo = [];
let eventosConfigurados = false;

// ==================== FUNÇÕES AUXILIARES ====================
async function carregarCatalogoMateriais() {
  const snap = await get(ref(db, "materiais_cadastrados"));
  const catalogo = snap.val() || {};
  materiaisCatalogo = Object.entries(catalogo).map(([id, m]) => ({ id, nome: m.nome, classificacao: m.classificacao }));
  materiaisCatalogo.sort((a, b) => a.nome.localeCompare(b.nome));
}

async function getProximoNumeroPedido() {
  const counterRef = ref(db, "contadores/pedido");
  const snap = await get(counterRef);
  let numero = snap.val()?.ultimo || 0;
  numero++;
  await set(counterRef, { ultimo: numero });
  return `PED-${String(numero).padStart(3, '0')}`;
}

// ==================== FUNÇÕES DE ESTOQUE ====================
async function verificarDisponibilidadeAlmoxarifado(materialNome, quantidadeSolicitada) {
  try {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    let materialId = null;
    for (let id in catalogo) {
      if (catalogo[id].nome === materialNome) {
        materialId = id;
        break;
      }
    }
    if (!materialId) return { disponivel: false, quantidadeDisponivel: 0, materialId: null };
    const estoqueSnap = await get(ref(db, `estoque/${materialId}`));
    let estoque = estoqueSnap.val();
    if (!estoque) {
      await set(ref(db, `estoque/${materialId}`), {
        nome: materialNome,
        classificacao: catalogo[materialId]?.classificacao || "nao_critico",
        quantidadeTotal: 0,
        quantidadePorLocal: { almoxarifado: 0, expurgo: 0, preparo: 0, organizacao: 0,
          arsenal_critico: 0, arsenal_nao_critico: 0, em_uso: 0,
          estoque_AC: 0, estoque_CCC: 0, estoque_CO: 0, estoque_AMB: 0,
          estoque_BL: 0, estoque_EF: 0, estoque_CC: 0 },
        ultimaAtualizacao: Date.now(), dataCriacao: Date.now()
      });
      estoque = { quantidadePorLocal: { almoxarifado: 0 } };
    }
    const quantidadeAlmoxarifado = estoque.quantidadePorLocal?.almoxarifado || 0;
    return { disponivel: quantidadeAlmoxarifado >= quantidadeSolicitada, quantidadeDisponivel: quantidadeAlmoxarifado, materialId };
  } catch (error) {
    console.error("Erro ao verificar disponibilidade:", error);
    return { disponivel: false, quantidadeDisponivel: 0, materialId: null };
  }
}

async function adicionarAoAlmoxarifado(materialId, quantidade) {
  const estoqueRef = ref(db, `estoque/${materialId}`);
  const snap = await get(estoqueRef);
  const estoque = snap.val();
  if (!estoque) { console.error("Estoque não encontrado!"); return false; }
  const qtdPorLocal = estoque.quantidadePorLocal || {};
  qtdPorLocal.almoxarifado = (qtdPorLocal.almoxarifado || 0) + quantidade;
  const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
  await update(estoqueRef, { quantidadePorLocal: qtdPorLocal, quantidadeTotal: novoTotal, ultimaAtualizacao: Date.now() });
  return true;
}

async function removerDoAlmoxarifado(materialId, quantidade) {
  const estoqueRef = ref(db, `estoque/${materialId}`);
  const snap = await get(estoqueRef);
  const estoque = snap.val();
  if (!estoque) { console.error("Estoque não encontrado!"); return false; }
  const qtdPorLocal = estoque.quantidadePorLocal || {};
  const atual = qtdPorLocal.almoxarifado || 0;
  if (atual < quantidade) return false;
  qtdPorLocal.almoxarifado = atual - quantidade;
  const novoTotal = Object.values(qtdPorLocal).reduce((sum, q) => sum + q, 0);
  await update(estoqueRef, { quantidadePorLocal: qtdPorLocal, quantidadeTotal: novoTotal, ultimaAtualizacao: Date.now() });
  return true;
}

// ==================== TIPOS DE KITS ====================
async function carregarTiposKits() {
  const snap = await get(ref(db, "tipos_kits"));
  const tipos = snap.val() || {};
  const tbody = document.getElementById("tbodyTipos");
  if (!tbody) return;
  tbody.innerHTML = "";
  for (const [id, tipo] of Object.entries(tipos)) {
    const row = tbody.insertRow();
    row.insertCell(0).textContent = tipo.nome;
    row.insertCell(1).textContent = tipo.versao;
    row.insertCell(2).textContent = tipo.materiais ? tipo.materiais.length : 0;
    const acoes = row.insertCell(3);
    const btnEditar = document.createElement("button");
    btnEditar.textContent = "✏️";
    btnEditar.className = "btn-secondary";
    btnEditar.onclick = () => editarTipoKit(id, tipo);
    acoes.appendChild(btnEditar);
    if (isAdmin) {
      const btnExcluir = document.createElement("button");
      btnExcluir.textContent = "🗑";
      btnExcluir.className = "btn-danger";
      btnExcluir.onclick = () => excluirTipoKit(id);
      acoes.appendChild(btnExcluir);
    }
  }
  const selectSolicitacao = document.getElementById("tipoKitSelect");
  if (selectSolicitacao) {
    selectSolicitacao.innerHTML = '<option value="">Selecione</option>';
    for (const [id, tipo] of Object.entries(tipos)) {
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = `${tipo.nome} (v${tipo.versao})`;
      selectSolicitacao.appendChild(opt);
    }
  }
}

async function editarTipoKit(id, tipo) {
  if (materiaisCatalogo.length === 0) await carregarCatalogoMateriais();
  document.getElementById("novoTipoNome").value = tipo.nome;
  document.getElementById("novoTipoDesc").value = tipo.descricao || "";
  document.getElementById("novoTipoVersao").value = tipo.versao || "1.0";
  const container = document.getElementById("materiaisTipoContainer");
  container.innerHTML = "";
  let materiais = tipo.materiais || [];
  if (materiais.length > 0 && typeof materiais[0] === 'string') {
    const contagem = new Map();
    for (const nome of materiais) contagem.set(nome, (contagem.get(nome) || 0) + 1);
    materiais = Array.from(contagem.entries()).map(([nome, quantidade]) => ({ materialId: null, nome, quantidade }));
  }
  if (materiais.length > 0) {
    materiais.forEach((mat, idx) => {
      let materialId = mat.materialId;
      if (!materialId && mat.nome) {
        const encontrado = materiaisCatalogo.find(m => m.nome === mat.nome);
        if (encontrado) materialId = encontrado.id;
      }
      adicionarLinhaMaterialTipo(materialId, mat.nome, mat.quantidade, idx);
    });
  } else {
    adicionarLinhaMaterialTipo("", "", 1, 0);
  }
  document.getElementById("btnSalvarTipoKit").onclick = () => salvarTipoKit(id);
}

function adicionarLinhaMaterialTipo(materialId = "", nome = "", quantidade = 1, idx = null) {
  const container = document.getElementById("materiaisTipoContainer");
  const div = document.createElement("div");
  div.className = "linha-material";
  div.style.display = "flex";
  div.style.gap = "10px";
  div.style.marginBottom = "8px";
  div.style.alignItems = "center";
  const select = document.createElement("select");
  select.style.flex = "2";
  select.innerHTML = '<option value="">Selecione um material</option>';
  materiaisCatalogo.forEach(mat => {
    const opt = document.createElement("option");
    opt.value = mat.id;
    opt.textContent = `${mat.nome} (${mat.classificacao === "critico" ? "🔴" : mat.classificacao === "semi_critico" ? "🟡" : "🟢"})`;
    if (mat.id === materialId || mat.nome === nome) opt.selected = true;
    select.appendChild(opt);
  });
  const inputQtd = document.createElement("input");
  inputQtd.type = "number";
  inputQtd.value = quantidade;
  inputQtd.min = "1";
  inputQtd.style.width = "80px";
  const btnRemover = document.createElement("button");
  btnRemover.textContent = "❌";
  btnRemover.className = "btn-danger";
  btnRemover.onclick = () => div.remove();
  div.appendChild(select);
  div.appendChild(inputQtd);
  div.appendChild(btnRemover);
  container.appendChild(div);
}

async function excluirTipoKit(id) {
  if (!confirm("Excluir este tipo de kit? Todas as solicitações e montagens associadas perderão referência.")) return;
  await remove(ref(db, `tipos_kits/${id}`));
  await remove(ref(db, `kits/${id}`));
  await registrarLog("tipo_kit_excluido", { id });
  carregarTiposKits();
}

async function salvarTipoKit(id = null) {
  const nome = document.getElementById("novoTipoNome").value.trim();
  if (!nome) return alert("Nome do kit é obrigatório");
  const descricao = document.getElementById("novoTipoDesc").value.trim();
  const versao = document.getElementById("novoTipoVersao").value.trim() || "1.0";
  const linhas = document.querySelectorAll("#materiaisTipoContainer .linha-material");
  const materiais = [];
  for (const linha of linhas) {
    const select = linha.querySelector("select");
    const qtdInput = linha.querySelector("input[type='number']");
    const materialId = select.value;
    if (!materialId) continue;
    const selectedOption = select.options[select.selectedIndex];
    const materialNome = selectedOption.textContent.split(" (")[0];
    const quantidade = parseInt(qtdInput.value) || 1;
    materiais.push({ materialId, nome: materialNome, quantidade });
  }
  if (materiais.length === 0) return alert("Adicione pelo menos um material ao kit");
  const dataTipos = { nome, descricao, versao, materiais, atualizadoEm: Date.now() };
  if (!id) dataTipos.criadoEm = Date.now();
  if (!id) {
    const novoRef = push(ref(db, "tipos_kits"));
    await set(novoRef, dataTipos);
    id = novoRef.key;
  } else {
    await update(ref(db, `tipos_kits/${id}`), dataTipos);
  }
  const kitId = id;
  const materiaisKits = materiais.map(mat => ({ nome: mat.nome, quantidade: mat.quantidade }));
  const dataKits = { nome, materiais: materiaisKits, descricao: descricao || null, dataAtualizacao: Date.now() };
  if (!kitId || !(await get(ref(db, `kits/${kitId}`))).exists()) dataKits.dataCriacao = Date.now();
  await set(ref(db, `kits/${kitId}`), dataKits);
  await registrarLog(id ? "tipo_kit_atualizado" : "tipo_kit_criado", { id });
  alert(id ? "Tipo de kit atualizado" : "Tipo de kit criado");
  document.getElementById("novoTipoNome").value = "";
  document.getElementById("novoTipoDesc").value = "";
  document.getElementById("novoTipoVersao").value = "1.0";
  document.getElementById("materiaisTipoContainer").innerHTML = "";
  carregarTiposKits();
}

// ==================== SOLICITAÇÕES ====================
async function carregarSolicitacoes() {
  const snap = await get(ref(db, "solicitacoes_kits"));
  const solicitacoes = snap.val() || {};
  const tiposSnap = await get(ref(db, "tipos_kits"));
  const tipos = tiposSnap.val() || {};
  const tbody = document.getElementById("tbodySolicitacoes");
  if (!tbody) return;
  tbody.innerHTML = "";
  for (const [id, sol] of Object.entries(solicitacoes)) {
    const tipo = tipos[sol.tipoKitId];
    const row = tbody.insertRow();
    row.insertCell(0).textContent = sol.numeroPedido || id.substring(0, 8);
    row.insertCell(1).textContent = sol.setor || "-";
    row.insertCell(2).textContent = sol.profissional || "-";
    row.insertCell(3).textContent = new Date(sol.dataSolicitacao).toLocaleString("pt-BR");
    row.insertCell(4).textContent = sol.procedimento;
    row.insertCell(5).textContent = tipo ? tipo.nome : "Desconhecido";
    row.insertCell(6).textContent = sol.quantidade;
    row.insertCell(7).innerHTML = sol.prioridade === "urgente" ? '<span class="badge badge-warning">Urgente</span>' : 'Eletiva';
    let statusText = "", statusClass = "";
    switch (sol.status) {
      case "pendente": statusText = "Pendente"; statusClass = "badge-pendente"; break;
      case "em_montagem": statusText = "Em montagem"; statusClass = "badge-montagem"; break;
      case "montado": statusText = "Montado"; statusClass = "badge-montado"; break;
      case "em_esterilizacao": statusText = "Em esterilização"; statusClass = "badge-esterilizacao"; break;
      case "pronto": statusText = "Pronto"; statusClass = "badge-pronto"; break;
      case "usado": statusText = "Usado"; statusClass = "badge-usado"; break;
      case "devolvido": statusText = "Devolvido"; statusClass = "badge-warning"; break;
      default: statusText = sol.status; statusClass = "";
    }
    row.insertCell(8).innerHTML = `<span class="badge ${statusClass}">${statusText}</span>`;
    const acoes = row.insertCell(9);
    if (sol.status === "pendente") {
      const btnMontar = document.createElement("button");
      btnMontar.textContent = "🔧 Iniciar Montagem";
      btnMontar.className = "btn-success";
      btnMontar.onclick = () => iniciarMontagem(id, sol);
      acoes.appendChild(btnMontar);
    } else {
      acoes.textContent = "-";
    }
  }
}

async function salvarSolicitacao() {
  const setor = document.getElementById("solicitanteSetor").value.trim();
  const profissional = document.getElementById("solicitanteProfissional").value.trim();
  const procedimento = document.getElementById("procedimento").value.trim();
  const tipoKitId = document.getElementById("tipoKitSelect").value;
  const quantidade = parseInt(document.getElementById("quantidadeSolicitada").value) || 1;
  const prioridade = document.getElementById("prioridade").value;
  const obs = document.getElementById("obsSolicitacao").value.trim();
  if (!profissional || !procedimento || !tipoKitId) return alert("Preencha profissional, procedimento e tipo de kit");
  const numeroPedido = await getProximoNumeroPedido();
  const data = { numeroPedido, setor, profissional, dataSolicitacao: Date.now(), procedimento, tipoKitId, quantidade, prioridade, observacoes: obs, status: "pendente" };
  const novoRef = push(ref(db, "solicitacoes_kits"));
  await set(novoRef, data);
  await registrarLog("solicitacao_kit_criada", { id: novoRef.key, tipoKitId, procedimento, numeroPedido });
  alert(`Solicitação ${numeroPedido} registrada com sucesso!`);
  document.getElementById("solicitanteSetor").value = "Centro Cirúrgico";
  document.getElementById("solicitanteProfissional").value = "";
  document.getElementById("procedimento").value = "";
  document.getElementById("obsSolicitacao").value = "";
  carregarSolicitacoes();
}

async function iniciarMontagem(solicitacaoId, solicitacao) {
  const tipoSnap = await get(ref(db, `tipos_kits/${solicitacao.tipoKitId}`));
  const tipo = tipoSnap.val();
  if (!tipo) return alert("Tipo de kit não encontrado");
  if (materiaisCatalogo.length === 0) await carregarCatalogoMateriais();
  const checklist = [];
  for (const mat of tipo.materiais) {
    let materialId = mat.materialId;
    if (!materialId && mat.nome) {
      const encontrado = materiaisCatalogo.find(m => m.nome === mat.nome);
      if (encontrado) materialId = encontrado.id;
      else return alert(`Erro: Material "${mat.nome}" não está cadastrado no catálogo.`);
    }
    if (!materialId) return alert(`Erro: Material "${mat.nome}" não possui ID válido.`);
    checklist.push({
      materialId, nome: mat.nome,
      quantidadeEsperada: mat.quantidade * solicitacao.quantidade,
      quantidadeConferida: 0, ok: false, observacao: ""
    });
  }
  const montagemData = {
    solicitacaoId, tipoKitId: solicitacao.tipoKitId, responsavelMontagem: "", responsavelConferencia: "",
    dataMontagem: Date.now(), dataConferencia: null, checklist, status: "em_montagem",
    loteEsterilizacao: null, dataEsterilizacao: null, dataPronto: null
  };
  const montagemRef = push(ref(db, "montagens_kit"));
  await set(montagemRef, montagemData);
  console.log("✅ Montagem criada com ID:", montagemRef.key);
  await update(ref(db, `solicitacoes_kits/${solicitacaoId}`), { status: "em_montagem" });
  await registrarLog("montagem_iniciada", { solicitacaoId, montagemId: montagemRef.key });
  alert("Montagem iniciada. Vá para a aba 'Montagem' para continuar.");
  carregarSolicitacoes();
  carregarMontagens();
}

async function carregarMontagens() {
  const snap = await get(ref(db, "montagens_kit"));
  const montagens = snap.val() || {};
  const tiposSnap = await get(ref(db, "tipos_kits"));
  const tipos = tiposSnap.val() || {};
  const solicitacoesSnap = await get(ref(db, "solicitacoes_kits"));
  const solicitacoes = solicitacoesSnap.val() || {};
  const tbody = document.getElementById("tbodyMontagens");
  if (!tbody) return;
  tbody.innerHTML = "";
  for (const [id, mont] of Object.entries(montagens)) {
    const tipo = tipos[mont.tipoKitId];
    const solicitacao = solicitacoes[mont.solicitacaoId];
    const numeroPedido = solicitacao?.numeroPedido || "N/A";
    const statusMap = { em_montagem: "Em montagem", montado: "Montado", em_esterilizacao: "Em esterilização", pronto: "Pronto", usado: "Usado", devolvido: "Devolvido" };
    const row = tbody.insertRow();
    row.insertCell(0).textContent = id.substring(0, 8);
    row.insertCell(1).textContent = numeroPedido;
    row.insertCell(2).textContent = tipo?.nome || "Desconhecido";
    row.insertCell(3).textContent = mont.responsavelMontagem || "-";
    row.insertCell(4).innerHTML = `<span class="badge badge-${mont.status === "em_montagem" ? "warning" : mont.status === "montado" ? "primary" : mont.status === "em_esterilizacao" ? "secondary" : "success"}">${statusMap[mont.status] || mont.status}</span>`;
    row.insertCell(5).textContent = mont.responsavelConferencia || "-";
    const acoes = row.insertCell(6);
    if (mont.status === "em_montagem") {
      const btnConferir = document.createElement("button");
      btnConferir.textContent = "✅ Conferir e Montar";
      btnConferir.className = "btn-success";
      btnConferir.onclick = () => abrirChecklistMontagem(id, mont);
      acoes.appendChild(btnConferir);
    }  
    else if (mont.status === "em_esterilizacao") {
      const btnPronto = document.createElement("button");
      btnPronto.textContent = "✅ Marcar como Pronto";
      btnPronto.className = "btn-primary";
      btnPronto.onclick = () => marcarPronto(id);
      acoes.appendChild(btnPronto);
    } else if (mont.status === "pronto") acoes.textContent = "Aguardando uso";
  }
  const selectRastreio = document.getElementById("devolucaoMontagemId");
  if (selectRastreio) {
    selectRastreio.innerHTML = '<option value="">Selecione</option>';
    for (const [id, mont] of Object.entries(montagens)) {
      if (mont.status === "pronto" || mont.status === "usado") {
        const solicitacao = solicitacoes[mont.solicitacaoId];
        const numeroPedido = solicitacao?.numeroPedido || "N/A";
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = `${numeroPedido} (${id.substring(0,8)}) - ${mont.responsavelMontagem}`;
        selectRastreio.appendChild(opt);
      }
    }
  }
}

// Variável global para armazenar o ID da montagem atual
let montagemIdAtual = null;

function abrirChecklistMontagem(montagemId, montagem) {
  console.log("📌 abrirChecklistMontagem chamada com ID:", montagemId);
  
  montagemIdAtual = montagemId;
  
  const container = document.getElementById("checklistMontagem");
  if (!container) {
    console.error("❌ Elemento #checklistMontagem não encontrado!");
    return;
  }
  
  const camposContainer = document.getElementById("camposMontagemContainer");
  if (camposContainer) {
    camposContainer.style.display = "block";
  }
  
  const respMontagem = document.getElementById("responsavelMontagem");
  const respConferencia = document.getElementById("responsavelConferencia");
    
  if (respMontagem) respMontagem.value = montagem.responsavelMontagem || "";
  if (respConferencia) respConferencia.value = montagem.responsavelConferencia || "";
    
  const destinoSelect = document.getElementById("destinoKitSelect");
  if (destinoSelect) destinoSelect.value = "almoxarifado";
  
  container.innerHTML = "";
  
  if (!montagem.checklist || montagem.checklist.length === 0) {
    container.innerHTML = "<p style='color:red;'>⚠️ Este kit não possui materiais cadastrados no checklist.</p>";
    return;
  }
  
  const titulo = document.createElement("h3");
  titulo.textContent = "📋 Checklist de Conferência";
  container.appendChild(titulo);
  
  montagem.checklist.forEach(async (item, idx) => {
    let qtdEstoque = 0;
    if (item.materialId) {
      try {
        const estoqueSnap = await get(ref(db, `estoque/${item.materialId}`));
        if (estoqueSnap.exists()) {
          qtdEstoque = estoqueSnap.val().quantidadePorLocal?.almoxarifado || 0;
        }
      } catch (error) {
        console.warn(`Erro ao buscar estoque para ${item.nome}:`, error);
      }
    }
    
    const div = document.createElement("div");
    div.className = "checklist-item";
    div.style.border = "1px solid #ddd";
    div.style.padding = "10px";
    div.style.marginBottom = "10px";
    div.style.borderRadius = "6px";
    
    div.innerHTML = `
      <strong>${escapeHtml(item.nome)}</strong><br>
      Esperado: <strong>${item.quantidadeEsperada}</strong> unidade(s)<br>
      <span style="color: #1976d2;">📦 Estoque disponível no Almoxarifado: <strong>${qtdEstoque}</strong> un</span><br>
      <label>Conferido: <input type="number" id="check_qtd_${idx}" value="${item.quantidadeConferida || 0}" min="0" style="width:80px;"></label>
      <label style="margin-left:15px;"><input type="checkbox" id="check_ok_${idx}" ${item.ok ? "checked" : ""}> OK</label>
      <div style="margin-top:5px;"><label>Observação: <input type="text" id="check_obs_${idx}" value="${item.observacao || ""}" placeholder="Se divergente" style="width:80%;"></label></div>
    `;
    container.appendChild(div);
  });
  
  container.scrollIntoView({ behavior: "smooth", block: "start" });
}

// ==================== FINALIZAR MONTAGEM ====================
async function finalizarMontagem(montagemId) {
  console.log("📌 finalizarMontagem chamado com ID:", montagemId);
  if (!montagemId) { alert("ID da montagem não informado."); return; }

  const montagemSnap = await get(ref(db, `montagens_kit/${montagemId}`));
  const montagem = montagemSnap.val();
  if (!montagem) { alert("Montagem não encontrada."); return; }

  const responsavelMontagem = document.getElementById("responsavelMontagem").value.trim();
  const responsavelConferencia = document.getElementById("responsavelConferencia").value.trim();
  if (!responsavelMontagem || !responsavelConferencia) return alert("Informe os responsáveis pela montagem e conferência");

  const destinoSelecionado = document.getElementById("destinoKitSelect").value;
  if (!destinoSelecionado) return alert("Selecione o destino do kit após montagem.");

  const checklist = [];
  let idx = 0;
  while (true) {
    const qtdInput = document.getElementById(`check_qtd_${idx}`);
    if (!qtdInput) break;
    const okCheck = document.getElementById(`check_ok_${idx}`).checked;
    const conferida = parseInt(qtdInput.value) || 0;
    const obs = document.getElementById(`check_obs_${idx}`).value;
    const itemOriginal = montagem.checklist[idx];
    if (!itemOriginal) break;
    checklist.push({
      materialId: itemOriginal.materialId, nome: itemOriginal.nome,
      quantidadeEsperada: itemOriginal.quantidadeEsperada,
      quantidadeConferida: conferida, ok: okCheck, observacao: obs
    });
    idx++;
  }
  const allOk = checklist.every(item => item.ok && item.quantidadeConferida === item.quantidadeEsperada);
  if (!allOk) return alert("❌ A conferência apontou divergências. Corrija antes de finalizar.");

  const solicitacaoSnap = await get(ref(db, `solicitacoes_kits/${montagem.solicitacaoId}`));
  const solicitacao = solicitacaoSnap.val();
  if (!solicitacao) { alert("Solicitação não encontrada."); return; }

  const tipoSnap = await get(ref(db, `tipos_kits/${montagem.tipoKitId}`));
  const tipo = tipoSnap.val();
  if (!tipo) { alert("Tipo de kit não encontrado."); return; }

  // Monta lista de materiais com quantidades totais
  const materiaisMap = new Map();
  for (const mat of tipo.materiais) {
    const qtdTotal = mat.quantidade * solicitacao.quantidade;
    if (materiaisMap.has(mat.materialId)) {
      materiaisMap.get(mat.materialId).quantidade += qtdTotal;
    } else {
      materiaisMap.set(mat.materialId, { nome: mat.nome, quantidade: qtdTotal });
    }
  }
  const materiaisRequeridos = Array.from(materiaisMap.values());

  // ============================================================
  // DESTINO: KIT AGRUPADO (almoxarifado ou estoque setorial)
  // ============================================================
  let isKitEstoque = false;
  let localEstoque = "";

  if (destinoSelecionado === "almoxarifado") {
    isKitEstoque = true;
    localEstoque = "almoxarifado";
  } else if (destinoSelecionado.startsWith("estoque_")) {
    isKitEstoque = true;
    localEstoque = destinoSelecionado.replace("estoque_", "");
  }

  if (isKitEstoque) {
    // Verificar disponibilidade no ALMOXARIFADO
    let faltantes = [];
    let materiaisComId = [];

    for (const material of materiaisRequeridos) {
      let materialId = tipo.materiais.find(m => m.nome === material.nome)?.materialId;
      if (!materialId && material.nome) {
        const nomeBusca = material.nome.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
        const encontrado = materiaisCatalogo.find(m => 
          m.nome.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim() === nomeBusca
        );
        if (encontrado) materialId = encontrado.id;
      }
      if (!materialId) {
        faltantes.push({ nome: material.nome, necessario: material.quantidade, disponivel: 0 });
        continue;
      }
      const result = await verificarDisponibilidadeAlmoxarifado(material.nome, material.quantidade);
      if (!result.disponivel) {
        faltantes.push({ nome: material.nome, necessario: material.quantidade, disponivel: result.quantidadeDisponivel, materialId });
      } else {
        materiaisComId.push({ ...material, materialId });
      }
    }

    if (faltantes.length > 0) {
      let msg = "⚠️ ESTOQUE INSUFICIENTE NO ALMOXARIFADO!\n\nMateriais faltando:\n";
      for (const f of faltantes) {
        msg += `❌ ${f.nome}: disponível ${f.disponivel}, necessário ${f.necessario}\n`;
      }
      if (isAdmin) {
        msg += `\nDeseja adicionar os materiais faltantes ao almoxarifado?`;
        if (!confirm(msg)) return;
        for (const f of faltantes) {
          const qtdAdicionar = f.necessario - f.disponivel;
          if (qtdAdicionar > 0 && f.materialId) {
            await adicionarAoAlmoxarifado(f.materialId, qtdAdicionar);
            materiaisComId.push({ nome: f.nome, quantidade: f.necessario, materialId: f.materialId });
          }
        }
      } else {
        alert(msg + "\n\n⚠️ Apenas administradores podem adicionar estoque.");
        return;
      }
    }

    // REMOVER DO ALMOXARIFADO
    for (const mat of materiaisComId) {
      const sucesso = await removerDoAlmoxarifado(mat.materialId, mat.quantidade);
      if (!sucesso) {
        alert(`❌ Erro ao remover ${mat.nome} do almoxarifado. Operação cancelada.`);
        return;
      }
      console.log(`✅ Removido ${mat.quantidade} de "${mat.nome}" do almoxarifado`);
    }

      
    // 3. Calcular a validade do kit (menor data de validade entre os materiais)
    let menorValidade = null;
    for (const mat of materiaisRequeridos) {
      // Buscar classificação e vida útil do material no catálogo
      const catalogoItem = materiaisCatalogo.find(m => m.nome === mat.nome);
      let diasValidade = 30; // padrão crítico
      if (catalogoItem) {
        if (catalogoItem.vidaUtilDias && catalogoItem.vidaUtilDias > 90) {
          diasValidade = catalogoItem.vidaUtilDias;
        } else {
          if (catalogoItem.classificacao === "semi_critico") diasValidade = 60;
          else if (catalogoItem.classificacao === "nao_critico") diasValidade = 90;
          else diasValidade = 30;
        }
      }
      const dataValidadeMat = new Date();
      dataValidadeMat.setDate(dataValidadeMat.getDate() + diasValidade);
      if (!menorValidade || dataValidadeMat < menorValidade) {
        menorValidade = dataValidadeMat;
      }
    }
    const dataValidadeKit = menorValidade || new Date(); // fallback
    const dataValidadeFormatada = dataValidadeKit.toLocaleDateString('pt-BR');

    // 3. Adicionar ao estoque de kits agregados com rastreabilidade
    const kitEstoqueRef = ref(db, `kits_estoque/${montagem.tipoKitId}/${localEstoque}`);
    const snap = await get(kitEstoqueRef);
    const dataAtual = snap.val() || {};
    const qtdAtual = dataAtual.quantidade || 0;
    const novaQtd = qtdAtual + (solicitacao.quantidade || 1);

    // Buscar o nome do kit (para exibir)
    const kitNome = tipo.nome || montagem.tipoKitId;

    await set(kitEstoqueRef, {
      // Campos já existentes
      quantidade: novaQtd,
      materiais: materiaisRequeridos,
      dataMontagem: Date.now(),
      dataValidade: dataValidadeKit.toISOString(),
      dataValidadeFormatada: dataValidadeFormatada,
      ultimaAtualizacao: Date.now(),
      
      // 🔥 NOVOS CAMPOS DE RASTREABILIDADE
      montadoPor: responsavelMontagem,
      conferidoPor: responsavelConferencia,
      numeroPedido: solicitacao.numeroPedido,
      solicitante: solicitacao.profissional,
      setorSolicitante: solicitacao.setor,
      procedimento: solicitacao.procedimento,
      prioridade: solicitacao.prioridade,
      kitNome: kitNome,
      tipoKitId: montagem.tipoKitId,
      montagemId: montagemId,        // ID da montagem original (para rastreio reverso)
      quantidadeMontada: solicitacao.quantidade
    });

    // Atualizar montagem e solicitação para "pronto"
    await update(ref(db, `montagens_kit/${montagemId}`), {
      responsavelMontagem, responsavelConferencia, dataConferencia: Date.now(),
      checklist, status: "pronto", destinoSetor: destinoSelecionado,
      dataPronto: Date.now(), quantidadeMontada: solicitacao.quantidade, quantidadeUtilizada: 0
    });
    await update(ref(db, `solicitacoes_kits/${montagem.solicitacaoId}`), { status: "pronto" });

    let nomeDestino = localEstoque === "almoxarifado" ? "Almoxarifado Central" : `setor ${localEstoque}`;
    alert(`✅ Kit montado adicionado ao estoque de ${nomeDestino}.`);

    document.getElementById("checklistMontagem").innerHTML = "";
    carregarMontagens();
    carregarSolicitacoes();
    return;
  }

    // ============================================================
  // DESTINOS DE FLUXO (arsenal crítico, arsenal não crítico, em uso, esterilizar)
  // ============================================================
  let localDestino = "";
  let statusDestino = "";
  let setorDestino = null;

  if (destinoSelecionado === "arsenal_critico") {
    localDestino = "arsenal_critico";
    statusDestino = "arsenal_critico";
  } 
  else if (destinoSelecionado === "arsenal_nao_critico") {
    localDestino = "arsenal_nao_critico";
    statusDestino = "arsenal_nao_critico";
  }
  else if (destinoSelecionado === "arsenal") {  // compatibilidade antiga
    localDestino = "arsenal_nao_critico";
    statusDestino = "arsenal_nao_critico";
  }
  else if (destinoSelecionado === "esterilizar") {
    localDestino = "organizacao";   // pois status "esterilizar" mapeia para local "organizacao"
    statusDestino = "esterilizar";
  }
  else if (destinoSelecionado.startsWith("em_uso_")) {
    localDestino = "em_uso";
    statusDestino = "em_uso";
    setorDestino = destinoSelecionado.replace("em_uso_", "");
  }
  else {
    alert("Destino inválido para fluxo.");
    return;
  }

  // Transferir do almoxarifado para o local destino
  for (const material of materiaisRequeridos) {
    let materialId = tipo.materiais.find(m => m.nome === material.nome)?.materialId;
    if (!materialId && material.nome) {
      const nomeBusca = material.nome.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
      const encontrado = materiaisCatalogo.find(m => 
        m.nome.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim() === nomeBusca
      );
      if (encontrado) materialId = encontrado.id;
    }
    if (!materialId) {
      alert(`❌ Material "${material.nome}" não possui ID. Operação cancelada.`);
      return;
    }
    const sucesso = await transferirEstoque(materialId, "almoxarifado", localDestino, material.quantidade);
    if (!sucesso) {
      alert(`❌ Estoque insuficiente no almoxarifado para "${material.nome}" (necessário: ${material.quantidade}). Operação cancelada.`);
      return;
    }
    console.log(`✅ Transferido ${material.quantidade} de "${material.nome}" do almoxarifado para ${localDestino}`);
  }

  // Criar materiais no fluxo CME
  const materiaisArrayPlano = [];
  for (const material of materiaisRequeridos) {
    for (let i = 0; i < material.quantidade; i++) materiaisArrayPlano.push(material.nome);
  }
  const resultado = await adicionarKitAoFluxoComStatus(
    montagem.tipoKitId, tipo.nome, materiaisArrayPlano, 1, statusDestino, setorDestino
  );

  // Determinar status final da montagem e da solicitação
  let finalStatusMontagem = "montado";
  let finalStatusSolicitacao = "montado";
  if (destinoSelecionado === "arsenal_critico" || destinoSelecionado === "arsenal_nao_critico" || destinoSelecionado === "arsenal") {
    finalStatusMontagem = "pronto";
    finalStatusSolicitacao = "pronto";
  } else if (destinoSelecionado === "esterilizar") {
    finalStatusMontagem = "em_esterilizacao";
    finalStatusSolicitacao = "em_esterilizacao";
  } else if (destinoSelecionado.startsWith("em_uso_")) {
    finalStatusMontagem = "pronto";
    finalStatusSolicitacao = "pronto";
  }

  // Atualizar montagem
  await update(ref(db, `montagens_kit/${montagemId}`), {
    responsavelMontagem, responsavelConferencia, dataConferencia: Date.now(),
    checklist, status: finalStatusMontagem, fluxoKitGroupId: resultado.kitGroupId, destinoSetor: destinoSelecionado,
    dataPronto: finalStatusMontagem === "pronto" ? Date.now() : null
  });
  
  // Atualizar solicitação
  await update(ref(db, `solicitacoes_kits/${montagem.solicitacaoId}`), { status: finalStatusSolicitacao });
  
  await registrarLog("montagem_concluida_com_destino", { montagemId, groupId: resultado.kitGroupId, destino: destinoSelecionado });

  let nomeDestino = "";
  if (destinoSelecionado === "arsenal_critico") {
    nomeDestino = "Arsenal Crítico";
  } else if (destinoSelecionado === "arsenal_nao_critico" || destinoSelecionado === "arsenal") {
    nomeDestino = "Arsenal Não-Crítico";
  } else if (destinoSelecionado === "esterilizar") {
    nomeDestino = "Esterilização (aguardando ciclo)";
  } else if (destinoSelecionado.startsWith("em_uso_")) {
    nomeDestino = "EM USO no setor " + setorDestino;
  } else {
    nomeDestino = destinoSelecionado;
  }
  alert(`✅ Montagem concluída! Materiais transferidos do almoxarifado para ${nomeDestino}.`);

  document.getElementById("checklistMontagem").innerHTML = "";
  carregarMontagens();
  carregarSolicitacoes();
}

async function enviarEsterilizacao(montagemId) {
  const lote = document.getElementById("loteEsterilizacao").value.trim();
  if (!lote) {
    alert("❌ Informe o número do lote de esterilização!");
    return;
  }

  const montagemSnap = await get(ref(db, `montagens_kit/${montagemId}`));
  const montagem = montagemSnap.val();
  if (!montagem) { alert("Montagem não encontrada."); return; }

  const solicitacaoSnap = await get(ref(db, `solicitacoes_kits/${montagem.solicitacaoId}`));
  const solicitacao = solicitacaoSnap.val();
  if (!solicitacao) { alert("Solicitação não encontrada."); return; }

  const tipoSnap = await get(ref(db, `tipos_kits/${montagem.tipoKitId}`));
  const tipo = tipoSnap.val();
  if (!tipo) { alert("Tipo de kit não encontrado."); return; }

  const materiaisMap = new Map();
  for (const mat of tipo.materiais) {
    const qtdTotal = mat.quantidade * solicitacao.quantidade;
    if (materiaisMap.has(mat.materialId)) {
      materiaisMap.get(mat.materialId).quantidade += qtdTotal;
    } else {
      materiaisMap.set(mat.materialId, { nome: mat.nome, quantidade: qtdTotal, materialId: mat.materialId });
    }
  }
  const materiaisRequeridos = Array.from(materiaisMap.values());

  let totalCriados = 0;
  const dataAtual = new Date();

  for (const mat of materiaisRequeridos) {
    let classificacao = "critico";
    let materialId = mat.materialId;
    if (!materialId && mat.nome) {
      const encontrado = materiaisCatalogo.find(m => m.nome === mat.nome);
      if (encontrado) materialId = encontrado.id;
    }
    if (materialId) {
      const catSnap = await get(ref(db, `materiais_cadastrados/${materialId}`));
      const cat = catSnap.val();
      if (cat && cat.classificacao) classificacao = cat.classificacao;
    }

    let statusDestino = "arsenal_critico";
    let diasValidade = 30;
    if (classificacao === "semi_critico") {
      statusDestino = "arsenal_nao_critico";
      diasValidade = 60;
    } else if (classificacao === "nao_critico") {
      statusDestino = "arsenal_nao_critico";
      diasValidade = 90;
    }

    const dataValidade = new Date(dataAtual);
    dataValidade.setDate(dataValidade.getDate() + diasValidade);

    const novoMaterialRef = push(ref(db, "materiais"));
    await set(novoMaterialRef, {
      lote: lote,
      descricao: mat.nome,
      status: statusDestino,
      quantidade: mat.quantidade,
      dataValidade: dataValidade.toISOString(),
      dataValidadeFormatada: dataValidade.toLocaleDateString("pt-BR"),
      dataCriacao: Date.now(),
      origem: "kit_esterilizado",
      kitId: montagem.tipoKitId,
      kitNome: tipo.nome,
      loteBloqueado: false,
      classificacao: classificacao,
      tipoMaterial: classificacao
    });
    totalCriados++;
  }

  await update(ref(db, `montagens_kit/${montagemId}`), {
    status: "pronto",
    loteEsterilizacao: lote,
    dataEsterilizacao: Date.now(),
    dataPronto: Date.now()
  });
  await update(ref(db, `solicitacoes_kits/${montagem.solicitacaoId}`), { status: "pronto" });

  if (typeof registrarLog === 'function') {
    await registrarLog("kit_esterilizado_integrado", { montagemId, lote, totalMateriais: totalCriados });
  }

  alert(`✅ Kit integrado ao fluxo!\n📦 ${totalCriados} materiais enviados ao arsenal com lote ${lote}.`);
  carregarMontagens();
  carregarSolicitacoes();
}

async function marcarPronto(montagemId) {
  await update(ref(db, `montagens_kit/${montagemId}`), { status: "pronto", dataPronto: Date.now() });
  const montagemSnap = await get(ref(db, `montagens_kit/${montagemId}`));
  const montagem = montagemSnap.val();
  await update(ref(db, `solicitacoes_kits/${montagem.solicitacaoId}`), { status: "pronto" });
  await registrarLog("kit_pronto", { montagemId });
  alert("Kit marcado como pronto para uso");
  carregarMontagens();
  carregarSolicitacoes();
}

async function rastrearKit() {
  const busca = document.getElementById("rastreioId").value.trim();
  if (!busca) {
    alert("Digite o ID da montagem ou número do pedido");
    return;
  }

  const montagensSnap = await get(ref(db, "montagens_kit"));
  const montagens = montagensSnap.val() || {};
  let montagemEncontrada = null;
  let solicitacaoEncontrada = null;
  let montagemId = null;

  // Busca por ID da montagem ou número do pedido
  for (const [id, mont] of Object.entries(montagens)) {
    const solSnap = await get(ref(db, `solicitacoes_kits/${mont.solicitacaoId}`));
    const sol = solSnap.val();
    if (id === busca || (sol && sol.numeroPedido === busca)) {
      montagemEncontrada = mont;
      solicitacaoEncontrada = sol;
      montagemId = id;
      break;
    }
  }

  const resultadoDiv = document.getElementById("resultadoRastreio");
  if (!montagemEncontrada) {
    resultadoDiv.innerHTML = `<div class="card" style="border-left: 4px solid #dc3545;"><p>❌ Nenhum kit encontrado com o termo: <strong>${escapeHtml(busca)}</strong></p></div>`;
    return;
  }

  // Buscar tipo do kit
  const tipoSnap = await get(ref(db, `tipos_kits/${montagemEncontrada.tipoKitId}`));
  const tipo = tipoSnap.val() || { nome: "Desconhecido" };

  // Formatar datas
  const dataMontagem = montagemEncontrada.dataMontagem ? new Date(montagemEncontrada.dataMontagem).toLocaleString("pt-BR") : "N/A";
  const dataConferencia = montagemEncontrada.dataConferencia ? new Date(montagemEncontrada.dataConferencia).toLocaleString("pt-BR") : "N/A";
  const dataPronto = montagemEncontrada.dataPronto ? new Date(montagemEncontrada.dataPronto).toLocaleString("pt-BR") : "N/A";
  const solicitante = solicitacaoEncontrada?.profissional || "Não informado";
  // Mapeamento de status
  const statusMap = {
    em_montagem: "🟡 Em montagem",
    montado: "🔵 Montado",
    em_esterilizacao: "🟠 Em esterilização",
    pronto: "🟢 Pronto para uso",
    usado: "🔴 Usado",
    devolvido: "⚫ Devolvido"
  };

  // Destino
  let destinoTexto = montagemEncontrada.destinoSetor || "Não definido";
  if (destinoTexto === "almoxarifado") destinoTexto = "🏠 Almoxarifado Central";
  else if (destinoTexto === "arsenal_critico") destinoTexto = "🔴 Arsenal Crítico";
  else if (destinoTexto === "arsenal_nao_critico") destinoTexto = "📦 Arsenal Não-Crítico";
  else if (destinoTexto.startsWith("estoque_")) destinoTexto = `🏥 Estoque ${destinoTexto.replace("estoque_", "")}`;

  // Gerar HTML amigável
  const html = `
    <div class="card" style="margin-top: 15px; border-left: 4px solid #28a745;">
      <h3>📦 Kit: ${escapeHtml(tipo.nome)}</h3>
      <p><strong>🔢 Nº Pedido:</strong> ${escapeHtml(solicitacaoEncontrada?.numeroPedido || "N/A")}</p>
      <p><strong>👤 Solicitante:</strong> ${escapeHtml(solicitante)}</p>
      <p><strong>📋 ID Montagem:</strong> ${escapeHtml(montagemId)}</p>
      <p><strong>👤 Responsável Montagem:</strong> ${escapeHtml(montagemEncontrada.responsavelMontagem || "-")}</p>
      <p><strong>👤 Responsável Conferência:</strong> ${escapeHtml(montagemEncontrada.responsavelConferencia || "-")}</p>
      <p><strong>📅 Data Montagem:</strong> ${dataMontagem}</p>
      <p><strong>✅ Data Conferência:</strong> ${dataConferencia}</p>
      <p><strong>🎯 Status:</strong> <span class="badge" style="background: ${montagemEncontrada.status === 'pronto' ? '#28a745' : montagemEncontrada.status === 'montado' ? '#007bff' : '#6c757d'}">${statusMap[montagemEncontrada.status] || montagemEncontrada.status}</span></p>
      <p><strong>📍 Destino:</strong> ${destinoTexto}</p>
      ${montagemEncontrada.loteEsterilizacao ? `<p><strong>🏷️ Lote Esterilização:</strong> ${escapeHtml(montagemEncontrada.loteEsterilizacao)}</p>` : ""}
      ${montagemEncontrada.dataPronto ? `<p><strong>📦 Data Pronto:</strong> ${dataPronto}</p>` : ""}
      <hr>
      <h4>📋 Materiais do Kit:</h4>
      <ul style="margin-left: 20px;">
        ${montagemEncontrada.checklist?.map(item => `
          <li><strong>${escapeHtml(item.nome)}</strong> – Esperado: ${item.quantidadeEsperada} | Conferido: ${item.quantidadeConferida} ${item.ok ? "✅" : "❌"} ${item.observacao ? ` (${escapeHtml(item.observacao)})` : ""}</li>
        `).join('') || "<li>Nenhum material cadastrado</li>"}
      </ul>
    </div>
  `;
  resultadoDiv.innerHTML = html;
}

async function registrarDevolucao() {
  const montagemId = document.getElementById("devolucaoMontagemId").value;
  const observacao = document.getElementById("devolucaoObs").value.trim();

  if (!montagemId) {
    alert("❌ Selecione um kit para devolução.");
    return;
  }

  if (!confirm(`⚠️ Registrar devolução do kit selecionado?\n\nObservação: ${observacao || "Nenhuma"}\n\nEsta ação marcará o kit como DEVOLVIDO.`)) {
    return;
  }

  try {
    // Atualizar status da montagem para "devolvido"
    await update(ref(db, `montagens_kit/${montagemId}`), {
      status: "devolvido",
      dataDevolucao: Date.now(),
      observacaoDevolucao: observacao || "Nenhuma observação"
    });

    // Buscar a solicitação relacionada para também marcar como devolvida (opcional)
    const montagemSnap = await get(ref(db, `montagens_kit/${montagemId}`));
    const montagem = montagemSnap.val();
    if (montagem && montagem.solicitacaoId) {
      await update(ref(db, `solicitacoes_kits/${montagem.solicitacaoId}`), {
        status: "devolvido"
      });
    }

    // Registrar log de auditoria
    if (typeof registrarLog === 'function') {
      await registrarLog("kit_devolvido", { montagemId, observacao });
    }

    alert(`✅ Kit devolvido com sucesso!\n📦 ID: ${montagemId}`);
    
    // Limpar campos
    document.getElementById("devolucaoMontagemId").value = "";
    document.getElementById("devolucaoObs").value = "";
    
    // Recarregar as listas (montagens e select de devolução)
    await carregarMontagens();
    await carregarSelectDevolucao();
    
    // Se a aba de rastreio estiver ativa, exibir feedback visual
    const rastreioDiv = document.getElementById("resultadoRastreio");
    if (rastreioDiv) {
      rastreioDiv.innerHTML = `<div class="card" style="border-left: 4px solid #28a745;">✅ Devolução registrada para o kit ${montagemId}.</div>`;
      setTimeout(() => { rastreioDiv.innerHTML = ""; }, 3000);
    }
  } catch (error) {
    console.error("Erro ao registrar devolução:", error);
    alert("❌ Erro ao registrar devolução. Verifique o console.");
  }
}

async function carregarSelectDevolucao() {
  const select = document.getElementById("devolucaoMontagemId");
  if (!select) return;
  const snap = await get(ref(db, "montagens_kit"));
  const montagens = snap.val() || {};
  select.innerHTML = '<option value="">Selecione</option>';
  for (let id in montagens) {
    const mont = montagens[id];
    if (mont.status === "pronto" || mont.status === "usado") {
      const solicitacaoSnap = await get(ref(db, `solicitacoes_kits/${mont.solicitacaoId}`));
      const sol = solicitacaoSnap.val();
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = `${sol?.numeroPedido || id.substring(0,8)} - ${mont.responsavelMontagem}`;
      select.appendChild(opt);
    }
  }
}

async function calcularIndicadores() {
  console.log("📊 Calculando indicadores...");
  const container = document.getElementById("tab-indicadores");
  if (!container) return;
  
  // Exemplo simples – você pode personalizar depois
  container.innerHTML = `
    <div class="card">
      <h2>📊 Indicadores de Desempenho</h2>
      <p>🔢 Total de kits montados: <strong>${(await get(ref(db, "montagens_kit"))).val() ? Object.keys((await get(ref(db, "montagens_kit"))).val()).length : 0}</strong></p>
      <p>✅ Kits prontos para uso: <strong>${(await get(ref(db, "montagens_kit"))).val() ? Object.values((await get(ref(db, "montagens_kit"))).val()).filter(m => m.status === "pronto").length : 0}</strong></p>
      <p>🚫 Kits devolvidos: <strong>${(await get(ref(db, "montagens_kit"))).val() ? Object.values((await get(ref(db, "montagens_kit"))).val()).filter(m => m.status === "devolvido").length : 0}</strong></p>
    </div>
  `;
}

async function init() {
  await carregarCatalogoMateriais();
  await carregarTiposKits();
  await carregarSolicitacoes();
  await carregarMontagens();
  document.getElementById("btnSalvarSolicitacao")?.addEventListener("click", salvarSolicitacao);
  document.getElementById("btnAdicionarMaterialTipo")?.addEventListener("click", () => adicionarLinhaMaterialTipo());
  document.getElementById("btnSalvarTipoKit")?.addEventListener("click", () => salvarTipoKit());
  document.getElementById("btnRastrear")?.addEventListener("click", rastrearKit);
  document.getElementById("btnRegistrarDevolucao")?.addEventListener("click", registrarDevolucao);

  document.getElementById("btnFinalizarMontagem")?.addEventListener("click", () => {
    if (typeof montagemIdAtual !== 'undefined' && montagemIdAtual) {
      finalizarMontagem(montagemIdAtual);
    } else {
      alert("Nenhuma montagem selecionada. Clique em 'Conferir e Montar' primeiro.");
    }
  });

  document.getElementById("solicitacaoMontagemSelect")?.addEventListener("change", () => {
    montagemIdAtual = null;
    const camposContainer = document.getElementById("camposMontagemContainer");
    if (camposContainer) camposContainer.style.display = "none";
    const checklistContainer = document.getElementById("checklistMontagem");
    if (checklistContainer) checklistContainer.innerHTML = "";
  });

  const tabs = document.querySelectorAll(".tab");
  const panes = document.querySelectorAll(".tab-pane");
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      tabs.forEach(t => t.classList.remove("active"));
      panes.forEach(p => p.classList.remove("active"));
      tab.classList.add("active");
      // Encontra o painel correspondente pelo índice (mais seguro)
      const index = Array.from(tabs).indexOf(tab);
      if (panes[index]) panes[index].classList.add("active");
      if (target === "indicadores") calcularIndicadores();
      if (target === "rastreio") 
        carregarMontagens();
        carregarSelectDevolucao();
    });
  });
}

function configurarEventosUsuario() {
  if (eventosConfigurados) return;
  eventosConfigurados = true;
  const usuarioMenu = document.getElementById("usuarioMenu");
  const dropdownMenu = document.getElementById("dropdownMenu");
  if (usuarioMenu && dropdownMenu) {
    usuarioMenu.addEventListener("click", (e) => { e.stopPropagation(); dropdownMenu.style.display = dropdownMenu.style.display === "block" ? "none" : "block"; });
    document.addEventListener("click", () => { dropdownMenu.style.display = "none"; });
  }
  const logoutBtn = document.getElementById("logout");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      try { const { logout } = await import("./auth.js"); await logout(); window.location.href = "login.html"; } 
      catch (error) { console.error("Erro ao fazer logout:", error); alert("Erro ao sair. Tente novamente."); }
    });
  }
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (btnUsuarios) {
    const novoBtn = btnUsuarios.cloneNode(true);
    btnUsuarios.parentNode.replaceChild(novoBtn, btnUsuarios);
    novoBtn.addEventListener("click", () => window.location.href = "usuarios.html");
    if (isAdmin) novoBtn.style.display = "flex"; else novoBtn.style.display = "flex";
  }
}

onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.href = "login.html";
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  if (!dados || dados.ativo === false) return window.location.href = "login.html";
  isAdmin = dados.permissao === "admin";
  currentUserEmail = user.email;
  document.getElementById("nomeUsuario").innerText = dados.nome || user.email;
  const adminMenu = document.getElementById("adminMenu");
  if (isAdmin && adminMenu) adminMenu.style.display = "inline-block";
  configurarEventosUsuario();
  await init();
});
document.addEventListener("DOMContentLoaded", () => { configurarEventosUsuario(); });

function converterMateriaisParaKits(materiais) {
  return materiais.map(mat => ({ nome: mat.nome, quantidade: mat.quantidade }));
}